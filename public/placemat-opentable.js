export function openTableForm({esc,timezone}){
 return `<article class="card"><h3>OpenTable</h3><p>Upload both exports for one restaurant. Reservation clocks use ${esc(timezone)}. Publish your dated services and set up the tables before mapping.</p>
 <details><summary>Supported CSV columns</summary>
 <p>Guestbook requires Guest ID and Name (or First Name and Last Name). Optional columns include Email, Phone, Tags, Notes, Email Opt-In and Visit Count.</p>
 <p>Reservations requires Reservation ID, Guest ID, Date, Time, Service, Table, Covers and Status. Optional columns include Restaurant, Restaurant ID, UTC Offset and Notes. Use the same Guest ID in both files. For a Guestbook-only import, provide a reservations CSV with just its header.</p>
 <p>Use YYYY-MM-DD or MM/DD/YYYY and HH:MM or h:mm AM/PM. Separate multiple tags or tables with a semicolon. Include the UTC Offset for repeated clock times. Each file supports up to 100 rows and 64 KiB, with a combined request limit of 100 KiB.</p></details>
 <form data-command="opentable.preview">
 <label>OpenTable Guestbook CSV<input type="file" name="guestbook" accept=".csv,text/csv" required></label>
 <label>OpenTable reservations CSV<input type="file" name="reservations" accept=".csv,text/csv" required></label>
 <button type="submit">Preview OpenTable import</button>
 </form><div id="opentable-plan"></div></article>`;
}

const metrics=[['guests','Guests'],['reservations','Future reservations'],['covers','Future covers'],['tags','Guest tags'],['notes','Guest and reservation notes'],['optedIn','Email opt-in status'],['optedOut','Email opt-out status'],['unknown','Email status unknown']];

export function openTablePreview(plan,{esc,select,button}){
 const mappingFields=(kind,label)=>plan.mappings[kind].map(mapping=>`<div data-map-kind="${kind}" data-map-key="${esc(mapping.key)}">${select(`${label} · ${mapping.label}`,kind,[['','Choose destination'],...(mapping.choices??plan.tableChoices).map(({id,label})=>[id,label])],mapping.target,'')}</div>`).join('');
 const table=(label,head,rows)=>`<div class="table-scroll"><table aria-label="${label}"><thead><tr>${head.map(value=>`<th scope="col">${value}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(value=>`<td>${esc(value??'')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
 return `<h4>OpenTable import preview</h4><p>Preview leaves the floor and guest records unchanged. Opt-in values are retained as export status only.</p>
 ${table('OpenTable reconciliation',['Measure','In exports','Reconciled'],metrics.map(([key,label])=>[label,plan.counts[key].exported,plan.counts[key].reconciled]))}
 ${plan.days.length?table('OpenTable totals by venue date',['Date','Exported bookings','Reconciled bookings','Exported covers','Reconciled covers'],plan.days.map(({day,reservations,covers})=>[day,reservations.exported,reservations.reconciled,covers.exported,covers.reconciled])):''}
 ${plan.excludedReservations?`<p>${plan.excludedReservations} past or inactive reservations are excluded. The row report lists their locations.</p>`:''}
 ${plan.diagnostics.length?`<details open><summary>CSV row report</summary><ul>${plan.diagnostics.map(({severity,message,location})=>`<li><strong>${esc(location.artifact)} row ${location.row} · ${esc(severity)}</strong> ${esc(message)}</li>`).join('')}</ul></details>`:''}
 ${plan.mappings.services.length||plan.mappings.tables.length?`<form data-command="opentable.map"><h5>Service and table mapping</h5><div class="form-grid">${mappingFields('services','Service')}${mappingFields('tables','Table')}</div><button type="submit">Preview updated mapping</button></form>`:''}
 <details><summary>Guest preview</summary>${table('Reconciled guests',['Row','Guest ID','Guest','Contact','Tags','Notes','Email status','Reported visits','Change'],plan.guests.map(g=>[g.row,g.sourceId,g.name,[g.email,g.phone].filter(Boolean).join(' · '),g.tags.join(', '),g.notes,g.consentStatus??'Unknown',g.visitCount,g.change]))}</details>
 <details><summary>Reservation preview</summary>${table('Reconciled reservations',['Row','Reservation ID','Guest','Local arrival','Service','Tables','Covers','Notes','Change'],plan.bookings.map(b=>[b.row,b.sourceId,b.guestName,`${b.localDate} ${b.localTime} ${b.offset} (${b.timezone})`,b.service,b.tables.join(', '),b.partySize,b.notes,b.existing?'Already imported':'Add to floor']))}</details>
 ${plan.canApply?`<label><input type="checkbox" id="opentable-confirm"> I reviewed the OpenTable plan and approve this import.</label><div class="actions">${button('Apply reviewed OpenTable import','opentable-apply')}</div>`:'<p>Resolve the row errors and preview again before applying.</p>'}`;
}

export function openTableMappings(form){
 return Object.fromEntries(['services','tables'].map(kind=>[kind,Object.fromEntries(
  [...form.querySelectorAll(`[data-map-kind="${kind}"] select`)].map(select=>[select.closest('[data-map-key]').dataset.mapKey,select.value])
 )]));
}
