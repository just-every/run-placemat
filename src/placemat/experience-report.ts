import {serviceBy} from './availability'
import {activeHoldAllocation,activeHoldRows,type HoldAllocation} from './booking-holds'
import {occupiesExperienceTickets,type Experience} from './experiences'
import {emptyState,type Booking,type State} from './model'
import {recordedMoneyRows,type RecordedMoneyItem} from './money-ledger'
import {csvCell} from './reports'
import type {ServiceEvent} from './service-status'

type ExperienceBooking=Booking&{experience:NonNullable<Booking['experience']>}
type ExperienceHold=HoldAllocation&{experience:NonNullable<HoldAllocation['experience']>}
type Transaction={
 id:string;chargeId:string;bookingId:string;kind:RecordedMoneyItem['kind'];amountCents:number;recordedAt:string
}

function ticketCounts(bookings:ExperienceBooking[],holds:ExperienceHold[]){
 return {
  bookedTickets:bookings.filter(b=>occupiesExperienceTickets(b.status)).reduce((n,b)=>n+b.partySize,0),
  heldTickets:holds.reduce((n,h)=>n+h.partySize,0),
 }
}

function seatingTotals(bookings:ExperienceBooking[],holds:ExperienceHold[],transactions:Transaction[]){
 const covers=(...statuses:Booking['status'][])=>bookings.reduce((n,b)=>n+(statuses.includes(b.status)?b.partySize:0),0)
 const addOns=new Map<string,{id:string;name:string;bookedQuantity:number;heldQuantity:number}>()
 for(const allocation of [...bookings.filter(b=>occupiesExperienceTickets(b.status)),...holds]){
  for(const item of allocation.experienceCart?.items??[]){
   const total=addOns.get(item.id)??{id:item.id,name:item.name,bookedQuantity:0,heldQuantity:0}
   if('kind' in allocation)total.heldQuantity+=item.quantity
   else total.bookedQuantity+=item.quantity
   addOns.set(item.id,total)
  }
 }
 const chargeCents=transactions.reduce((n,t)=>n+(t.kind==='charge'?t.amountCents:0),0)
 const refundCents=transactions.reduce((n,t)=>n+(t.kind==='refund'?-t.amountCents:0),0)
 return {
  ...ticketCounts(bookings,holds),attendedTickets:covers('seated','completed'),
  cancelledTickets:covers('cancelled'),noShowTickets:covers('no-show'),
  addOns:[...addOns.values()].sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id)),
  chargeCents,refundCents,netReceiptCents:chargeCents-refundCents
 }
}

function ticketInventory(entry:Experience|undefined,bookings:ExperienceBooking[],holds:ExperienceHold[]){
 const classes=new Map<string,{id:string;name:string;limit:number|null}>()
 for(const {id,name,quantityLimit} of entry?.ticketClasses??[])classes.set(id,{id,name,limit:quantityLimit})
 for(const {experience:{classId,className}} of [...bookings,...holds]){
  if(!classes.has(classId))classes.set(classId,{id:classId,name:className,limit:null})
 }
 return [...classes.values()].map(ticket=>{
  const counts=ticketCounts(bookings.filter(b=>b.experience.classId===ticket.id),holds.filter(h=>h.experience.classId===ticket.id))
  return {...ticket,...counts,unusedTickets:ticket.limit===null?null:ticket.limit-counts.bookedTickets-counts.heldTickets}
 })
}

const arrivalStages=new Set(['arrived','partially-arrived','seated'])
function checkIns(events:ServiceEvent[]){
 return events.filter(e=>e.before.status!==e.after.status&&(arrivalStages.has(e.after.status)||e.correctsEventId&&arrivalStages.has(e.before.status)))
  .map(e=>({id:e.id,at:e.at,stage:e.after.status,source:e.source,correctsEventId:e.correctsEventId??null}))
}

export async function readExperienceReport(db:D1Database,serviceId:string){
 const generatedAt=new Date().toISOString()
 // Hold completion moves inventory into a booking. Read both and the ledger in one D1 snapshot.
 const [floor,held,money]=await db.batch([
  db.prepare('SELECT data FROM pm_state WHERE id=1'),activeHoldRows(db,generatedAt),recordedMoneyRows(db,serviceId)
 ])
 const row=floor.results[0] as {data:string}|undefined
 const state:State=row?JSON.parse(row.data):emptyState()
 const service=serviceBy(state,serviceId)
 const bookings=state.bookings.filter((b):b is ExperienceBooking=>b.serviceId===serviceId&&!!b.experience)
 const holds=(held.results as {allocation:string}[]).map(activeHoldAllocation)
  .filter((h):h is ExperienceHold=>h.serviceId===serviceId&&!!h.experience)
 const entries=new Map((state.experiences??[]).filter(e=>e.status==='published'&&e.serviceIds.includes(serviceId)).map(e=>[e.id,e]))
 const names=new Map([...entries.values()].map(e=>[e.id,e.name]))
 for(const {experience} of [...bookings,...holds])if(!names.has(experience.id))names.set(experience.id,experience.name)

 const byBooking=new Map<string,Transaction[]>(),eventsByBooking=new Map<string,ServiceEvent[]>()
 for(const fact of money.results as RecordedMoneyItem[]){
  const bookingId=fact.resolvedBookingId!
  const transactions=byBooking.get(bookingId)??[]
  transactions.push({id:fact.source_id,chargeId:fact.charge_id,bookingId,kind:fact.kind,
   amountCents:fact.kind==='refund'?-fact.amount_cents:fact.amount_cents,recordedAt:fact.recorded_at})
  byBooking.set(bookingId,transactions)
 }
 const bookingIds=new Set(bookings.map(b=>b.id))
 for(const event of state.serviceEvents??[]){
  if(!bookingIds.has(event.bookingId))continue
  const events=eventsByBooking.get(event.bookingId)??[]
  events.push(event)
  eventsByBooking.set(event.bookingId,events)
 }
 const transactionsFor=(rows:ExperienceBooking[])=>rows.flatMap(b=>byBooking.get(b.id)??[])
 const experiences=[...names].sort((a,b)=>a[1].localeCompare(b[1])||a[0].localeCompare(b[0])).map(([id,name])=>{
  const reservations=bookings.filter(b=>b.experience.id===id),checkout=holds.filter(h=>h.experience.id===id)
  const starts=[...new Set([...reservations,...checkout].map(r=>r.startAt))].sort()
  return {
   id,name,...seatingTotals(reservations,checkout,transactionsFor(reservations)),
   ticketInventory:ticketInventory(entries.get(id),reservations,checkout),
   seatings:starts.map(startAt=>{
    const parties=reservations.filter(b=>b.startAt===startAt),liveHolds=checkout.filter(h=>h.startAt===startAt)
    const transactions=transactionsFor(parties)
    return {
     startAt,...seatingTotals(parties,liveHolds,transactions),transactions,
     bookings:parties.map(b=>({id:b.id,status:b.status,tickets:b.partySize,ticketClass:b.experience.className,
      checkIns:checkIns(eventsByBooking.get(b.id)??[])}))
    }
   })
  }
 })
 return {
  venue:state.venue.name,timezone:state.venue.timezone,generatedAt,currency:'USD' as const,
  service:{id:service.id,name:service.name,startAt:service.startAt,closedAt:service.closedAt??null},experiences
 }
}

type ExperienceReport=Awaited<ReturnType<typeof readExperienceReport>>
export function experienceReportCsv(report:ExperienceReport):string{
 const rows:unknown[][]=[['rowType','generatedAt','venue','timezone','serviceId','service','serviceStartAt','serviceClosedAt',
  'experienceId','experience','seatingStartAt','bookedTickets','heldTickets','attendedTickets','cancelledTickets','noShowTickets',
  'addOnsJson','currency','chargeCents','refundCents','netReceiptCents','ticketInventoryJson','bookingsJson','transactionsJson']]
 const {generatedAt,venue,timezone,service,currency}=report
 for(const experience of report.experiences){
  const context=[generatedAt,venue,timezone,service.id,service.name,service.startAt,service.closedAt,experience.id,experience.name]
  const values=(r:ReturnType<typeof seatingTotals>)=>[r.bookedTickets,r.heldTickets,r.attendedTickets,r.cancelledTickets,r.noShowTickets,
   JSON.stringify(r.addOns),currency,r.chargeCents,r.refundCents,r.netReceiptCents]
  rows.push(['experience',...context,'',...values(experience),JSON.stringify(experience.ticketInventory),'',''])
  for(const seating of experience.seatings){
   rows.push(['seating',...context,seating.startAt,...values(seating),'',JSON.stringify(seating.bookings),JSON.stringify(seating.transactions)])
  }
 }
 return rows.map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n'
}
