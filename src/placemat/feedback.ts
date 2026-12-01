import {fail,id,text,Problem,type Actor} from './model'
import {atomic,activeAssignee,assigneeFence,caseView,liveFences,liveVisit,managerAuthority,managerFence,messages,ownerAuthority,ownerFence,publicView,returnVisit,settingsRow,tokenContext,unavailable,type FeedbackContext,type FeedbackVisit} from './feedback-store'
import {hash,load} from './store'
import type {dinerBookingProof} from './diner-accounts'

export async function readFeedback(db:D1Database,actor:Actor){
 await managerAuthority(db,actor)
 const [settings,staff,rows,{state}]=await Promise.all([settingsRow(db),db.prepare("SELECT id,display_name AS name,role FROM oa_operators WHERE status='active' AND role IN ('owner','admin') ORDER BY display_name,id").all<{id:string;name:string;role:string}>(),db.prepare(`SELECT v.*,g.data AS guest_data,EXISTS(SELECT 1 FROM pm_feedback_diner d WHERE d.visit_id=v.id) AS private_consent,
  EXISTS(SELECT 1 FROM pm_feedback_credentials c WHERE c.visit_id=v.id AND c.expires_at>?) AS email_consent
  FROM pm_feedback_visits v LEFT JOIN pm_guests g ON g.id=v.guest_id ORDER BY v.created_at DESC,v.id`).bind(new Date().toISOString()).all<FeedbackVisit&{guest_data:string|null;private_consent:number;email_consent:number}>(),load(db)])
 const assignee=staff.results.find(s=>s.id===settings?.recovery_assignee_id)
 const visits=await Promise.all(rows.results.map(async v=>{
  const guest=v.guest_data?JSON.parse(v.guest_data):null,visible=guest&&!guest.erased
  const canEmailReply=!!(visible&&settings?.enabled&&v.email_consent&&!v.withdrawn_at)
  return {id:v.id,bookingId:v.booking_id,guestId:v.guest_id,guestName:visible?guest.name:'Erased guest',
   visitDate:v.visit_date,rating:v.rating,comment:visible?v.comment:'',inviteState:v.invite_state,withdrawn:!!v.withdrawn_at,
   canEmailReply,canDraftReturn:!!(visible&&!v.withdrawn_at&&(v.private_consented_at?v.private_consent:canEmailReply)),returnVisit:visible?returnVisit(state,v):null,
   case:await caseView(db,v),messages:visible?await messages(db,v.id):[]}
 }))
 return {settings:{enabled:!!settings?.enabled,publicReviewUrl:settings?.public_review_url??'',recoveryAssigneeId:settings?.recovery_assignee_id??(actor.role==='owner'?actor.id:''),recoveryAssigneeName:assignee?.name??(actor.role==='owner'?actor.name:''),slaHours:48},venueTimezone:state.venue.timezone,staff:staff.results,visits}
}
export async function saveFeedbackSettings(db:D1Database,actor:Actor,p:any,venueOrigin?:string){
 await ownerAuthority(db,actor)
 if(typeof p.enabled!=='boolean'||typeof p.publicReviewUrl!=='string'||Object.keys(p).some(k=>!['enabled','publicReviewUrl','recoveryAssigneeId'].includes(k)))fail(400,'Supply feedback consent settings and a public review URL.')
 let url=p.publicReviewUrl.trim()
 if(url){try{const parsed=new URL(url);if(parsed.protocol!=='https:'||venueOrigin&&parsed.origin===new URL(venueOrigin).origin||parsed.username||parsed.password||parsed.hash||parsed.href.length>1500)throw new Error();url=parsed.href}catch{fail(400,'Use an external HTTPS public review URL without credentials or a fragment.')}}
 if(p.enabled&&!url)fail(400,'Set the public review URL before enabling feedback.')
 const current=await settingsRow(db),assigneeId=p.recoveryAssigneeId===undefined?current?.recovery_assignee_id??actor.id:text(p.recoveryAssigneeId,'Recovery assignee',100)
 if(!await activeAssignee(db,assigneeId))fail(409,'Assign recovery to a current venue manager.')
 await atomic(db,[ownerFence(db,actor.id),assigneeFence(db,assigneeId),db.prepare('INSERT INTO pm_feedback_settings(id,enabled,owner_id,public_review_url,recovery_assignee_id,updated_at) VALUES(1,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET enabled=excluded.enabled,owner_id=excluded.owner_id,public_review_url=excluded.public_review_url,recovery_assignee_id=excluded.recovery_assignee_id,updated_at=excluded.updated_at').bind(p.enabled?1:0,actor.id,url,assigneeId,new Date().toISOString()),...!p.enabled?[db.prepare('DELETE FROM pm_feedback_credentials')]:[]])
 return readFeedback(db,actor)
}
export async function readPublicFeedback(db:D1Database,p:any){return publicView(db,await tokenContext(db,p))}
export async function submitFeedback(db:D1Database,p:any){
 const c=await tokenContext(db,p)
 if(Object.keys(p).some(k=>!['token','rating','comment'].includes(k)))fail(400,'Supply the visit token, rating and comment only.')
 const comment=feedbackComment(p)
 if(c.visit.rating!==null){if(c.visit.rating!==p.rating||c.visit.comment!==comment)fail(409,'This visit already has feedback. Use the reply thread to add information.');return publicView(db,c)}
 const assignment=await recoveryAssignment(db,p.rating,c.settings.owner_id,c.settings.recovery_assignee_id)
 await atomic(db,[...liveFences(db,c),...ratingStatements(db,c.visit.id,p.rating,comment,assignment)])
 return publicView(db,await liveVisit(db,c.visit.id))
}
export async function publicFeedbackReply(db:D1Database,p:any){
 const c=await tokenContext(db,p),message=text(p.message,'Reply',4000)
 if(Object.keys(p).some(k=>!['token','message'].includes(k)))fail(400,'Supply the visit token and reply only.')
 await recordGuestReply(db,c.visit,message,liveFences(db,c))
 return publicView(db,await liveVisit(db,c.visit.id))
}
export async function withdrawFeedback(db:D1Database,p:any){
 const c=await tokenContext(db,p)
 await withdrawThread(db,c.visit.id,liveFences(db,c))
 return {withdrawn:true}
}
export async function assignFeedback(db:D1Database,actor:Actor,p:any){
 await managerAuthority(db,actor)
 const visitId=text(p.visitId,'Visit',100),assigneeId=text(p.assigneeId,'Recovery assignee',100),dueAt=text(p.dueAt,'Recovery deadline',100)
 if(!Number.isFinite(Date.parse(dueAt)))fail(400,'Choose a valid recovery deadline.')
 const row=await db.prepare("SELECT id FROM pm_feedback_visits WHERE id=? AND case_state='open'").bind(visitId).first()
 if(!row)fail(409,'Choose an open recovery case.')
 if(!await activeAssignee(db,assigneeId))fail(409,'Choose a current venue manager.')
 await atomic(db,[managerFence(db,actor),assigneeFence(db,assigneeId),db.prepare("INSERT INTO pm_assertions(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM pm_feedback_visits WHERE id=? AND case_state='open') THEN 1 ELSE 0 END").bind(visitId),db.prepare('UPDATE pm_feedback_visits SET assignee_id=?,assigned_by=?,assigned_at=?,due_at=? WHERE id=?').bind(assigneeId,actor.id,new Date().toISOString(),new Date(dueAt).toISOString(),visitId)])
 return readFeedback(db,actor)
}
export async function closeFeedback(db:D1Database,actor:Actor,p:any){
 await managerAuthority(db,actor)
 const visitId=text(p.visitId,'Visit',100),outcome=text(p.outcome,'Closure outcome',2000),v=await db.prepare('SELECT * FROM pm_feedback_visits WHERE id=?').bind(visitId).first<FeedbackVisit>()
 if(!v||v.case_state!=='open'||!v.assignee_id||!await activeAssignee(db,v.assignee_id))fail(409,'An open case needs a current recovery assignee before closure.')
 const {state,version}=await load(db)
 const attended=!!returnVisit(state,v!)?.attended
 const replySql=`SELECT id FROM pm_feedback_messages m WHERE visit_id=? AND author='manager' AND
  (state='accepted' OR (state='recorded' AND request_id=? AND (? OR EXISTS(
   SELECT 1 FROM pm_feedback_messages guest WHERE guest.visit_id=m.visit_id AND guest.author='guest' AND guest.at>=m.at))))`
 if(!await db.prepare(replySql).bind(visitId,returnRequest(visitId),Number(attended)).first())fail(409,'Wait for a guest reply to the private invitation, an attended return, or an accepted recovery email before closure.')
 await atomic(db,[managerFence(db,actor),assigneeFence(db,v!.assignee_id!),
  db.prepare(`INSERT INTO pm_assertions(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM pm_feedback_visits WHERE id=? AND case_state='open' AND assignee_id=?)
   AND EXISTS(${replySql}) THEN 1 ELSE 0 END`).bind(visitId,v!.assignee_id,visitId,returnRequest(visitId),Number(attended)),
  ...attended?[db.prepare('INSERT INTO pm_assertions(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM pm_state WHERE id=1 AND version=?) AND EXISTS(SELECT 1 FROM pm_feedback_visits WHERE id=? AND return_booking_id=?) THEN 1 ELSE 0 END').bind(version,visitId,v!.return_booking_id)]:[],
  db.prepare("UPDATE pm_feedback_visits SET case_state='closed',outcome=?,closed_at=?,closed_by=? WHERE id=?").bind(outcome,new Date().toISOString(),actor.id,visitId)])
 return readFeedback(db,actor)
}

const returnRequest=(visitId:string)=>'return:'+visitId
const returnReply=(date:string)=>`Thank you for sharing your feedback about your visit on ${date}. We would like to welcome you back. You can choose an available reservation using the booking link in this conversation.`

function openRecovery(c:{visit:FeedbackVisit}){
 if(c.visit.case_state!=='open'||!c.visit.assignee_id||c.visit.rating===null)fail(409,'Choose an open recovery case with a current assignee.')
 return c.visit.assignee_id!
}
async function returnDraft(c:{visit:FeedbackVisit;booking:FeedbackContext['booking'];permission:string[]}){
 const citations=[
  {source:'Completed booking',reference:c.booking.id,value:c.visit.visit_date},
  {source:'Verified guest rating',reference:c.visit.id,value:c.visit.rating+' out of 5'},
 ]
 if(c.visit.comment)citations.push({source:'Guest’s own feedback',reference:c.visit.id,value:c.visit.comment})
 const message=returnReply(c.visit.visit_date)
 return {id:await hash(JSON.stringify([citations,message,c.permission,c.visit.assignee_id,c.visit.submitted_at,c.visit.assigned_at,c.visit.due_at])),message,citations}
}

export async function draftReturnInvitation(db:D1Database,actor:Actor,p:any){
 await managerAuthority(db,actor)
 const visitId=text(p.visitId,'Visit',100),c=await recoveryContext(db,visitId)
 if(!await activeAssignee(db,openRecovery(c)))fail(409,'Choose a current recovery assignee.')
 return returnDraft(c)
}

export async function postReturnInvitation(db:D1Database,actor:Actor,p:any){
 await managerAuthority(db,actor)
 const visitId=text(p.visitId,'Visit',100),draftId=text(p.draftId,'Reviewed draft',100)
 if(p.approved!==true)fail(400,'Explicitly approve the reviewed return invitation.')
 const c=await recoveryContext(db,visitId),assignee=openRecovery(c),draft=await returnDraft(c)
 if(draft.id!==draftId)fail(409,'The evidence changed. Review a fresh draft before posting.')
 await atomic(db,[...c.fences,managerFence(db,actor),assigneeFence(db,assignee),
  db.prepare("INSERT INTO pm_assertions(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM pm_feedback_visits WHERE id=? AND case_state='open' AND assignee_id=? AND assigned_at=? AND due_at=?) THEN 1 ELSE 0 END").bind(visitId,assignee,c.visit.assigned_at,c.visit.due_at),
  db.prepare("INSERT INTO pm_feedback_messages(id,visit_id,author,actor_id,message,at,state,request_id) VALUES(?,?,'manager',?,?,?,'recorded',?) ON CONFLICT(request_id) DO NOTHING").bind(id(),visitId,actor.id,draft.message,new Date().toISOString(),returnRequest(visitId))])
 return readFeedback(db,actor)
}

function feedbackComment(p:any):string{
 if(!Number.isInteger(p.rating)||p.rating<1||p.rating>5||typeof p.comment!=='string'||p.comment.trim().length>4000)fail(400,'Choose a rating from 1 to 5 and a comment up to 4000 characters.')
 return p.comment.trim()
}

async function recoveryAssignment(db:D1Database,rating:number,ownerId?:string,assigneeId?:string){
 if(rating>2)return null
 const owner=await db.prepare("SELECT id FROM oa_operators WHERE role='owner' AND status='active' ORDER BY id").all<{id:string}>()
 const manager=owner.results.find(o=>o.id===ownerId)??owner.results[0]
 if(!manager)return fail(409,'A current venue owner is required to assign recovery.')
 return {owner:manager.id,assignee:assigneeId&&await activeAssignee(db,assigneeId)?assigneeId:manager.id}
}

function ratingStatements(db:D1Database,visitId:string,rating:number,comment:string,assignment:Awaited<ReturnType<typeof recoveryAssignment>>){
 const now=new Date().toISOString()
 return [
  ...assignment?[ownerFence(db,assignment.owner),assigneeFence(db,assignment.assignee)]:[],
  db.prepare('INSERT INTO pm_assertions(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM pm_feedback_visits WHERE id=? AND rating IS NULL AND withdrawn_at IS NULL) THEN 1 ELSE 0 END').bind(visitId),
  db.prepare('UPDATE pm_feedback_visits SET rating=?,comment=?,submitted_at=?,assignee_id=?,assigned_by=?,assigned_at=?,due_at=?,case_state=? WHERE id=?')
   .bind(rating,comment,now,assignment?.assignee??null,assignment?.owner??null,assignment?now:null,assignment?new Date(Date.parse(now)+48*3600000).toISOString():null,assignment?'open':null,visitId),
 ]
}

async function recordGuestReply(db:D1Database,v:FeedbackVisit,message:string,fences:D1PreparedStatement[]){
 if(v.rating===null||v.case_state==='closed')fail(409,'Submit feedback first; closed recovery threads cannot receive replies.')
 const count=await db.prepare("SELECT COUNT(*) AS n FROM pm_feedback_messages WHERE visit_id=? AND author='guest'").bind(v.id).first<{n:number}>()
 if((count?.n??0)>=50)fail(429,'Contact the venue to continue this conversation.')
 await atomic(db,[...fences,
  db.prepare("INSERT INTO pm_assertions(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM pm_feedback_visits WHERE id=? AND rating IS NOT NULL AND case_state IS NOT 'closed') AND (SELECT COUNT(*) FROM pm_feedback_messages WHERE visit_id=? AND author='guest')<50 THEN 1 ELSE 0 END").bind(v.id,v.id),
  db.prepare("INSERT INTO pm_feedback_messages(id,visit_id,author,message,at,state) VALUES(?,?,'guest',?,?,'recorded')").bind(id(),v.id,message,new Date().toISOString())])
}

async function withdrawThread(db:D1Database,visitId:string,fences:D1PreparedStatement[]){
 await atomic(db,[...fences,
  db.prepare('UPDATE pm_feedback_visits SET withdrawn_at=? WHERE id=?').bind(new Date().toISOString(),visitId),
  db.prepare('DELETE FROM pm_feedback_credentials WHERE visit_id=?').bind(visitId)])
}

type DinerProof=Awaited<ReturnType<typeof dinerBookingProof>>

const dinerConsentSql=`FROM pm_feedback_diner d JOIN pm_feedback_visits v ON v.id=d.visit_id
 JOIN pm_diner_bookings b ON b.account_id=d.account_id AND b.booking_id=v.booking_id AND b.guest_id=v.guest_id
 JOIN pm_diner_accounts a ON a.id=d.account_id
 WHERE v.id=? AND v.withdrawn_at IS NULL`

async function emailThread(db:D1Database,visitId:string){
 try{return await liveVisit(db,visitId)}catch(error){if(error instanceof Problem&&error.status===404)return null;throw error}
}

async function recoveryContext(db:D1Database,visitId:string){
 const [visit,{state,version},consent]=await Promise.all([
  db.prepare('SELECT * FROM pm_feedback_visits WHERE id=?').bind(visitId).first<FeedbackVisit>(),
  load(db),db.prepare('SELECT d.* '+dinerConsentSql).bind(visitId).first<{account_id:string;consented_at:string}>(),
 ])
 const booking=state.bookings.find(b=>b.id===visit?.booking_id&&b.guestId===visit.guest_id&&b.status==='completed')
 if(!visit||!booking)return unavailable()
 if(!consent){
  if(visit.private_consented_at)return unavailable()
  const mail=await liveVisit(db,visitId)
  return {...mail,permission:['email',mail.credential.consent_at],fences:liveFences(db,mail)}
 }
 return {visit,booking,permission:['diner',consent.account_id,consent.consented_at],fences:[
  db.prepare('INSERT INTO pm_assertions(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM pm_state WHERE id=1 AND version=?) AND EXISTS(SELECT 1 '+dinerConsentSql+' AND d.account_id=? AND d.consented_at=?) THEN 1 ELSE 0 END')
   .bind(version,visitId,consent.account_id,consent.consented_at),
 ]}
}

function returnCandidate(source:DinerProof['booking'],candidate:DinerProof['booking'],postedAt:string){
 return candidate.id!==source.id&&candidate.guestId===source.guestId&&Date.parse(candidate.createdAt)>=Date.parse(postedAt)
  &&Date.parse(candidate.startAt)>Date.parse(source.startAt)&&['booked','seated','completed'].includes(candidate.status)
}

export async function dinerFeedback(db:D1Database,action:string,p:any,c:DinerProof,returnProof?:DinerProof){
 if(c.booking.status!=='completed')return unavailable()
 const v=await db.prepare('SELECT * FROM pm_feedback_visits WHERE booking_id=?').bind(c.booking.id).first<FeedbackVisit>()
 if(v&&v.guest_id!==c.guest.id)return unavailable()
 if(v?.withdrawn_at){if(action==='status'||action==='withdraw')return {withdrawn:true};return unavailable()}
 const consent=v&&await db.prepare('SELECT d.account_id '+dinerConsentSql+' AND d.account_id=?').bind(v.id,c.accountId).first()
 const mail=v&&!consent&&await emailThread(db,v.id)
 if(v?.rating!=null&&!consent&&!mail)return unavailable()
 const fences=[...c.fences,...consent?[db.prepare('INSERT INTO pm_assertions(ok) SELECT CASE WHEN EXISTS(SELECT 1 '+dinerConsentSql+' AND d.account_id=?) THEN 1 ELSE 0 END').bind(v!.id,c.accountId)]:mail?liveFences(db,mail):[]]
 const settings=await settingsRow(db)
 const visitDate=v?.visit_date??new Intl.DateTimeFormat('en-CA',{timeZone:c.state.venue.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(c.booking.startAt))
 if(action==='submit'){
  if(p.acknowledged!==true)fail(400,'Agree to receive follow-up in this private feedback thread.')
  const comment=feedbackComment(p)
  if(v?.rating!=null){
   if(v.rating!==p.rating||v.comment!==comment)fail(409,'This visit already has feedback. Use the reply thread to add information.')
  }else{
   const visitId=v?.id??id(),now=new Date().toISOString()
   const assignment=await recoveryAssignment(db,p.rating,settings?.owner_id,settings?.recovery_assignee_id)
   await atomic(db,[...fences,
    ...v?[]:[db.prepare("INSERT INTO pm_feedback_visits(id,booking_id,guest_id,visit_date,invite_state,created_at) VALUES(?,?,?,?,'suppressed',?)").bind(visitId,c.booking.id,c.guest.id,visitDate,now)],
    ...ratingStatements(db,visitId,p.rating,comment,assignment),
    db.prepare('UPDATE pm_feedback_visits SET private_consented_at=? WHERE id=?').bind(now,visitId),
    db.prepare('INSERT INTO pm_feedback_diner(visit_id,account_id,consented_at) VALUES(?,?,?)').bind(visitId,c.accountId,now)])
   return dinerFeedback(db,'status',p,c)
  }
 }
 if(action==='withdraw'){
  if(!v||v.rating===null)return unavailable()
  await withdrawThread(db,v.id,fences)
  return {withdrawn:true}
 }
 if(action==='reply'){
  if(!v)return unavailable()
  await recordGuestReply(db,v,text(p.message,'Reply',4000),fences)
 }
 const thread=v?await messages(db,v.id):[],invitation=thread.find(m=>m.return_invitation)
 const linked=v?returnVisit(c.state,v):null
 const replaceable=!linked||['cancelled','no-show'].includes(linked.status)
 if(action==='link-return'){
  if(!v||!invitation||!returnProof||returnProof.accountId!==c.accountId||!returnCandidate(c.booking,returnProof.booking,invitation.at))fail(409,'Choose a newer return reservation verified in this diner account.')
  if(!replaceable&&linked?.bookingId!==returnProof!.booking.id)fail(409,'This invitation already has a verified return reservation.')
  await atomic(db,[...fences,...returnProof!.fences,
   db.prepare('INSERT INTO pm_assertions(ok) SELECT CASE WHEN EXISTS (SELECT 1 FROM pm_feedback_visits WHERE id=? AND return_booking_id IS ?) THEN 1 ELSE 0 END').bind(v!.id,v!.return_booking_id),
   db.prepare('UPDATE pm_feedback_visits SET return_booking_id=? WHERE id=?').bind(returnProof!.booking.id,v!.id)])
  return dinerFeedback(db,'status',p,c)
 }
 const claimed=invitation&&replaceable
  ?await db.prepare('SELECT return_booking_id FROM pm_feedback_visits WHERE guest_id=? AND id<>? AND return_booking_id IS NOT NULL').bind(c.guest.id,v!.id).all<{return_booking_id:string}>()
  :null
 const claimedIds=new Set(claimed?.results.map(row=>row.return_booking_id))
 const returnOptions=invitation&&replaceable?c.state.bookings.filter(b=>c.verifiedGuestIds.get(b.id)===b.guestId&&!claimedIds.has(b.id)&&returnCandidate(c.booking,b,invitation.at)).map(b=>({id:b.id,startAt:b.startAt})):[]
 const visibleReturn=linked&&c.verifiedGuestIds.get(linked.bookingId)===c.guest.id?linked:null
 return {venueName:c.state.venue.name,venueTimezone:c.state.venue.timezone,bookingId:c.booking.id,visitDate,rating:v?.rating??null,comment:v?.comment??'',messages:thread,case:v?await caseView(db,v):null,publicReviewUrl:settings?.public_review_url??'',withdrawn:false,returnVisit:visibleReturn,canLinkReturn:replaceable,returnOptions}
}
