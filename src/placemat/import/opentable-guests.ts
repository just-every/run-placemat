import { guestIdentityHashes,openTableGuestKey } from './identity'
import { canonicalJson } from './kit'
import { normalizedGuestName } from '../guests'
import type { Guest,GuestFieldProvenance } from '../model'
import type { Report,SourceGuest } from './opentable-csv'

type GuestRow={id:string;version:number;data:string}
export type GuestChange={row:SourceGuest['row'];guest:Guest;prior?:GuestRow;hashes:string[];changed:boolean}

export async function reconcileGuests(db:D1Database,sources:SourceGuest[],report:Report){
 const identities=sources.map(source=>[...guestIdentityHashes(source),openTableGuestKey(source.sourceId)])
 const [{results:rows},{results:erased}]=await Promise.all([
  db.prepare('SELECT id,version,data FROM pm_guests').all<GuestRow>(),
  db.prepare('SELECT identity_hash FROM pm_erased WHERE identity_hash IN (SELECT value FROM json_each(?))').bind(JSON.stringify([...new Set(identities.flat())])).all<{identity_hash:string}>(),
 ])
 const saved=new Map<string,Set<{row:GuestRow;guest:Guest}>>()
 for(const row of rows){
  const guest=JSON.parse(row.data) as Guest,entry={row,guest}
  const keys=[guest.id,...guestIdentityHashes(guest),...(guest.contacts??[]).flatMap(c=>guestIdentityHashes({[c.kind]:c.value}))]
  if(guest.openTable)keys.push(openTableGuestKey(guest.openTable.sourceId))
  for(const key of keys){
   if(!saved.has(key))saved.set(key,new Set())
   saved.get(key)!.add(entry)
  }
 }
 const erasedHashes=new Set(erased.map(row=>row.identity_hash))
 const bySource=new Map<string,GuestChange>(),selected=new Map<string,SourceGuest>()
 const seenSources=new Map<string,SourceGuest>()
 const conflicts=new Set<string>()
 for(const source of sources){
  const prior=seenSources.get(source.sourceId)
  if(prior){
   if(!conflicts.has(source.sourceId))report(prior.row,'error','DUPLICATE_GUEST','This Guest ID appears more than once. Combine its details into one row.')
   report(source.row,'error','DUPLICATE_GUEST','This Guest ID appears more than once. Combine its details into one row.')
   conflicts.add(source.sourceId)
  }
  seenSources.set(source.sourceId,source)
 }
 for(const [index,source] of sources.entries()){
  if(!source.valid||conflicts.has(source.sourceId))continue
  const {row,sourceId,email,phone,name,notes,tags,consentStatus,visitCount}=source
  const guestId='opentable_'+openTableGuestKey(sourceId).slice(0,32),hashes=identities[index]
  const matching=[...new Set([guestId,...hashes].flatMap(key=>[...saved.get(key)??[]]))]
  if(hashes.some(hash=>erasedHashes.has(hash))||matching.some(({guest})=>guest.erased)){
   report(row,'error','ERASED_IDENTITY','This guest was erased. Remove the row and its reservations from the export before importing.');continue
  }
  const current=matching[0],existing=current?.guest
  const emailDiffers=email&&existing?.email&&email!==existing.email.trim().toLowerCase()
  const phoneDiffers=phone&&existing?.phone&&!guestIdentityHashes({phone:existing.phone}).some(hash=>hashes.includes(hash))
  const phoneOnlyMatch=existing&&existing.id!==guestId&&existing.openTable?.sourceId!==sourceId
   &&(!email||existing.email.trim().toLowerCase()!==email)
  const nameDiffers=existing&&normalizedGuestName(existing.name)!==normalizedGuestName(name)
  if(matching.length>1||phoneOnlyMatch&&nameDiffers||existing?.mergedInto||existing?.openTable&&existing.openTable.sourceId!==sourceId||emailDiffers||phoneDiffers){
   report(row,'error','GUEST_IDENTITY_CONFLICT','Contact details match conflicting or merged guest records. Review the guest profiles and correct the Guestbook row.');continue
  }
  const target=existing?.id??guestId,previous=selected.get(target)??hashes.map(hash=>selected.get(hash)).find(Boolean)
  if(previous){
   report(previous.row,'error','SHARED_GUEST_CONTACT','Another Guest ID in this file shares this guest or contact. Consolidate the rows and update reservation Guest IDs.')
   report(row,'error','SHARED_GUEST_CONTACT','Another Guest ID in this file shares this guest or contact. Consolidate the rows and update reservation Guest IDs.')
   bySource.delete(previous.sourceId);continue
  }
  for(const key of [target,...hashes])selected.set(key,source)
  const provenance:GuestFieldProvenance={source:'imported',actor:null,at:null,reference:'opentable:'+sourceId}
  const guest:Guest=existing?structuredClone(existing):{id:target,name,email:'',phone:'',notes:'',provenance:{name:provenance}}
  if(nameDiffers)report(row,'warning','NATIVE_NAME_RETAINED','The matched Placemat profile has a different name. Its current name will be kept.')
  const knownTags=new Map((guest.profile?.tags??[]).map(tag=>[tag.toLowerCase(),tag]))
  for(const tag of tags)if(!knownTags.has(tag.toLowerCase()))knownTags.set(tag.toLowerCase(),tag)
  const combinedTags=[...knownTags.values()]
  const noteAlreadyPresent=guest.notes===notes||guest.notesHistory?.some(entry=>entry.notes===notes)
  const annotation=notes&&!noteAlreadyPresent?[guest.notes,notes].filter(Boolean).join('\n\n'):guest.notes
  if(combinedTags.length>20||annotation.length>4000){
   report(row,'error','GUEST_PROFILE_LIMIT','The combined profile exceeds 20 tags or 4,000 note characters. Review the guest profile and shorten the CSV fields.');continue
  }
  if(tags.length&&combinedTags.length!==(guest.profile?.tags.length??0)){
   const profile=guest.profile??{tags:[],vipLevel:'none',seatingPreference:'',provenance:{}}
   guest.profile={...profile,tags:combinedTags,provenance:{...profile.provenance,tags:provenance}}
  }
  for(const [field,value] of [['email',email],['phone',phone]] as const)if(value&&!guest[field]){
   guest[field]=value;guest.provenance={...guest.provenance,[field]:provenance}
  }
  if(annotation!==guest.notes){
   guest.notes=annotation
   guest.provenance={...guest.provenance,notes:provenance}
   guest.notesHistory=[...guest.notesHistory??[],{notes,provenance}]
  }
  guest.openTable={...guest.openTable,sourceId,...visitCount!==undefined?{visitCount}:{}}
  if(consentStatus)guest.openTable.consentStatus=consentStatus
  else delete guest.openTable.consentStatus
  bySource.set(sourceId,{row,guest,prior:current?.row,hashes,changed:!existing||canonicalJson(guest)!==canonicalJson(existing)})
 }
 return {changes:bySource,versions:rows.map(({id,version})=>({id,version}))}
}

/** Fence the guest set because another import can change identity matches independently of the floor. */
export function guestChanges(db:D1Database,changes:GuestChange[],versions:{id:string;version:number}[]){
 if(!changes.length)return []
 const payload=JSON.stringify(changes.map(({guest,prior,hashes,changed})=>({id:guest.id,data:JSON.stringify(guest),version:prior?.version??null,before:prior?.data??null,hashes,changed})))
 return [
  db.prepare(`WITH expected AS (SELECT value->>'id' AS id,value->>'version' AS version FROM json_each(?))
   INSERT INTO pm_assertions(ok)
   SELECT CASE WHEN (SELECT COUNT(*) FROM pm_guests)=(SELECT COUNT(*) FROM expected)
    AND NOT EXISTS(
     SELECT 1 FROM expected
     LEFT JOIN pm_guests g ON g.id=expected.id AND g.version=expected.version
     WHERE g.id IS NULL
    )
    AND NOT EXISTS(
    SELECT 1 FROM json_each(?) c LEFT JOIN pm_guests g ON g.id=c.value->>'id'
    WHERE (c.value->>'version' IS NULL AND g.id IS NOT NULL)
       OR (c.value->>'version' IS NOT NULL AND (g.id IS NULL OR g.version!=c.value->>'version' OR g.data!=c.value->>'before'))
       OR EXISTS(SELECT 1 FROM pm_erased WHERE identity_hash IN (SELECT value FROM json_each(c.value->'hashes')))
   ) THEN 1 ELSE 0 END`).bind(JSON.stringify(versions),payload),
  db.prepare(`INSERT INTO pm_guests(id,version,data)
   SELECT value->>'id',1,value->>'data' FROM json_each(?) WHERE value->>'changed'=1
   ON CONFLICT(id) DO UPDATE SET version=pm_guests.version+1,data=excluded.data`).bind(payload),
 ]
}
