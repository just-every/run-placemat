import {sign} from './api/events'
import {fail} from './model'

const actions=new Set(['booking.phone','booking.walkin','booking.stage','booking.status','waitlist.add','waitlist.party','waitlist.seat'])

export function checkFloorVersion(command:string,p:{version?:number},version:number){
 if(actions.has(command)&&p.version!==undefined&&p.version!==version)
  fail(409,'The floor changed. Refresh and check the party, time and tables before trying again.')
}

// A form identifies one staff action, never a guest. The staff namespace cannot
// collide with the UUIDs used by the owner reservation API in this same ledger.
export async function floorRequest(db:D1Database,actorId:string,command:string,p:Record<string,unknown>,secret?:string){
 if(!actions.has(command)||p.requestId===undefined)return
 if(typeof p.requestId!=='string'||!/^[a-zA-Z0-9-]{16,128}$/.test(p.requestId))
  return fail(400,'Use a stable request ID of 16–128 letters, digits or hyphens.')
 if(!secret)return fail(503,'Cannot confirm this request. Refresh and check the floor before retrying.')
 const requestId='floor:'+p.requestId
 const input=JSON.stringify([command,p],(_,value)=>value&&typeof value==='object'&&!Array.isArray(value)
  ?Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])):value)
 const digest=await sign(secret,input)
 return {
  async replay(){
   const saved=await db.prepare('SELECT request_hash,response FROM pm_reservation_requests WHERE actor_id=? AND request_id=?')
    .bind(actorId,requestId).first<{request_hash:string;response:string}>()
   if(!saved)return
   if(saved.request_hash!==digest)fail(409,'This request already recorded a different action. Refresh and check the floor before starting a new one.')
   return {id:JSON.parse(saved.response).id,replayed:true}
  },
  // Persist just the result ID. A retry must never mint or repeat a private
  // queue link, or describe an old reservation snapshot as its current status.
  record(id:string,now:string){
   return db.prepare('INSERT INTO pm_reservation_requests(actor_id,request_id,request_hash,response,created_at) VALUES(?,?,?,?,?)')
    .bind(actorId,requestId,digest,JSON.stringify({id}),now)
  },
 }
}
