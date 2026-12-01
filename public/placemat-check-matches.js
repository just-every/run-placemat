export const checkSpend = cents => new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);

export function checkFields({field,select,tables,zone,localTime},extra=false) {
  return `<div class="wide card form-grid" data-pos-check>
    ${field('Check reference','reference','text','','required maxlength="120"')}
    ${select('Check table','tableId',[['','Choose a table'],...tables.map(t=>[t.id,t.label])],'','required')}
    ${field(`Check time (${zone()})`,'checkedAt','datetime-local',localTime(Date.now()),'required')}
    ${field('UTC offset (if the hour repeats)','offset','text','','placeholder="-04:00" pattern="[+\\-][0-9]{2}:[0-9]{2}|Z"')}
    ${field('Amount or split amounts (USD)','amounts','text','','required placeholder="60.00, 40.00"')}
    ${extra?'<div class="wide"><button type="button" class="secondary" data-action="check-remove-row">Remove check</button></div>':''}
  </div>`;
}

export function checkCommandPayload(el,toUtc) {
  const values=Object.fromEntries(new FormData(el));
  if(el.dataset.command==='check.record'){
    const checks=[...el.querySelectorAll('[data-pos-check]')].map(row=>{
      const value=name=>row.querySelector(`[name="${name}"]`).value.trim();
      const amountsCents=value('amounts').split(',').map(raw=>{
        const amount=/^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(raw.trim());
        if(!amount)throw new Error('Enter each USD amount with up to two decimal places. Separate splits with commas.');
        return Number(amount[1])*100+Number((amount[2]??'').padEnd(2,'0'));
      });
      return {reference:value('reference'),tableId:value('tableId'),checkedAt:toUtc(value('checkedAt'),value('offset')),amountsCents};
    });
    return {checks};
  }
  const {splitId,revision,target,reason}=values;
  if(el.dataset.command==='check.reverse')return {splitId,revision:Number(revision),reason};
  const [guestId,bookingId]=target.split('/');
  return {splitId,revision:Number(revision),guestId,bookingId};
}

function splitReview(split,choices,{esc,form,field,select,who,time}) {
  const status=split.match?`Matched to ${split.match.guestName}`:'Needs match';
  const fields=`<input type="hidden" name="splitId" value="${esc(split.id)}"><input type="hidden" name="revision" value="${split.revision}">`;
  const actions=split.match
    ?form('check.reverse',fields+field('Reversal reason','reason','text','','required maxlength="1000"'),'Reverse match')
    :form('check.match',fields+select('Guest for this split','target',choices,'','required'),'Confirm match');
  const history=split.history.length?`<details><summary>Match history</summary><ul>${split.history.map(event=>
    `<li>${event.action==='matched'?'Matched to':'Reversed match for'} ${esc(event.guestName??'Removed guest')} · ${esc(who(event.actorId))} · ${esc(time(event.at))}${event.reason?` · ${esc(event.reason)}`:''}</li>`).join('')}</ul></details>`:'';
  return `<article class="card" data-check-split="${split.position}"><h5>Split ${split.position} · ${checkSpend(split.amountCents)}</h5><p>${esc(status)}</p>${actions}${history}</article>`;
}

export function checkReviewQueue(data,guests,ui) {
  const {esc,time,who,form,tables}=ui;
  const people=guests.filter(g=>!g.erased&&!g.mergedInto).sort((a,b)=>a.name.localeCompare(b.name));
  const groups=new Map();
  for(const check of data.checks){
    if(!groups.has(check.groupId))groups.set(check.groupId,[]);
    groups.get(check.groupId).push(check);
  }
  const reviews=[...groups.values()].map(group=>({group,open:group.some(check=>check.splits.some(split=>!split.match))}));
  const list=needsMatch=>reviews.filter(item=>item.open===needsMatch).map(({group})=>`<details class="card" data-check-group="${esc(group[0].groupId)}"><summary>${esc(group.length>1?'Combined checks '+group.map(check=>check.reference).join(' + '):'Check '+group[0].reference)}</summary>${group.map(check=>{
    const choices=[['','Choose a guest'],...check.suggestions.map(s=>[`${s.guestId}/${s.bookingId}`,`${s.guestName} · ${s.confidence} suggestion · ${time(s.startAt)}`]),...people.map(g=>[g.id,`${g.name}${g.email||g.phone?' · '+(g.email||g.phone):''}`])];
    const candidates=check.suggestions.length?`<ul>${check.suggestions.map(s=>`<li>${esc(s.guestName)} · ${esc(s.confidence)} · ${esc(time(s.startAt))} · ${esc(s.serviceName)} · ${esc(s.source)}<br>${esc(s.reasons.join(' · '))}</li>`).join('')}</ul>`:'<p>No visit suggestions for this table and time.</p>';
    const total=check.splits.reduce((sum,split)=>sum+split.amountCents,0);
    return `<article class="card" data-check="${esc(check.id)}"><h4>${esc(check.reference)} · ${checkSpend(total)}</h4><p>${esc(check.tableLabel)} · ${esc(time(check.checkedAt))}</p><p class="help">Recorded by ${esc(who(check.recordedBy))} · ${esc(time(check.recordedAt))}</p>${check.splits.some(split=>!split.match)?candidates:''}${check.splits.map(split=>splitReview(split,choices,ui)).join('')}</article>`;
  }).join('')}</details>`).join('');
  const record=tables.length?form('check.record',`<div class="wide" data-check-fields>${checkFields(ui)}</div><div class="wide"><button type="button" class="secondary" data-action="check-add-row">Add another check</button></div>`,'Record checks'):'<p>Add a physical table before recording checks.</p>';
  const matched=list(false);
  const pending=data.checks.reduce((sum,check)=>sum+check.splits.filter(split=>!split.match).length,0);
  return `<details id="check-review"><summary>Match checks to guests${pending?` · ${pending} to review`:''}</summary><details id="check-record"><summary>Record check references and splits</summary><p class="help">Enter one amount for a single payment or comma-separated amounts for a split. Add another reference to review checks together.</p>${record}</details><h4>Needs review</h4>${list(true)||'<p>No unmatched splits.</p>'}${matched?`<h4>Matched checks</h4>${matched}`:''}</details>`;
}
