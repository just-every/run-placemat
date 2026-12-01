import {renderCloseReport} from './placemat-close-report.js';
import {renderRisk} from './placemat-risk.js';
import {renderPerformance} from './placemat-performance.js';

async function renderRepeatVisits(root,{api,esc,select,empty}) {
 root.innerHTML=`<h3 id="repeat-visits-heading">Repeat-visit cohorts</h3><div role="status">Loading repeat-visit cohorts…</div>`;
 try{
  const report=await api('/api/reports/repeat-visits');
  if(!report.cohorts.length){root.querySelector('[role=status]').innerHTML=empty('No attended reservations to group yet.');return;}
  const monthDate=month=>new Date(`${month}-01T00:00:00Z`);
  const formatter=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'long',year:'numeric'});
  const label=month=>formatter.format(monthDate(month));
  const selected=report.cohorts.find(cohort=>cohort.returns.length)??report.cohorts[0];
  root.innerHTML=`<h3 id="repeat-visits-heading">Repeat-visit cohorts</h3><p class="help">Across all reservation history, guests are grouped by their first seated or completed reservation’s start month in ${esc(report.timezone)}. Each guest counts once per later month they attended.</p>${select('First visit month','cohortMonth',report.cohorts.map(({firstMonth})=>[firstMonth,label(firstMonth)]),selected.firstMonth)}<div id="repeat-visits-result" aria-live="polite"></div>`;
  const picker=root.querySelector('select'),result=root.querySelector('#repeat-visits-result');
  function showCohort(){
   const cohort=report.cohorts.find(item=>item.firstMonth===picker.value);
   const counts=new Map(cohort.returns.map(({month,guests})=>[month,guests]));
   const date=monthDate(cohort.firstMonth),through=monthDate(report.throughMonth),rows=[];
   date.setUTCMonth(date.getUTCMonth()+1);
   for(;date<=through;date.setUTCMonth(date.getUTCMonth()+1)){
    const month=date.toISOString().slice(0,7);
    rows.push(`<tr><th scope="row">${esc(label(month))}</th><td>${counts.get(month)??0}</td></tr>`);
   }
   result.innerHTML=`<p>${cohort.guests} ${cohort.guests===1?'guest':'guests'} in the ${esc(label(cohort.firstMonth))} cohort.</p>${rows.length?`<div class="table-scroll"><table aria-label="Monthly returning guests"><thead><tr><th scope="col">Return month</th><th scope="col">Returning guests</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`:empty('Later months will appear here as they begin.')}`;
  }
  picker.addEventListener('change',showCohort);
  showCohort();
 }catch(error){
  root.innerHTML=`<h3 id="repeat-visits-heading">Repeat-visit cohorts</h3><p role="alert">${esc(error.message)}</p>`;
 }
}

/* REPORT-001: use the server's rows and definitions for every drilldown and CSV. */
export function renderReports({state,canEdit,canRead=false,readOnly=false,scoped=false,api,esc,field,select,empty,polling=false,who}) {
 const root=document.querySelector('#reports-content');
 if(!canEdit&&!canRead){root.innerHTML=empty('A venue manager can open reservation reports.');return;}
 // Background floor synchronization must not replace a report being read or a saved publication.
 if(polling&&root.querySelector('#reservation-filters'))return;
 const all=rows=>[['','All'],...rows];
 root.innerHTML=`<form id="reservation-filters"><div class="form-grid">${select('Venue','venue',all([[state.venue.name,state.venue.name]]))}${select('Period','period',[['all','All dates'],['past','Past services'],['current','Current services'],['future','Future services']])}${field('Local service date from','dateFrom','date')}${field('Local service date through','dateTo','date')}${select('Shift','serviceId',scoped?state.services.map(s=>[s.id,s.name]):all(state.services.map(s=>[s.id,s.name])))}${select('Area','area',all([...new Set(state.tables.map(t=>t.area||'Dining room'))].map(a=>[a,a])))}${select('Source','source',all([...new Set(state.bookings.map(b=>b.source))].map(s=>[s,s])))}${select('Status','status',all(['booked','seated','completed','cancelled','no-show'].map(s=>[s,s])))}${field('Smallest party','partyMin','number','','min="1" max="500"')}${field('Largest party','partyMax','number','','min="1" max="500"')}<div class="wide"><button type="submit">Apply report filters</button></div></div></form><div id="reservation-result" aria-live="polite"></div>`;
 // Report selectors allow the empty "All" choice.
 root.querySelectorAll('select').forEach(el=>el.required=false);
 const form=root.querySelector('form'),result=root.querySelector('#reservation-result');
 if(!readOnly&&!scoped){
  const cohorts=document.createElement('section');cohorts.className='card';cohorts.setAttribute('aria-labelledby','repeat-visits-heading');root.append(cohorts);
  renderRepeatVisits(cohorts,{api,esc,select,empty});
 }
 const performance=document.createElement('section');performance.id='performance-content';root.append(performance);
 renderPerformance({root:performance,state,readOnly,api,esc,select,empty,who});
 if(!readOnly){
 const close=document.createElement('section');close.id='close-report-content';root.append(close);renderCloseReport({root:close,state,api,esc,select,empty,who});
 const risk=document.createElement('section');risk.id='risk-content';root.append(risk);
 renderRisk({root:risk,state,api,esc,select,field,empty,who});
 }
 async function refresh(){
  const search=new URLSearchParams();for(const [key,value] of new FormData(form))if(value)search.set(key,value);
  result.textContent='Loading reservation report…';
  try{
   const report=await api('/api/reports/reservations?'+search);
   const rows=bookings=>bookings.length?bookings.map(r=>`<article class="card"><h4>${esc(r.service)} · ${r.partySize} guests</h4><p><code>${esc(r.bookingId)}</code></p><p>${esc(new Intl.DateTimeFormat('en-US',{timeZone:report.timezone,dateStyle:'medium',timeStyle:'short'}).format(new Date(r.startAt)))} · ${esc(r.areas.join(', '))} · ${esc(r.tables.join(', '))}</p><p>${esc(r.source)} · ${esc(r.status)}</p></article>`).join(''):empty('No reservations match these filters.');
   result.innerHTML=`<p class="help">${esc(report.venue)} · ${esc(report.timezone)} · Generated ${esc(report.generatedAt)}. Dates refer to the service start in the venue timezone.</p>${readOnly?'':`<p><a class="button-link" href="/api/reports/reservations.csv?${esc(search)}" download>Download matching rows CSV</a> · <a class="button-link" href="/api/report-export.csv?kind=visits&amp;${esc(search)}" download>Download attended visits CSV</a></p>`}${[['booked','Booked'],['attended','Attended'],['cancelled','Cancelled'],['noShow','No-show'],['activeBooked','Still booked'],['pacingOverrides','Pacing overrides']].map(([key,label])=>{const metric=report.summary[key],rate=report.summary.rates[key];return `<details class="card"><summary>${label}: ${metric.covers} covers · ${metric.bookings} reservations${rate?` · ${rate.percentage===null?'No denominator':`${rate.percentage.toFixed(2)}% (${rate.numerator}/${rate.denominator} covers)`}`:''}</summary><p class="help">${esc(metric.definition)}</p>${rows(report.rows.filter(r=>metric.bookingIds.includes(r.bookingId)))}</details>`;}).join('')}<details class="card" open><summary>All matching reservations (${report.rows.length})</summary>${rows(report.rows)}</details>`;
  }catch(error){result.textContent=error.message;result.setAttribute('role','alert');}
 }
 form.addEventListener('submit',event=>{event.preventDefault();refresh();});
 refresh();
}
