const $=s=>document.querySelector(s)
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const kind=document.body.dataset.feedbackPage
const token=kind==='public'?location.hash.slice(1):''
const bookingId=kind==='public'&&!token?new URLSearchParams(location.search).get('booking'):''
const dinerToken=bookingId&&sessionStorage.getItem('placemat-diner-session')
let view,saving=Promise.resolve()
const drafts=new Map()
const notice=(message,error=false)=>{const el=$('#notice');el.textContent=message;el.dataset.kind=error?'error':'info';el.setAttribute('role',error?'alert':'status')}
async function api(path,body){
 const response=await fetch(path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json'},credentials:kind==='public'?'omit':'same-origin',...(body===undefined?{}:{body:JSON.stringify(body)})})
 const data=await response.json()
 if(!response.ok)throw Object.assign(Error(data.error||'The request could not be completed. Please try again.'),{status:response.status})
 return data
}
const owner=(path,body)=>api('/api/feedback'+path,body)
const guest=(path,body={})=>bookingId
 ?api('/api/public/diner/feedback'+path,{...body,bookingId,token:dinerToken})
 :api('/api/public/feedback'+path,{...body,token})
const date=value=>!value?'Not set':/^\d{4}-\d{2}-\d{2}$/.test(value)?new Date(value+'T12:00:00').toLocaleDateString(undefined,{dateStyle:'medium'}):new Date(value).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})
const returnTime=value=>new Date(value).toLocaleString(undefined,{timeZone:view.venueTimezone,dateStyle:'medium',timeStyle:'long'})
const localInput=value=>{if(!value)return '';const d=new Date(value);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)}
const mailState=state=>({accepted:'Provider accepted; mailbox delivery unconfirmed',delivered:'Delivery confirmed',unconfirmed:'Mailbox delivery unconfirmed',pending:'Awaiting provider acceptance',recorded:'Recorded',suppressed:'Recorded',sent:'Mailbox delivery unconfirmed',failed:'Send failed',withdrawn:'Consent withdrawn',queued:'Queued',ineligible:'Not eligible'}[state]||state||'Not sent')
const messages=items=>(items||[]).map(m=>`<div class="feedback-message"><strong>${m.author==='guest'?'Guest':'Restaurant'}</strong><p>${esc(m.message)}</p><p class="feedback-meta">${esc(date(m.at))} · ${m.return_invitation?'Private return invitation':esc(mailState(m.state))}</p></div>`).join('')||'<p class="help">No messages yet.</p>'
function reviewInvitation(url){
 try{if(new URL(url).protocol!=='https:')return ''}catch{return ''}
 return `<section class="panel" id="public-review-invitation"><h2>Share a public review</h2><p>You’re welcome to share your experience publicly, whatever your rating.</p><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Leave a public review</a></section>`
}
function returnVisitSummary(visit){
 if(!visit)return ''
 const status=visit.attended?'Attended':({booked:'Booked',cancelled:'Cancelled','no-show':'No-show'}[visit.status]||visit.status)
 return `<p><strong>Return visit · ${esc(status)}</strong> · ${esc(returnTime(visit.startAt))}</p>`
}
function guestReturn(){
 const summary=returnVisitSummary(view.returnVisit)
 if(view.canLinkReturn===false)return summary
 if(!view.messages.some(m=>m.return_invitation))return ''
 const verifyLink='/diner?booking='+encodeURIComponent(view.bookingId)
 const options=view.returnOptions||[]
 return `${summary}<section class="feedback-case"><h3>Return invitation</h3><p><a href="/book">Find a return reservation</a></p>${options.length?`<form id="link-return"><label>Verified return reservation<select name="returnBookingId" required><option value="">Choose a reservation</option>${options.map(b=>`<option value="${esc(b.id)}">${esc(returnTime(b.startAt))} · ${esc(b.id)}</option>`).join('')}</select></label><button type="submit">Link return reservation</button></form>`:`<p>After booking, verify the new reservation in <a href="${bookingId?'/diner':verifyLink}">your diner account</a>, then open this visit’s private feedback to link it.</p>`}</section>`
}
function withdrawnView(){
 $('#feedback-content').innerHTML='<section class="panel"><h2>Consent withdrawn</h2><p>You will not receive further feedback messages for this visit.</p></section>'
}
function publicView(){
 if(view.withdrawn){withdrawnView();return}
 $('#feedback-intro').textContent=`${view.venueName} · ${date(view.visitDate)}`
 const rated=view.rating!==null&&view.rating!==undefined
 $('#feedback-content').innerHTML=reviewInvitation(view.publicReviewUrl)+`<p><a href="${bookingId?'/reviews?booking='+encodeURIComponent(bookingId):'/reviews'}" ${token?'data-review-invitation':''}>Publish a separate verified Placemat review</a></p>`+`<section class="panel"><h2>${rated?'Your feedback':'Tell us about your visit'}</h2>${rated?`<p><strong>${esc(view.rating)} out of 5</strong></p><p class="feedback-comment">${esc(view.comment)}</p><p class="help">Your response is recorded for this visit.</p>`:`<form id="feedback-survey"><fieldset><legend>Overall rating</legend><div class="rating-options">${[1,2,3,4,5].map(n=>`<label><input type="radio" name="rating" value="${n}" required aria-label="${n} out of 5">${n}</label>`).join('')}</div></fieldset><label>What would you like us to know?<textarea name="comment" maxlength="4000" rows="4"></textarea></label>${bookingId?'<label class="check-label"><input name="acknowledged" type="checkbox" required> The restaurant may follow up with me in this private feedback thread.</label>':''}<button type="submit">Send feedback</button></form>`}</section>${rated?`<section class="panel" id="guest-conversation"><div class="split-heading"><h2>Conversation</h2><button class="secondary" type="button" data-refresh>Refresh</button></div>${view.case?`<p class="feedback-case">${view.case.state==='closed'?`Follow-up closed · ${esc(view.case.outcome)}`:'The restaurant is following up on your visit.'}</p>`:''}${messages(view.messages)}${guestReturn()}${view.case?.state==='closed'?'<p class="help">This follow-up is closed.</p>':`<form id="guest-reply"><label>Message to the restaurant<textarea name="message" required maxlength="4000" rows="3"></textarea></label><button type="submit">Send message</button></form>`}</section>`:''}${rated||!bookingId?'<details><summary>Feedback consent</summary><p>Withdrawing consent stops further feedback messages for this visit and closes this private thread.</p><button class="secondary" type="button" id="withdraw-feedback">Withdraw feedback consent</button></details>':''}`
}
const staffOptions=selected=>(view.staff||[]).map(s=>`<option value="${esc(s.id)}"${s.id===selected?' selected':''}>${esc(s.name)} · ${esc(s.role)}</option>`).join('')
function caseView(v){
 const c=v.case
 if(!c)return ''
 return `<section class="feedback-case"><h3>${c.state==='closed'?'Follow-up closed':c.overdue?'Follow-up overdue':'Follow-up assigned'}</h3><p>Owner: ${esc(c.assigneeName)} · Due ${esc(date(c.dueAt))}</p>${c.state==='closed'?`<p>Outcome: ${esc(c.outcome)}</p>`:`<details><summary>Reassign follow-up</summary><form data-feedback-action="assign" data-visit="${esc(v.id)}"><label>Follow-up owner<select name="assigneeId" required>${staffOptions(c.assigneeId)}</select></label><label>Due by<input name="dueAt" type="datetime-local" value="${esc(localInput(c.dueAt))}" required></label><button type="submit">Update assignment</button></form></details>`}</section>`
}
function returnInvitation(v){
 if(!v.canDraftReturn||v.case?.state!=='open'||v.messages.some(m=>m.return_invitation))return ''
 const draft=drafts.get(v.id)
 if(!draft)return `<form data-feedback-action="return/draft" data-visit="${esc(v.id)}"><button type="submit">Review return invitation</button></form>`
 return `<section class="feedback-case"><h3>Return invitation draft</h3><p>${esc(draft.message)}</p><ul>${draft.citations.map(c=>`<li><strong>${esc(c.source)}</strong> · ${esc(c.value)} <span>(${esc(c.reference)})</span></li>`).join('')}</ul><form data-feedback-action="return/post" data-visit="${esc(v.id)}"><button type="submit">Approve and post invitation</button></form></section>`
}
function managerActions(v){
 if(v.withdrawn)return '<p class="help">Consent withdrawn. Further feedback messages are stopped.</p>'
 if(v.case?.state==='closed')return `<p class="help">Closed · ${esc(v.case.outcome)}</p>`
 if(v.case?.state!=='open')return '<p class="help">No recovery case is open for this visit.</p>'
 const canClose=v.messages.some(m=>m.author==='manager'&&(m.state==='accepted'||
  m.return_invitation&&(v.returnVisit?.attended||v.messages.some(reply=>reply.author==='guest'&&reply.at>=m.at))))
 return returnInvitation(v)+
  (v.canEmailReply?`<form data-feedback-action="reply" data-visit="${esc(v.id)}"><label>Reply to ${esc(v.guestName)}<textarea name="message" maxlength="4000" rows="3" required></textarea></label><button type="submit">Send reply</button></form>`:'')+
  `<details><summary>Close follow-up</summary><form data-feedback-action="close" data-visit="${esc(v.id)}"><label>Resolution outcome<textarea name="outcome" required maxlength="2000" rows="3"></textarea></label><p class="help">Close after a guest replies to the invitation, attends a linked return visit, or the provider accepts a recovery email.</p><button type="submit"${canClose?'':' disabled'}>Close follow-up</button></form></details>`
}
function manageView(){
 const open=new Set([...document.querySelectorAll('[data-feedback-visit][open]')].map(el=>el.dataset.feedbackVisit))
 $('#feedback-content').innerHTML=`<div class="feedback-actions"><button class="secondary" type="button" data-refresh>Refresh feedback</button><p class="help">${view.visits.length} completed visit${view.visits.length===1?'':'s'}</p></div>`+(view.visits.map(v=>`<details class="feedback-visit" data-feedback-visit="${esc(v.id)}"${open.has(v.id)?' open':''}><summary><strong>${esc(v.guestName)}</strong><span>${esc(date(v.visitDate))} · ${v.rating==null?'Awaiting response':`${esc(v.rating)} out of 5`} · Survey: ${v.inviteState==='suppressed'?'No email sent':esc(mailState(v.inviteState))}${v.withdrawn?' · Consent withdrawn':''}</span>${v.case?`<span class="badge">${v.case.state==='closed'?'Closed':v.case.overdue?'Overdue':'Follow-up assigned'}</span>`:''}</summary><div><p class="feedback-comment">${esc(v.comment)}</p>${caseView(v)}<h3>Conversation</h3>${messages(v.messages)}${returnVisitSummary(v.returnVisit)}${managerActions(v)}</div></details>`).join('')||'<section class="panel"><h2>No completed visits with feedback yet</h2><p>Verified feedback and consented surveys will appear here.</p></section>')
}
function settingsView(){
 const form=$('#feedback-settings');form.elements.enabled.checked=view.settings.enabled
 form.elements.publicReviewUrl.value=view.settings.publicReviewUrl||''
 form.elements.recoveryAssigneeId.innerHTML=staffOptions(view.settings.recoveryAssigneeId)
 $('#settings-state').textContent='Saved'
}
async function refresh(){
 view=kind==='public'?await guest('/status'):await owner('')
 if(kind==='public')publicView();else if(kind==='manage')manageView();else settingsView()
 notice('')
}
const run=fn=>async event=>{event.preventDefault();const button=event.submitter||event.target.closest('button');if(button)button.disabled=true;try{await fn(event)}catch(error){notice(error.message,true)}finally{if(button?.isConnected)button.disabled=false}}
document.addEventListener('submit',run(async event=>{
 const form=event.target,p=Object.fromEntries(new FormData(form))
 if(form.id==='feedback-survey'){await guest('/submit',{rating:Number(p.rating),comment:p.comment,...bookingId?{acknowledged:p.acknowledged==='on'}:{}});await refresh();notice('Thank you. Your feedback has been recorded.')}
 else if(form.id==='link-return'){await guest('/link-return',{returnBookingId:p.returnBookingId});await refresh();notice('Return reservation linked.')}
 else if(form.id==='guest-reply'){await guest('/reply',{message:p.message});await refresh();notice('Message recorded for the restaurant.')}
 else if(form.dataset.feedbackAction){
  const action=form.dataset.feedbackAction,visitId=form.dataset.visit
  if(action==='return/draft'){
   drafts.set(visitId,await owner('/return/draft',{visitId}))
   manageView()
   $('[data-feedback-action="return/post"][data-visit="'+CSS.escape(visitId)+'"] button')?.focus()
   notice('Review the draft and its sources before posting.');return
  }
  if(action==='return/post'){
   const draft=drafts.get(visitId)
   drafts.delete(visitId)
   try{await owner('/return/post',{visitId,draftId:draft.id,approved:true})}
   finally{await refresh()}
   notice('Return invitation posted in the private conversation.');return
  }
  const requestId=action==='reply'?(form.dataset.requestId||=crypto.randomUUID()):undefined
  await owner('/'+action,{...p,visitId:form.dataset.visit,...requestId?{requestId}:{},...action==='assign'?{dueAt:new Date(p.dueAt).toISOString()}:{}})
  await refresh();notice(action==='reply'?'Reply recorded. See provider status in the conversation.':action==='close'?'Follow-up closed.':'Assignment updated.')
 }
}))
document.addEventListener('click',event=>{
 if(event.target.closest('[data-review-invitation]')){event.preventDefault();location.assign('/reviews#'+encodeURIComponent(token));return}
 if(!event.target.closest('[data-refresh],#withdraw-feedback'))return
 return run(async event=>{
 if(event.target.closest('[data-refresh]')){drafts.clear();await refresh()}
 else if(event.target.closest('#withdraw-feedback')){await guest('/withdraw');withdrawnView();notice('Feedback consent withdrawn.')}
 })(event)
})
if(kind==='settings'){
 $('#feedback-settings').addEventListener('change',()=>{
  const form=$('#feedback-settings'),state=$('#settings-state')
  if(!form.reportValidity()){state.textContent='Enter a valid HTTPS review URL.';return}
  const changes={enabled:form.elements.enabled.checked,publicReviewUrl:form.elements.publicReviewUrl.value.trim(),recoveryAssigneeId:form.elements.recoveryAssigneeId.value}
  state.textContent='Saving…'
  saving=saving.catch(()=>{}).then(async()=>{await owner('/settings',changes);state.textContent='Saved'}).catch(error=>{state.textContent=error.message;notice('Settings could not be saved. Your values are still here.',true)})
 })
}
function dinerAccessLink(){
 $('#feedback-content').innerHTML=`<p><a href="/diner?booking=${encodeURIComponent(bookingId)}">Open your diner account to verify this booking</a></p>`
}
if(bookingId&&!dinerToken){
 dinerAccessLink()
 notice('A verified diner session is required for this feedback thread.',true)
}else if(kind==='public'&&!token&&!bookingId)notice('Open the private feedback link from your invitation to share your visit.',true)
else refresh().catch(error=>{
 if(bookingId&&error.status===404)dinerAccessLink()
 notice(error.message,true)
})
