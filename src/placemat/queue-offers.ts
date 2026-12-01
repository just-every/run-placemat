import {bookingFit,serviceBy} from './availability'
import type {HoldAllocation} from './booking-holds'
import {checkBookingRules} from './booking-rules'
import {fail,id,Problem,type Actor,type Service,type State} from './model'
import {expireQueueOffer,recordQueueOffer,type QueueEntry} from './queue'
import {byQueuePriority,queueSlot} from './queue-order'
import {searchTables} from './reservation-search'
import {servingFor} from './staffing-capacity'

const offerWindow=10*60_000
const expiryActor:Actor={id:'queue-clock',name:'Queue expiry',role:'system'}
const hasOffer=(row:QueueEntry):row is QueueEntry & {offer:HoldAllocation} =>
 !!row.offer&&['offered','accepted'].includes(row.status)

export function queueOfferHolds(state:State,now:string){
 return state.waitlist.filter(hasOffer).map(row=>row.offer).filter(hold=>hold.expiresAt>now)
}

function offerNext(state:State,service:Service,tableIds:string[],now:string,actor:Actor){
 if(service.status!=='published'||service.closedAt||now<service.startAt||now>=service.endAt)return
 const startAt=queueSlot(service,now,Math.floor)
 const entries=byQueuePriority(state.waitlist.filter(row=>row.serviceId===service.id&&
  ['queued','waiting'].includes(row.status)&&row.managementTokenHash&&(!row.preferredAt||row.preferredAt<=now)))
 for(const row of entries){
  let hold:HoldAllocation
  try{
   checkBookingRules(state,service,row.partySize,startAt,'waitlist')
   const filtered=searchTables(state,row.preferredArea,row.requiredAccessTags)
   const {tables,...slot}=bookingFit(filtered.state,service,row.partySize,startAt,'waitlist',tableIds)
   if(slot.endAt<=now)continue
   hold={...slot,id:id(),kind:'hold',channel:'waitlist',serviceId:service.id,partySize:row.partySize,tableIds:tables.map(table=>table.id),
    requiredArea:filtered.requiredArea,requiredAccessTags:filtered.requiredAccessTags,
    ...servingFor(state,service.id,tableIds),expiresAt:new Date(Math.min(Date.parse(now)+offerWindow,Date.parse(slot.endAt))).toISOString()}
  }catch(error){
   if(error instanceof Problem&&[400,404,409].includes(error.status))continue
   throw error
  }
  recordQueueOffer(row,actor,now,hold)
  ;(state.holds??=[]).push(hold)
  return row
 }
}

export function postQueueOffer(state:State,actor:Actor,p:{serviceId?:unknown;tableIds?:unknown},now:string){
 const service=serviceBy(state,p.serviceId)
 if(service.status!=='published'||service.closedAt||now<service.startAt||now>=service.endAt)fail(409,'Choose a service that is currently open.')
 const tableIds=p.tableIds
 if(!Array.isArray(tableIds)||!tableIds.length||tableIds.some(id=>typeof id!=='string')||new Set(tableIds).size!==tableIds.length)fail(400,'Choose the freed table or exact approved table combination.')
 return offerNext(state,service,tableIds as string[],now,actor)??fail(409,'No waiting party with a private queue link fits those tables at the current seating time.')
}

/** Reconcile inside the floor version fence before allocating or returning queue status. */
export function advanceQueueOffers(state:State,now:string){
 const expired=state.waitlist.filter(hasOffer).filter(row=>row.offer.expiresAt<=now)
  .sort((a,b)=>a.offer.expiresAt.localeCompare(b.offer.expiresAt)||a.id.localeCompare(b.id))
 for(const row of expired){
  expireQueueOffer(row,expiryActor,row.offer.expiresAt)
  const service=state.services.find(service=>service.id===row.serviceId)
  const next=service&&offerNext(state,service,row.offer.tableIds,now,expiryActor)
  state.audit.push({id:id(),at:now,actor:expiryActor.id,source:'system',action:'waitlist.offer-expired',subject:row.id})
  if(next)state.audit.push({id:id(),at:now,actor:expiryActor.id,source:'system',action:'waitlist.offer',subject:next.id})
 }
 return expired.length>0
}

export function queueOfferForSeating(row:QueueEntry,now:string){
 if(row.offer&&(row.status==='expired'||row.offer.expiresAt<=now))fail(409,'This table offer expired. It can no longer be seated.')
 if(!row.offer)return
 if(row.status!=='accepted')fail(409,'The guest must accept this table offer before seating.')
 return row.offer
}
