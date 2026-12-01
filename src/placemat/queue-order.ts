import {bookingFit} from './availability'
import {searchTables} from './reservation-search'
import {ruleFor} from './booking-rules'
import type {Service,State} from './model'
import type {QueueEntry} from './queue'

export function byQueuePriority(rows:QueueEntry[]){
 const promise=(w:QueueEntry)=>w.quote?Date.parse(w.quote.at)+w.quote.maxMinutes*60000:Infinity
 return [...rows].sort((a,b)=>(b.priority??0)-(a.priority??0)||promise(a)-promise(b)||String(a.createdAt??'').localeCompare(String(b.createdAt??''))||a.id.localeCompare(b.id))
}
export function queueSlot(service:Service,now:string,round:(slots:number)=>number){
 const step=ruleFor(service,'waitlist').slotMinutes*60000,start=Date.parse(service.startAt)
 return new Date(start+round((Math.max(Date.parse(now),start)-start)/step)*step).toISOString()
}
export function queueOrder(s:State,now=new Date().toISOString()){
 const active=s.waitlist.filter(w=>['queued','waiting','offered','accepted','arrived'].includes(w.status))
 const first=byQueuePriority(active)
 const forecast=first.map((w,index)=>{
  if(w.offer&&w.offer.expiresAt>now)return {id:w.id,serviceId:w.serviceId,fits:true,at:w.offer.startAt,retainedOrder:index+1,reason:'Capacity is held by this table-ready offer.'}
  const service=s.services.find(v=>v.id===w.serviceId)!,at=queueSlot(service,now,Math.ceil)
  let fits=false
  if(!w.preferredAt||w.preferredAt<=at)try{const {state}=searchTables(s,w.preferredArea,w.requiredAccessTags);bookingFit(state,service,w.partySize,at,'waitlist');fits=true}catch(error){if(!(error instanceof Error)||!('status' in error)||![400,409].includes(Number(error.status)))throw error}
  return {id:w.id,serviceId:w.serviceId,fits,at,retainedOrder:index+1,reason:fits?'Fits current capacity; priority, then quoted deadline, then joining time determine order.':'No current fit at the next seating time; priority and quoted deadline retained. Check party size, area, access needs and preferred time.'}
 })
 return forecast.sort((a,b)=>Number(b.fits)-Number(a.fits)||a.retainedOrder-b.retainedOrder).map((f,index)=>({...f,rank:index+1,reason:f.reason+(f.fits&&forecast.some(o=>!o.fits&&o.serviceId===f.serviceId&&o.retainedOrder<f.retainedOrder)?' An earlier party retains priority for its next fitting table.':'')}))
}
