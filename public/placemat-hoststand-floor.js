import {lateEditor} from './placemat-late.js';
import {esc,hidden,field,select,form,tableField,timeFields,bookingIntake,waitlist,paymentLink} from './placemat-hoststand-forms.js';

function handover(data,booking,time){
 const manager=['owner','admin'].includes(data.actor.role),people=data.assignees.map(p=>[p.id,p.name]),who=id=>data.assignees.find(p=>p.id===id)?.name||id;
 const tasks=(booking.handover||[]).map(task=>{
  const completed=(task.history||[]).some(e=>e.action==='completed')||task.state==='completed',owns=task.ownerId===data.actor.id,canRead=manager||owns;
  const ids=hidden('bookingId',booking.id)+hidden('taskId',task.id);
  return `<article class="card" data-handover-task="${esc(task.id)}"><h4>${esc(task.kind)} · ${esc(booking.name)}</h4><p>Booking ${esc(booking.id)} · ${completed?'Completed':Date.parse(task.dueAt)<Date.now()?'Overdue':'Open'}<br>Assigned to ${esc(who(task.ownerId))} · Due ${esc(time(task.dueAt))}</p>${canRead&&task.text?`<p>${esc(task.text)}</p>`:''}${canRead?(task.history||[]).map(e=>e.outcome?`<p>Recorded outcome: ${esc(e.outcome)}</p>`:'').join(''):''}${!completed&&(manager||owns)?`<details><summary>Hand over this follow-up</summary>${form('booking.handover.assign',ids+select('Next follow-up owner','ownerId',people,task.ownerId,'required')+timeFields('Next due time','dueAt',task.dueAt,data),'Hand over follow-up')}</details>${form('booking.handover.complete',ids+field('Recorded outcome','outcome','text','','required maxlength="1000"'),'Complete guest follow-up')}`:''}</article>`;
 }).join('');
 return `<details${tasks?' open':''}><summary>Guest follow-up${tasks?` (${booking.handover.length})`:''}</summary>${tasks||'<p>No guest follow-up for this party.</p>'}${form('booking.handover',hidden('bookingId',booking.id)+select('Follow-up type','kind',[['request','Resolve guest request'],['callback','Promised callback']])+select('Deposit exception (optional)','paymentRequestId',[['','No deposit exception'],...(booking.paymentRequests||[]).filter(p=>p.state!=='paid').map(p=>[p.requestId,`$${(p.amountCents/100).toFixed(2)} · ${p.state}`])])+field('Guest follow-up','text','text','','required maxlength="1000"')+select('Follow-up owner','ownerId',people,data.actor.id,'required')+timeFields('Follow-up due time','dueAt',new Date(Date.now()+3600000).toISOString(),data),'Assign follow-up')}</details>`;
}
function payments(booking,time){
 return (booking.paymentRequests||[]).map(p=>`<article class="card" data-payment-request="${esc(p.requestId)}"><h4>Payment request</h4><p>${esc(new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(p.amountCents/100))} · ${esc(p.state)}${p.dueAt?` · Due ${esc(time(p.dueAt))}`:''}</p>${paymentLink(p.url)}<div class="actions">${['paid','cancelled','refunded'].includes(p.state)?'':form('payment.link',hidden('requestId',p.requestId),'Issue guest payment link')}${form('payment.sync',hidden('requestId',p.requestId),'Check payment status')}</div></article>`).join('');
}
function party(data,b,serviceId,time){
 const ids=hidden('bookingId',b.id),names=b.tableIds.map(id=>data.tables.find(t=>t.id===id)?.label||'Unassigned cover').join(', '),other=data.bookings.filter(row=>row.serviceId===serviceId&&row.id!==b.id);
 return `<article class="card" id="host-booking-${esc(b.id)}" tabindex="-1" data-device-booking="${esc(b.id)}"><h3>${esc(b.name)}</h3><p>${esc(b.partySize)} guests · ${esc(time(b.startAt))}</p><p>${esc(names)} · ${esc(b.status)}${b.staffIntake?` · ${esc(b.staffIntake.source)} · ${esc(b.staffIntake.contactPreference)} contact preference`:""}${b.assignmentLocked?' · Assignment locked':''}</p>${b.nextStages.length?form('stage',ids+select('Next seating step','stage',b.nextStages.map(s=>[s,s])),'Record seating step'):''}<details><summary>Change seats</summary>${form('move',ids+tableField(data,b.tableIds,true)+field('Seating reason (optional)','reason','text','','maxlength="500"'),'Move party')}${other.length?form('booking.swap',ids+select('Swap with party','otherBookingId',other.map(row=>[row.id,row.name]))+field('Swap reason (optional)','reason','text','','maxlength="500"'),'Swap parties'):''}${form('booking.lock',ids+hidden('locked',!b.assignmentLocked),b.assignmentLocked?'Unlock assignment':'Lock assignment')}</details>${b.source==='phone'&&b.bookingStatus==='booked'?`<details><summary>Change phone booking</summary>${form('booking.phone.change',ids+field('Party size','partySize','number',b.partySize,'required min="1" max="500"')+timeFields('Arrival time','startAt',b.startAt,data),'Change booking')}</details>`:''}${lateEditor(b,{esc,form,field,select,time,who:id=>data.assignees.find(p=>p.id===id)?.name||id})}${handover(data,b,time)}${payments(b,time)}</article>`;
}
function tableOverview(tables,bookings,time){
 const rooms=new Map(),assignments=new Map();
 for(const table of tables){
  const room=rooms.get(table.area)||[];
  room.push(table);rooms.set(table.area,room);
 }
 for(const booking of bookings.filter(b=>b.floorStatus!=='ready')){
  for(const tableId of booking.tableIds){
   const parties=assignments.get(tableId)||[];
   parties.push(booking);assignments.set(tableId,parties);
  }
 }
 return `<section aria-label="Host stand floor"><h2>Floor</h2>${[...rooms].map(([area,roomTables])=>
  `<h3>${esc(area)}</h3><ul class="host-stand-tables">${roomTables.map(table=>{
   const parties=(assignments.get(table.id)||[]).sort((a,b)=>a.startAt.localeCompare(b.startAt));
   return `<li class="card" data-host-table="${esc(table.id)}"><h4>${esc(table.label)}</h4><small>${table.seats} seats</small>${parties.map(b=>
    `<p><a href="#host-booking-${esc(b.id)}">${esc(b.name)}</a><br><span class="badge" data-status="${esc(b.floorStatus)}">${esc(b.floorStatus.replaceAll('-',' '))}</span> <small>${esc(time(b.startAt))}</small></p>`
   ).join('')||'<p>No parties assigned</p>'}</li>`;
  }).join('')}</ul>`
 ).join('')||'<p>No physical tables configured.</p>'}</section>`;
}
export function floorMarkup(data,serviceId){
 const formatter=new Intl.DateTimeFormat('en-US',{timeZone:data.venue.timezone,dateStyle:'medium',timeStyle:'short'});
 const time=at=>formatter.format(new Date(at)),service=data.services.find(s=>s.id===serviceId);
 const bookings=data.bookings.filter(b=>b.serviceId===serviceId);
 return `<article class="card"><h2>${esc(data.device.label)}</h2><p>Signed in as <strong>${esc(data.actor.name)}</strong></p><div class="actions"><button type="button" data-host-action="lock">Switch staff</button><button type="button" class="secondary" data-host-action="lock">Lock stand</button><button type="button" class="secondary" data-host-action="refresh">Refresh floor</button></div></article>${select('Service','deviceService',data.services.map(s=>[s.id,s.name]),serviceId)}<div class="host-stand-overview">${tableOverview(data.tables,bookings,time)}${waitlist(data,serviceId)}</div>${bookingIntake(data,service)}<section aria-label="Host stand parties"><h2>Bookings & guest follow-up</h2>${bookings.map(b=>party(data,b,serviceId,time)).join('')||'<p>No current parties for this service.</p>'}</section>`;
}
