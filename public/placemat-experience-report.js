const summary = row => `<p>${row.bookedTickets} booked · ${row.heldTickets} held · ${row.attendedTickets} attended · ${row.cancelledTickets} cancelled · ${row.noShowTickets} no-show tickets</p>`;
const localTime = timeZone => new Intl.DateTimeFormat('en-US',{
 timeZone,year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'shortOffset'
});

export function renderExperienceReport({root,state,api,esc,select,empty}){
 const serviceIds=new Set([
  ...(state.experiences??[]).filter(e=>e.status==='published').flatMap(e=>e.serviceIds),
  ...state.bookings.filter(b=>b.experience).map(b=>b.serviceId)
 ]);
 const localDate=localTime(state.venue.timezone);
 const choices=state.services.filter(s=>serviceIds.has(s.id)).sort((a,b)=>b.startAt.localeCompare(a.startAt))
  .map(s=>[s.id,`${s.name} · ${localDate.format(new Date(s.startAt))}`]);
 root.innerHTML='<h3>Experience seating and settlement</h3>';
 if(!choices.length){root.innerHTML+=empty('Publish an experience to see its seating and settlement.');return;}
 root.innerHTML+=`<form class="form-grid">${select('Experience service','serviceId',choices)}<div class="wide"><button type="submit">Open experience report</button></div></form><div aria-live="polite"></div>`;
 const form=root.querySelector('form'),result=form.nextElementSibling;
 let request=0;
 const addOns=items=>items.length?`<h5>Add-ons</h5><ul>${items.map(item=>`<li>${esc(item.name)} · ${item.bookedQuantity} booked · ${item.heldQuantity} held</li>`).join('')}</ul>`:'';
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  const current=++request,search=new URLSearchParams(new FormData(form));
  result.removeAttribute('role');
  result.textContent='Loading experience report…';
  try{
   const report=await api('/api/reports/experiences?'+search);
   if(current!==request)return;
   const reportTime=localTime(report.timezone);
   const at=value=>esc(reportTime.format(new Date(value)));
   const format=new Intl.NumberFormat('en-US',{style:'currency',currency:report.currency});
   const money=cents=>format.format(cents/100);
   const receipts=row=>`<p>Charged ${money(row.chargeCents)} · Refunded ${money(row.refundCents)} · <strong>Net receipts ${money(row.netReceiptCents)}</strong></p>`;
   const seating=row=>`<section class="card">
     <h5>Seating · ${at(row.startAt)}</h5>${summary(row)}${addOns(row.addOns)}${receipts(row)}
     <details><summary>Check-ins and reservations (${row.bookings.length})</summary>
      ${row.bookings.map(b=>`<p><code>${esc(b.id)}</code> · ${b.tickets} tickets · ${esc(b.ticketClass)} · ${esc(b.status)}</p>
       ${b.checkIns.length?`<ul>${b.checkIns.map(e=>`<li>${at(e.at)} · ${esc(e.source)} · ${e.correctsEventId?'Correction to ':''}${esc(e.stage)}</li>`).join('')}</ul>`:empty('No check-in observations recorded.')}`).join('')||empty('No confirmed reservations for this seating.')}
     </details>
     <details><summary>Stripe transactions (${row.transactions.length})</summary>
      ${row.transactions.map(t=>`<p>${t.kind==='charge'?'Charge':'Refund'} · ${money(t.amountCents)} · ${at(t.recordedAt)}<br>
       Transaction <code>${esc(t.id)}</code>${t.kind==='refund'?` · Charge <code>${esc(t.chargeId)}</code>`:''}<br>Reservation <code>${esc(t.bookingId)}</code></p>`).join('')||empty('No recorded charges or refunds.')}
     </details>
    </section>`;
   result.innerHTML=`<p class="help">${esc(report.venue)} · ${esc(report.service.name)} · ${at(report.service.startAt)} · ${esc(report.timezone)}${report.service.closedAt?` · Closed ${at(report.service.closedAt)}`:''} · As of ${at(report.generatedAt)}</p>
    <p class="help">Booked tickets include seated and completed reservations. Held tickets come from live checkouts. Net receipts are recorded charges less refunds, before processor fees.</p>
    <p><a class="button-link" href="/api/reports/experiences.csv?${esc(search)}" download>Download settlement CSV</a> <span class="help">Uses the latest holds and recorded transactions.</span></p>
    ${report.experiences.map(e=>`<article class="card"><h4>${esc(e.name)}</h4>${summary(e)}${addOns(e.addOns)}${receipts(e)}
     <details><summary>Ticket inventory for the service</summary><ul>${e.ticketInventory.map(t=>`<li>${esc(t.name)} · ${t.bookedTickets} booked · ${t.heldTickets} held${t.limit===null?'':` · ${t.unusedTickets} unused of ${t.limit}`}</li>`).join('')}</ul></details>
     ${e.seatings.map(seating).join('')||empty('No bookings or live holds for this experience.')}</article>`).join('')||empty('No experiences for this service.')}`;
  }catch(error){
   if(current!==request)return;
   result.textContent=error.message;
   result.setAttribute('role','alert');
  }
 });
}
