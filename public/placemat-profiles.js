import {checkSpend} from './placemat-check-matches.js';

/* Structured, explicitly supplied profile facts; no automatic enrichment. */
function segmentResults({matches,excluded,counts},esc) {
 const rows=list=>list.map(guest=>`<li class="card"><strong>${esc(guest.name)}</strong>
  <p>${guest.completedVisits} completed visits · Last visit ${esc(guest.lastVisitDate??'unknown')}</p>
  <p>Marketing consent unknown · POS spend unknown</p>
  <ul>${guest.reasons.map(reason=>`<li>${esc(reason)}</li>`).join('')}</ul></li>`).join('');
 return `<p>${counts.matched} matches · ${counts.excluded} excluded</p>
  <p>${counts.unknownConsent} matches with unknown marketing consent · ${counts.unknownSpend} with unknown POS spend</p>
  ${matches.length?`<ul>${rows(matches)}</ul>`:'<p>No guests match these filters.</p>'}
  ${excluded.length?`<details><summary>Why guests were excluded</summary><ul>${rows(excluded)}</ul></details>`:''}`;
}

export function mountGuestSegments(root,{api,esc,field,select}) {
 const endpoint='/api/guests/segments';
 root.innerHTML='<details><summary>Saved guest segments</summary><div data-segment-builder></div><p role="status" data-segment-status></p><div data-segment-results></div></details>';
 const details=root.querySelector('details'),builder=root.querySelector('[data-segment-builder]');
 const status=root.querySelector('[data-segment-status]'),results=root.querySelector('[data-segment-results]');
 let floorVersion,resultsVersion,segments=[],loading=false;
 const clear=()=>{results.replaceChildren();resultsVersion=undefined;};
 const options=(picker,selected='')=>{
  picker.innerHTML=`<option value="">${segments.length?'Choose a segment':'No saved segments'}</option>`+
   segments.map(segment=>`<option value="${esc(segment.id)}">${esc(segment.name)}</option>`).join('');
  picker.value=selected;
  picker.closest('form').querySelector('button').disabled=!segments.length;
 };
 details.addEventListener('toggle',async()=>{
  if(!details.open||builder.hasChildNodes()||loading)return;
  loading=true;status.textContent='Loading saved segments…';
  try {
   const list=await api(endpoint);
   segments=list.segments;
   builder.innerHTML=`<form data-segment-picker class="toolbar">${select('Saved segment','id',[])}<button class="secondary">Run saved segment</button></form>
    <form data-segment-draft><fieldset><legend>Build a segment</legend>
    <p class="help">All chosen filters must match. Recency uses venue calendar days. Visit counts and booking sources use completed visits.</p>
    <div class="form-grid">
    ${field('Segment name','name','text','','maxlength="80"')}
    ${field('Minimum days since last visit','minDaysSinceVisit','number','','min="0" step="1"')}
    ${field('Maximum days since last visit','maxDaysSinceVisit','number','','min="0" step="1"')}
    ${field('Minimum completed visits','minVisits','number','','min="1" step="1"')}
    ${select('Booking source','source',[['','Any source'],...Object.entries(list.sources)],'','')}
    ${select('VIP level','vipLevel',[['','Any level'],...list.vipLevels.map(level=>[level,level==='vip'?'VIP':level[0].toUpperCase()+level.slice(1)])],'','')}
    ${field('Guest tag','tag','text','','maxlength="40"')}
    <div class="wide actions"><button type="submit" class="secondary">Preview matches</button><button type="submit" value="save">Save new segment</button></div>
    </div></fieldset></form>`;
   const picker=builder.querySelector('[name="id"]'),draft=builder.querySelector('[data-segment-draft]');
   options(picker);
   status.textContent='';
   draft.addEventListener('input',()=>{clear();status.textContent='';});
   builder.addEventListener('submit',async event=>{
    event.preventDefault();
    if(loading)return;
    const form=event.target,isSaved=form.matches('[data-segment-picker]'),save=event.submitter?.value==='save';
    const {name,...values}=Object.fromEntries(new FormData(draft));
    const criteria=Object.fromEntries(Object.entries(values).filter(([,value])=>value!=='').map(([key,value])=>
     [key,draft.elements[key].type==='number'?Number(value):value]));
    if(save&&!name.trim()){status.textContent='Enter a name for this segment.';draft.elements.name.focus();return;}
    clear();loading=true;builder.inert=true;status.textContent=save?'Saving segment…':'Checking current visits…';
    try {
     if(save){
      const {segment}=await api(endpoint,{name,criteria});
      segments=[...segments,segment].sort((a,b)=>a.name.localeCompare(b.name));
      options(picker,segment.id);status.textContent=`Saved “${segment.name}”. Run it to see current matches.`;
     }else{
      const preview=isSaved?await api(endpoint+'/preview?id='+encodeURIComponent(picker.value)):await api(endpoint+'/preview',{criteria});
      if(isSaved)for(const input of draft.elements)if(input.name)input.value=input.name==='name'?preview.segment.name:preview.criteria[input.name]??'';
      if(preview.version<floorVersion){status.textContent='Guest records changed. Run the preview again.';return;}
      results.innerHTML=segmentResults(preview,esc);
      resultsVersion=preview.version;
      status.textContent=`${preview.counts.matched} guests matched.`;
     }
    }catch(error){status.textContent=error.message;}
    finally{loading=false;builder.inert=false;}
   });
  }catch(error){status.textContent=`${error.message} Close and reopen saved segments to retry.`;}
  finally{loading=false;}
 });
 return version=>{
  floorVersion=version;
  if(resultsVersion!==undefined&&version>resultsVersion){
   clear();status.textContent='Guest records changed. Run the preview again.';
  }
 };
}

export function profileSummary(g,{esc,who,time}) {
 if(!g||g.erased)return '';
 const p=g.profile;
 const source=value=>!value?'Source not recorded':`${{'guest-supplied':'Guest supplied','staff-observed':'Staff observed',imported:'Imported'}[value.source]}${value.actor?' · '+who(value.actor):''} · ${value.at?time(value.at):'Date not recorded'}`;
 return `<div class="help">${p?.vipLevel&&p.vipLevel!=='none'?`<p>${esc(p.vipLevel.toUpperCase())} · ${esc(source(p.provenance?.vipLevel))}</p>`:''}${p?.tags?.length?`<p>Tags: ${esc(p.tags.join(', '))}<br>${esc(source(p.provenance?.tags))}</p>`:''}${p?.seatingPreference?`<p>Seating preference: ${esc(p.seatingPreference)}<br>${esc(source(p.provenance?.seatingPreference))}</p>`:''}</div>`;
}
const smsStatuses={granted:'Opted in',withdrawn:'Withdrawn',unrecorded:'No active permission'};
function textPermissions(entries,esc,profileLabel){
 return entries?.length?`<section aria-label="Text permissions"><h4>Text permissions</h4><ul>${entries.map(entry=>{
  const profile=profileLabel?.(entry.profileId)??(entry.mergedContact?'merged contact':'');
  const outcome=entry.afterStatus&&entry.afterStatus!==entry.status?` → ${esc(smsStatuses[entry.afterStatus])}`:'';
  return `<li>${esc(entry.phone)}${profile?' ('+esc(profile)+')':''} · ${entry.purpose==='marketing'?'Marketing':'Reservation updates'} · ${esc(smsStatuses[entry.status])}${outcome}</li>`;
 }).join('')}</ul></section>`:'';
}
export function guestProfile(g,{esc,who,time,canEdit,form,field,select}) {
 const p=g.profile;
 const provenance=value=>!value?'Source not recorded':`${{'guest-supplied':'Guest supplied','staff-observed':'Staff observed',imported:'Imported'}[value.source]}${value.actor?' · '+who(value.actor):''} · ${value.at?time(value.at):'Date not recorded'}`;
 const summary=profileSummary(g,{esc,who,time});
 const sources=`<details><summary>Contact and note sources</summary>${['name','email','phone','notes'].map(key=>`<p>${esc(key)}: ${esc(provenance(g.provenance?.[key]))}</p>`).join('')}</details>`;
 const history=g.notesHistory?.length?`<details><summary>Dated service notes (${g.notesHistory.length})</summary>${g.notesHistory.map(n=>`<p>${esc(n.notes||'Note cleared')}<br><span class="help">${esc(provenance(n.provenance))}</span></p>`).join('')}</details>`:'';
 return summary+textPermissions(g.smsPermissions,esc)+sources+(canEdit?form('guest.profile',`<input type="hidden" name="guestId" value="${esc(g.id)}">`+field('Tags (comma separated)','tags','text',p?.tags?.join(', ')||'','maxlength="840"')+select('VIP level','vipLevel',[['none','None'],['regular','Regular'],['vip','VIP']],p?.vipLevel||'none')+field('Seating preference','seatingPreference','text',p?.seatingPreference||'','maxlength="500"')+`<label class="wide">Guest notes<textarea name="notes" maxlength="4000">${esc(g.notes)}</textarea></label>`,'Save profile'):`<p class="notes-label">Guest notes</p><p>${esc(g.notes||'No notes.')}</p>`)+history;
}

// Review is explicit: matching never changes a profile or its permissions.
function conflictList(conflicts,esc) {
 const value=v=>esc(Array.isArray(v)?v.join(', '):v)||'empty';
 return conflicts.length?conflicts.map(f=>`<p>${esc(f.field)} — selected: ${value(f.selected)}; candidate: ${value(f.candidate)}</p>`).join(''):'<p>No profile field conflicts.</p>';
}
function reviewFacts(entry,{esc,time,spend}) {
 const amount=spend?.[entry.guest.id];
 return `<p>${esc(entry.guest.email||'No email')} · ${esc(entry.guest.phone||'No phone')}</p><p>${entry.importedVisits.length} imported visits · ${entry.bookings.length} linked bookings</p>${entry.importedVisits.map(v=>`<p>${esc(v.date)} · ${esc(v.partySize)} guests · ${esc(v.status)}</p>`).join('')}${entry.bookings.map(b=>`<p>Booking ${esc(b.id)} · ${esc(time(b.startAt))} · ${esc(b.partySize)} guests · ${esc(b.status)} · ${esc(b.source)}</p>`).join('')}${entry.smsPermissions?.length?textPermissions(entry.smsPermissions,esc):`<p>Marketing permission: ${esc(entry.marketingPermission)}.</p>`}<p>Spend: ${amount?checkSpend(amount):'not recorded'}.</p>${entry.queueContactPermissions.map(w=>`<p>Queue ${esc(w.entryId)} contact permission: ${w.contactConsent===null?'not recorded':w.contactConsent?'yes':'no'} (this entry only)</p>`).join('')}`;
}
export function duplicatePreview(review,{esc,time,canEdit,spend}) {
 const selected=review.selected.guest.id;
 const facts=entry=>reviewFacts(entry,{esc,time,spend});
 return `<p class="help">${esc(review.notice)}</p><details open><summary>Selected profile: ${esc(review.selected.guest.name)}</summary>${facts(review.selected)}</details>`+(review.candidates.length?review.candidates.map(c=>`<details class="card" data-duplicate="${esc(c.guest.id)}"><summary>Possible duplicate: ${esc(c.guest.name)}</summary><p>${esc(c.reasons.join(' · '))}</p>${facts(c)}<h4>Profile conflicts</h4>${conflictList(c.conflicts,esc)}${canEdit?`<button type="button" class="secondary" data-action="guest-merge-preview" data-id="${esc(selected)}" data-duplicate-id="${esc(c.guest.id)}">Preview merge</button><div data-merge-preview aria-live="polite"></div>`:''}</details>`).join(''):'<p>No possible duplicates found.</p>')+review.households.map(c=>`<details class="card" data-household="${esc(c.guest.id)}"><summary>Shared contact household: ${esc(c.guest.name)}</summary><p>${esc(c.reasons.join(' · '))}</p><p class="help">A shared phone with a different name is a household contact, not a duplicate suggestion.</p>${facts(c)}</details>`).join('');
}
const permissionLabel=value=>value===null?'not recorded':value?'yes':'no';
export function mergePreview(preview,{esc,field,form}) {
 return `<article class="card"><h4>Review merge</h4><p>Keep ${esc(preview.survivor.name)} (${esc(preview.survivor.email||preview.survivor.phone)}) as the selected profile. Merge ${esc(preview.duplicate.name)} (${esc(preview.duplicate.email||preview.duplicate.phone)}) into it.</p><p class="help">${esc(preview.notice)}</p><h4>Field conflicts — selected values retained</h4>${conflictList(preview.conflicts,esc)}<p>${Object.entries(preview.linkedCounts).map(([kind,count])=>`${esc(count)} ${esc(kind)}`).join(' · ')} will be linked to the selected profile. Imported visits are combined.</p><h4>Contact permissions</h4><p>Merge does not grant marketing permission. Permissions stay with their own email or phone; the more restrictive permission wins and unknown never becomes granted.</p>${textPermissions(preview.smsPermissions,esc,id=>id===preview.guestId?'selected profile':'duplicate profile')}${preview.permissions.map(p=>`<p>Queue ${esc(p.entryId)} · ${esc(p.phone||'No phone')}: ${permissionLabel(p.contactConsent)} → ${permissionLabel(p.afterConsent)} (this contact only)</p>`).join('')}${form('guest.merge',`<input type="hidden" name="guestId" value="${esc(preview.guestId)}"><input type="hidden" name="duplicateId" value="${esc(preview.duplicateId)}"><input type="hidden" name="review" value="${esc(preview.review)}">`+field('Type MERGE to confirm this reviewed merge','confirm','text','','required pattern="MERGE" autocomplete="off"'),'Merge reviewed profiles')}</article>`;
}
function pendingRecords(records,esc) {
 return records.length?`<ul>${records.map(r=>`<li>${esc(r.kind)} ${esc(r.id)} — ${esc(r.reason)}</li>`).join('')}</ul>`:'<p>No later records need assignment.</p>';
}
export function mergeJournal(merges,{esc,time,who}) {
 return `<h4>Merge journal</h4>`+(merges.length?merges.map(m=>`<article class="card" data-merge-id="${esc(m.id)}"><p>Merge ${esc(m.id)} · ${esc(m.status)}</p><p class="help">${esc(time(m.createdAt))} · ${esc(who(m.createdBy))}${m.unmergedAt?`<br>Reversed ${esc(time(m.unmergedAt))} · ${esc(who(m.unmergedBy))}`:''}</p>${m.status==='erased'?'<p>Personal snapshots erased. This merge cannot be reversed.</p>':`<p>Selected profile ${esc(m.guestId)} · duplicate ${esc(m.duplicateId)}</p>${m.pendingAssignment?.length?'<h4>Later records needing assignment</h4>'+pendingRecords(m.pendingAssignment,esc):''}`}${m.status==='merged'?`<button type="button" class="secondary" data-action="guest-unmerge-preview" data-id="${esc(m.id)}">Preview unmerge</button><div data-unmerge-preview aria-live="polite"></div>`:''}</article>`).join(''):'<p>No merges recorded for this guest.</p>');
}
export function unmergePreview(preview,{esc,form,field}) {
 return `<article class="card"><h4>Review unmerge</h4><p class="help">${esc(preview.notice)}</p><p>Only records unchanged since the merge are restored. Later records stay as they are and need a person to assign them.</p><h4>Unchanged records to restore (${preview.restorable.length})</h4>${preview.restorable.length?`<ul>${preview.restorable.map(r=>`<li>${esc(r.kind)} ${esc(r.id)}</li>`).join('')}</ul>`:'<p>No unchanged records to restore.</p>'}<h4>Later records needing assignment</h4>${pendingRecords(preview.laterRecords,esc)}${form('guest.unmerge',`<input type="hidden" name="mergeId" value="${esc(preview.mergeId)}"><input type="hidden" name="guestId" value="${esc(preview.guestId)}"><input type="hidden" name="review" value="${esc(preview.review)}">`+field('Type UNMERGE to confirm this reviewed reversal','confirm','text','','required pattern="UNMERGE" autocomplete="off"'),'Unmerge unchanged records')}</article>`;
}

export function returnOffers(guestId,history,{esc,time,who,form,field,select,zone}) {
 if(!history)return '';
 const guestField=`<input type="hidden" name="guestId" value="${esc(guestId)}">`;
 const cases=history.recoveryCases.map(c=>[c.id,`${c.visitDate} · ${c.status}`]);
 const issued=history.offers.map(offer=>{
  const recovery=cases.find(([id])=>id===offer.recoveryId);
  const options=offer.bookings.map(b=>[b.id,`${time(b.startAt)} · ${b.partySize} guests`]);
  const redeem=offer.redemption
   ?`<p>Redeemed ${esc(time(offer.redemption.at))} by ${esc(who(offer.redemption.by))} · Return visit ${esc(time(offer.redemption.visitAt))}</p>`
   :offer.status==='available'&&(options.length
    ?form('return-offer.redeem',guestField+`<input type="hidden" name="offerId" value="${esc(offer.id)}">`
      +select('Attended return reservation','bookingId',[['','Choose an attended booking'],...options],'','required'),'Record redemption')
    :'<p class="help">No eligible attended return reservations.</p>');
  const status={available:'Available',expired:'Expired',redeemed:'Redeemed'}[offer.status];
  return `<article class="card"><h4>${esc(offer.perk)}</h4><p>${status} · Expires ${esc(offer.expiresOn)} (${esc(offer.timezone)})</p><p>Issued ${esc(time(offer.issuedAt))} by ${esc(who(offer.issuedBy))}</p>
   ${offer.recoveryId?`<p>Recovery case ${esc(recovery?.[1]??'on another profile')}</p>`:''}${redeem||''}</article>`;
 }).join('');
 return `<section class="return-offers" aria-label="Return offers"><h4>Return offers</h4>${issued}
  <details><summary>Issue a return offer</summary>${form('return-offer.issue',guestField
   +field('Complimentary perk','perk','text','','required maxlength="500"')
   +field(`Expiry date (${zone})`,'expiresOn','date','','required')
   +(cases.length?select('Recovery case','recoveryId',[['','No recovery case'],...cases],'',''):''),'Issue offer')}</details></section>`;
}
