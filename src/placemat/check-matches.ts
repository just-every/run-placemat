import {person} from './access'
import {emptyState,fail,id,text,type Actor,type Guest,type State} from './model'
import {serviceDate} from './preshift'
import {checkVisitHistory} from './timeline'

type CheckRow={id:string;group_id:string;reference:string;table_id:string;table_label:string;checked_at:string;recorded_at:string;recorded_by:string}
type SplitRow={id:string;check_id:string;position:number;amount_cents:number}
type MatchEvent={split_id:string;revision:number;action:'matched'|'reversed';guest_id:string|null;booking_id:string|null;actor_id:string;at:string;reason:string}
const historyQuery='SELECT * FROM pm_pos_match_events WHERE split_id=? ORDER BY revision DESC LIMIT 1'
function groupBy<T>(rows:T[],key:(row:T)=>string){
 const groups=new Map<string,T[]>()
 for(const row of rows){
  const group=key(row),members=groups.get(group)??[]
  members.push(row)
  groups.set(group,members)
 }
 return groups
}

export async function readCheckMatches(db:D1Database,actor:Actor){
 person(actor)
 const [floor,checks,splits,events,people]=await db.batch([
  db.prepare('SELECT data FROM pm_state WHERE id=1'),
  db.prepare('SELECT * FROM pm_pos_checks ORDER BY recorded_at DESC,group_id,position'),
  db.prepare('SELECT * FROM pm_pos_check_splits ORDER BY position'),
  db.prepare('SELECT * FROM pm_pos_match_events ORDER BY revision'),
  db.prepare('SELECT data FROM pm_guests'),
 ])
 const floorRow=(floor.results as {data:string}[])[0]
 const state:State=floorRow?JSON.parse(floorRow.data):emptyState()
 const profiles=new Map((people.results as {data:string}[]).map(row=>{
  const g:Guest=JSON.parse(row.data)
  return [g.id,g]
 }))
 const activeProfile=(guestId:string|null)=>{
  const g=guestId?profiles.get(guestId):undefined
  const current=g?.mergedInto?profiles.get(g.mergedInto):g
  return current&&!current.erased&&!current.mergedInto?current:undefined
 }
 const splitsByCheck=groupBy(splits.results as SplitRow[],row=>row.check_id)
 const historyBySplit=groupBy(events.results as MatchEvent[],event=>event.split_id)
 const spend=new Map<string,number>()
 const visits=checkVisitHistory(state),serviceNames=new Map(state.services.map(s=>[s.id,s.name]))
 const rows=(checks.results as CheckRow[]).map(check=>{
  const checkSplits=(splitsByCheck.get(check.id)??[]).map(split=>{
   const history=(historyBySplit.get(split.id)??[]).map(event=>{
    const guest=activeProfile(event.guest_id)
    return {revision:event.revision,action:event.action,guestId:guest?.id??null,guestName:guest?.name??null,originalGuestId:event.guest_id,
     bookingId:event.booking_id,actorId:event.actor_id,at:event.at,reason:event.reason}
   })
   const latest=history.at(-1),match=latest?.action==='matched'&&latest.guestId?latest:null
   if(match?.guestId)spend.set(match.guestId,(spend.get(match.guestId)??0)+split.amount_cents)
   return {id:split.id,position:split.position,amountCents:split.amount_cents,revision:latest?.revision??0,match,history}
  })
  const suggestions=checkSplits.some(split=>!split.match)?visits.flatMap(visit=>{
   const guest=activeProfile(visit.guestId),evidence=visit.tableEvidence(check.table_id,check.checked_at)
   if(!guest||!evidence)return []
   const confidence=evidence==='at-check-time'&&visit.seated?'Strong':'Possible'
   const reasons=[evidence==='at-check-time'?'Table assignment at check time':'Party used this table earlier in the visit',visit.seated?'Recorded seating':'Scheduled visit']
   return [{guestId:guest.id,guestName:guest.name,bookingId:visit.bookingId,serviceName:serviceNames.get(visit.serviceId),source:visit.source,startAt:visit.startAt,confidence,reasons}]
  }).sort((a,b)=>Number(b.confidence==='Strong')-Number(a.confidence==='Strong')||b.startAt.localeCompare(a.startAt)||a.bookingId.localeCompare(b.bookingId)):[]
  return {id:check.id,groupId:check.group_id,reference:check.reference,tableLabel:check.table_label,checkedAt:check.checked_at,
   recordedAt:check.recorded_at,recordedBy:check.recorded_by,splits:checkSplits,suggestions}
 })
 return {checks:rows,spendByGuest:Object.fromEntries(spend)}
}

function checkInput(value:unknown,state:State){
 if(!value||typeof value!=='object'||Array.isArray(value))fail(400,'Enter a check reference, table, time and amounts.')
 const p=value as Record<string,unknown>,reference=text(p.reference,'Check reference',120)
 const table=state.tables.find(t=>t.id===p.tableId&&t.inventoryKind!=='pool')??fail(404,'Choose a physical table.')
 const at=text(p.checkedAt,'Check time')
 const date=new Date(at.slice(0,10)+'T00:00:00Z')
 if(!/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(at)||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==at.slice(0,10)||!Number.isFinite(Date.parse(at)))fail(400,'Check time requires a valid timestamp with a UTC offset.')
 const checkedAt=new Date(at).toISOString(),localDate=serviceDate(checkedAt,state.venue.timezone)
 if(!Array.isArray(p.amountsCents)||!p.amountsCents.length||p.amountsCents.length>12)fail(400,'Enter 1 to 12 amounts for each check.')
 const amounts=(p.amountsCents as unknown[]).map(amount=>{
  if(typeof amount!=='number'||!Number.isInteger(amount)||amount<1||amount>100000000)fail(400,'Each split needs a positive whole-cent amount up to USD 1,000,000.')
  return amount as number
 })
 return {reference,table,checkedAt,localDate,amounts}
}

export async function executeCheckMatch(db:D1Database,state:State,actor:Actor,command:string,p:Record<string,unknown>,now:string,before:D1PreparedStatement[]){
 person(actor)
 if(actor.deviceId)fail(403,'Use your personal manager session.')
 before.push(db.prepare("INSERT INTO pm_assertions(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM oa_operators WHERE id=? AND status='active' AND role IN ('owner','admin')) THEN 1 ELSE 0 END").bind(actor.id))
 if(command==='check.record'){
  if(!Array.isArray(p.checks)||!p.checks.length||p.checks.length>8)fail(400,'Record 1 to 8 checks at a time.')
  const groupId=id(),checks=(p.checks as unknown[]).map(check=>checkInput(check,state)),references=new Set<string>()
  for(const check of checks){
   const key=JSON.stringify([check.localDate,check.reference])
   if(references.has(key)||await db.prepare('SELECT id FROM pm_pos_checks WHERE local_date=? AND reference=?').bind(check.localDate,check.reference).first())fail(409,'This check reference is already recorded for that venue date.')
   references.add(key)
  }
  const maxSplits=40
  if(checks.reduce((n,check)=>n+check.amounts.length,0)>maxSplits)fail(400,`Record up to ${maxSplits} splits at a time.`)
  const checkIds=checks.map((check,index)=>{
   const checkId=id()
   before.push(db.prepare('INSERT INTO pm_pos_checks(id,group_id,position,reference,local_date,table_id,table_label,checked_at,recorded_at,recorded_by) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .bind(checkId,groupId,index+1,check.reference,check.localDate,check.table.id,check.table.label,check.checkedAt,now,actor.id))
   for(const [i,amount] of check.amounts.entries())before.push(db.prepare('INSERT INTO pm_pos_check_splits(id,check_id,position,amount_cents) VALUES(?,?,?,?)').bind(id(),checkId,i+1,amount))
   return checkId
  })
  return {id:groupId,checkIds}
 }
 const splitId=text(p.splitId,'Check split')
 if(!await db.prepare('SELECT id FROM pm_pos_check_splits WHERE id=?').bind(splitId).first())fail(404,'Check split not found.')
 const latest=await db.prepare(historyQuery).bind(splitId).first<MatchEvent>(),revision=latest?.revision??0
 if(p.revision!==revision)fail(409,'This split changed. Refresh the review queue.')
 const matched=latest?.action==='matched'&&latest.guest_id
 let guestId:string|null,bookingId:string|null,reason=''
 if(command==='check.reverse'){
  if(!matched)fail(409,'This split has no match to reverse.')
  reason=text(p.reason,'Reversal reason',1000)
  guestId=latest!.guest_id
  bookingId=latest!.booking_id
 }else{
  if(matched)fail(409,'Reverse the current match before matching this split again.')
  const guest=text(p.guestId,'Guest'),booking=p.bookingId===undefined?undefined:state.bookings.find(b=>b.id===p.bookingId&&b.guestId===guest&&!['cancelled','no-show'].includes(b.status))??fail(409,'This visit changed. Refresh the review queue.')
  const row=await db.prepare("SELECT id FROM pm_guests WHERE id=? AND COALESCE(json_extract(data,'$.erased'),0)=0 AND json_extract(data,'$.mergedInto') IS NULL").bind(guest).first()
  if(!row)fail(404,'Choose an active guest profile at this venue.')
  guestId=guest
  bookingId=booking?.id??null
 }
 before.push(db.prepare('INSERT INTO pm_pos_match_events(split_id,revision,action,guest_id,booking_id,actor_id,at,reason) VALUES(?,?,?,?,?,?,?,?)')
  .bind(splitId,revision+1,command==='check.reverse'?'reversed':'matched',guestId,bookingId,actor.id,now,reason))
 return {id:splitId,revision:revision+1}
}
