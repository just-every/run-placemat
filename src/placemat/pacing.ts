import {fail,number,text,type Service,type State} from './model'
import {activeHolds,concurrentCovers,diningActive,diningInterval,type DiningParty} from './staffing-capacity'
import type {pacingTrialResults} from './performance'

export type PacingPolicy={intervalMinutes:number;arrivalCovers:number;arrivalParties:number;concurrentCovers:number;areaArrivalCaps:Record<string,number>}
type TrialService=Pick<Service,'id'|'name'|'startAt'|'endAt'> & {arrivalCovers:number|null;intervalMinutes:number}
export type PacingTrialPlan={arrivalCovers:number;services:TrialService[];controls:TrialService[]}
export type PacingTrial={id:string;plan:PacingTrialPlan;approvedAt:string;approvedBy:string;stop?:{at:string;by:string;results:ReturnType<typeof pacingTrialResults>}}
export type LimitViolation={kind:string;label:string;limit:number;current:number;projected:number;excess:number}
type Candidate=Omit<DiningParty,'serviceId'>
type AreaReport={covers:number;heldCovers:number;limit:number;full:boolean}

export function normalizePacing(value:unknown):PacingPolicy{
 if(value===undefined)return {intervalMinutes:30,arrivalCovers:500,arrivalParties:500,concurrentCovers:500,areaArrivalCaps:{}}
 if(!value||typeof value!=='object'||Array.isArray(value))fail(400,'Send a pacing policy object.')
 const policy=value as Record<string,unknown>,caps=policy.areaArrivalCaps
 if(!caps||typeof caps!=='object'||Array.isArray(caps))fail(400,'Area arrival caps must be an object keyed by dining area.')
 const entries=Object.entries(caps as Record<string,unknown>).map(([area,cap])=>[text(area,'Dining area',200),number(cap,'Area arrival covers',1,500)] as const)
 if(new Set(entries.map(([area])=>area)).size!==entries.length)fail(400,'Choose each dining area only once.')
 return {
  intervalMinutes:number(policy.intervalMinutes,'Arrival interval minutes',5,120),
  arrivalCovers:number(policy.arrivalCovers,'Arrival covers',1,500),
  arrivalParties:number(policy.arrivalParties,'Arrival parties',1,500),
  concurrentCovers:number(policy.concurrentCovers,'Concurrent dining covers',1,500),
  areaArrivalCaps:Object.fromEntries(entries),
 }
}

const counted=(b:{status?:string;kind?:'hold'})=>diningActive(b)||b.status==='completed'
const covers=(bookings:Array<{partySize:number}>)=>bookings.reduce((sum,b)=>sum+b.partySize,0)
const basePolicy=(service:Service)=>service.pacing??normalizePacing(undefined)
export const trialOpen=(service:Service|undefined,selected:TrialService,now:string)=>Boolean(service&&!service.closedAt&&service.endAt>now&&selected.endAt>now)
export function activePacingTrial(s:State,service:Service,now:string){
 return s.pacingTrials?.find(t=>!t.stop&&t.approvedAt<=now&&t.plan.services.some(v=>v.id===service.id&&trialOpen(service,v,now)))
}
function policyFor(s:State,service:Service,now:string,startAt:string){
 const trial=activePacingTrial(s,service,now)
 const selected=trial?.plan.services.find(v=>v.id===service.id)
 return trial&&selected&&startAt>=selected.startAt&&startAt<selected.endAt?{...basePolicy(service),arrivalCovers:trial.plan.arrivalCovers}:service.pacing
}
export const arrivalCoverLimit=(s:State,service:Service,now:string,startAt:string)=>policyFor(s,service,now,startAt)?.arrivalCovers??null

export function preparePacingTrial(s:State,p:Record<string,unknown>,now:string):PacingTrialPlan{
 const select=(ids:unknown,label:string)=>{
  if(!Array.isArray(ids)||!ids.length||ids.length>60||new Set(ids).size!==ids.length)fail(400,`Choose 1–60 distinct ${label} services.`)
  return (ids as unknown[]).map(id=>s.services.find(service=>service.id===id)??fail(404,'Service not found.'))
   .sort((a,b)=>a.startAt.localeCompare(b.startAt)||a.id.localeCompare(b.id))
 }
 const services=select(p.serviceIds,'trial'),controls=select(p.controlServiceIds,'control')
 const arrivalCovers=number(p.arrivalCovers,'Trial arrival covers',1,500)
 if(services.some(v=>v.status!=='published'||v.closedAt||v.startAt<=now))fail(409,'Choose upcoming open published services for the trial.')
 if(controls.some(v=>v.status!=='published'||v.endAt>now))fail(409,'Choose past published services for the control period.')
 if(services.some(v=>activePacingTrial(s,v,now)))fail(409,'A selected service already has an active pacing trial.')
 if(controls.some(v=>s.pacingTrials?.some(t=>t.plan.services.some(row=>row.id===v.id))))fail(409,'Choose control services that were never assigned to a pacing trial.')
 if(services.every(v=>v.pacing?.arrivalCovers===arrivalCovers))fail(400,'Choose a cover limit that changes the pacing of at least one trial service.')
 const describe=({id,name,startAt,endAt,pacing}:Service)=>({id,name,startAt,endAt,arrivalCovers:pacing?.arrivalCovers??null,intervalMinutes:pacing?.intervalMinutes??30})
 return {arrivalCovers,services:services.map(describe),controls:controls.map(describe)}
}
function areasFor(s:State,party:{tableIds:string[]}){
 const tables=s.allocationTables??s.tables
 return [...new Set(party.tableIds.map(id=>tables.find(t=>t.id===id)?.area??'Dining room'))]
}
function arrivalWindow(service:Service,policy:PacingPolicy,startAt:string){
 const duration=policy.intervalMinutes*60000,origin=Date.parse(service.startAt)
 const start=origin+Math.floor((Date.parse(startAt)-origin)/duration)*duration
 return {start,end:start+duration}
}
const inWindow=(b:{startAt:string},window:{start:number;end:number})=>Date.parse(b.startAt)>=window.start&&Date.parse(b.startAt)<window.end

/** Compare the proposed final booking against the ledger, excluding its previous version. */
export function pacingViolations(s:State,service:Service,candidate:Candidate,now:string,reservedArrivalCovers?:number|null):LimitViolation[]{
 const party:DiningParty={...candidate,serviceId:service.id,status:candidate.status??(candidate.kind==='hold'?undefined:'booked')}
 if(!counted(party))return []
 const bookings:DiningParty[]=[...s.bookings,...activeHolds(s,now)].filter(b=>b.serviceId===service.id&&(!candidate.id||b.id!==candidate.id)&&counted(b))
 const violations:LimitViolation[]=[]
 const check=(kind:string,label:string,limit:number,current:number,projected:number)=>{
  if(projected>limit)violations.push({kind,label,limit,current,projected,excess:projected-limit})
 }
 const total=covers(bookings)
 check('service-covers','Total service covers',service.coverLimit,total,total+party.partySize)
 for(const area of areasFor(s,party)){
  const cap=service.staffing?.kitchenAreaCaps[area]
  if(cap===undefined||!diningActive(party))continue
  const window=diningInterval(party,now),inArea=bookings.filter(b=>areasFor(s,b).includes(area)),current=concurrentCovers(inArea,now,window)
  check('area-concurrent-covers',`${area} kitchen concurrent cover cap`,cap,current,concurrentCovers([...inArea,party],now,window))
 }
 for(const inventory of s.inventories??[]){
  const units=new Set((s.allocationTables??s.tables).filter(t=>t.inventoryId===inventory.id).map(t=>t.id))
  if(!party.tableIds.some(id=>units.has(id)))continue
  const window=arrivalWindow(service,{...normalizePacing(undefined),intervalMinutes:inventory.intervalMinutes},party.startAt)
  const current=covers(bookings.filter(b=>b.tableIds.some(id=>units.has(id))&&inWindow(b,window)))
  check('inventory-arrival-covers',`${inventory.name} arrival covers`,inventory.arrivalCovers,current,current+party.partySize)
 }
 const effective=policyFor(s,service,now,party.startAt),policy=service.pacing
 if(!effective)return violations
 const window=arrivalWindow(service,effective,party.startAt),arrivals=bookings.filter(b=>inWindow(b,window)),arrivalCovers=covers(arrivals)
 if(reservedArrivalCovers!==null)check('arrival-covers','Arrival interval covers',Math.max(effective.arrivalCovers,reservedArrivalCovers??0),arrivalCovers,arrivalCovers+party.partySize)
 if(!policy)return violations
 check('arrival-parties','Arrival interval parties',policy.arrivalParties,arrivals.length,arrivals.length+1)
 if(diningActive(party)){
  const dining=diningInterval(party,now),current=concurrentCovers(bookings,now,dining)
  check('concurrent-covers','Concurrent dining covers',policy.concurrentCovers,current,concurrentCovers([...bookings,party],now,dining))
 }
 for(const area of areasFor(s,party)){
  if(!Object.hasOwn(policy.areaArrivalCaps,area))continue
  const current=covers(arrivals.filter(b=>areasFor(s,b).includes(area)))
  check('area-arrival-covers',`${area} arrival covers`,policy.areaArrivalCaps[area],current,current+party.partySize)
 }
 return violations
}

/** Arrival buckets are elapsed-time intervals anchored to the service start, including across DST. */
export function pacingReport(s:State,serviceId:string,now:string){
 const service=s.services.find(v=>v.id===serviceId)??fail(404,'Service not found.')
 const policy=policyFor(s,service,now,service.startAt)??normalizePacing(undefined)
 const serviceBookings=s.bookings.filter(b=>b.serviceId===service.id)
 const bookings=serviceBookings.filter(counted),holds=activeHolds(s,now).filter(h=>h.serviceId===service.id)
 const intervals:Array<{startAt:string;endAt:string;covers:number;parties:number;heldCovers:number;heldParties:number;limit:number;partyLimit:number;full:boolean;bookingIds:string[];areas:Record<string,AreaReport>}>=[]
 const end=Date.parse(service.endAt),duration=policy.intervalMinutes*60000
 for(let start=Date.parse(service.startAt);start<end;start+=duration){
  const window={start,end:Math.min(start+duration,end)},arrivals=bookings.filter(b=>inWindow(b,window)),held=holds.filter(h=>inWindow(h,window)),arrivalCovers=covers(arrivals),heldCovers=covers(held)
  const areas:Record<string,AreaReport>=Object.fromEntries(Object.entries(policy.areaArrivalCaps).map(([area,limit])=>{
   const areaCovers=covers(arrivals.filter(b=>areasFor(s,b).includes(area))),heldCovers=covers(held.filter(h=>areasFor(s,h).includes(area)))
   return [area,{covers:areaCovers,heldCovers,limit,full:areaCovers+heldCovers>=limit}]
  }))
  const startAt=new Date(start).toISOString(),limit=arrivalCoverLimit(s,service,now,startAt)??500
  intervals.push({startAt,endAt:new Date(window.end).toISOString(),covers:arrivalCovers,parties:arrivals.length,heldCovers,heldParties:held.length,limit,partyLimit:policy.arrivalParties,full:arrivalCovers+heldCovers>=limit||arrivals.length+held.length>=policy.arrivalParties||Object.values(areas).some(area=>area.full),bookingIds:arrivals.map(b=>b.id),areas})
 }
 const overrideBookingIds=serviceBookings.filter(b=>Boolean(b.pacingOverride)).map(b=>b.id)
 return {generatedAt:now,policy,kitchenConcurrentCaps:service.staffing?.kitchenAreaCaps??{},totalCovers:covers(bookings),heldCovers:covers(holds),full:covers(bookings)+covers(holds)>=service.coverLimit,limit:service.coverLimit,intervals,overrideCount:overrideBookingIds.length,overrideBookingIds}
}

/** An existing authorized exception may move without increasing any exceeded limit. */
export function assertPacing(s:State,service:Service,candidate:Candidate,now:string,priorState:State=s,reservedArrivalCovers?:number|null){
 const violations=pacingViolations(s,service,candidate,now,reservedArrivalCovers)
 const previous=candidate.id?priorState.bookings.find(b=>b.id===candidate.id):undefined
 const prior=previous&&['booked','seated'].includes(previous.status)?pacingViolations(priorState,service,previous,now):[]
 const excess=violations.filter(v=>!prior.some(old=>old.kind===v.kind&&old.label===v.label&&old.excess>=v.excess))
 if(excess.length)fail(409,excess.map(v=>`${v.label}: limit ${v.limit}, projected ${v.projected}, excess ${v.excess}.`).join(' '))
}
