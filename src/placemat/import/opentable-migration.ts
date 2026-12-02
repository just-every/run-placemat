import { Problem,type Actor,type Booking,type State } from '../model'
import { localResolver } from '../local-time'
import { checkBookingSlot } from '../availability'
import { sameTables } from '../combinations'
import { ruleFor } from '../booking-rules'
import { readFloor,save } from '../store'
import { fitAt } from '../turn-fit'
import { checkStaffing,recordServing } from '../staffing-capacity'
import { canonicalJson,sha256,type D1ImportContext } from './kit'
import { readOpenTableCsv,type ImportRow,type Report } from './opentable-csv'
import { reconcileGuests } from './opentable-guests'
import { guestChanges } from './write-guests'

type Maps={services:Record<string,string>;tables:Record<string,string>}
type Choice={id:string;label:string}
type Mapping={key:string;label:string;target:string}
const action='import.opentable'
const serviceKey=(day:string,name:string)=>JSON.stringify([day,name])

function mapping(value:unknown):Record<string,string>{
 if(value===undefined)return {}
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.entries(value).length>800||Object.entries(value).some(([key,id])=>key.length>256||typeof id!=='string'||id.length>100))throw new Problem(400,'Use the destination service and table choices from the OpenTable preview.')
 return value as Record<string,string>
}
function resolveMapping(key:string,label:string,selected:Record<string,string>,matching:Choice[]):Mapping{
 const target=Object.hasOwn(selected,key)?selected[key]:matching.length===1?matching[0].id:''
 return {key,label,target}
}
const pair=(exported:number,reconciled:number)=>({exported,reconciled})
const sum=<T>(rows:T[],value:(row:T)=>number)=>rows.reduce((n,row)=>n+value(row),0)

export async function openTableMoveIn(db:D1Database,input:Record<string,unknown>,actor:Actor,context:D1ImportContext,apply:boolean){
 const {guestbook,reservations,confirm}=input
 if(typeof guestbook!=='string'||!guestbook||typeof reservations!=='string'||!reservations)throw new Problem(400,'Choose both the OpenTable Guestbook and reservations CSV files.')
 const maps:Maps={services:mapping(input.services),tables:mapping(input.tables)}
 const inputHash=sha256(canonicalJson({guestbook,reservations,...maps}))
 const {state,version}=await readFloor(db)
 const replay=(s:State)=>typeof confirm==='string'&&s.audit.some(entry=>entry.action===action&&entry.id==='opentable-'+confirm&&entry.subject===inputHash)
 if(apply&&replay(state))return {replayed:true}

 const diagnostics:{severity:string;code:string;message:string;location:{artifact:string;row:number}}[]=[]
 const report:Report=({file,line},severity,code,message)=>diagnostics.push({severity,code,message,location:{artifact:file,row:line}})
 const source=readOpenTableCsv(guestbook,reservations,report)
 const {changes:people,versions}=await reconcileGuests(db,source.guests,report)
 const now=new Date().toISOString(),timezone=state.venue.timezone,resolveTime=localResolver(timezone)
 const open=state.services.filter(service=>service.status==='published'&&!service.closedAt&&service.endAt>now)
 const physical=state.tables.filter(table=>!table.retiredAt&&!table.inventoryKind)
 const tableChoices=physical.map(table=>({id:table.id,label:`${table.label} · ${table.area??'Dining room'} · ${table.seats} seats`}))
 const dateFormat=new Intl.DateTimeFormat('en-US',{timeZone:timezone,dateStyle:'medium',timeStyle:'short'})
 const services=new Map<string,Mapping&{choices:Choice[]}>(),tables=new Map<string,Mapping>()
 const ids=new Map<string,ImportRow>(),duplicates=new Set<string>()
 for(const row of source.bookings){
  const earlier=ids.get(row.sourceId)
  if(earlier&&row.sourceId){
   if(!duplicates.has(row.sourceId))report(earlier,'error','DUPLICATE_RESERVATION','This reservation ID occurs more than once. Keep one row for that reservation.')
   report(row.row,'error','DUPLICATE_RESERVATION','This reservation ID occurs more than once. Keep one row for that reservation.')
   duplicates.add(row.sourceId)
  }
  ids.set(row.sourceId,row.row)
 }

 let excludedReservations=0
 const arrivals=source.bookings.flatMap(row=>{
  if(!row.bookable){
   if(row.valid){
    excludedReservations++
    report(row.row,'warning','INACTIVE_RESERVATION','This reservation is inactive and will not be imported.')
   }
   return []
  }
  try{
   const time=resolveTime(row.localDate,row.localTime,row.offset||undefined)
   if(time.at>now)return [{...row,...time}]
   excludedReservations++
   report(row.row,'warning','PAST_RESERVATION','This arrival has passed. The reservation and its details will not be imported.')
   return []
  }catch(error){
   if(!(error instanceof Problem))throw error
   report(row.row,'error','LOCAL_TIME',error.message)
   return []
  }
 })
 const serviceTimes=new Map<string,string[]>()
 for(const row of arrivals){
  const key=serviceKey(row.localDate,row.service)
  serviceTimes.set(key,[...serviceTimes.get(key)??[],row.at])
 }
 const allocations:{booking:Booking;row:ImportRow;existing:boolean;guestName:string}[]=[]
 const ledger={...state,bookings:[...state.bookings]}
 for(const row of arrivals){
  if(!row.valid||duplicates.has(row.sourceId))continue
  const key=serviceKey(row.localDate,row.service)
  if(!services.has(key)){
   const times=serviceTimes.get(key)!
   const options=open.filter(service=>times.some(at=>at>=service.startAt&&at<service.endAt))
   const choices=options.map(service=>({id:service.id,label:`${service.name} · ${dateFormat.format(new Date(service.startAt))}`}))
   const matching=choices.filter((_,index)=>options[index].name.toLowerCase()===row.service.toLowerCase())
   services.set(key,{...resolveMapping(key,`${row.localDate} · ${row.service||'Blank service'}`,maps.services,matching),choices})
  }
  const mapped=services.get(key)!
  const service=open.find(service=>service.id===mapped.target&&mapped.choices.some(choice=>choice.id===service.id))
  const tableIds=row.tables.map(label=>{
   if(!tables.has(label))tables.set(label,resolveMapping(label,label,maps.tables,tableChoices.filter((_,index)=>physical[index].label.toLowerCase()===label.toLowerCase())))
   return tables.get(label)!.target
  })
  const guest=people.get(row.guestId)?.guest
  if(!guest)report(row.row,'error','UNRESOLVED_GUEST','Use a Guest ID from a valid row in the uploaded Guestbook.')
  if(!service)report(row.row,'error','UNMAPPED_SERVICE','Map this date and service to an open published service covering its arrival time.')
  const validTables=tableIds.length>0&&new Set(tableIds).size===tableIds.length&&tableIds.every(id=>physical.some(table=>table.id===id))
  if(!validTables)report(row.row,'error','UNMAPPED_TABLE','Map every listed table to a distinct active table. If the table cell is blank, fill it in and preview again.')
  if(!guest||!service||!validTables)continue

  const bookingId='opentable_'+sha256('reservation:'+row.sourceId).slice(0,32)
  const sourceHash=sha256(canonicalJson([row.sourceId,row.guestId,row.localDate,row.localTime,row.offset,row.at,row.covers,row.notes,service.id,tableIds]))
  const existing=state.bookings.find(booking=>booking.id===bookingId)
  if(existing){
   const imported=existing.openTable
   const sourceChanged=imported?.sourceService!==undefined&&(imported.sourceService!==row.service||imported.sourceStatus!==row.sourceStatus||JSON.stringify(imported.sourceTables)!==JSON.stringify(row.tables))
   if(imported?.sourceHash!==sourceHash||sourceChanged||existing.guestId!==guest.id)report(row.row,'error','RESERVATION_CHANGED','This reservation ID was already imported with different details. Review the existing reservation on the floor.')
   else if(existing.status!=='booked'||existing.startAt!==row.at||existing.partySize!==row.covers||existing.serviceId!==service.id||!sameTables(existing.tableIds,tableIds))report(row.row,'error','RESERVATION_DIVERGED','The reservation was edited after import. Reconcile the existing booking on the floor and remove this row from the import.')
   else allocations.push({booking:existing,row:row.row,existing:true,guestName:guest.name})
   continue
  }
  try{
   if(ledger.bookings.some(b=>b.guestId===guest.id&&b.startAt===row.at&&!['cancelled','no-show'].includes(b.status)))throw new Problem(409,'This guest already has a reservation at this time. Review the existing reservation on the floor.')
   const rule=ruleFor(service,'online')
   checkBookingSlot(service,row.at,rule.slotMinutes)
   if(rule.blockedStarts.includes(row.at))throw new Problem(409,'This arrival time is blocked. Review the service before importing.')
   const {tables:_,...slot}=fitAt(ledger,service,row.covers,row.at,tableIds,[],false,'opentable')
   const booking:Booking={id:bookingId,serviceId:service.id,guestId:guest.id,partySize:row.covers,...slot,tableIds,status:'booked',source:'opentable',createdAt:now,
    openTable:{sourceId:row.sourceId,sourceHash,localDate:row.localDate,localTime:row.localTime,offset:row.offset,timezone,sourceService:row.service,sourceTables:row.tables,sourceStatus:row.sourceStatus,notes:row.notes}}
   const [serving]=checkStaffing(ledger,[booking],now)
   recordServing(booking,serving,actor.id,now,action)
   ledger.bookings.push(booking)
   allocations.push({booking,row:row.row,existing:false,guestName:guest.name})
  }catch(error){
   if(!(error instanceof Problem))throw error
   report(row.row,'error','ALLOCATION_CONFLICT',error.message)
  }
 }
 const acceptedRows=new Set(allocations.map(entry=>entry.row))
 const accepted=arrivals.filter(row=>acceptedRows.has(row.row)),acceptedGuests=source.guests.filter(row=>people.has(row.sourceId))
 const days=[...new Set(arrivals.map(row=>row.localDate))].sort().map(day=>{
  const before=arrivals.filter(row=>row.localDate===day),after=accepted.filter(row=>row.localDate===day)
  return {day,reservations:pair(before.length,after.length),covers:pair(sum(before,row=>row.covers||0),sum(after,row=>row.covers))}
 })
 const consent=(status:'opted-in'|'opted-out'|undefined)=>pair(source.guests.filter(row=>row.consentStatus===status).length,acceptedGuests.filter(row=>row.consentStatus===status).length)
 const counts={
  guests:pair(source.guestRows,people.size),reservations:pair(arrivals.length,accepted.length),covers:pair(sum(arrivals,row=>row.covers||0),sum(accepted,row=>row.covers)),
  tags:pair(sum(source.guests,row=>row.tags.length),sum(acceptedGuests,row=>row.uniqueTags)),
  notes:pair(sum([...source.guests,...arrivals],row=>Number(Boolean(row.notes))),sum([...acceptedGuests,...accepted],row=>Number(Boolean(row.notes)))),
  optedIn:consent('opted-in'),optedOut:consent('opted-out'),unknown:consent(undefined),
 }
 const preview={
  timezone,counts,days,excludedReservations,
  mappings:{services:[...services.values()],tables:[...tables.values()]},tableChoices,diagnostics,
  guests:[...people.entries()].map(([sourceId,{row,guest,prior,changed}])=>({row:row.line,sourceId,name:guest.name,email:guest.email,phone:guest.phone,tags:guest.profile?.tags??[],notes:guest.notes,
   consentStatus:guest.openTable?.consentStatus,visitCount:guest.openTable?.visitCount,change:prior?(changed?'Update existing':'Already reconciled'):'New guest'})),
  bookings:allocations.map(({booking,row,existing,guestName})=>({row:row.line,sourceId:booking.openTable?.sourceId,guestName,serviceId:booking.serviceId,service:state.services.find(s=>s.id===booking.serviceId)?.name,
   tableIds:booking.tableIds,tables:booking.tableIds.map(id=>state.tables.find(table=>table.id===id)?.label??id),startAt:booking.startAt,endAt:booking.endAt,setupStartAt:booking.setupStartAt,cleanupEndAt:booking.cleanupEndAt,
   serverId:booking.serverId,sectionId:booking.sectionId,localDate:booking.openTable?.localDate,localTime:booking.openTable?.localTime,offset:booking.openTable?.offset,timezone:booking.openTable?.timezone??timezone,notes:booking.openTable?.notes,partySize:booking.partySize,status:booking.status,existing})),
 }
 const fingerprint=sha256(canonicalJson(JSON.parse(JSON.stringify({inputHash,principal:actor.id,preview,people:[...people.values()].map(({guest,prior})=>({guest,version:prior?.version}))}))))
 const canApply=!diagnostics.some(diagnostic=>diagnostic.severity==='error')
 if(!apply)return {...preview,fingerprint,canApply}
 if(confirm!==fingerprint)throw new Problem(409,'The OpenTable preview changed. Preview again to review the current rows and floor.')
 if(!canApply)throw new Problem(422,'Resolve the reported OpenTable rows before applying.')
 const changes=[...people.values()]
 if(!changes.some(change=>change.changed)&&allocations.every(entry=>entry.existing))return {replayed:true,counts}
 const auth=context.authorization.predicate('apply',context.destination)
 const authority=db.prepare(`INSERT INTO pm_assertions(ok) SELECT CASE WHEN (${auth.sql}) THEN 1 ELSE 0 END`).bind(...auth.params??[])
 const previous=state.audit
 ledger.audit=[...previous,{id:'opentable-'+fingerprint,subject:inputHash,action,actor:actor.id,at:now,changes:changes.filter(change=>change.changed).map(({guest})=>({kind:'guests',id:guest.id,before:null,after:{imported:true}}))}]
 try{await save(db,ledger,version,[authority,...guestChanges(db,changes,versions)])}
 catch(error){if(error instanceof Problem&&error.status===409&&replay((await readFloor(db)).state))return {replayed:true};throw error}
 return {replayed:false,counts}
}
