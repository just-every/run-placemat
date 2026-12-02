import {guestStateErasure} from '../guest-state-erasure'
import { canonicalJson,eraseD1ImportTarget,upgradeD1ImportErasureIndex, type D1Database,type D1Sql } from './kit'
import { contextWithAuthority,requireOwner } from './context'
import { guestIdentityHashes, importedGuestId, openTableGuestKey, sevenRoomsClientKey, sevenRoomsReservationKey } from './identity'
import { OPENTABLE, TABLEIN } from './formats'
import { openTableColumns, openTableContacts, openTableIdentity } from './opentable'
import { RESY, resyColumns, resyIdentity } from './resy'
import { parseCsv } from './csv'
import { Problem,type Actor,type Guest } from '../model'

/** An active merge represents one reviewed identity; erase all its aliases together.
 * Reversed profiles remain separate. Their shared historical snapshots are purged.
 */
export async function eraseImportedGuest(db:D1Database,guestId:string,actor:Actor,requestStatements:D1Sql[]=[]){
 requireOwner(actor)
 const floor=await db.prepare('SELECT version FROM pm_state WHERE id=1').first()
 const rows=(await db.prepare('SELECT id,version,data FROM pm_guest_merges').all()).results as Array<{id:string;version:number;data:string}>
 const journals=rows.map(row=>({...row,journal:JSON.parse(row.data)}))
 const ids=new Set([guestId])
 const people=(await db.prepare('SELECT data FROM pm_guests').all()).results.map(row=>JSON.parse(row.data) as Guest)
 for(let changed=true;changed;){
  changed=false
  for(const {journal:j} of journals)if(j.status==='merged'&&(ids.has(j.guestId)||ids.has(j.duplicateId)))for(const id of [j.guestId,j.duplicateId])if(!ids.has(id)){ids.add(id);changed=true}
  // A later-edited survivor can still hold a reviewed identity after reversal.
  // Its contact provenance identifies that unresolved joint profile explicitly.
  for(const g of people)if(!g.erased&&(ids.has(g.id)||(g.contacts??[]).some(c=>ids.has(c.sourceGuestId))))for(const id of [g.id,...(g.contacts??[]).map(c=>c.sourceGuestId)])if(!ids.has(id)){ids.add(id);changed=true}
 }
 const related=journals.filter(({journal:j})=>ids.has(j.guestId)||ids.has(j.duplicateId))
 const floorGuard:D1Sql={sql:'INSERT INTO ik_d1_assertions(ok) SELECT CASE WHEN '+(floor?'EXISTS(SELECT 1 FROM pm_state WHERE id=1 AND version=?)':'NOT EXISTS(SELECT 1 FROM pm_state WHERE id=1)')+' THEN 1 ELSE 0 END',params:floor?[floor.version]:[]}
 const purge:D1Sql[]=[floorGuard,...related.flatMap(row=>{
  const j={id:row.id,guestId:row.journal.guestId,duplicateId:row.journal.duplicateId,status:'erased',createdAt:row.journal.createdAt,createdBy:row.journal.createdBy,purgedAt:new Date().toISOString()}
  return [{sql:'INSERT INTO ik_d1_assertions(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM pm_guest_merges WHERE id=? AND version=?) THEN 1 ELSE 0 END',params:[row.id,row.version]},
   {sql:'UPDATE pm_guest_merges SET version=version+1,data=? WHERE id=? AND version=?',params:[canonicalJson(j),row.id,row.version]}]
 })]
 return eraseGuestGroup(db,[...ids],actor,[...purge,...requestStatements])
}

/** All reviewed identities and operational redactions commit in one custody batch. */
async function eraseGuestGroup(db:D1Database,guestIds:string[],actor:Actor,extraStatements:D1Sql[]){
 const owner=await db.prepare("SELECT version FROM oa_operators WHERE id=? AND role='owner' AND status='active'").bind(actor.id).first()
 if(!owner)throw new Problem(403,'An active owner is required.')
 const native=(await db.prepare('SELECT id,version,data FROM pm_guests WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(guestIds)).all()).results as Array<{id:string;version:number;data:string}>
 if(native.length!==guestIds.length)throw new Problem(404,'Guest not found.')
 const smsContacts=(await db.prepare('SELECT DISTINCT phone FROM pm_guest_sms_permissions WHERE guest_id IN (SELECT value FROM json_each(?))')
  .bind(JSON.stringify(guestIds)).all<{phone:string}>()).results
 const people=native.map(row=>JSON.parse(row.data) as Guest)
 const bookings=await db.prepare(`SELECT b.value->>'$.sevenRooms.scope' AS scope,b.value->>'$.sevenRooms.sourceId' AS sourceId
  FROM pm_state, json_each(pm_state.data,'$.bookings') b
  WHERE b.value->'$.sevenRooms' IS NOT NULL AND b.value->>'$.guestId' IN (SELECT value FROM json_each(?))`)
  .bind(JSON.stringify(guestIds)).all<{scope:string;sourceId:string}>()
 const sourceIds=[
  ...people.flatMap(guest=>[
   ...guest.openTable?[openTableGuestKey(guest.openTable.sourceId)]:[],
   ...guest.sevenRooms?[sevenRoomsClientKey(guest.sevenRooms.scope,guest.sevenRooms.sourceId)]:[],
   ...(guest.history??[]).flatMap(visit=>visit.sevenRooms?[sevenRoomsReservationKey(visit.sevenRooms.scope,visit.sevenRooms.sourceId)]:[]),
  ]),
  ...bookings.results.map(row=>sevenRoomsReservationKey(row.scope,row.sourceId)),
 ]
 const hashes=[...new Set([...people,...smsContacts].flatMap(guestIdentityHashes).concat(sourceIds))],at=new Date().toISOString()
 const context=contextWithAuthority(db,actor.id,()=>({sql:"EXISTS(SELECT 1 FROM oa_operators WHERE id=? AND role='owner' AND status='active' AND version=?)",params:[actor.id,owner.version]}))
 context.originalErasurePolicy='withdraw-affected-artifacts'
 const guards:D1Sql[]=native.map(row=>({sql:'INSERT INTO ik_d1_assertions(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM pm_guests WHERE id=? AND version=? AND data=?) THEN 1 ELSE 0 END',params:[row.id,row.version,row.data]}))
 const erased=(id:string):Guest=>({id,name:'Erased guest',email:'',phone:'',notes:'',history:[],erased:true})
 const statements:D1Sql[]=[...extraStatements,...guards,...await guestStateErasure(db,guestIds),
  {sql:'INSERT OR IGNORE INTO pm_erased(identity_hash,erased_at) SELECT value,? FROM json_each(?)',params:[at,JSON.stringify(hashes)]},
  ...native.map(row=>({sql:'UPDATE pm_guests SET version=version+1,data=? WHERE id=?',params:[canonicalJson(erased(row.id)),row.id]})),
  {sql:'DELETE FROM pm_import_guest_revisions WHERE guest_id IN (SELECT value FROM json_each(?))',params:[JSON.stringify(guestIds)]}]
 const selected=new Set(people.flatMap(guest=>[guest.id,guest.email,guest.phone].filter(Boolean)))
 const related={source:(record:any)=>{const payload=record.payload;return payload&&typeof payload==='object'&&!Array.isArray(payload)&&(selected.has(payload.id)||guestIdentityHashes(payload).some(hash=>hashes.includes(hash)))},original:(bytes:Uint8Array,artifact:{name:string})=>{try{return parseOriginal(bytes,artifact.name,selected,hashes)}catch{return false}}}
 for(let page=await upgradeD1ImportErasureIndex(context);!page.complete;page=await upgradeD1ImportErasureIndex(context));
 const result=await eraseD1ImportTarget('guest',guestIds[0],statements,context,related)
 return {erasedRecords:result.erasedRecords,identityHashes:hashes}
}

function parseOriginal(bytes:Uint8Array,artifact:string,selected:Set<string>,hashes:string[]){
 // The kit withdraws the whole source CSV when a row matches the erased guest.
 const [header,...rows]=parseCsv(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
 const matches=(id:string,email:string,phone:string)=>selected.has(id)||guestIdentityHashes({email,phone}).some(hash=>hashes.includes(hash))
 if(artifact===TABLEIN.artifact)return rows.some(({cells})=>matches(importedGuestId(cells[0]),cells[2],cells[3]))
 if(artifact===RESY.artifact&&header){
  const columns=resyColumns(header.cells)
  return rows.some(({cells})=>{const {id,email,phone}=resyIdentity(cells,columns);return matches(id,email,phone)})
 }
 if(artifact===OPENTABLE.artifact&&header){
  const columns=openTableColumns(header.cells)
  return rows.some(({cells})=>{
   const {id}=openTableIdentity(cells,columns)
   const {emails,phones}=openTableContacts(cells,columns)
   return selected.has(id)||emails.some(email=>matches(id,email,''))||phones.some(phone=>matches(id,'',phone))
  })
 }
 return false
}
