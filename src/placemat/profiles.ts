import { fail,text,type Actor,type CompletedVisitEvidence,type Guest,type GuestFieldProvenance,type GuestProfile,type Proposal,type State } from './model'

export type GuestProfileUpdate = { tags?:string[]; vipLevel?:GuestProfile['vipLevel']; seatingPreference?:string; notes?:string }
type RegularTagPlan = { guestId:string; tag:'Regular'; visits:CompletedVisitEvidence[] }
const blankProfile=():GuestProfile=>({tags:[],vipLevel:'none',seatingPreference:'',provenance:{}})
const regularTag='Regular'

async function profileRow(db:D1Database,guestId:string){
 const row=await db.prepare('SELECT version,data FROM pm_guests WHERE id=?').bind(guestId).first<{version:number;data:string}>()
 if(!row)fail(404,'Guest not found.')
 const guest:Guest=JSON.parse(row!.data)
 if(guest.erased||guest.mergedInto)fail(409,'An erased or merged guest cannot be edited.')
 return {...row!,guest}
}

function profileWrite(db:D1Database,row:Awaited<ReturnType<typeof profileRow>>,version:number){
 const {guest}=row
 return {guest,previous:JSON.parse(row.data) as Guest,statements:[
  db.prepare('INSERT INTO pm_assertions(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM pm_guests WHERE id=? AND version=? AND data=?) AND EXISTS(SELECT 1 FROM pm_state WHERE id=1 AND version=?) THEN 1 ELSE 0 END').bind(guest.id,row.version,row.data,version),
  db.prepare('UPDATE pm_guests SET data=?,version=version+1 WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM pm_state WHERE id=1 AND version=?)').bind(JSON.stringify(guest),guest.id,row.version,version),
 ]}
}

function regularPlan(state:State,guest:Guest):RegularTagPlan {
 const tags=guest.profile?.tags??[]
 if(tags.some(tag=>tag.toLowerCase()==='regular'))fail(409,'This guest already has a Regular tag.')
 if(tags.length>=20)fail(409,'This guest profile has no room for another tag.')
 const visits=state.bookings.filter(b=>b.guestId===guest.id&&b.status==='completed')
  .sort((a,b)=>b.startAt.localeCompare(a.startAt)||a.id.localeCompare(b.id))
  .slice(0,2).map(b=>({bookingId:b.id,startAt:b.startAt}))
 if(visits.length<2)fail(409,'A Regular tag requires two completed Placemat visits.')
 return {guestId:guest.id,tag:regularTag,visits}
}

export async function prepareRegularTag(db:D1Database,state:State,guestId:unknown){
 return regularPlan(state,(await profileRow(db,text(guestId,'Guest'))).guest)
}

export async function decideRegularTag(db:D1Database,state:State,proposal:Proposal,actor:Actor,version:number,now:string,undo:boolean){
 if(actor.agent||actor.deviceId||!['owner','admin'].includes(actor.role))fail(403,'A personal venue manager must decide Regular tags.')
 const plan:RegularTagPlan=proposal.plan
 const row=await profileRow(db,plan.guestId)
 const profile=row.guest.profile??blankProfile()
 if(undo){
  // A staff removal or replacement detaches the evidence, so undo cannot remove their tag.
  if(profile.regularTagEvidence?.proposalId!==proposal.id)return
  profile.tags=profile.tags.filter(tag=>tag!==regularTag)
  delete profile.regularTagEvidence
 }else{
  const current=regularPlan(state,row.guest)
  const unchanged=plan.visits.every(visit=>state.bookings.some(b=>b.id===visit.bookingId&&b.guestId===plan.guestId&&b.status==='completed'&&b.startAt===visit.startAt))
  if(plan.tag!==current.tag||plan.visits.length!==current.visits.length||!unchanged)fail(409,'The completed visits changed. Prepare and review a new Regular tag.')
  profile.tags.push(regularTag)
  profile.regularTagEvidence={proposalId:proposal.id,approvedBy:actor.id,approvedAt:now,visits:plan.visits}
 }
 row.guest.profile=profile
 return profileWrite(db,row,version)
}

/** Private guest fields stay in pm_guests and share the guest-note authority. */
export async function updateGuestProfile(db:D1Database,guestId:string,payload:GuestProfileUpdate,actor:Actor,version:number,now:string){
 if(actor.agent||!['owner','admin'].includes(actor.role))fail(403,'A venue manager is required.')
 if(!payload||typeof payload!=='object'||Array.isArray(payload))fail(400,'Guest profile fields are required.')
 const row=await profileRow(db,guestId),{guest}=row
 const origin:GuestFieldProvenance={source:'staff-observed',actor:actor.id,at:now}
 const profile=guest.profile??blankProfile()
 let profileSupplied=false
 if(Object.hasOwn(payload,'tags')){
  if(!Array.isArray(payload.tags)||payload.tags.length>20||payload.tags.some(tag=>typeof tag!=='string'||!tag.trim()||tag.trim().length>40))fail(400,'Use up to 20 unique tags of 1–40 characters.')
  const tags=payload.tags!.map(tag=>tag.trim())
  if(new Set(tags.map(tag=>tag.toLowerCase())).size!==tags.length)fail(400,'Tags must be unique.')
  if(JSON.stringify(tags)!==JSON.stringify(profile.tags)){profile.tags=tags;profile.provenance.tags=origin}
  if(!tags.includes(regularTag))delete profile.regularTagEvidence
  profileSupplied=true
 }
 if(Object.hasOwn(payload,'vipLevel')){
  if(!['none','regular','vip'].includes(payload.vipLevel as string))fail(400,'Choose none, regular or vip.')
  if(profile.vipLevel!==payload.vipLevel){profile.vipLevel=payload.vipLevel!;profile.provenance.vipLevel=origin}
  profileSupplied=true
 }
 if(Object.hasOwn(payload,'seatingPreference')){
  if(typeof payload.seatingPreference!=='string'||payload.seatingPreference.length>500)fail(400,'Seating preference must be at most 500 characters.')
  if(profile.seatingPreference!==payload.seatingPreference){profile.seatingPreference=payload.seatingPreference!;profile.provenance.seatingPreference=origin}
  profileSupplied=true
 }
 if(profileSupplied)guest.profile=profile
 if(Object.hasOwn(payload,'notes')){
  if(typeof payload.notes!=='string'||payload.notes.length>4000)fail(400,'Notes must be at most 4000 characters.')
  if(guest.notes!==payload.notes){
   // Preserve a dated prior note if it predates the history mechanism. Unknown
   // legacy sources remain unknown rather than acquiring today's timestamp.
   const previous=guest.provenance?.notes
   const history=guest.notesHistory??[]
   if(previous?.at&&!history.some(entry=>entry.notes===guest.notes&&entry.provenance.at===previous.at&&entry.provenance.actor===previous.actor))history.push({notes:guest.notes,provenance:previous})
   guest.notes=payload.notes!
   guest.provenance={...guest.provenance,notes:origin}
   history.push({notes:guest.notes,provenance:origin})
   guest.notesHistory=history
  }
 }
 return profileWrite(db,row,version)
}
