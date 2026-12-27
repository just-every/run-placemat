const nextStates={queued:['offered','arrived','declined','abandoned'],offered:['accepted','arrived','declined','expired','abandoned'],accepted:['arrived','declined','expired','abandoned'],arrived:['declined','abandoned']};
const historyDetail=event=>{
 const d=event.details;
 if(!d)return '';
 if(event.action==='priority-changed')return `Priority ${d.before} → ${d.after}`;
 if(Number.isFinite(d.minMinutes)&&Number.isFinite(d.maxMinutes))return `Quoted ${d.minMinutes}–${d.maxMinutes} minutes`;
 if(d.source==='staff-recorded')return 'Staff-recorded offer. Placemat sent no message and reserved no table.';
 if(Number.isFinite(d.actualWaitMinutes))return `Actual queue wait: ${Math.round(d.actualWaitMinutes*10)/10} minutes`;
 return '';
};
export function renderQueue(rows,{esc,who,time,guest,canEdit,canSeat=canEdit,canIntake=canEdit,form,field,select,seatFields,tableNames,bookings=[],order=[],canReviewWait=false}) {
 const state=row=>row.status==='waiting'?'queued':row.status==='cancelled'?'declined':row.status;
 const hidden=row=>`<input type="hidden" name="waitlistId" value="${esc(row.id)}">`;
 return [...rows].sort((a,b)=>(order.find(o=>o.id===a.id)?.rank??999)-(order.find(o=>o.id===b.id)?.rank??999)||(b.priority||0)-(a.priority||0)||String(a.createdAt||'').localeCompare(String(b.createdAt||''))).map(row=>{
  const status=state(row),active=Boolean(nextStates[status]);
  const offer=active&&row.offer;
  const forecast=order.find(o=>o.id===row.id);
  const booking=status==='seated'&&bookings.find(b=>b.id===row.bookingId);
  const kind=row.entryKind==='reservation-request'||!row.entryKind&&row.preferredAt?'Reservation request (unconfirmed)':'Walk-in queue';
  const position=active
   ? `<p>${kind}${offer?'':' · Forecast only; no guaranteed table.'}</p><p class="help">${forecast?.at?esc(time(forecast.at))+' · ':''}${esc(forecast?.reason||'Fit forecast unavailable.')}</p>`
   : booking?`<p>Assigned to <strong>${esc(tableNames(booking.tableIds))}</strong> · ${esc(time(booking.startAt))} · ${esc(booking.status)}</p>`:'';

  const availableStatuses=offer?['declined','abandoned']:nextStates[status];
  const held=offer?renderHeldOffer(offer,{esc,time,tableNames}):'';
  const quote=row.quote?`${row.quote.minMinutes}–${row.quote.maxMinutes} minutes · ${time(row.quote.at)} · ${row.quote.basis}`:'Not quoted';
  const actual=row.actualWaitMinutes==null?'Not recorded':`${Math.round(row.actualWaitMinutes*10)/10} minutes`;
  const tasks=(row.followUps||[]).map(task=>`<div class="card"><p><strong>${esc(task.kind)}</strong> · ${esc(task.status)}<br>${esc(task.reason)}<br>Owner: ${esc(who(task.owner))} · ${esc(time(task.createdAt))}</p>${task.status==='completed'?`<p>${esc(task.outcome)} · ${esc(who(task.completedBy))} · ${esc(time(task.completedAt))}</p>`:canEdit?form('waitlist.followup',hidden(row)+`<input type="hidden" name="followUpId" value="${esc(task.id)}">`+field('Follow-up outcome','outcome','text','','required maxlength="500"'),'Complete follow-up'):''}</div>`).join('');
  const history=(row.history||[]).map(event=>`<p>${esc(event.action)}${event.to?` · ${esc(event.from||'new')} → ${esc(event.to)}`:''}<br>${esc(event.reason)}<br><span class="help">${esc(who(event.actor))} · ${esc(time(event.at))} · Owner: ${esc(who(event.owner))}</span>${historyDetail(event)?`<br><span class="help">${esc(historyDetail(event))}</span>`:''}</p>`).join('')||'<p>Earlier history not recorded.</p>';
  const preferences=`<p class="help">Preferred time: ${row.preferredAt?esc(time(row.preferredAt)):'Any time'}<br>Preferred area: ${esc(row.preferredArea||'Any area')}<br>Declared access needs: ${esc((row.requiredAccessTags||[]).join(', ')||'None recorded')}<br>Queue contact permission: ${row.contactConsent===true?'Given':row.contactConsent===false?'Not given':'Not recorded'}</p>`;
  return `<article class="card"><div class="split-heading"><h4>${esc(guest(row.guestId)?.name||'Erased guest')} · ${row.partySize} guests</h4><span class="badge">${esc(status)}</span></div><p class="help">Priority ${row.priority||0} (higher first) · Owner: ${esc(who(row.owner))}<br>Joined: ${row.createdAt?esc(time(row.createdAt)):'Not recorded'}<br>Quoted wait: ${esc(quote)}<br>Actual queue wait: ${esc(actual)}</p>${position}${preferences}${canReviewWait&&active?`<div><button type="button" class="secondary" data-action="live-wait" data-id="${esc(row.id)}">Review live wait</button><div data-live-wait></div></div>`:''}${held}${tasks}${canIntake&&!canEdit&&active&&!offer?partyEditor(row,{esc,form,field}):''}${canEdit&&active?`<details><summary>Record queue update</summary><p class="help">Record in-person updates and wait estimates.</p>${offer?'':partyEditor(row,{esc,form,field})}${form('waitlist.status',hidden(row)+select('Status','status',availableStatuses.map(s=>[s,s]))+field('Reason / contact outcome','reason','text','','required maxlength="500"'),'Record status')}${form('waitlist.quote',hidden(row)+field('Minimum quoted wait (minutes)','quoteMin','number',row.quote?.minMinutes??'','required min="0" max="720"')+field('Maximum quoted wait (minutes)','quoteMax','number',row.quote?.maxMinutes??'','required min="0" max="720"')+field('Basis for estimate (visible to guest when shared)','basis','text','','required maxlength="500"')+'<label><input type="checkbox" name="guestVisible" value="true"> Share this quote and basis on the private guest status page.</label>','Record wait quote')}${form('waitlist.priority',hidden(row)+field('Priority (higher first)','priority','number',row.priority||0,'required min="0" max="1000"')+field('Priority change reason','reason','text','','required maxlength="500"'),'Change priority')}</details>`:''}${canSeat&&active&&seatFields&&(!offer||status==='accepted')?`<details><summary>Seat waiting party</summary>${form('waitlist.seat',hidden(row)+(offer?offerReference(offer,esc):seatFields(row)),offer?'Seat accepted offer':'Seat party')}</details>`:''}<details><summary>Queue history</summary>${history}</details></article>`;
 }).join('')||'<p class="empty">The waitlist for this service is empty.</p>';
}
function offerReference(offer,esc) {
 return `<input type="hidden" name="offerId" value="${esc(offer.id)}">`;
}
export function renderHeldOffer(offer,{esc,time,tableNames}) {
 return `<p data-held-offer>Table held: ${esc(tableNames(offer.tableIds))} · Reply and check in by ${esc(time(offer.expiresAt))}</p>`;
}
export function queueOfferForm(service,{esc,form,tableFields}) {
 const now=new Date().toISOString();
 if(!service||service.status==='draft'||service.closedAt||now<service.startAt||now>=service.endAt)return '';
 return `<details><summary>Offer a freed table</summary><p>The next fitting party can reply on its private queue page. The table is held for up to 10 minutes. If the offer expires, Placemat checks the same table for the next fitting party.</p>${form('waitlist.offer',`<input type="hidden" name="serviceId" value="${esc(service.id)}">`+tableFields,'Post table-ready offer')}</details>`;
}
export function queueIntakeFields({field,timezone}) {
 return '<label>Queue type<select name="entryKind"><option value="walk-in">Walk-in queue</option><option value="reservation-request">Reservation request (unconfirmed)</option></select></label>'+field('No-phone contact arrangement (otherwise assigned for follow-up)','contactReason','text','','maxlength="500"')
  +field(`Preferred time${timezone?` (${timezone})`:''} (optional)`,'preferredAt','datetime-local')
  +field('Preferred area (optional; empty means any)','preferredArea','text','','maxlength="120"')
  +field('Declared access needs (optional, comma separated)','requiredAccessTags','text','','maxlength="1000"')
  +'<label class="wide"><input type="checkbox" name="contactConsent" value="true">Guest gives permission to use provided contact details about this queue (optional; not marketing).</label>';
}
export function renderLiveWait(review,{esc,time,form}) {
 const {range,suggestion,sources}=review;
 const estimate=!range?'No seating time could be forecast in the remaining service.':range.maxMinutes===null
  ?`At least ${range.minMinutes} minutes. No seating fits in the slower scenario.`
  :`Revised wait estimate: ${range.minMinutes}–${range.maxMinutes} minutes`;
 const signal=source=>{
  const records=[];
  if(source.actualSeatAt)records.push(`Seated ${time(source.actualSeatAt)}`);
  if(source.course)records.push(`Staff recorded ${source.course.stage.replaceAll('-',' ')} at ${time(source.course.at)}`);
  if(source.extendedAt)records.push(`Staff extended the turn at ${time(source.extendedAt)}`);
  records.push(source.departureAt?`Expected departure ${time(source.departureAt)}`:'Awaiting a fresh departure or ready update');
  return `<li><strong>${esc(source.tables.join(', '))}</strong> · ${esc(records.join(' · '))}</li>`;
 };
 const hidden=(name,value)=>`<input type="hidden" name="${name}" value="${esc(value)}">`;
 const party=hidden('waitlistId',review.waitlistId)+hidden('version',review.version);
 return `<div class="card"><h5>Live service pace</h5><p><strong>${esc(estimate)}</strong></p>
 ${suggestion?`<p>Suggested seating: ${esc(time(suggestion.at))} at ${esc(suggestion.tables.join(', '))}. Check that the table is ready before seating.</p>`:''}
 <p class="help">Checked ${esc(time(review.generatedAt))}. The range checks recorded pace and a ${review.slotMinutes}-minute delay against table fit, queue order, staffing and kitchen limits.</p>
 ${sources.length?`<ul aria-label="Recorded service pace">${sources.map(signal).join('')}</ul>`:'<p class="help">The forecast uses the published schedule and currently recorded availability.</p>'}
 ${review.quoteKey?form('waitlist.pace-quote',party+hidden('quoteKey',review.quoteKey)+'<label><input type="checkbox" name="guestVisible" value="true"> Share on the private guest status page</label>','Record revised quote'):''}
 ${suggestion?form('waitlist.pace-decline',party+hidden('suggestionRef',review.suggestionRef),'Decline suggestion'):''}</div>`;
}
export function partyEditor(row,{esc,form,field}) {
 return form('waitlist.party',`<input type="hidden" name="waitlistId" value="${esc(row.id)}">`+field('Party size','partySize','number',row.partySize,'required min="1" max="500"'),'Update party size');
}
export function intakeSettings(service,{esc,form}) {
 if(!service||service.status!=='published'||service.closedAt)return '';
 const query=`serviceId=${encodeURIComponent(service.id)}`,paused=service.publicQueuePaused===true;
 return `<details><summary>Public queue joining</summary><p><a href="/queue?${esc(query)}">Open ${esc(service.name)} queue joining page</a></p><p><img src="/api/queue-qr?${esc(query)}" width="160" height="160" alt="QR code for ${esc(service.name)} queue joining"></p><p class="help">${paused?'Online joining is paused.':'Online joining is open.'} Staff can still add waiting parties. Existing private links continue to work.</p>${form('waitlist.intake-pause',`<input type="hidden" name="serviceId" value="${esc(service.id)}"><input type="hidden" name="paused" value="${!paused}">`,paused?'Resume online joining':'Pause online joining')}</details>`;
}
// Only call with the token returned by a successful intake command, never staff state.
export function queueManagementLink(token,{esc,origin}) {
 const link=new URL('/queue',origin);link.hash=token;
 return `<article class="card"><h4>Private party management link</h4><label>Save this link now<input type="text" value="${esc(link.href)}" readonly autocomplete="off" spellcheck="false"></label><p class="help">Anyone with this link can view and manage this party. Share it privately with the guest. Placemat has not sent it by email or text. It is shown here only for this intake.</p></article>`;
}
export function queueCloseForm(service,{esc,form,field,time}) {
 if(service.closedAt)return `<p class="help">Queue closed ${esc(time(service.closedAt))}. Remaining parties have dispositions and assigned follow-up.</p>`;
 return `<details><summary>Close service and queue</summary><p class="help">New booking and queue intake stop. Existing reservations remain. Unanswered offers expire; remaining waiting parties are marked abandoned with assigned follow-up. Seated parties retain their seating history.</p>${form('service.close',`<input type="hidden" name="serviceId" value="${esc(service.id)}">`+field('Close reason / follow-up instructions','reason','text','','required maxlength="500"'),'Close service')}</details>`;
}
