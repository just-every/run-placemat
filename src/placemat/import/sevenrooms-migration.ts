import { Problem, type Actor, type Booking, type Guest, type GuestFieldProvenance, type SevenRoomsReservationDetails, type State } from '../model'
import { checkServiceStatusFit } from '../service-status'
import { checkBookingSlot } from '../availability'
import { ruleFor } from '../booking-rules'
import { checkStaffing, recordServing } from '../staffing-capacity'
import { readFloor, save } from '../store'
import { fitAt } from '../turn-fit'
import { guestIdentityHashes, sevenRoomsClientKey, sevenRoomsReservationKey } from './identity'
import { canonicalJson, sha256, type D1ImportContext } from './kit'
import {
 readSevenRoomsClients, readSevenRoomsReservations, rowIssue, skip, sourceContact, sourceName, UncarriedRow,
 type ClientIdentity, type SevenRoomsClient, type SevenRoomsIssue, type SevenRoomsReservation, type SevenRoomsRow,
} from './sevenrooms-csv'
import { guestChanges } from './write-guests'

type StoredGuest={id:string;version:number;data:string}
type Client={source:ClientIdentity;guest:Guest;prior?:StoredGuest;hashes:string[]}
type ReservationAssignment=Pick<Booking,'serviceId'|'tableIds'|'startAt'|'endAt'|'status'|'partySize'>
type ReceiptRow={
 row:number;id:string;destinationId:string;placement:'guest'|'booking'|'history';existing:boolean;assignment?:ReservationAssignment
}
const assignmentOf=({serviceId,tableIds,startAt,endAt,status,partySize}:Booking):ReservationAssignment=>({serviceId,tableIds,startAt,endAt,status,partySize})
const action='import.sevenrooms'
const terminal=new Set<Booking['status']>(['completed','cancelled','no-show'])
const hash=(value:unknown)=>sha256(canonicalJson(value))
const rowHash=({row:_,...data}:SevenRoomsRow)=>hash(data)
const contacts=(guest:Guest)=>[...guestIdentityHashes(guest),...(guest.contacts??[]).flatMap(c=>guestIdentityHashes({[c.kind]:c.value}))]
const statusCount=(exported:number,carried:number)=>({exported,carried,notCarried:exported-carried})

function readMap(value:unknown,name:string):Record<string,string>{
 if(value===undefined)return {}
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.entries(value).length>500||
    Object.entries(value).some(([key,id])=>!key.trim()||key.length>240||typeof id!=='string'||!id||id.length>160)){
  throw new Problem(400,`Map SevenRooms ${name} to Placemat IDs.`)
 }
 return value as Record<string,string>
}

function distinctRows<T extends SevenRoomsRow>(rows:T[],rejected:SevenRoomsIssue[],identity:(row:T)=>string){
 const groups=new Map<string,T[]>(),invalidIds=new Set(rejected.filter(row=>!['OTHER_VENUE','MISSING_VENUE'].includes(row.code)).flatMap(row=>row.id?[row.id]:[]))
 for(const row of rows){
  const key=identity(row),group=groups.get(key)??[]
  group.push(row);groups.set(key,group)
 }
 const distinct:T[]=[]
 for(const group of groups.values()){
  const [first,...duplicates]=group,firstHash=rowHash(first)
  if(invalidIds.has(first.id)||duplicates.some(row=>rowHash(row)!==firstHash)){
   for(const row of group)rejected.push(rowIssue(row,new UncarriedRow('CONFLICTING_SOURCE_ID','Rows for the same source identity conflict. None of these rows was carried.')))
   continue
  }
  distinct.push(first)
  for(const row of duplicates)rejected.push(rowIssue(row,new UncarriedRow('DUPLICATE_ROW','An identical row for this source identity was counted once.')))
 }
 return distinct
}

function clientIdentity(client:ClientIdentity){
 return client.id||'contact-'+hash([sourceName(client.name),...guestIdentityHashes(client)])
}

function newGuest(row:SevenRoomsClient,scope:string,sourceId:string,id:string):Guest{
 const provenance:GuestFieldProvenance={source:'imported',actor:null,at:null,reference:'sevenrooms:'+id}
 const {name,email,phone,notes,tags,vip,marketing,visits}=row
 return {id,name,email,phone,notes,history:[],
  provenance:{name:provenance,...email&&{email:provenance},...phone&&{phone:provenance},...notes&&{notes:provenance}},
  profile:{tags,vipLevel:vip?'vip':'none',seatingPreference:'',provenance:{...tags.length&&{tags:provenance},...vip&&{vipLevel:provenance}}},
  sevenRooms:{scope,sourceId,sourceHash:rowHash(row),...marketing&&{marketing},...visits!==undefined&&{visits}},
 }
}

function matchedClient(row:SevenRoomsReservation,clients:Map<string,Client>,byContact:Map<string,Set<ClientIdentity>>){
 if(row.client){
  const match=clients.get(row.client)??skip('UNRESOLVED_CLIENT','The referenced client ID was not carried from this client export.')
  const source=match.source
  const sourceKeys=guestIdentityHashes(source),supplied=guestIdentityHashes(row)
  const otherContact=supplied.some(key=>!sourceKeys.includes(key)&&byContact.has(key))
  if(otherContact||(row.name&&source.name&&sourceName(row.name)!==sourceName(source.name))||
     (row.email&&source.email&&sourceContact(row.email)!==sourceContact(source.email))||
     (row.phone&&source.phone&&!guestIdentityHashes({phone:row.phone}).some(key=>sourceKeys.includes(key)))){
   skip('CONFLICTING_CLIENT','The reservation name or contact conflicts with its referenced source client. Review which client owns it.')
  }
  return match
 }
 const keys=guestIdentityHashes(row)
 if(!keys.length)skip('UNRESOLVED_CLIENT','The reservation has neither a client ID nor a usable contact.')
 const candidates=[...byContact.get(keys[0])??[]].filter(source=>
  keys.every(key=>byContact.get(key)?.has(source))&&(!row.name||sourceName(source.name)===sourceName(row.name)))
 const ids=new Set(candidates.map(clientIdentity))
 const match=ids.size===1?clients.get([...ids][0]):undefined
 return match??skip('UNRESOLVED_CLIENT','The reservation name and contacts must identify one source client who was carried.')
}

function matchesAssignment(row:SevenRoomsReservation,assignment:ReservationAssignment,state:State,services:Record<string,string>,tables:Record<string,string>){
 if(assignment.startAt!==row.at||assignment.status!==row.status||assignment.partySize!==row.covers)return false
 const service=state.services.find(s=>s.id===assignment.serviceId),key=row.date+' · '+row.service
 if(Object.hasOwn(services,key)?assignment.serviceId!==services[key]:row.service&&sourceName(service?.name??'')!==sourceName(row.service))return false
 const assigned=assignment.tableIds.map(id=>state.tables.find(table=>table.id===id))
 return row.tables.length===assigned.length&&row.tables.every(label=>assigned.some(table=>table&&
  (Object.hasOwn(tables,label)?table.id===tables[label]:sourceName(table.label)===sourceName(label))))
}

function liveReservation(row:SevenRoomsReservation,details:SevenRoomsReservationDetails,ledger:State,guestId:string,bookingId:string,
 services:Record<string,string>,tables:Record<string,string>,actor:Actor,now:string):Booking{
 const at=row.at!
 if(row.status==='booked'&&at<=now)skip('PAST_BOOKED','The reservation is still booked at a past arrival. A terminal outcome cannot be inferred.')
 const covering=ledger.services.filter(service=>service.status==='published'&&!service.closedAt&&service.endAt>now&&service.startAt<=at&&at<service.endAt)
 const key=`${row.date} · ${row.service}`
 const choices=covering.filter(service=>Object.hasOwn(services,key)?service.id===services[key]:!row.service||sourceName(service.name)===sourceName(row.service))
 if(choices.length!==1)skip('UNMAPPED_SERVICE',`Map the arrival to exactly one published service covering it (service key ${key}).`)
 const [service]=choices
 if(!row.tables.length)skip('UNASSIGNED_TABLE','The source reservation has no table assignment. Placemat needs a mapped table to preserve capacity.')
 const tableIds=row.tables.map(label=>{
  const targets=ledger.tables.filter(t=>!t.retiredAt&&!t.inventoryKind&&(Object.hasOwn(tables,label)?t.id===tables[label]:sourceName(t.label)===sourceName(label)))
  if(targets.length!==1)skip('UNMAPPED_TABLE','Map each source table label to exactly one active physical table.')
  return targets[0].id
 })
 if(new Set(tableIds).size!==tableIds.length)skip('UNMAPPED_TABLE','Each listed source table must map to a distinct destination table.')
 if(ledger.bookings.some(b=>b.guestId===guestId&&b.startAt===at&&['booked','seated'].includes(b.status)))skip('DUPLICATE_ARRIVAL','The guest already has a live booking at this arrival time.')
 try{
  const rule=ruleFor(service,'online')
  checkBookingSlot(service,at,rule.slotMinutes)
  if(rule.blockedStarts.includes(at))skip('BLOCKED_ARRIVAL','The destination service blocks this arrival time.')
  const {tables:_,...slot}=fitAt(ledger,service,row.covers,at,tableIds,[],false,'sevenrooms',now)
  const booking:Booking={id:bookingId,guestId,serviceId:service.id,partySize:row.covers,...slot,
   tableIds,status:row.status,source:'sevenrooms',createdAt:now,sevenRooms:details}
  if(row.status==='seated'){
   checkServiceStatusFit(ledger,booking,now,true)
   booking.needsBussing=true
  }
  const [serving]=checkStaffing(ledger,[booking],now)
  recordServing(booking,serving,actor.id,now,action)
  return booking
 }catch(error){
  if(!(error instanceof Problem))throw error
  return skip('ALLOCATION_CONFLICT',error.message)
 }
}

export async function sevenRoomsMoveIn(db:D1Database,input:Record<string,unknown>,actor:Actor,context:D1ImportContext,apply:boolean){
 const {clients:clientCsv,reservations:reservationCsv,sourceVenue,confirm,columns}=input
 if(typeof clientCsv!=='string'||!clientCsv||typeof reservationCsv!=='string'||!reservationCsv)throw new Problem(400,'Provide both SevenRooms client and reservation CSVs.')
 if(typeof sourceVenue!=='string'||!sourceVenue.trim()||sourceVenue.length>160)throw new Problem(400,'Name the source venue for these SevenRooms reports.')
 if(columns!==undefined&&(!columns||typeof columns!=='object'||Array.isArray(columns)||Object.keys(columns).some(key=>!['clients','reservations'].includes(key))))throw new Problem(400,'Map columns under clients or reservations.')
 const maps=columns as {clients?:unknown;reservations?:unknown}|undefined
 const services=readMap(input.services,'service keys'),tables=readMap(input.tables,'table labels')
 const scope=sourceName(sourceVenue),now=new Date().toISOString()
 const {state,version}=await readFloor(db),timezone=state.venue.timezone
 const inputHash=hash({clientCsv,reservationCsv,sourceVenue,columns:columns??null,services,tables,timezone})
 const fieldIssues:SevenRoomsIssue[]=[]
 const report=(issue:SevenRoomsIssue)=>fieldIssues.push(issue)
 const sourceClients=readSevenRoomsClients(clientCsv,maps?.clients,sourceVenue,report)
 const sourceReservations=readSevenRoomsReservations(reservationCsv,maps?.reservations,sourceVenue,timezone,report)
 const clients=distinctRows(sourceClients.accepted,sourceClients.rejected,clientIdentity)
 const reservations=distinctRows(sourceReservations.accepted,sourceReservations.rejected,row=>row.id)
 const allHashes=[
  ...clients.flatMap(row=>[...guestIdentityHashes(row),sevenRoomsClientKey(scope,clientIdentity(row))]),
  ...reservations.map(row=>sevenRoomsReservationKey(scope,row.id)),
 ]
 const [{results:saved},{results:erasures}]=await Promise.all([
  db.prepare('SELECT id,version,data FROM pm_guests ORDER BY id').all<StoredGuest>(),
  db.prepare('SELECT identity_hash FROM pm_erased WHERE identity_hash IN (SELECT value FROM json_each(?))').bind(JSON.stringify([...new Set(allHashes)])).all<{identity_hash:string}>(),
 ])
 const erased=new Set(erasures.map(row=>row.identity_hash))
 const existingById=new Map<string,{guest:Guest;prior:StoredGuest}>(),existingByContact=new Map<string,Set<string>>()
 const existingReservations=new Map<string,{guestId:string;details:SevenRoomsReservationDetails;placement:'booking'|'history';id:string;assignment?:ReservationAssignment}>()
 const reservationKey=(details:SevenRoomsReservationDetails)=>JSON.stringify([details.scope,details.sourceId])
 for(const prior of saved){
  const guest=JSON.parse(prior.data) as Guest
  existingById.set(prior.id,{guest,prior})
  for(const key of contacts(guest)){
   const matches=existingByContact.get(key)??new Set()
   matches.add(guest.id);existingByContact.set(key,matches)
  }
  for(const entry of guest.history??[])if(entry.sevenRooms)existingReservations.set(reservationKey(entry.sevenRooms),{guestId:guest.id,details:entry.sevenRooms,placement:'history',id:guest.id})
 }
 const bookingIds=new Set(state.bookings.map(booking=>booking.id))
 for(const booking of state.bookings)if(booking.sevenRooms)existingReservations.set(reservationKey(booking.sevenRooms),{guestId:booking.guestId,details:booking.sevenRooms,placement:'booking',id:booking.id,assignment:assignmentOf(booking)})
 const emailCounts=new Map<string,number>()
 for(const {email} of clients)if(email){
  const key=sourceContact(email)
  emailCounts.set(key,(emailCounts.get(key)??0)+1)
 }
 const byContact=new Map<string,Set<ClientIdentity>>()
 for(const source of sourceClients.identities){
  for(const key of guestIdentityHashes(source)){
   const matches=byContact.get(key)??new Set<ClientIdentity>()
   matches.add(source);byContact.set(key,matches)
  }
 }
 const bySource=new Map<string,Client>(),clientRows:ReceiptRow[]=[]
 for(const row of clients){
  const sourceId=clientIdentity(row),key=sevenRoomsClientKey(scope,sourceId),id='sevenrooms_'+key.slice(0,32)
  const identity=guestIdentityHashes(row),hashes=[...identity,key],existing=existingById.get(id)
  try{
   if(hashes.some(key=>erased.has(key))||existing?.guest.erased)skip('ERASED_IDENTITY','A Placemat erasure covers this source client.')
   if(existing&&(existing.guest.mergedInto||existing.guest.sevenRooms?.sourceHash!==rowHash(row)))skip('CLIENT_CHANGED','This source identity has changed or was merged since import. Its existing profile was kept.')
   if(!existing){
    if((emailCounts.get(sourceContact(row.email))??0)>1)skip('SHARED_EMAIL','Distinct source clients share an email. Reconcile them before importing so customers can still book with that address.')
    if(identity.some(key=>existingByContact.has(key)))skip('EXISTING_CONTACT','A contact belongs to an existing Placemat profile. Review that identity before bringing in this row.')
   }
   const entry={source:row,guest:existing?structuredClone(existing.guest):newGuest(row,scope,sourceId,id),prior:existing?.prior,hashes}
   bySource.set(sourceId,entry)
   clientRows.push({row:row.row,id:sourceId,destinationId:id,placement:'guest',existing:!!existing})
  }catch(error){
   if(!(error instanceof UncarriedRow))throw error
   sourceClients.rejected.push(rowIssue(row,error))
  }
 }

 const ledger={...state,bookings:[...state.bookings]},reservationRows:ReceiptRow[]=[]
 for(const row of reservations){
  try{
   if(erased.has(sevenRoomsReservationKey(scope,row.id)))skip('ERASED_RESERVATION','A Placemat erasure covers this source reservation.')
   const {guest}=matchedClient(row,bySource,byContact)
   if((row.name&&sourceName(row.name)!==sourceName(guest.name))||(row.email&&sourceContact(row.email)!==sourceContact(guest.email))||
      (row.phone&&!guestIdentityHashes({phone:row.phone}).some(key=>contacts(guest).includes(key)))){
    report({entity:row.entity,row:row.row,id:row.id,code:'RESERVATION_CONTACT_DIFFERS',reason:'The booking uses the linked client profile. Different reservation-only contact details were omitted.'})
   }
   const details:SevenRoomsReservationDetails={scope,sourceId:row.id,sourceHash:rowHash(row),sourceStatus:row.sourceStatus,
    localDate:row.date,...row.offset&&{offset:row.offset},timezone,sourceService:row.service,sourceTables:row.tables,notes:row.notes,tags:row.tags,...row.bookedBy&&{bookedBy:row.bookedBy}}
   const previous=existingReservations.get(reservationKey(details)),bookingId='sevenrooms_'+hash([scope,row.id]).slice(0,32)
   let destinationId=bookingId,placement:ReceiptRow['placement']='booking'
   let assignment:ReservationAssignment|undefined
   if(previous){
    if(previous.details.sourceHash!==details.sourceHash||previous.guestId!==guest.id)skip('RESERVATION_CHANGED','This source reservation is already present with different details or a different guest. The existing record was kept.')
    destinationId=previous.id;placement=previous.placement;assignment=previous.assignment
    if(assignment&&!matchesAssignment(row,assignment,state,services,tables)){
     report({entity:row.entity,row:row.row,id:row.id,code:'NATIVE_BOOKING_CHANGED',reason:'The current booking differs from the source arrival, status, covers or floor mapping. Its Placemat assignment was kept.'})
    }
   }else if(bookingIds.has(bookingId))skip('EXISTING_RESERVATION','A booking already uses this identity with unavailable source details. It was not recreated.')
   else if(terminal.has(row.status)){
    destinationId=guest.id;placement='history'
    guest.history??=[]
    guest.history.push({date:row.at??row.date,partySize:row.covers,status:row.status,sevenRooms:details})
   }else{
    const booking=liveReservation(row,details,ledger,guest.id,bookingId,services,tables,actor,now)
    ledger.bookings.push(booking);assignment=assignmentOf(booking)
   }
   reservationRows.push({row:row.row,id:row.id,destinationId,placement,existing:!!previous,...assignment&&{assignment}})
  }catch(error){
   if(!(error instanceof UncarriedRow))throw error
   sourceReservations.rejected.push(rowIssue(row,error))
  }
 }
 const rows={clients:clientRows,reservations:reservationRows}
 const counts={clients:statusCount(sourceClients.exported,clientRows.length),reservations:statusCount(sourceReservations.exported,reservationRows.length)}
 const uncarried=[...sourceClients.rejected,...sourceReservations.rejected].sort((a,b)=>a.entity.localeCompare(b.entity)||a.row-b.row)
 const receipt={sourceVenue,timezone,counts,rows,uncarried,fieldIssues,sourceAbsent:['standalone tables and floor plans','waitlist entries','staff accounts and roles'],
  customerAccess:'SevenRooms confirmation links and login credentials do not transfer. No messages are sent and no email permissions are activated.'}
 const versions=saved.map(({id,version})=>({id,version}))
 const fingerprint=hash({protocol:1,principal:actor.id,inputHash,version,versions,receipt})
 if(!apply)return {...receipt,fingerprint}
 // An old confirmation can acknowledge the same outcome after commit. Erasure,
 // reassignment or a changed exclusion needs a new review, even without any writes.
 const outcomes=(rows:ReceiptRow[])=>rows.map(({existing,...outcome})=>outcome)
 const receiptHash=hash({inputHash,clients:outcomes(clientRows),reservations:outcomes(reservationRows),uncarried,fieldIssues})
 const replayed=(snapshot:State)=>typeof confirm==='string'&&snapshot.audit.some(entry=>entry.action===action&&entry.id==='sevenrooms-'+confirm&&entry.actor===actor.id&&entry.subject===receiptHash)
 const changes=[...bySource.values()].map(entry=>({...entry,changed:!entry.prior||canonicalJson(entry.guest)!==canonicalJson(JSON.parse(entry.prior.data))}))
 const pending=changes.some(change=>change.changed)||ledger.bookings.length!==state.bookings.length
 if(!pending&&replayed(state))return {...receipt,replayed:true}
 if(confirm!==fingerprint)throw new Problem(409,'The SevenRooms preview changed. Review the latest preview and confirm its exact fingerprint.')
 if(!pending)return {...receipt,replayed:true}
 const auth=context.authorization.predicate('apply',context.destination)
 const authority=db.prepare(`INSERT INTO pm_assertions(ok) SELECT CASE WHEN (${auth.sql}) THEN 1 ELSE 0 END`).bind(...auth.params??[])
 ledger.audit=[...state.audit,{id:'sevenrooms-'+fingerprint,subject:receiptHash,action,actor:actor.id,at:now,
  changes:changes.filter(change=>change.changed).map(({guest})=>({kind:'guests',id:guest.id,before:null,after:{imported:true}}))}]
 try{await save(db,ledger,version,[authority,...guestChanges(db,changes,versions)])}
 catch(error){if(error instanceof Problem&&error.status===409&&replayed((await readFloor(db)).state))return {...receipt,replayed:true};throw error}
 return {...receipt,replayed:false}
}
