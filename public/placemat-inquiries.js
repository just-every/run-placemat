import {requestSummary} from './placemat-requests.js'
export function renderInquiries({root,state,people,actor,guest,api,esc,field,select,time,localTime,instant,canEdit,onChange}){
 const host=actor.role==='host'&&!actor.agent&&!actor.deviceId;
 if(!canEdit&&!host){root.textContent='A venue manager or assigned host handles group inquiries.';return}
 const owner=id=>people.find(p=>p.id===id)?.displayName||(id===actor.id?actor.name:'Former team member');
 const assignees=people.filter(p=>p.status==='active'&&(['owner','admin'].includes(p.role)||p.role==='member'&&state.hostIds?.includes(p.id))).map(p=>[p.id,p.displayName]);
 const replyForm=`<form data-inquiry-command="inquiry.reply"><div class="form-grid">${field('Reply on guest page','message','text','','required maxlength="2000"')}<p class="help">Replies appear on the guest’s private page.</p><button>Post reply</button></div></form>`;
 function managerForms(i){
  const services=state.services.filter(s=>s.status==='published'&&!s.closedAt).map(s=>[s.id,s.name]);
  const arrival=i.offer?.startAt||i.requestedStartAt||state.services.find(s=>s.id===i.serviceId)?.startAt||state.services[0]?.startAt||new Date().toISOString();
  return `<form data-inquiry-command="inquiry.assign"><div class="form-grid">${select('Inquiry owner','ownerId',assignees,i.ownerId)}${field('Reply due (venue time)','replyDueAt','datetime-local',localTime(i.replyDueAt),'required')}<button>Assign inquiry</button></div></form>
    ${services.length?`<form data-inquiry-command="inquiry.reply"><div class="form-grid">${field('Offer message','message','text','','required maxlength="2000"')}${select('Offer service','serviceId',services,i.serviceId||'')}${field('Offered arrival (venue time)','startAt','datetime-local',localTime(arrival),'required')}<p class="help">The exact offer preserves required area/access and previews a fitting turn.</p><button>Post exact offer</button></div></form>`:'<p class="help">Publish a service before making an exact offer.</p>'}
    ${i.offer&&i.acceptedOfferVersion===i.offer.version?'<form data-inquiry-command="inquiry.convert"><button>Convert accepted offer</button></form>':''}
    <form data-inquiry-command="inquiry.close"><button class="secondary">Close inquiry</button></form>`;
 }
 root.innerHTML=(state.inquiries||[]).slice().reverse().map(i=>`<article class="card" data-inquiry-id="${esc(i.id)}">
   <h3>${esc(guest(i.guestId)?.name||'Erased guest')} · ${i.partySize} guests</h3>
   <p>${esc(i.status)} · Owner: ${esc(owner(i.ownerId))}<br>Reply due: ${esc(time(i.replyDueAt))}${i.requestedStartAt?`<br>Requested arrival: ${esc(time(i.requestedStartAt))}`:''}</p>
   <p>Required area: ${esc(i.requiredArea||'Any available')}<br>Required access: ${esc(i.requiredAccessTags.join(', ')||'None recorded')}</p>
   ${requestSummary(i.requests,esc)}
   ${i.messages.map(m=>`<p><strong>${m.author==='venue'?'Venue':'Guest'}</strong> · ${esc(time(m.at))}<br>${esc(m.message)}</p>`).join('')}
   ${i.offer?`<h4>Exact offer ${i.offer.version}</h4><p>${esc(time(i.offer.startAt))} to ${esc(time(i.offer.endAt))}</p><ul>${i.offer.guarantees.map(g=>`<li>${esc(g)}</li>`).join('')}</ul><p>${i.acceptedOfferVersion===i.offer.version?'Guest accepted this exact offer.':'Awaiting explicit guest acceptance.'}</p>`:''}
   ${['closed','converted'].includes(i.status)?`<p>${i.bookingId?`Converted reservation: ${esc(i.bookingId)}`:'Inquiry closed; the guest link has expired.'}</p>`:replyForm+(canEdit?managerForms(i):'')}
   <p data-inquiry-message role="status"></p></article>`).join('')||(host?'<p>No group inquiries assigned to you.</p>':'<p>No group or private dining inquiries yet.</p>');
 if(root.inquiryListener)root.removeEventListener('submit',root.inquiryListener);
 root.inquiryListener=async event=>{const form=event.target.closest('[data-inquiry-command]');if(!form)return;event.preventDefault();const card=form.closest('[data-inquiry-id]'),message=card.querySelector('[data-inquiry-message]');card.inert=true;try{const p=Object.fromEntries(new FormData(form));for(const k of ['startAt','replyDueAt'])if(p[k])p[k]=instant(p[k]);await api('/api/commands',{command:form.dataset.inquiryCommand,payload:{...p,inquiryId:card.dataset.inquiryId}});await onChange()}catch(error){message.textContent=error.message;message.setAttribute('role','alert')}finally{card.inert=false}};
 root.addEventListener('submit',root.inquiryListener);
}
