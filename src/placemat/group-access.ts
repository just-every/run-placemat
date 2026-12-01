import {person} from './access'
import {actorNames} from './people'
import {fail,id,type Actor,type State} from './model'
import {guests,hash,load,save} from './store'
import {preshift,serviceDate} from './preshift'
import {reservationReport} from './reports'
import {observedTimes} from './timeline'
import {ownerGate,parseRights,type GroupRight} from './group-store'

const inactive={active:false as const}
/** Home venue, called by a member venue: is this token live, and what may its holder read at that venue? Any failure is the same answer. */
export async function groupIntrospect(db:D1Database,linkHeader:string|null,token:unknown){
 const [linkId,secret]=String(linkHeader??'').split('.')
 if(!linkId||!secret||typeof token!=='string')return inactive
 const link=await db.prepare('SELECT secret_hash,ceiling FROM pm_group_links WHERE id=? AND revoked_at IS NULL').bind(linkId).first<{secret_hash:string;ceiling:string}>()
 if(!link||link.secret_hash!==await hash(secret))return inactive
 const holder=await tokenHolder(db,token)
 if(!holder)return inactive
 const grant=await db.prepare('SELECT rights FROM pm_group_admins WHERE operator_id=? AND venue_id=?').bind(holder.id,linkId).first<{rights:string}>()
 const ceiling=parseRights(link.ceiling),rights=grant?parseRights(grant.rights).filter(r=>ceiling.includes(r)):[]
 return rights.length?{active:true as const,rights,name:holder.name}:inactive
}
async function tokenHolder(db:D1Database,token:string){
 const row=await db.prepare("SELECT t.operator_id AS id,o.display_name AS name FROM pm_group_tokens t JOIN oa_operators o ON o.id=t.operator_id WHERE t.token_hash=? AND t.expires_at>? AND o.status='active' AND o.role='member'").bind(await hash(token),new Date().toISOString()).first<{id:string;name:string}>()
 return row??null
}

/** What this token may read at this venue: the home venue checks locally, a member venue asks its home with its own link secret. */
export async function venueRights(db:D1Database,token:string,fetcher:typeof fetch):Promise<{rights:GroupRight[];holder:Actor}>{
 const home=await db.prepare('SELECT home_origin,link_id,secret,ceiling FROM pm_group_home').first<{home_origin:string;link_id:string;secret:string;ceiling:string}>()
 if(!home){
  const holder=await tokenHolder(db,token),grant=holder?await db.prepare("SELECT rights FROM pm_group_admins WHERE operator_id=? AND venue_id='home'").bind(holder.id).first<{rights:string}>():null
  if(!holder||!grant)return fail(403,'Group access is not active at this venue.')
  return {rights:parseRights(grant.rights),holder:{id:holder.id,name:holder.name,role:'host'}}
 }
 let answer:any
 try{
  const response=await fetcher(home.home_origin+'/api/group/introspect',{method:'POST',redirect:'manual',headers:{'content-type':'application/json','x-group-link':home.link_id+'.'+home.secret},body:JSON.stringify({token}),signal:AbortSignal.timeout(5000)})
  answer=response.ok?await response.json():null
 }catch{answer=null}
 if(answer?.active!==true||!Array.isArray(answer.rights))return fail(403,'Group access is not active at this venue.')
 const ceiling=parseRights(home.ceiling)
 return {rights:(answer.rights as GroupRight[]).filter(r=>ceiling.includes(r)),holder:{id:'group-admin',name:String(answer.name??'Group admin'),role:'host'}}
}

/** Read-only group doors. Each returns the venue's existing reservation report or host pre-shift projection, never contact details, notes, exports or writes. */
export async function groupRead(db:D1Database,request:Request,url:URL,fetcher:typeof fetch=fetch){
 if(request.method!=='GET')return fail(405,'Group access is read-only.')
 const bearer=request.headers.get('authorization')
 if(!bearer?.startsWith('Bearer gt_'))return fail(401,'Send a group token.')
 const need:GroupRight=url.pathname==='/api/group/reports/reservations'?'reports.read':'preshift.read'
 const {rights,holder}=await venueRights(db,bearer.slice(7),fetcher)
 if(!rights.includes(need))return fail(403,'This group access does not include that right at this venue.')
 const {state}=await load(db)
 if(need==='reports.read')return reservationReport(state,url.searchParams)
 const date=url.searchParams.get('date')??serviceDate(new Date().toISOString(),state.venue.timezone)
 return preshift(state,await guests(db),holder,date,undefined,await actorNames(db,state))
}

const minimumCohortSize=3
const maxClockSkewMs=60000
const benchmarkConsent='SELECT 1 FROM pm_group_benchmark WHERE id=1'
const benchmarkPaths={
 member:'/api/group/benchmark/member',
 contribution:'/api/group/benchmark/contribution',
}
type BenchmarkLink={id:string;origin:string;secret_hash:string}
type BenchmarkHome={home_origin:string;link_id:string;secret:string}
type BenchmarkMetrics={bookedCovers:number;attendedCovers:number;noShowRate:number|null;observedTurnMinutes:number|null}
type Contribution={metrics:BenchmarkMetrics;checkedAt:string}
type PeerBenchmark=BenchmarkMetrics & {cohortSize:number;checkedAt:string}
const benchmarkHome=(db:D1Database)=>db.prepare('SELECT home_origin,link_id,secret FROM pm_group_home').first<BenchmarkHome>()
const benchmarkLinks=async(db:D1Database)=>(await db.prepare('SELECT id,origin,secret_hash FROM pm_group_links WHERE revoked_at IS NULL AND NOT EXISTS(SELECT 1 FROM pm_group_home)').all<BenchmarkLink>()).results

export async function setGroupBenchmark(db:D1Database,actor:Actor,optedIn:unknown){
 person(actor,true)
 if(typeof optedIn!=='boolean')return fail(400,'Choose whether to participate in benchmarking.')
 const {state,version}=await load(db)
 if(optedIn&&!await benchmarkHome(db)&&!(await benchmarkLinks(db)).length)fail(409,'Connect to a venue group before opting in.')
 const current=!!await db.prepare(benchmarkConsent).first()
 if(current===optedIn)return {optedIn}
 state.audit.push({id:id(),at:new Date().toISOString(),actor:actor.id,action:'group.benchmark',subject:'benchmark',
  changes:[{kind:'groupBenchmark',id:'benchmark',before:current,after:optedIn}]})
 const update=optedIn?'INSERT INTO pm_group_benchmark(id) VALUES(1)':'DELETE FROM pm_group_benchmark'
 await save(db,state,version,[ownerGate(db,actor.id),db.prepare(update)])
 return {optedIn}
}

function benchmarkPeriod(asOf:Date){
 // Use the same local date labels everywhere, after the month has ended in UTC−12.
 const cutoff=new Date(asOf.getTime()-12*60*60*1000)
 const year=cutoff.getUTCFullYear(),month=cutoff.getUTCMonth()
 return {
  dateFrom:new Date(Date.UTC(year,month-1,1)).toISOString().slice(0,10),
  dateTo:new Date(Date.UTC(year,month,0)).toISOString().slice(0,10),
 }
}

async function benchmarkContribution(db:D1Database,linkId:string,asOf:Date):Promise<Contribution|null>{
 // Read consent, current membership and the reservation snapshot in one statement.
 const row=await db.prepare(`SELECT data FROM pm_state WHERE id=1 AND EXISTS(${benchmarkConsent})
  AND COALESCE((SELECT link_id FROM pm_group_home),'home')=?`).bind(linkId).first<{data:string}>()
 if(!row)return null
 const state:State=JSON.parse(row.data)
 const report=reservationReport(state,new URLSearchParams({...benchmarkPeriod(asOf),period:'past'}),asOf)
 const completed=new Set(report.rows.filter(row=>row.status==='completed').map(row=>row.bookingId))
 const histories=new Map<string,NonNullable<State['serviceEvents']>>()
 for(const event of state.serviceEvents??[]){
  if(!completed.has(event.bookingId))continue
  const history=histories.get(event.bookingId)??[]
  history.push(event)
  histories.set(event.bookingId,history)
 }
 let turnTotal=0,turnCount=0
 for(const booking of state.bookings){
  if(!completed.has(booking.id))continue
  const {actualSeatAt,actualDepartureAt}=observedTimes(booking,histories.get(booking.id)??[])
  if(!actualSeatAt||!actualDepartureAt)continue
  const minutes=(Date.parse(actualDepartureAt)-Date.parse(actualSeatAt))/60000
  if(!Number.isFinite(minutes)||minutes<0||Date.parse(actualDepartureAt)>asOf.getTime())continue
  turnTotal+=minutes
  turnCount++
 }
 return {checkedAt:new Date().toISOString(),metrics:{
  bookedCovers:report.summary.booked.covers,attendedCovers:report.summary.attended.covers,
  noShowRate:report.summary.rates.noShow.percentage,observedTurnMinutes:turnCount?turnTotal/turnCount:null,
 }}
}

async function contributionProof(secretHash:string,linkId:string,asOf:string,proof?:string){
 // The home stores only a hash of the link secret. Sign the fixed-purpose request
 // without sending that hash as a credential or reusing the member's bearer.
 const bytes=new TextEncoder()
 const key=await crypto.subtle.importKey('raw',bytes.encode(secretHash),{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])
 const message=bytes.encode(JSON.stringify([benchmarkPaths.contribution,linkId,asOf]))
 if(proof!==undefined){
  if(!/^[a-f0-9]{64}$/.test(proof))return false
  const signature=Uint8Array.from(proof.match(/../g)!,hex=>parseInt(hex,16))
  return crypto.subtle.verify('HMAC',key,signature,message)
 }
 const signature=await crypto.subtle.sign('HMAC',key,message)
 return Array.from(new Uint8Array(signature),byte=>byte.toString(16).padStart(2,'0')).join('')
}

export async function groupBenchmarkContribution(db:D1Database,p:{asOf?:unknown;proof?:unknown}){
 const home=await benchmarkHome(db)
 if(!home||typeof p.asOf!=='string'||typeof p.proof!=='string')return fail(403,'Benchmark link is not active.')
 const asOf=benchmarkRequestTime(p.asOf)
 if(!asOf
  ||!await contributionProof(await hash(home.secret),home.link_id,p.asOf,p.proof))return fail(403,'Benchmark link is not active.')
 return benchmarkContribution(db,home.link_id,asOf)
}

function readMetrics(value:unknown):BenchmarkMetrics|null{
 if(!value||typeof value!=='object')return null
 const {bookedCovers,attendedCovers,noShowRate,observedTurnMinutes}=value as BenchmarkMetrics
 const nonnegative=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0
 if(!Number.isSafeInteger(bookedCovers)||bookedCovers<0
  ||!Number.isSafeInteger(attendedCovers)||attendedCovers<0||attendedCovers>bookedCovers
  ||!(noShowRate===null||nonnegative(noShowRate)&&noShowRate<=100)
  ||!(observedTurnMinutes===null||nonnegative(observedTurnMinutes)))return null
 return {bookedCovers,attendedCovers,noShowRate,observedTurnMinutes}
}

function readCheckedAt(value:unknown):string|null{
 if(typeof value!=='string')return null
 const time=Date.parse(value)
 return Number.isFinite(time)?new Date(time).toISOString():null
}

function benchmarkRequestTime(value:unknown):Date|null{
 const timestamp=readCheckedAt(value)
 if(!timestamp||Math.abs(Date.now()-Date.parse(timestamp))>maxClockSkewMs)return null
 return new Date(timestamp)
}

function readPeerBenchmark(value:unknown,asOf:Date):PeerBenchmark|null{
 const metrics=readMetrics(value)
 if(!metrics||metrics.noShowRate===null)return null
 const {checkedAt:timestamp,cohortSize}=value as PeerBenchmark
 const checkedAt=readCheckedAt(timestamp)
 if(!checkedAt||Date.parse(checkedAt)<asOf.getTime()-2*maxClockSkewMs
  ||Date.parse(checkedAt)>Date.now()+maxClockSkewMs
  ||!Number.isSafeInteger(cohortSize)||cohortSize<minimumCohortSize)return null
 return {...metrics,cohortSize,checkedAt}
}

async function fetchContribution(link:BenchmarkLink,asOf:Date,fetcher:typeof fetch){
 const timestamp=asOf.toISOString()
 try{
  const proof=await contributionProof(link.secret_hash,link.id,timestamp)
  const response=await fetcher(link.origin+benchmarkPaths.contribution,{
   method:'POST',redirect:'manual',headers:{'content-type':'application/json'},
   body:JSON.stringify({asOf:timestamp,proof}),signal:AbortSignal.timeout(5000),
  })
  const result:unknown=response.ok?await response.json():null
  if(!result||typeof result!=='object'||!('metrics' in result)||!('checkedAt' in result))return null
  const metrics=readMetrics(result.metrics),checkedAt=readCheckedAt(result.checkedAt)
  if(!metrics||!checkedAt||Math.abs(Date.parse(checkedAt)-asOf.getTime())>maxClockSkewMs
   ||(metrics.bookedCovers===0)!==(metrics.noShowRate===null))return null
  return {metrics,checkedAt}
 }catch{return null}
}

async function benchmarkReport(db:D1Database,viewerId:string,links:BenchmarkLink[],asOf:Date,fetcher:typeof fetch){
 const contributions=await Promise.all(links.map(async link=>({id:link.id,value:await fetchContribution(link,asOf,fetcher)})))
 // A venue disconnected while reads were in flight must not be included.
 const activeIds=new Set((await benchmarkLinks(db)).map(link=>link.id))
 const home=await benchmarkContribution(db,'home',asOf)
 const eligible=new Map(contributions.flatMap(({id,value})=>value&&activeIds.has(id)?[[id,value]]:[]))
 if(home&&activeIds.size)eligible.set('home',home)
 const own=eligible.get(viewerId)
 if(!own)return fail(403,'Opt in to group benchmarking on an active link first.')
 eligible.delete(viewerId)
 const peers=[...eligible.values()].filter(v=>v.metrics.bookedCovers>0)
 if(peers.length<minimumCohortSize)return {own:own.metrics,benchmark:null}
 const mean=(values:number[],step:number)=>Math.round(values.reduce((sum,n)=>sum+n,0)/(values.length*step))*step
 const turns=peers.flatMap(v=>v.metrics.observedTurnMinutes===null?[]:[v.metrics.observedTurnMinutes])
 const oldestCheck=Math.min(...peers.map(v=>Date.parse(v.checkedAt)))
 return {own:own.metrics,benchmark:{
  cohortSize:peers.length,checkedAt:new Date(Math.floor(oldestCheck/60000)*60000).toISOString(),
  bookedCovers:mean(peers.map(v=>v.metrics.bookedCovers),5),
  attendedCovers:mean(peers.map(v=>v.metrics.attendedCovers),5),
  noShowRate:mean(peers.map(v=>v.metrics.noShowRate!),1),
  observedTurnMinutes:turns.length>=minimumCohortSize?mean(turns,5):null,
 }}
}

export async function groupBenchmarkForMember(db:D1Database,header:string|null,timestamp:unknown,fetcher:typeof fetch=fetch){
 const [linkId,secret]=String(header??'').split('.')
 const links=await benchmarkLinks(db),link=links.find(link=>link.id===linkId)
 if(!link||!secret||link.secret_hash!==await hash(secret))return fail(403,'Benchmark link is not active.')
 const asOf=benchmarkRequestTime(timestamp)
 if(!asOf)return fail(400,'Use the current time for the group benchmark.')
 const {benchmark}=await benchmarkReport(db,link.id,links,asOf,fetcher)
 return {benchmark}
}

const ownerBenchmark=(asOf:Date,own:BenchmarkMetrics,benchmark:PeerBenchmark|null)=>
 ({period:benchmarkPeriod(asOf),own,minimumCohortSize,benchmark})

export async function groupBenchmark(db:D1Database,actor:Actor,fetcher:typeof fetch=fetch){
 person(actor,true)
 if(!await db.prepare(benchmarkConsent).first())return fail(403,'Opt in to group benchmarking first.')
 const asOf=new Date()
 const home=await benchmarkHome(db)
 if(!home){
  const {own,benchmark}=await benchmarkReport(db,'home',await benchmarkLinks(db),asOf,fetcher)
  return ownerBenchmark(asOf,own,benchmark)
 }
 let response:Response
 try{
  response=await fetcher(home.home_origin+benchmarkPaths.member,{
   method:'POST',redirect:'manual',
   headers:{'content-type':'application/json','x-group-link':home.link_id+'.'+home.secret},
   body:JSON.stringify({asOf:asOf.toISOString()}),signal:AbortSignal.timeout(8000),
  })
 }catch{return fail(502,'The group benchmark could not be reached. Try again.')}
 if(response.status===403)return fail(403,'Benchmark link is not active.')
 if(!response.ok)return fail(502,'The group benchmark could not be reached. Try again.')
 const result:unknown=await response.json().catch(()=>null)
 if(!result||typeof result!=='object'||!('benchmark' in result))
  return fail(502,'The group benchmark answered unexpectedly. Try again.')
 const benchmark=readPeerBenchmark(result.benchmark,asOf)
 if(!benchmark&&result.benchmark!==null)
  return fail(502,'The group benchmark answered unexpectedly. Try again.')
 const own=await benchmarkContribution(db,home.link_id,asOf)
 if(!own)return fail(403,'Opt in to group benchmarking on an active link first.')
 return ownerBenchmark(asOf,own.metrics,benchmark)
}
