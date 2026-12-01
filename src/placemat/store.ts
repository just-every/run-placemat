import {assertExperienceCarts} from './experience-cart'
import {assertExperienceCommitments} from './experience-fit'
import {assertClosureCommitments} from './service-blocks'
import {reservationEvents} from './api/events'
import {assertPaymentReleaseAllowed} from './payment-links'
import {readActiveHolds} from './booking-holds'
import {advanceQueueOffers,queueOfferHolds} from './queue-offers'
import {assertHeldConfiguration} from './hold-guards'
import {captureAudit} from './audit'
import { emptyState, fail, Problem, type State, type Guest } from './model'
export async function load(db:D1Database):Promise<{state:State;version:number}> {
 await db.prepare('INSERT OR IGNORE INTO pm_state(id,version,data) VALUES(1,0,?)').bind(JSON.stringify(emptyState())).run()
 for(let attempt=0;;attempt++){
  const {state,version}=await readFloor(db),now=new Date().toISOString()
  if(!advanceQueueOffers(state,now))return {state,version}
  try{await save(db,state,version);return {state,version:version+1}}
  catch(error){if(attempt>=3||!(error instanceof Problem)||error.status!==409)throw error}
 }

}

/** Preview callers can read a new installation without initializing it. */
export async function readFloor(db:D1Database):Promise<{state:State;version:number}> {
 const row=await db.prepare('SELECT version,data FROM pm_state WHERE id=1').first<{version:number;data:string}>()
 const state:State=row?JSON.parse(row.data):emptyState()
 state.combinations??=[]
 const holds=await readActiveHolds(db),now=new Date().toISOString()
 state.holds=[...holds,...queueOfferHolds(state).filter(hold=>hold.expiresAt>now)]
 return {state,version:row?.version??-1}
}
export async function guests(db:D1Database):Promise<Guest[]> {return (await db.prepare('SELECT data FROM pm_guests ORDER BY id').all<{data:string}>()).results.map(r=>JSON.parse(r.data)).filter(g=>!g.mergedInto)}

export async function repeatVisitSnapshot(db:D1Database) {
 // A merge can rewrite booking guest IDs and retire an alias in the same transaction.
 const [venue,guests]=await db.batch<{data?:string;id?:string}>([
  db.prepare('SELECT data FROM pm_state WHERE id=1'),
  db.prepare("SELECT id FROM pm_guests WHERE COALESCE(json_extract(data,'$.erased'),0)=0 AND json_extract(data,'$.mergedInto') IS NULL"),
 ])
 const data=venue.results[0]?.data
 const state:State=data===undefined?emptyState():JSON.parse(data)
 return {state,guestIds:new Set(guests.results.map(row=>row.id!))}
}

export async function save(db:D1Database,state:State,version:number,before:D1PreparedStatement[]=[],checkCommit?:()=>void) {
 const uninitialized=version===-1
 const previous=uninitialized?null:await db.prepare('SELECT data FROM pm_state WHERE id=1 AND version=?').bind(version).first<{data:string}>()
 if(!uninitialized&&!previous)fail(409,'The floor changed. Refresh and review the current availability.')
 const prior:State=previous?JSON.parse(previous.data):emptyState()
 const checkoutHolds=await readActiveHolds(db)
 prior.holds=[...checkoutHolds,...queueOfferHolds(prior)]
 const releases=prior.bookings.filter(b=>['booked','seated'].includes(b.status)).filter(b=>!state.bookings.some(n=>n.id===b.id&&['booked','seated'].includes(n.status))).map(b=>b.id)
 const releaseFence=releases.length?await assertPaymentReleaseAllowed(db,releases):undefined
 assertExperienceCommitments(prior,state)
 assertExperienceCarts(prior,state)
 assertClosureCommitments(prior,state)
 assertHeldConfiguration(prior,{...state,holds:[...(state.holds??[]).filter(h=>h.channel!=='waitlist'),...queueOfferHolds(state)]})
 const {holds,...persisted}=state
 captureAudit(prior,persisted)
 const fence=uninitialized
  ?db.prepare('INSERT INTO pm_assertions(ok) SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM pm_state WHERE id=1) THEN 1 ELSE 0 END')
  :db.prepare('INSERT INTO pm_assertions(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM pm_state WHERE id=1 AND version=?) THEN 1 ELSE 0 END').bind(version)
 const data=JSON.stringify(persisted)
 const write=uninitialized
  ?db.prepare('INSERT INTO pm_state(id,version,data) VALUES(1,1,?)').bind(data)
  :db.prepare('UPDATE pm_state SET data=?,version=version+1 WHERE id=1 AND version=?').bind(data,version)
 let out:D1Result[]
 checkCommit?.()
 try{out=await db.batch([fence,...(releaseFence?[releaseFence]:[]),...before,...reservationEvents(db,prior,state),db.prepare('DELETE FROM pm_assertions'),write])}
 catch(error){if(/pm_assertions|CHECK constraint failed/.test(String(error)))fail(409,'The floor or authority changed. Refresh and review before saving.');throw error}
 if(out.at(-1)!.meta.changes!==1) fail(409,'The floor changed. Refresh and review the current availability.')
}
export async function hash(value:string){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),n=>n.toString(16).padStart(2,'0')).join('')}
export const fenced = (db:D1Database,version:number,sql:string,...values:any[]) => db.prepare(sql+' AND EXISTS(SELECT 1 FROM pm_state WHERE id=1 AND version=?)').bind(...values,version)
