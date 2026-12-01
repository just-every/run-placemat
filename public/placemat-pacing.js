/* Pacing forms and reports render only the supplied venue data. */
export function pacingFields(service,state,{field,esc}) {
 const policy={intervalMinutes:30,arrivalCovers:500,arrivalParties:500,concurrentCovers:500,areaArrivalCaps:{},...service?.pacing};
 const areas=[...new Set(state.tables.map(table=>table.area??'Dining room'))];
 const limits=[['Arrival interval (minutes)','pacingInterval','intervalMinutes',5,120],['Arrival covers per interval','pacingCovers','arrivalCovers',1,500],['Arrival parties per interval','pacingParties','arrivalParties',1,500],['Concurrent dining cover limit','pacingConcurrent','concurrentCovers',1,500]];
 return `<details class="wide"><summary>Service pacing</summary><div class="form-grid">${limits.map(([label,name,key,min,max])=>field(label,name,'number',policy[key],`required min="${min}" max="${max}" step="1"`)).join('')}${areas.map(area=>field(`${area} arrival covers per interval (optional)`,`pacingArea:${esc(area)}`,'number',policy.areaArrivalCaps[area]??'','min="1" max="500" step="1"')).join('')}<p class="help wide">Arrival intervals begin at the service start. Leave an area limit blank to apply only the service limits.</p></div></details>`;
}
export function parsePacing(payload) {
 const policy={areaArrivalCaps:{}};
 for(const [name,key] of [['pacingInterval','intervalMinutes'],['pacingCovers','arrivalCovers'],['pacingParties','arrivalParties'],['pacingConcurrent','concurrentCovers']]) {
  policy[key]=Number(payload[name]);delete payload[name];
 }
 const areas=[];
 for(const name of Object.keys(payload))if(name.startsWith('pacingArea:')) {
  if(String(payload[name]).trim()!=='')areas.push([name.slice('pacingArea:'.length),Number(payload[name])]);
  delete payload[name];
 }
 policy.areaArrivalCaps=Object.fromEntries(areas);
 return policy;
}

export function pacingTrialTerms(plan,{esc,time}) {
 const list=(services,trial)=>services.map(s=>{
  const ordinary=s.arrivalCovers===null?'No arrival cover limit':`${s.arrivalCovers}${trial?'':` covers per ${s.intervalMinutes} minutes`}`;
  const limit=trial?`${ordinary} → ${plan.arrivalCovers} covers per ${s.intervalMinutes} minutes`:ordinary;
  return `<li>${esc(s.name)} · ${esc(time(s.startAt))} to ${esc(time(s.endAt))} · ${esc(limit)}</li>`;
 }).join('');
 return `<h5>Trial services</h5><ul>${list(plan.services,true)}</ul><h5>Control services</h5><ul>${list(plan.controls,false)}</ul>`;
}

function trialComparison({trial,control},{esc}) {
 const format=new Intl.NumberFormat(undefined,{maximumFractionDigits:2});
 const wait=({median,min,max,sampleSize,missing})=>`${median===null?'—':`${format.format(median)} min (range ${format.format(min)}–${format.format(max)})`} · ${sampleSize} recorded, ${missing} missing`;
 const covers=({attendedCovers,attendedParties})=>`${attendedCovers} across ${attendedParties} ${attendedParties===1?'party':'parties'}`;
 const rows=[
  ['Selected services',trial.services,control.services],
  ['Service minutes observed',format.format(trial.observedMinutes),format.format(control.observedMinutes)],
  ['Attended covers',covers(trial),covers(control)],
  ['Median recorded queue wait',wait(trial.waits),wait(control.waits)],
  ['Abandoned queue parties',trial.abandonedParties,control.abandonedParties],
  ['Recorded kitchen-cap exceptions',trial.kitchenCapExceptions,control.kitchenCapExceptions],
 ];
 return `<div class="table-scroll" tabindex="0" role="region" aria-label="Pacing trial comparison"><table><thead><tr><th scope="col">Measure</th><th scope="col">Trial</th><th scope="col">Control</th></tr></thead><tbody>${rows.map(([label,a,b])=>`<tr><th scope="row">${esc(label)}</th><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join('')}</tbody></table></div><p class="help">Covers use recorded seating. Waits run from queue intake to recorded seating or another recorded outcome. Kitchen exceptions count approved kitchen-cap overrides during service. Differences are observational and may reflect demand, staffing or time observed.</p>`;
}

export function renderPacingTrials({trials,generatedAt},services,{esc,time,field,select,form,badge,button}) {
 const published=services.filter(s=>s.status==='published');
 const activeIds=new Set(trials.filter(t=>t.status==='active').flatMap(t=>t.plan.services.map(s=>s.id)));
 const upcoming=published.filter(s=>!s.closedAt&&s.startAt>generatedAt&&!activeIds.has(s.id));
 const controls=published.filter(s=>s.endAt<=generatedAt&&!trials.some(t=>t.plan.services.some(row=>row.id===s.id)));
 const choices=rows=>rows.map(s=>[s.id,`${s.name} · ${time(s.startAt)}`]);
 const serviceList=(label,name,rows)=>select(label,name,choices(rows),'',`required multiple size="4" aria-label="${esc(label)}"`);
 const prepare=upcoming.length&&controls.length?`<details><summary>Prepare a pacing trial</summary><p class="help">Choose upcoming services and earlier services for comparison. Use Ctrl or ⌘ to select several. The approved limit takes effect for new bookings as soon as a manager approves it.</p>${form('pacing.trial.prepare',serviceList('Trial services','serviceIds',upcoming)+serviceList('Control services','controlServiceIds',controls)+field('Temporary arrival covers per interval','arrivalCovers','number','','required min="1" max="500" step="1"')+field('Reason for trial','reason','text','','required maxlength="1000"'),'Prepare for approval')}</details>`:'<p class="help">A trial needs an upcoming published service and a past published control service.</p>';
 const cards=trials.map(trial=>`<article class="card"><div class="split-heading"><h4>${esc(trial.plan.services[0].name)} pacing trial</h4>${badge(trial.status)}</div><p class="help">Approved ${esc(time(trial.approvedAt))}${trial.stoppedAt?` · Stopped ${esc(time(trial.stoppedAt))}`:''}</p><details><summary>Reviewed services and limits</summary>${pacingTrialTerms(trial.plan,{esc,time})}</details>${trial.results?trialComparison(trial.results,{esc}):'<p class="help">Report access requires permission for all selected services.</p>'}${trial.status==='active'?button('Stop pacing trial','stop-pacing-trial',trial.id):''}</article>`).join('');
 return `<section aria-label="Pacing trials"><h3>Pacing trials</h3>${prepare}${cards}</section>`;
}
function violationList(violations,{esc}) {
 return `<ul>${violations.map(row=>`<li><strong>${esc(row.label)}</strong> <span class="help">(${esc(row.kind)})</span>: limit ${esc(row.limit)} · current ${esc(row.current)} · projected ${esc(row.projected)} · excess ${esc(row.excess)}</li>`).join('')}</ul>`;
}
export function warningLabel(booking,{esc}) {
 return booking.pacingOverride?`<span class="badge" data-status="warning">${esc('Pacing override')}</span>`:'';
}
export function renderPacingWarning(violations,{esc,field}) {
 if(!violations.length)return '';
 return `<div class="card wide"><div role="alert"><h4>Pacing limits exceeded</h4><p>Review every exceeded limit before confirming this override.</p>${violationList(violations,{esc})}</div><div class="form-grid">${field('Pacing override reason','pacingReason','text','','required maxlength="1000"')}<label><input type="checkbox" name="pacingConfirm" value="yes" required> I confirm this pacing override and the exceeded limits above.</label></div></div>`;
}
export function renderPacing(report,state,{esc,time,guest,who}) {
 const parties=ids=>ids.map(id=>state.bookings.find(booking=>booking.id===id)).filter(Boolean);
 const bookingCard=(booking,showOverride=false)=>{
  const override=booking.pacingOverride;
  return `<article class="card"><strong>${esc(guest(booking.guestId)?.name || 'Erased guest')}</strong> ${warningLabel(booking,{esc})}<p>${esc(booking.partySize)} guests · ${esc(time(booking.startAt))} · ${esc(booking.status)}</p>${showOverride&&override?`<p>Override by ${esc(override.actor==='guest'?'Guest booking':who(override.actor))} · ${esc(time(override.at))}<br>${esc(override.reason)}</p>${violationList(override.violations,{esc})}`:''}</article>`;
 };
 const rows=report.intervals.map(interval=>{
  const areas=Object.entries(interval.areas).map(([area,counts])=>`<li>${esc(area)}: ${esc(counts.covers)}${counts.heldCovers?` + ${esc(counts.heldCovers)} checkout-held`: ''} / ${esc(counts.limit)} covers${counts.full?' · <strong>Full</strong>':''}</li>`).join('');
  return `<tr><th scope="row">${esc(time(interval.startAt))}<br>to ${esc(time(interval.endAt))}${interval.full?' <span class="badge" data-status="warning">Full</span>':''}</th><td>${esc(interval.covers)}${interval.heldCovers?` + ${esc(interval.heldCovers)} checkout-held`: ''} / ${esc(interval.limit)} covers</td><td>${esc(interval.parties)}${interval.heldParties?` + ${esc(interval.heldParties)} checkout-held`: ''} / ${esc(interval.partyLimit)} parties</td><td>${areas?`<ul>${areas}</ul>`:'No area limits set'}</td><td><details><summary>Bookings (${esc(interval.bookingIds.length)})</summary>${parties(interval.bookingIds).map(booking=>bookingCard(booking)).join('') || '<p>No bookings in this interval.</p>'}</details></td></tr>`;
 }).join('');
 return `<div class="split-heading"><h3>Service pacing</h3><span class="badge">${esc(report.totalCovers)} / ${esc(report.limit)} service covers</span></div>${report.heldCovers?`<p class="help">${esc(report.heldCovers)} checkout-held covers also reserve service capacity until their expiry.</p>`:''}<p class="help">As of ${esc(time(report.generatedAt))}. Arrival intervals: ${esc(report.policy.intervalMinutes)} minutes. Concurrent dining cover limit: ${esc(report.policy.concurrentCovers)}.${Object.entries(report.kitchenConcurrentCaps).length?` Kitchen concurrent caps: ${Object.entries(report.kitchenConcurrentCaps).map(([area,cap])=>`${esc(area)} ${esc(cap)}`).join(', ')}.`: ''}</p><div class="table-scroll" tabindex="0" role="region" aria-label="Service pacing by arrival interval; scroll for all columns"><table class="pacing-table"><thead><tr><th>Arrival interval</th><th>Covers / limit</th><th>Parties / limit</th><th>Kitchen areas / limits</th><th>Booking detail</th></tr></thead><tbody>${rows || '<tr><td colspan="5">No arrival intervals in this service.</td></tr>'}</tbody></table></div><details><summary>Pacing overrides (${esc(report.overrideCount)})</summary>${parties(report.overrideBookingIds).map(booking=>bookingCard(booking,true)).join('') || '<p>No pacing overrides recorded.</p>'}</details>`;
}
