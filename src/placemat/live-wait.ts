import {demandRows,queuePlacements,serviceFor} from './allocation-advisor'
import {ruleFor} from './booking-rules'
import {fail,type Actor,type Booking,type State} from './model'
import {recordedCourse} from './service-status'
import {observedTimes} from './timeline'

const minute=60000
const iso=(ms:number)=>new Date(ms).toISOString()
export const canReviewLiveWait=(actor:Actor,s:State)=>!actor.agent&&!actor.deviceId&&(['owner','admin'].includes(actor.role)||actor.role==='host'&&s.hostIds?.includes(actor.id))
const labels=(s:State,b:Booking)=>b.tableIds.map(id=>s.tables.find(t=>t.id===id)?.label??id)
const quoteBasis='Staff-recorded service pace, fitting tables, queue order, staffing and kitchen limits.'

export function liveWait(s:State,waitlistId:string,now:string){
 const row=s.waitlist.find(w=>w.id===waitlistId)??fail(404,'Waitlist entry not found.')
 const service=serviceFor(s,row.serviceId,now),rows=demandRows(s,service.id)
 const index=rows.findIndex(w=>w.id===row.id)
 if(index<0)fail(409,'This party is no longer waiting to be seated.')
 const ahead=rows.slice(0,index),slotMinutes=ruleFor(service,'waitlist').slotMinutes
 const clock=Date.parse(now)
 const forecasts=new Map(s.bookings.filter(b=>b.status==='seated').map(b=>{
  const events=(s.serviceEvents??[]).filter(e=>e.bookingId===b.id&&e.at<=now)
  const {actualSeatAt}=observedTimes(b,events)
  const assumedEnd=Date.parse(b.endAt)+Math.max(0,actualSeatAt?Date.parse(actualSeatAt)-Date.parse(b.startAt):0)
  const course=recordedCourse(b,events)
  const extension=s.audit.findLast(e=>e.action==='booking.extend'&&e.subject===b.id&&e.at<=now)
  const departure=Math.max(assumedEnd,Date.parse(b.expectedEndAt??b.endAt),course?.departure??0)
  return [b.id,{departure:departure>clock?departure:null,course,extension,actualSeatAt}]
 }))
 const ledger=(extraMinutes:number):State=>({...s,bookings:s.bookings.map(b=>{
  const forecast=forecasts.get(b.id)
  if(!forecast)return b
  // Future fit can assume reset after a forecast. Real seating still requires a ready table.
  const plannedSetup=b.setupStartAt??b.startAt
  const expectedEndAt=forecast.departure===null?service.endAt:iso(forecast.departure+extraMinutes*minute)
  return {...b,setupStartAt:plannedSetup>now?now:plannedSetup,needsBussing:forecast.departure===null,expectedEndAt}
 })})
 const find=(state:State,target:typeof row)=>{
  for(const placement of queuePlacements(state,service,[...ahead,target],now,true)){
   if(placement.row.id===row.id)return placement.booking
  }
  return null
 }
 const first=find(ledger(0),row)
 const later=first?find(ledger(slotMinutes),{...row,preferredAt:first.startAt}):null
 const waitMinutes=(b:Booking)=>Math.ceil((Date.parse(b.startAt)-clock)/minute)
 const range=first?{minMinutes:waitMinutes(first),maxMinutes:later?waitMinutes(later):null}:null
 const sources=s.bookings.flatMap(b=>{
  const forecast=forecasts.get(b.id)
  if(!forecast||b.serviceId!==service.id&&![first,later].some(slot=>slot?.tableIds.some(id=>b.tableIds.includes(id))))return []
  const common={tables:labels(s,b),departureAt:forecast.departure===null?null:iso(forecast.departure)}
  const {course,extension,actualSeatAt}=forecast
  return [{...common,course:course?{stage:course.stage,at:course.at}:null,extendedAt:extension?.at??null,actualSeatAt}]
 })
 return {waitlistId:row.id,generatedAt:now,slotMinutes,range,sources,
  suggestion:later?{at:later.startAt,tables:labels(s,later),tableIds:later.tableIds}:null,
  suggestionRef:later?JSON.stringify([row.id,later.startAt,later.tableIds]):null,
  quoteKey:range?.maxMinutes!=null&&range.maxMinutes<=720&&first&&later?JSON.stringify([row.id,range,first.startAt,later.startAt,later.tableIds]):null}
}

export function reviewedWaitQuote(s:State,waitlistId:string,now:string,key:unknown){
 const review=liveWait(s,waitlistId,now)
 if(!review.quoteKey||review.quoteKey!==key||review.range?.maxMinutes==null)fail(409,'The wait estimate changed. Review the current suggestion before recording a quote.')
 return {waitlistId,quoteMin:review.range!.minMinutes,quoteMax:review.range!.maxMinutes,basis:quoteBasis}
}
