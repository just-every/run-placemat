import {fail,id,text,type Actor,type Booking,type Guest,type Service,type State} from './model'
import {guests,load,save} from './store'
import {currentExperienceDietaryChoices} from './experience-kitchen'
import {serviceSnapshot} from './service-status'

type Ticket={number:number;revision:number;attendeeName?:string;checkedInAt?:string}
export type ExperienceTickets={id:string;tickets:Ticket[]}

const active=(booking:Booking)=>booking.status==='booked'||booking.status==='seated'
const free=(booking:Booking)=>booking.experience?.kind==='free'&&booking.experience.amountCents===0
const open=(service:Service,now:string)=>service.status==='published'&&!service.closedAt&&now<service.endAt
const encoder=new TextEncoder()
const importKey=(raw:BufferSource)=>crypto.subtle.importKey('raw',raw,{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])
const signedInput=(purpose:string,...scope:Array<string|number>)=>encoder.encode(JSON.stringify(['placemat-experience-tickets-v1',purpose,...scope]))
const hex=(value:ArrayBuffer)=>Array.from(new Uint8Array(value),byte=>byte.toString(16).padStart(2,'0')).join('')
const missing=()=>fail(404,'Ticket reference not found for this reservation and service.')
const privateLinkMissing=()=>fail(404,'This private ticket link is unavailable.')

async function ticketKey(db:D1Database,secret:string){
 const scope=await db.prepare('SELECT scope FROM pm_experience_ticket_scope WHERE id=1').first<string>('scope')
 if(!scope)return fail(503,'Ticket access is temporarily unavailable.')
 const installationKey=await crypto.subtle.sign('HMAC',await importKey(encoder.encode(secret)),signedInput('installation',scope))
 return importKey(installationKey)
}

export function newExperienceTickets(booking:Booking):ExperienceTickets {
 return {id:booking.id,tickets:Array.from({length:booking.partySize},(_,index)=>({number:index+1,revision:1}))}
}

function record(state:State,booking:Booking) {
 // Earlier free bookings have numbered seats even though they predate ticket records.
 return state.experienceTickets?.find(row=>row.id===booking.id)??newExperienceTickets(booking)
}

function persist(state:State,entry:ExperienceTickets) {
 const records=state.experienceTickets??=[]
 if(!records.includes(entry))records.push(entry)
}

/** Only the committed checkout and its verified recovery door issue the private purchaser link. */
export async function withExperienceTicketAccess<T extends Record<string,unknown>>(db:D1Database,secret:string,result:T) {
 if(typeof result.id!=='string'||typeof result.experienceId!=='string')return result
 const proof=hex(await crypto.subtle.sign('HMAC',await ticketKey(db,secret),signedInput('purchase',result.id)))
 return Object.assign(result,{experienceTicketToken:`${result.id}.${proof}`})
}

function admissionInput(booking:Booking,ticket:Ticket) {
 return signedInput('admission',booking.serviceId,booking.experience!.id,booking.id,ticket.number,ticket.revision)
}

async function admissionReference(signingKey:CryptoKey,booking:Booking,ticket:Ticket) {
 const digest=hex(await crypto.subtle.sign('HMAC',signingKey,admissionInput(booking,ticket)))
 return `${ticket.number}.${digest}`
}

async function findTicket(signingKey:CryptoKey,booking:Booking,entry:ExperienceTickets,reference:unknown) {
 const parsed=typeof reference==='string'&&/^([1-9]\d{0,2})\.([a-f0-9]{64})$/.exec(reference.trim())
 if(!parsed)return missing()
 const ticket=entry.tickets[Number(parsed[1])-1]
 if(!ticket||!await verify(signingKey,parsed[2],admissionInput(booking,ticket)))return missing()
 return ticket
}

function verify(signingKey:CryptoKey,digest:string,input:Uint8Array<ArrayBuffer>) {
 return crypto.subtle.verify('HMAC',signingKey,Uint8Array.from(digest.match(/../g)!,byte=>parseInt(byte,16)),input)
}

function recordChange(state:State,booking:Booking,ticket:Ticket,before:Ticket,actor:string,action:string,at:string) {
 const facts=({number,revision,checkedInAt}:Ticket)=>({number,revision,checkedInAt})
 state.audit.push({id:id(),at,actor,action,subject:booking.id,changes:[{
  kind:'experienceTicket',id:`${booking.id}:${ticket.number}`,before:facts(before),after:facts(ticket),
 }]})
}

export async function manageExperienceTickets(db:D1Database,secret:string,p:Record<string,unknown>,transfer:boolean) {
 const fields=transfer?['token','reference','attendeeName']:['token']
 if(Object.keys(p).some(field=>!fields.includes(field)))fail(400,'Supply only the private link and the ticket transfer details.')
 const parsed=typeof p.token==='string'&&/^([a-f0-9-]{36})\.([a-f0-9]{64})$/.exec(p.token)
 if(!parsed)return privateLinkMissing()
 const signingKey=await ticketKey(db,secret),bookingId=parsed[1]
 if(!await verify(signingKey,parsed[2],signedInput('purchase',bookingId)))return privateLinkMissing()
 const {state,version}=await load(db)
 const booking=state.bookings.find(b=>b.id===bookingId&&free(b))
 const service=state.services.find(s=>s.id===booking?.serviceId)
 const now=new Date().toISOString()
 if(!booking||!service||!active(booking)||!open(service,now))return privateLinkMissing()
 const livePurchaser=db.prepare("SELECT 1 FROM pm_guests WHERE id=? AND COALESCE(json_extract(data,'$.erased'),0)=0").bind(booking.guestId)
 if(!await livePurchaser.first())return privateLinkMissing()
 const entry=record(state,booking),stage=serviceSnapshot(state,booking).status
 const canTransfer=now<booking.startAt&&['confirmed','reconfirmed','late'].includes(stage)
 if(transfer){
  if(!canTransfer)fail(409,'The transfer deadline has passed for this reservation.')
  const ticket=await findTicket(signingKey,booking,entry,p.reference)
  if(ticket.checkedInAt)fail(409,'This ticket is already checked in.')
  if(ticket.revision===Number.MAX_SAFE_INTEGER)fail(409,'This ticket can no longer be transferred.')
  const name=text(p.attendeeName,'New attendee name',120),before={...ticket}
  // Number, reservation and all inventory stay fixed. A new revision revokes the previous reference.
  ticket.attendeeName=name
  ticket.revision++
  persist(state,entry)
  recordChange(state,booking,ticket,before,'guest','experience.ticket-transfer',now)
  await save(db,state,version,[db.prepare("INSERT INTO pm_assertions(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM pm_guests WHERE id=? AND COALESCE(json_extract(data,'$.erased'),0)=0) THEN 1 ELSE 0 END").bind(booking.guestId)])
 }
 return {bookingId,experience:booking.experience!.name,startAt:booking.startAt,timezone:state.venue.timezone,canTransfer,
  tickets:await Promise.all(entry.tickets.map(async ticket=>({
   number:ticket.number,attendeeName:ticket.attendeeName,checkedInAt:ticket.checkedInAt,
   reference:await admissionReference(signingKey,booking,ticket),
  })))}
}

function hostAuthority(state:State,actor:Actor) {
 if(actor.agent||actor.deviceId||!(['owner','admin'].includes(actor.role)||actor.role==='host'&&state.hostIds?.includes(actor.id)))fail(403,'Use a personal host or manager session for the attendee roster and check-in.')
}

export async function experienceRoster(db:D1Database,secret:string,actor:Actor,serviceId:string|null) {
 const {state}=await load(db)
 hostAuthority(state,actor)
 const service=state.services.find(s=>s.id===serviceId)??fail(404,'Service not found.')
 const bookings=state.bookings.filter(b=>b.serviceId===service.id&&free(b)).sort((a,b)=>a.startAt.localeCompare(b.startAt))
 const [profiles,contactRows]=await Promise.all([
  guests(db),
  db.prepare('SELECT booking_id,data FROM pm_booking_contacts WHERE booking_id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(bookings.map(b=>b.id))).all<{booking_id:string;data:string}>(),
 ])
 const people=new Map(profiles.map(guest=>[guest.id,guest]))
 const contacts=new Map(contactRows.results.map(row=>[row.booking_id,JSON.parse(row.data) as Pick<Guest,'name'>]))
 const now=new Date().toISOString()
 const signingKey=await ticketKey(db,secret)
 const rows=await Promise.all(bookings.map(async booking=>{
  const guest=people.get(booking.guestId),purchaserName=guest&&!guest.erased?(contacts.get(booking.id)?.name||guest.name):'Erased guest'
  const entry=record(state,booking)
  const dietary=new Map(currentExperienceDietaryChoices(booking,entry).map(choice=>[choice.guestNumber,choice.choiceName]))
  const canCheckIn=active(booking)&&open(service,now)
  return {bookingId:booking.id,experience:booking.experience!.name,className:booking.experience!.className,startAt:booking.startAt,
   status:booking.status,purchaserName,canCheckIn,
   tickets:await Promise.all(entry.tickets.map(async ticket=>({
    number:ticket.number,attendeeName:ticket.attendeeName??(ticket.number===1?purchaserName:`Guest ${ticket.number}`),
    dietaryChoice:dietary.get(ticket.number),checkedInAt:ticket.checkedInAt,
    reference:canCheckIn&&!ticket.checkedInAt?await admissionReference(signingKey,booking,ticket):undefined,
   }))),
  }
 }))
 return {serviceId:service.id,rows}
}

export async function checkInExperienceTicket(db:D1Database,secret:string,actor:Actor,p:Record<string,unknown>) {
 const {state,version}=await load(db)
 hostAuthority(state,actor)
 const booking=state.bookings.find(b=>b.id===p.bookingId&&b.serviceId===p.serviceId&&free(b))
 const service=state.services.find(s=>s.id===booking?.serviceId)
 if(!booking||!service)return missing()
 const entry=record(state,booking),ticket=await findTicket(await ticketKey(db,secret),booking,entry,p.reference)
 if(ticket.checkedInAt)fail(409,'This ticket is already checked in.')
 const now=new Date().toISOString()
 if(!active(booking)||!open(service,now))fail(409,'This reservation is closed for check-in.')
 const before={...ticket}
 ticket.checkedInAt=now
 persist(state,entry)
 recordChange(state,booking,ticket,before,actor.id,'experience.ticket-check-in',now)
 // The state version fences the host grant, ticket revision, booking status and single admission.
 const role=actor.role==='host'?'member':actor.role
 await save(db,state,version,[db.prepare("INSERT INTO pm_assertions(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM oa_operators WHERE id=? AND status='active' AND role=?) THEN 1 ELSE 0 END").bind(actor.id,role)])
 return {bookingId:booking.id,number:ticket.number,checkedInAt:now}
}
