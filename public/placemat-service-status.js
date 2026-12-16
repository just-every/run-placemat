import {lateEditor} from './placemat-late.js';
import {needsEditor} from './placemat-needs.js';
const label=value=>String(value||'').replaceAll('-',' ');
export const floorLegend=()=>`<div class="legend" aria-label="Service floor states">${['reserved','seated','mains','dessert','check-dropped','needs-bussing','ready'].map(v=>`<span>${label(v)}</span>`).join('')}</div>`;
export function duration(minutes) {
 const total = Math.abs(minutes);
 const hours = Math.floor(total / 60);
 return (minutes < 0 ? '−' : '') + (hours ? `${hours}h ` : '') + `${total % 60}m`;
}
export function stageLabel(stage,{esc},compact=false){
 const status = esc(label(stage?.status || 'reserved'));
 if (stage?.elapsedMinutes == null) return compact ? status : `${status} · time not recorded`;
 // A booking record can predate service by hours or days. It is not a seat observation.
 const record = stage.source === 'booking-record';
 if (compact && record && stage.status === 'reserved') return status;
 const timer = `<span data-stage-since="${esc(stage.since)}">${duration(stage.elapsedMinutes)}</span>`;
 const elapsed = record ? `Booking age ${timer}` : timer;
 return compact ? `${status}<span class="floor-duration">${elapsed}</span>` : `${status} · ${elapsed}`;
}
export function statusEditor(booking,state,stage,{esc,form,select,field,who,time}){
 const history=(state.serviceEvents||[]).filter(e=>e.bookingId===booking.id),last=history.at(-1);
 const choices=[...new Set([...(stage?.nextStages||[]),...(stage?.nextFloorStages||[])])];
 return `<article class="card"><h3>Service status</h3><p>${esc(label(stage?.serviceStatus))} · ${stageLabel(stage,{esc})}</p><p class="help">Staff-recorded observations. Paid leaves the table dirty; record clearing and ready before seating another party. Ready never shortens the confirmed turn or reset.</p>${choices.length?form('booking.stage',`<input type="hidden" name="bookingId" value="${esc(booking.id)}">`+select('Next service step','stage',choices.map(v=>[v,label(v)]))+field('Observation note (optional)','reason','text','','maxlength="1000"'),'Record service step'):''}${last?`<details><summary>Correct the latest observation</summary><p>Restores the state before ${esc(label(last.after.status))} / ${esc(label(last.after.floorStatus))}; keeps the original observation in history. Physical clashes refuse correction.</p>${form('booking.stage',`<input type="hidden" name="bookingId" value="${esc(booking.id)}"><input type="hidden" name="correctsEventId" value="${esc(last.id)}">`+field('Correction reason','reason','text','','required maxlength="1000"'),'Record correction')}</details>`:''}${lateEditor(booking,{esc,form,field,select,who,time})}${needsEditor(booking,{esc,form,field,select,who,time})}<h4>Service history</h4>${history.map(e=>`<p>${esc(time(e.at))} · ${esc(who(e.actor))} · staff-recorded<br>${esc(label(e.before.status))} / ${esc(label(e.before.floorStatus))} → ${esc(label(e.after.status))} / ${esc(label(e.after.floorStatus))}${e.correctsEventId?' · correction':''}${e.reason?`<br>${esc(e.reason)}`:''}</p>`).join('')||'<p>Detailed service observations not recorded.</p>'}</article>`;
}
export function shiftHandover(state,serviceId,stages,{esc,guest,who,time,tableNames,canEdit,button}){
 const rows=state.bookings.filter(b=>b.serviceId===serviceId);
 return `<h3>Shift handover</h3><p class="help">Current recorded state and its original observations. Staff observations do not claim a connected POS check or payment.</p>${rows.map(b=>{
 const late=b.status==='booked'&&Date.parse(b.startAt)<Date.now();
 const stage=stages?.[b.id],events=(state.serviceEvents||[]).filter(e=>e.bookingId===b.id),last=events.at(-1);
 return `<article class="card"><h4>${esc(guest(b.guestId)?.name||'Erased guest')} · ${esc(tableNames(b.tableIds))}</h4><p>${late?'Late party · ':''}${esc(label(stage?.serviceStatus||b.status))} · ${stageLabel(stage,{esc})}</p>${last?`<p class="help">${esc(time(last.at))} · ${esc(who(last.actor))} · staff-recorded${last.correctsEventId?' correction':''}${last.reason?`<br>${esc(last.reason)}`:''}</p>`:'<p class="help">Detailed status history not recorded.</p>'}${canEdit?button('Update service','service-status',b.id):''}<details><summary>Observation history (${events.length})</summary>${events.map(e=>`<p>${esc(time(e.at))} · ${esc(who(e.actor))} · ${esc(label(e.after.status))} / ${esc(label(e.after.floorStatus))}${e.correctsEventId?' · correction':''}${e.reason?`<br>${esc(e.reason)}`:''}</p>`).join('')||'<p>No detailed observations.</p>'}</details></article>`;
 }).join('')||'<p>No reservations for handover.</p>'}`;
}
