import {person} from './access'
import type {AuditChange} from './audit'
import {fail,id,text,type Actor,type Booking,type State} from './model'
import {localServiceDate} from './service-notes'
import type {ServiceEvent} from './service-status'
import {load} from './store'
import {observedTimes} from './timeline'

type Offer = {
 id:string; guest_id:string; perk:string; expires_on:string; timezone:string; recovery_id:string|null
 issued_at:string; issued_by:string; booking_id:string|null; visit_at:string|null; redeemed_at:string|null; redeemed_by:string|null
}
type Recovery = {id:string; guest_id:string; booking_id:string; visit_date:string; case_state:'open'|'closed'}
type OfferPayload = Partial<Record<'guestId'|'perk'|'expiresOn'|'recoveryId'|'offerId'|'bookingId',unknown>>

function manager(actor:Actor){
 person(actor)
 if(actor.deviceId)fail(403,'Use your personal manager session.')
}

function guestFence(db:D1Database,guestId:string){
 return db.prepare(`INSERT INTO pm_assertions(ok) SELECT EXISTS(
  SELECT 1 FROM pm_guests WHERE id=? AND COALESCE(json_extract(data,'$.erased'),0)=0
  AND json_extract(data,'$.mergedInto') IS NULL)`).bind(guestId)
}

function status(offer:Offer,now:string){
 if(offer.redeemed_at)return 'redeemed'
 return localServiceDate(now,offer.timezone)>offer.expires_on?'expired':'available'
}

const attended=(status:Booking['status'])=>status==='seated'||status==='completed'

/** Use the same corrected seating observations that the floor timeline shows. */
function attendanceByBooking(state:State){
 const history=new Map<string,ServiceEvent[]>()
 for(const event of state.serviceEvents??[]){
  const observations=history.get(event.bookingId)
  if(observations)observations.push(event)
  else history.set(event.bookingId,[event])
 }
 return new Map(state.bookings.filter(b=>attended(b.status)).map(b=>[b.id,observedTimes(b,history.get(b.id)??[]).actualSeatAt]))
}

function eligible(offer:Offer,booking:Booking,attendance:Map<string,string|null>,recoveryBooking?:Booking){
 const arrivedAt=attendance.get(booking.id)
 return booking.guestId===offer.guest_id&&attended(booking.status)
  &&Boolean(arrivedAt&&arrivedAt>offer.issued_at)
  &&booking.startAt>offer.issued_at&&(!recoveryBooking||booking.startAt>recoveryBooking.startAt)
  &&localServiceDate(booking.startAt,offer.timezone)<=offer.expires_on
}

function view(offer:Offer,now:string){
 return {id:offer.id,guestId:offer.guest_id,perk:offer.perk,expiresOn:offer.expires_on,timezone:offer.timezone,
  recoveryId:offer.recovery_id,issuedAt:offer.issued_at,issuedBy:offer.issued_by,status:status(offer,now),
  redemption:offer.booking_id?{bookingId:offer.booking_id,visitAt:offer.visit_at,at:offer.redeemed_at,by:offer.redeemed_by}:null}
}

export function filterReturnOfferAudit(state:State,actor:Actor){
 if(actor.agent||actor.deviceId||!['owner','admin'].includes(actor.role))
  state.audit=state.audit.filter(event=>event.action!=='return-offer.issue'&&event.action!=='return-offer.redeem')
 return state
}

export async function returnOfferHistory(db:D1Database,actor:Actor,guestIds:string[]){
 manager(actor)
 if(!guestIds.length)return {}
 const ids=JSON.stringify(guestIds)
 const [offers,cases,{state}]=await Promise.all([
  db.prepare('SELECT * FROM pm_return_offers WHERE guest_id IN (SELECT value FROM json_each(?)) ORDER BY issued_at DESC,id').bind(ids).all<Offer>(),
  db.prepare('SELECT id,guest_id,booking_id,visit_date,case_state FROM pm_feedback_visits WHERE case_state IS NOT NULL AND guest_id IN (SELECT value FROM json_each(?)) ORDER BY visit_date DESC,id').bind(ids).all<Recovery>(),
  load(db),
 ])
 const now=new Date().toISOString(),history=new Map(guestIds.map(guestId=>[guestId,{
  offers:[] as Offer[],cases:[] as Recovery[],bookings:[] as Booking[],
 }]))
 const attendance=attendanceByBooking(state)
 for(const offer of offers.results)history.get(offer.guest_id)?.offers.push(offer)
 for(const recovery of cases.results)history.get(recovery.guest_id)?.cases.push(recovery)
 for(const booking of state.bookings)history.get(booking.guestId)?.bookings.push(booking)
 return Object.fromEntries([...history].map(([guestId,{offers,cases:recoveryCases,bookings}])=>{
  return [guestId,{
   recoveryCases:recoveryCases.map(c=>({id:c.id,visitDate:c.visit_date,status:c.case_state})),
   offers:offers.map(o=>{
    const entry=view(o,now),recovery=recoveryCases.find(c=>c.id===o.recovery_id)
    const recoveryBooking=bookings.find(b=>b.id===recovery?.booking_id)
    const bookingsForOffer=entry.status==='available'&&(!o.recovery_id||recoveryBooking)
     ?bookings.filter(b=>eligible(o,b,attendance,recoveryBooking)).map(b=>({id:b.id,startAt:b.startAt,partySize:b.partySize})): []
    return {...entry,bookings:bookingsForOffer}
   }),
  }]
 }))
}

export async function prepareReturnOffer(db:D1Database,state:State,actor:Actor,command:string,p:OfferPayload,now:string){
 manager(actor)
 const guestId=text(p.guestId,'Guest',100)
 const guest=await db.prepare(`SELECT id FROM pm_guests WHERE id=? AND COALESCE(json_extract(data,'$.erased'),0)=0
  AND json_extract(data,'$.mergedInto') IS NULL`).bind(guestId).first()
 if(!guest)fail(404,'Guest not found.')
 const statements=[
  guestFence(db,guestId),
  db.prepare("INSERT INTO pm_assertions(ok) SELECT EXISTS(SELECT 1 FROM oa_operators WHERE id=? AND status='active' AND role IN ('owner','admin'))").bind(actor.id),
 ]
 if(command==='return-offer.issue'){
  const perk=text(p.perk,'Complimentary perk',500),expiresOn=text(p.expiresOn,'Expiry date',10),timezone=state.venue.timezone
  const expiry=Date.parse(expiresOn+'T00:00:00Z')
  if(!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)||!Number.isFinite(expiry)||new Date(expiry).toISOString().slice(0,10)!==expiresOn)fail(400,'Enter a valid expiry date.')
  if(expiresOn<localServiceDate(now,timezone))fail(400,'Expiry date must be today or later in the venue’s timezone.')
  const recoveryId=p.recoveryId==null||p.recoveryId===''?null:text(p.recoveryId,'Recovery case',100)
  if(recoveryId){
   const recovery=await db.prepare('SELECT id FROM pm_feedback_visits WHERE id=? AND guest_id=? AND case_state IS NOT NULL').bind(recoveryId,guestId).first()
   if(!recovery)fail(404,'Recovery case not found for this guest.')
   statements.push(db.prepare('INSERT INTO pm_assertions(ok) SELECT EXISTS(SELECT 1 FROM pm_feedback_visits WHERE id=? AND guest_id=? AND case_state IS NOT NULL)').bind(recoveryId,guestId))
  }
  const offer:Offer={id:id(),guest_id:guestId,perk,expires_on:expiresOn,timezone,recovery_id:recoveryId,
   issued_at:now,issued_by:actor.id,booking_id:null,visit_at:null,redeemed_at:null,redeemed_by:null}
  statements.push(
   // A new native offer makes undoing the guest's source import unsafe.
   db.prepare('UPDATE pm_guests SET version=version+1 WHERE id=?').bind(guestId),
   db.prepare('INSERT INTO pm_return_offers(id,guest_id,perk,expires_on,timezone,recovery_id,issued_at,issued_by) VALUES(?,?,?,?,?,?,?,?)')
    .bind(offer.id,guestId,perk,expiresOn,timezone,recoveryId,now,actor.id),
  )
  const result=view(offer,now)
  const change:AuditChange={kind:'returnOffers',id:offer.id,before:null,after:result}
  return {result,statements,change}
 }
 const offer=await db.prepare('SELECT * FROM pm_return_offers WHERE id=? AND guest_id=?').bind(text(p.offerId,'Return offer',100),guestId).first<Offer>()
  ??fail(404,'Return offer not found for this guest.')
 if(offer.redeemed_at)fail(409,'This return offer has already been redeemed.')
 if(status(offer,now)==='expired')fail(409,'This return offer has expired.')
 const bookingId=text(p.bookingId,'Reservation',100)
 const booking=state.bookings.find(b=>b.id===bookingId&&b.guestId===guestId)??fail(404,'Reservation not found for this guest.')
 const recovery=offer.recovery_id?await db.prepare('SELECT id,guest_id,booking_id,visit_date,case_state FROM pm_feedback_visits WHERE id=? AND guest_id=? AND case_state IS NOT NULL').bind(offer.recovery_id,guestId).first<Recovery>():null
 const recoveryBooking=recovery?state.bookings.find(b=>b.id===recovery.booking_id&&b.guestId===guestId):undefined
 if((offer.recovery_id&&!recoveryBooking)||!eligible(offer,booking,attendanceByBooking(state),recoveryBooking))fail(409,'Choose a return reservation seated after the offer was issued and within its dates.')
 // The command's floor revision fence covers the booking and its identity. The
 // offer fence also prevents a retry or concurrent request from spending it again.
 statements.push(
  db.prepare('INSERT INTO pm_assertions(ok) SELECT EXISTS(SELECT 1 FROM pm_return_offers WHERE id=? AND guest_id=? AND redeemed_at IS NULL)').bind(offer.id,guestId),
  db.prepare('UPDATE pm_return_offers SET booking_id=?,visit_at=?,redeemed_at=?,redeemed_by=? WHERE id=? AND redeemed_at IS NULL').bind(booking.id,booking.startAt,now,actor.id,offer.id),
 )
 const result=view({...offer,booking_id:booking.id,visit_at:booking.startAt,redeemed_at:now,redeemed_by:actor.id},now)
 const change:AuditChange={kind:'returnOffers',id:offer.id,before:view(offer,now),after:result}
 return {result,statements,change}
}
