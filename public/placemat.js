import {prepareFloorAction,saveFloorAction,unconfirmedFloorAction} from './placemat-floor-requests.js';
import {openTableForm,openTablePreview,openTableMappings} from './placemat-opentable.js'
import {templateSettings,reminderPreview} from './placemat-message-templates.js'
import {renderExperiences} from './placemat-experiences.js'
import {mountReportSchedules} from './placemat-report-schedules.js'
import {api,esc,field,select} from './placemat-ui.js'
import {phoneIntake,parsePhone,selectReturningGuest} from './placemat-phone.js'
import {parseFeeForm,merchantSettings} from './placemat-fees.js'
import {managementWork} from './placemat-booking-management-staff.js'
import {delegationSettings,leadGrant,serverGrant,financeGrant} from './placemat-delegation.js'
import {mountGroup} from './placemat-group.js'
import {deviceSettings} from './placemat-hoststand-settings.js'
import {paymentWork} from './placemat-payments.js'
import {handoverWork} from './placemat-handover.js'
import {toUtc as venueToUtc} from './placemat-local-time.js'
import {restaurantSetup,updatePolicySummary,onboardingPayload,bookingPreview} from './placemat-onboarding.js'
import {serviceNotes,preorderSummary} from './placemat-service-notes.js'
import {createAudit} from './placemat-audit.js'
import {renderServiceChanges} from './placemat-service-changes.js'
import {businessExports} from './placemat-business-export.js'
import {renderInquiries} from './placemat-inquiries.js'
import {requestSummary} from './placemat-requests.js'
import {renderAllocation} from './placemat-allocation.js';
import {pacingFields,parsePacing,renderPacing,renderPacingTrials,pacingTrialTerms,renderPacingWarning,warningLabel} from './placemat-pacing.js';
import {duration,stageLabel,statusEditor,shiftHandover} from './placemat-service-status.js';
import {renderSchedules,scheduleEditor,parseSchedule,schedulePlan} from './placemat-schedules.js';
import {renderQueue,queueIntakeFields,queueCloseForm,intakeSettings,queueManagementLink,renderLiveWait,queueOfferForm} from './placemat-queue.js';
import {turnPolicyFields,parseTurnPolicy} from './placemat-turns.js';
import {bookingRuleFields,parseBookingRules} from './placemat-rules.js';
import { guestProfile,profileSummary,returnOffers,duplicatePreview,mergePreview,mergeJournal,unmergePreview,mountGuestSegments } from './placemat-profiles.js';
import {checkCommandPayload,checkFields,checkReviewQueue,checkSpend} from './placemat-check-matches.js';
import { renderReports } from './placemat-reports.js';
import {assignmentEditor,hostGrant} from './placemat-assignments.js';
import {createTimeline} from './placemat-timeline.js';
import {createPublicSearch} from './placemat-search.js';
import {mountPublicReviews,reportHeight,widgetSettings,parseOrigins} from './placemat-widget.js';
import {bookingSource,sourceName,sourceLabel} from './placemat-booking-sources.js';
import {socialBookingSettings} from './placemat-social-booking-links.js';
import {createAnalyticsConsent} from './placemat-analytics.js';
import {analyticsSettings,analyticsPayload} from './placemat-analytics-settings.js';
import {renderCombinations,combinationEditor,validateCombination} from './placemat-combinations.js';
import {activeTables,onFloorAt,roomNames,renderRooms,roomEditor,tableEditor as physicalTableEditor,floorChangePayload,floorPlanPreview,createFloorSync} from './placemat-floor-plan.js';
import {createStaffing,servingLabel} from './placemat-staffing.js';
/* Live restaurant screens: transport, venue time, rendering, and form actions. */
const $ = (selector, root = document) => root.querySelector(selector);
const empty = text => `<p class="empty">${esc(text)}</p>`;
const emptyRoom = text => `<div class="empty-room"><img src="/brand/empty-room.svg" alt="" width="160" height="90"><p>${esc(text)}</p></div>`;
const badge = value => `<span class="badge" data-status="${esc(String(value).toLowerCase())}">${esc(value)}</span>`;
const searchIcon = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4.5 4.5"/></svg>';
const button = (text, action, id = '', secondary = true) => `<button type="button" ${secondary ? 'class="secondary"' : ''} data-action="${action}" data-id="${esc(id)}">${esc(text)}</button>`;
const form = (command, content, submit, disabled = false, className = '') => `<form data-command="${command}"${className ? ` class="${className}"` : ''}><fieldset ${disabled ? 'disabled' : ''}><div class="form-grid">${content}<div class="wide"><button type="submit">${esc(submit)}</button></div></div></fieldset></form>`;
let serviceStatusId='',assignmentId='',floorArea='',floorSection='',floorServer='',busyCount=0;
function reviewingGuest() {
  return [...document.querySelectorAll('#guest-results > details[open]')].some(card=>{
    const bounds=card.getBoundingClientRect();
    return bounds.bottom>0&&bounds.top<innerHeight&&[...card.querySelectorAll('[data-guest-review],[data-merge-journal]')].some(panel=>panel.hasChildNodes());
  });
}
const floorSync=createFloorSync({api,refresh:()=>loadStaff(true),isBusy:()=>busyCount>0||reviewingGuest()||!!document.querySelector('[data-seating-preview] fieldset')?.getClientRects().length});
let onboardingRules;
let openingBookingIds, bookOpenedAt;
const isNewBooking = booking => openingBookingIds && !openingBookingIds.has(booking.id);
const newBookingMarker = booking => isNewBooking(booking) ? '<span class="badge" data-new-booking>New</span>' : '';
let openTableInput,openTablePlan;
let data, state, actor, serviceId = '', floorTime = '', guestQuery = '', guestTag = '', importPlan, importCsv = '';
let guestResultsRequest = 0;
let checkData;
const isPublic = document.body.dataset.page === 'public';
const publicSearch = isPublic ? createPublicSearch({api,esc,field,select,notice,analytics:createAnalyticsConsent({api,esc})}) : null;
const canEdit = () => actor && !actor.agent && ['owner', 'admin'].includes(actor.role);
const canOperateFloor = () => canEdit() || actor && !actor.agent && ['host','lead'].includes(actor.role);
const isOwner = () => canEdit() && actor.role === 'owner';
const canIntake = () => canEdit() || actor && !actor.agent && actor.role === 'host';
const canSeat = () => canEdit() || actor?.role==='lead' || actor?.role === 'host' && state.pacingHostIds?.includes(actor.id);
const pacingReviews = new WeakMap();
const canPrepare = () => canEdit() || actor?.agent;
const timeline=createTimeline({api,serviceSelect,who:id=>who(id),esc,field,select,form,button,time,localTime,canOperate:canOperateFloor});
const audit=createAudit({api,esc,field,select,time,isOwner});
const guest = id => data.guests.find(g => g.id === id);
const who = id => data.names?.[id] || data.people?.find(person => person.id === id)?.displayName || 'Unknown person';
const service = () => state.services.find(s => s.id === serviceId);
const tableNames = ids => ids.map(id => state.tables.find(t => t.id === id)?.label ?? id).join(', ');
const zone = () => state.venue.timezone;
const staffing=createStaffing({api,esc,field,select,form,button,guest,time,who,tableNames,canEdit,canOperate:canOperateFloor,servers:()=>(data.people||[]).filter(p=>p.status==='active'&&(state.serverIds||[]).includes(p.id))});
function notice(message, kind = '') {
  const el = $('#notice'); el.textContent = message; el.dataset.kind = kind; el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  if (kind === 'error' && el.getBoundingClientRect().top < 0) el.scrollIntoView({block:'center'});
}
function partsAt(value, timezone) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-CA', {timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(value)).filter(p => p.type !== 'literal').map(p => [p.type,p.value]));
}
function localTime(value, timezone = zone()) { const p = partsAt(value, timezone); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; }
function time(value) { return new Intl.DateTimeFormat('en-US', {timeZone:zone(),dateStyle:'medium',timeStyle:'short'}).format(new Date(value)); }
function toUtc(value,offset) { return venueToUtc(value,zone(),offset); }
// Keep the native picker and let its selected text wrap at narrow widths.
function serviceSelect(name, choices, value, attributes) {
  const text = choices.find(([id]) => id === value)?.[1] ?? choices[0]?.[1] ?? '';
  return select('Service', name, choices, value, attributes)
    .replace('<select', '<span class="service-choice"><select')
    .replace('</label>', `<span aria-hidden="true">${esc(text)}</span></span></label>`);
}
function serviceChoices() { return state.services.map(s => [s.id, `${s.name} · ${time(s.startAt)} · ${s.closedAt?'closed':s.status}`]); }
function serviceField() { return select('Service', 'serviceId', state.services.filter(s => s.status === 'published').map(s => [s.id,`${s.name} · ${time(s.startAt)}`]), serviceId); }
function tableField(selected = [], required = false) { return `<label class="wide">Tables <span class="help">${required ? 'Choose the exact tables for this assignment.' : 'Leave empty for automatic assignment.'} Use Ctrl or ⌘ to select several.</span><select name="tableIds" multiple ${required ? 'required' : ''}>${activeTables(state).map(t => `<option value="${esc(t.id)}" ${selected.includes(t.id) ? 'selected' : ''}>${esc(t.label)} · ${t.seats} seats</option>`).join('')}</select></label>`; }
function personFields() { return field('Guest name', 'name', 'text', '', 'required maxlength="200" autocomplete="name"') + field('Party size', 'partySize', 'number', 2, 'required min="1" max="500"') + field('Email', 'email', 'email', '', 'autocomplete="email"') + field('Phone', 'phone', 'tel', '', 'autocomplete="tel"'); }
function startField(value = '') { return field(`Arrival (${zone()})`, 'startAt', 'datetime-local', value || floorTime, 'required'); }
async function loadStaff(polling = false) {
  const editor = actor ? canEdit() : 'editor' in document.body.dataset;
  const nextState=api('/api/state');
  const checks=nextState.then(({actor})=>!actor.agent&&['owner','admin'].includes(actor.role)
    ?api('/api/check-matches').then(data=>({data}),error=>({error})):null);
  const [next, people, checkResult] = await Promise.all([nextState, editor ? api('/auth/operators').then(rows => ({rows}), error => ({error})) : null, checks]);
  if (polling && !floorSync.canRefresh()) return;
  if (!openingBookingIds) { openingBookingIds = new Set(next.state.bookings.map(booking => booking.id)); bookOpenedAt = new Date().toISOString(); }
  data = next; state = next.state; actor = next.actor;
  if (people?.error && canEdit()) throw people.error;
  if(actor.role==='owner'&&!onboardingRules)onboardingRules=(await api('/api/onboarding')).defaults;
  data.people = !canEdit() ? [] : people ? people.rows : await api('/auth/operators');
  if (!state.services.some(s => s.id === serviceId)) { serviceId = state.services[0]?.id || ''; floorTime = ''; }
  if (!floorTime && service()) floorTime = floorStart(service());
  $('#venue-name').textContent = state.venue.name; $('#venue-zone').innerHTML = `<span>${esc(zone())}</span><span>${actor.agent ? 'Agent preparation access' : actor.role === 'member' ? 'Read-only access' : 'Live operations'}</span>`;
  const floorReady=renderFloor(),servicesReady=renderServices(); renderWaitlist(); renderInquiries({root:$('#inquiries-content'),state,people:data.people,actor,guest,api,esc,field,select,time,localTime,instant:toUtc,canEdit:canEdit(),onChange:()=>loadStaff()}); const guestsReady=renderGuests(checkResult); renderApprovals(polling); renderSettings(polling); renderMoveIn(); renderReports({state:{...state,services:state.reportScopes?.[actor.id]?state.services.filter(s=>state.reportScopes[actor.id].includes(s.id)):state.services},canEdit:canEdit(),canRead:actor.role==='lead'&&(state.reportScopes?.[actor.id]?.length||0)>0,readOnly:actor.role==='lead',scoped:state.reportScopes?.[actor.id]!==undefined,api,esc,field,select,empty,polling,who:id=>data.names?.[id]||data.people?.find(p=>p.id===id)?.displayName||id});
  await Promise.all([floorReady,servicesReady,guestsReady]);
  floorSync.synced(data.version, zone());
}
// During its service the floor opens at the current quarter hour, otherwise at the service's start.
function floorStart(s) { const now = Date.now(); return localTime(now >= Date.parse(s.startAt) && now < Date.parse(s.endAt) ? now - now % 900000 : s.startAt); }
function renderFloor() {
  floorLayout.disconnect();
  const s = service();
  const areas=roomNames(state),sections=s?.staffing?.sections || [],servers=s?.staffing?.servers || [];
  if(!sections.some(section=>section.id===floorSection))floorSection='';
  if(!servers.some(server=>server.id===floorServer))floorServer='';
  if(!areas.includes(floorArea))floorArea='';
  const view = $('#floor-room')?.dataset.view || 'plan';
  const focusedView = document.activeElement?.dataset.floorView;
  $('#floor-content').innerHTML = '<p id="floor-sync" class="help floor-sync" role="status" aria-live="polite"></p>' + (!s ? emptyRoom('Start by adding tables and creating a service below.') : `
    <div class="toolbar">
      ${serviceSelect('floor-service', serviceChoices(), serviceId)}
      ${field(`View at (${zone()})`, 'floor-time', 'datetime-local', floorTime)}
      ${areas.length > 1 || floorArea ? select('Room','floor-area',[['','All rooms'],...areas.map(area=>[area,area])],floorArea) : ''}
      ${sections.length ? select('Section','floor-section',[['','All sections'],...sections.map(section=>[section.id,section.name])],floorSection) : ''}
      ${servers.length ? select('Server','floor-server',[['','All servers'],...servers.map(server=>[server.id,server.name])],floorServer) : ''}
    </div>
    <div class="floor-overview">
      <strong id="floor-count"></strong>
      <div class="floor-views" role="group" aria-label="Floor view">
        ${['plan','list'].map(mode => `<button type="button" class="secondary" data-floor-view="${mode}" aria-pressed="${view === mode}">${mode === 'plan' ? 'Floor plan' : 'Table list'}</button>`).join('')}
      </div>
    </div>
    <div id="floor-room" data-view="${view}"></div>
    <div id="floor-staffing"></div><div id="floor-timeline"></div><div id="shift-handover"></div><div id="service-notes"></div>`);
  floorSync.render();
  $('#bookings').hidden = !s;
  if (!s) { $('#bookings-list').innerHTML = ''; return; }
  renderRoom(); renderBookings();
  if (focusedView) $(`[data-floor-view="${focusedView}"]`)?.focus({preventScroll:true});
  $('#service-notes').innerHTML=serviceNotes(state,s,{esc,form,field,select,canEdit:canEdit(),canReadShift:canEdit()||actor?.role==='host',who,time});
  const staffingReady=staffing.mount($('#floor-staffing'),state,s);
  timeline.mount($('#floor-timeline'),s,serviceChoices(),zone());
  $('#shift-handover').innerHTML=managementWork(state,serviceId,{actor,esc,form,select,guest,time,bookingContacts:data.bookingContacts,bookingMail:data.bookingMail})+handoverWork(state,serviceId,{esc,guest,who,time,form,field,select,actor,people:data.handoverPeople||[],localTime,paymentRequests:data.paymentRequests})+paymentWork({state,actor,paymentRequests:data.paymentRequests,refundCharges:data.refundCharges,refunds:data.refunds,refundNotices:data.refundNotices,refundFollowups:data.refundFollowups,bookingContacts:data.bookingContacts,feeWork:data.feeWork,people:data.handoverPeople},{esc,form,field,select,time,guest})+shiftHandover(state,serviceId,data.serviceStages,{esc,guest,who,time,tableNames,canEdit:canOperateFloor(),button});
  const pacingServiceId=serviceId,pacingReady=api('/api/pacing?serviceId='+encodeURIComponent(serviceId)).then(report=>{const target=$('#bookings-pacing');if(target&&serviceId===pacingServiceId)target.innerHTML=renderPacing(report,state,{esc,time,guest,who});});
  return Promise.all([staffingReady,pacingReady]);
}
// Keep the saved coordinates as anchors. Leave room for the chairs at the
// edges, and move colliding labels down only as far as their content needs.
const floorLayout = new ResizeObserver(() => {
  const map = $('#floor-room .floor-map');
  if (!map?.clientWidth) return;
  if (getComputedStyle(map).display === 'grid') {
    map.style.removeProperty('height');
    for (const marker of map.children) {
      marker.style.removeProperty('left');
      marker.style.removeProperty('top');
    }
    return;
  }
  const markers = [...map.children].map(node => ({
    node, x: Number(node.dataset.x), y: Number(node.dataset.y),
    width: node.offsetWidth, height: node.offsetHeight,
  })).sort((a,b) => a.y - b.y || a.x - b.x);
  const placed = [];
  const width = map.clientWidth - 32;
  let bottom = 0;
  for (const marker of markers) {
    const left = 16 + (width - marker.width) * marker.x / 100;
    let top = 22 + marker.y * 3;
    for (const box of placed) {
      if (left < box.right && left + marker.width > box.left) top = Math.max(top, box.bottom + 16);
    }
    marker.node.style.left = left + 'px';
    marker.node.style.top = top + 'px';
    placed.push({left, right:left + marker.width, bottom:top + marker.height});
    bottom = Math.max(bottom, top + marker.height);
  }
  map.style.height = (bottom + 36) + 'px';
});
document.addEventListener('click', event => {
  const button = event.target.closest('[data-floor-view]');
  if (!button) return;
  $('#floor-room').dataset.view = button.dataset.floorView;
  document.querySelectorAll('[data-floor-view]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
});
function renderRoom() {
  floorLayout.disconnect();
  $('#floor-count').textContent = '';
  let at;
  try { at = Date.parse(toUtc(floorTime)); } catch (error) { $('#floor-room').innerHTML = empty(error.message); return; }
  const now = Date.now();
  const bookings = state.bookings.filter(b => onFloorAt(b, at, now, data.serviceStages?.[b.id]?.actualSeatAt));
  const offers = state.waitlist.filter(row => ['offered','accepted'].includes(row.status) && row.offer
    && Date.parse(row.offer.expiresAt) > Date.now() && Date.parse(row.offer.setupStartAt || row.offer.startAt) <= at
    && Date.parse(row.offer.cleanupEndAt || row.offer.endAt) > at).map(row => row.offer);
  const heldFor=tableId=>offers.find(offer=>offer.tableIds.includes(tableId));
  const sections=service()?.staffing?.sections || [],servers=service()?.staffing?.servers || [];
  const sectionFor=table=>sections.find(section=>section.tableIds.includes(table.id));
  const sectionLabel=table=>{const section=sectionFor(table);return section?`${section.name} · ${servers.find(server=>server.id===section.serverId)?.name || 'Unassigned'}`:'No section assigned';};
  const tables=activeTables(state).filter(table=>table.inventoryKind!=='pool'&&(!floorArea||(table.area||'Dining room')===floorArea)&&(!floorSection||sectionFor(table)?.id===floorSection)&&(!floorServer||sectionFor(table)?.serverId===floorServer));
  const areas = new Set(tables.map(t => t.area || 'Dining room'));
  const period = new Intl.DateTimeFormat('en-US', {timeZone:zone(), dateStyle:'medium', timeStyle:'short'});
  const rows = tables.map(t => {
    const booking = bookings.find(b => b.tableIds.includes(t.id));
    const held = heldFor(t.id);
    const ready = state.bookings.findLast(b => b.status === 'completed' && b.tableIds.includes(t.id) && Date.parse(b.endAt) <= at && data.serviceStages?.[b.id]?.status === 'ready');
    const stage = held && !booking ? undefined : data.serviceStages?.[(booking || ready)?.id];
    const setup = booking?.status === 'booked' && Date.parse(booking.startAt) > at;
    const name = booking && (guest(booking.guestId)?.name || 'Erased guest');
    const area = t.area || 'Dining room';
    const protectedTurn = booking && stage?.status === 'ready';
    const status = protectedTurn ? 'reserved' : booking ? stage?.status || 'reserved' : held ? 'Held for waitlist' : ready ? 'ready' : 'available';
    const detail = booking ? `${name} · ${booking.partySize} guests · ${time(booking.startAt)} to ${time(booking.endAt)}`
      : held ? `Waitlist offer held until ${time(held.expiresAt)}` : ready ? 'Ready. Reserved turns and resets still apply.' : 'Available at selected time';
    const timer = protectedTurn ? 'Reserved · table ready, turn or reset still protected' : booking || (!held && ready) ? stageLabel(stage,{esc})
      : held ? `Held for waitlist until ${esc(time(held.expiresAt))}` : 'Available · no transition recorded';
    const caption = protectedTurn ? 'Reserved' : stage ? stageLabel(stage,{esc},true) : esc(status);
    const marker = `<div class="floor-table" data-stage="${esc(status)}" data-seats="${t.seats > 2 ? 4 : 2}" data-shape="${esc(t.shape || 'square')}"
      data-area="${esc(area)}" data-section="${esc(sectionFor(t)?.id || '')}" data-server="${esc(sectionFor(t)?.serverId || '')}"
      data-occupancy="${protectedTurn ? 'booked' : booking?.status || (held?'booked':'available')}" data-x="${t.x}" data-y="${t.y}"
      title="${esc(`${area} · ${sectionLabel(t)}. ${detail}`)}">
      <span class="top"><strong>${esc(t.label)}</strong><small>${t.seats} seats</small></span>
      <span class="floor-stage-caption">${caption}</span>
      ${booking ? `<span>${esc(name)}</span>${newBookingMarker(booking)}${setup?'<span>Setup before arrival</span>':''}` : ''}
      ${sectionFor(t) ? `<span class="muted">${esc(sectionFor(t).name)}</span>` : ''}
      ${areas.size > 1 ? `<span class="muted">${esc(area)}</span>` : ''}
    </div>`;
    const party = booking ? `<strong>${esc(name)}</strong> ${newBookingMarker(booking)}
      <br>${booking.partySize} ${booking.partySize === 1 ? 'guest' : 'guests'}
      <br><span class="muted">${esc(period.formatRange(new Date(booking.startAt),new Date(booking.endAt)))}</span>` : '';
    const row = `<tr><td><strong>${esc(t.label)}</strong> · ${t.seats} seats<br><span class="muted">${esc(area)}<br>${esc(sectionLabel(t))}</span></td>
      <td><div class="floor-list-state">${timer}</div>${setup ? `Setup reserved until ${esc(time(booking.startAt))}<br>` : ''}${party}</td></tr>`;
    return { marker, row, status, area, section:sectionFor(t)?.name || '', x:t.x, y:t.y };
  });
  const count = status => rows.filter(r => r.status === status).length;
  $('#floor-count').textContent = `${rows.length} ${rows.length === 1 ? 'table' : 'tables'} · ${count('ready')} ready · ${count('available')} available`;
  // The narrow plan flows in room, section and physical row order.
  const markers = [...rows].sort((a,b) => a.area.localeCompare(b.area) || a.section.localeCompare(b.section) || a.y-b.y || a.x-b.x);
  $('#floor-room').innerHTML = rows.length ? `
    <div class="floor-scroll" tabindex="0" role="region" aria-label="Floor plan at selected time">
      <div class="floor-map">${markers.map(r => r.marker).join('')}</div>
    </div>
    <div class="table-scroll"><table aria-label="Floor states and timers"><thead><tr><th>Table</th><th>Floor state / timer</th></tr></thead>
      <tbody>${rows.map(r => r.row).join('')}</tbody></table></div>`
    : empty('No tables match these room, section and server filters. Add tables or choose another filter.');
  const inventorySummary=(state.inventories||[]).filter(i=>!floorArea||i.name===floorArea).map(i=>{const units=state.tables.filter(t=>t.inventoryId===i.id),held=new Set(bookings.flatMap(b=>b.tableIds).filter(id=>units.some(t=>t.id===id))).size;return `<p>${esc(i.name)}: ${held} / ${i.capacity} ${i.kind==='pool'?'unassigned covers held (no physical seats)':'counter seats reserved'}</p>`;}).join('');
  if(inventorySummary)$('#floor-room').insertAdjacentHTML('afterbegin',`<section aria-label="Inventory occupancy">${inventorySummary}</section>`);
  const map = $('#floor-room .floor-map');
  if (map) {
    map.style.setProperty('--tables', rows.length);
    floorLayout.observe(map);
    for (const marker of map.children) floorLayout.observe(marker);
  }
}
function renderBookings() {
  const rows = state.bookings.filter(b => b.serviceId === serviceId).sort((a,b) => a.startAt.localeCompare(b.startAt));
  const sourceTotals = new Map();
  let covers = 0;
  for (const booking of rows) {
    const source = bookingSource(booking);
    const activeCovers = ['cancelled','no-show'].includes(booking.status) ? 0 : booking.partySize;
    covers += activeCovers;
    sourceTotals.set(source, (sourceTotals.get(source) ?? 0) + activeCovers);
  }
  const sources = [...sourceTotals].map(([source,total]) => [sourceName(source),total])
    .sort(([a],[b]) => a.localeCompare(b));
  const sourceSummary = sources.length
    ? `<p class="help"><strong>Covers by source</strong> · ${sources.map(([name,total]) => `${esc(name)} ${total}`).join(' · ')}</p>`
    : '';
  const s = service();
  $('#bookings-list').innerHTML = (canIntake()?phoneIntake({...s,timezone:zone()},data.guests,{esc,form,field,select,localTime}):'')+`<div class="split-heading"><h2>Bookings</h2><span class="badge">${covers} / ${s.coverLimit} covers</span></div>${sourceSummary}<p class="help" data-new-booking-count role="status" aria-live="polite">${rows.filter(isNewBooking).length} new since this view opened · ${esc(time(bookOpenedAt))}. Markers remain until you reopen the page.</p>${rows.length ? `<div class="table-scroll"><table class="bookings-table"><thead><tr><th>Guest</th><th>Arrival / end</th><th>Party / tables</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows.map(b => `<tr><td><strong>${esc(guest(b.guestId)?.name || 'Erased guest')}</strong> ${newBookingMarker(b)}<br><span class="muted">${esc(sourceLabel(b))}</span>${b.openTable?.notes?`<p class="help">OpenTable note · ${esc(b.openTable.notes)}</p>`:''}${data.bookingContacts?.[b.id]?`<p class="help">Reservation contact: ${esc(data.bookingContacts[b.id].name)} · ${esc(data.bookingContacts[b.id].email)}${data.bookingContacts[b.id].phone?' · '+esc(data.bookingContacts[b.id].phone):''}</p>`:''}${profileSummary(guest(b.guestId),{esc,who,time})}${requestSummary(b.requests,esc)}${preorderSummary(b.preorders,esc)}</td><td>${esc(time(b.startAt))}<br><span class="muted">until ${esc(time(b.endAt))}${b.setupStartAt&&b.setupStartAt<b.startAt?`<br>Setup from ${esc(time(b.setupStartAt))}`:''}${b.cleanupEndAt>b.endAt?`<br>Reset until ${esc(time(b.cleanupEndAt))}`:''}</span></td><td>${b.partySize} guests<br>${esc(tableNames(b.tableIds))}<br><span class="muted">${esc(servingLabel(b))}</span></td><td>${badge((data.serviceStages?.[b.id]?.serviceStatus||b.status).replaceAll('-',' '))}${warningLabel(b,{esc})}</td><td><div class="actions">${canOperateFloor()?button('Update service','service-status',b.id):''}${canEdit() ? `<a href="/api/calendar/${encodeURIComponent(b.id)}">Calendar</a>` : ''}${canOperateFloor() || actor?.agent ? button(canOperateFloor()?'Change assignment':'Prepare reassignment','reassign',b.id):button('Assignment history','reassign',b.id)}${b.assignmentLocked?' <span class="badge">Locked</span>':''}</div></td></tr>`).join('')}</tbody></table></div>` : empty('No bookings for this service yet. Share the guest booking page or add a walk-in.')}<div id="bookings-pacing"></div><div id="reassignment">${assignmentId&&state.bookings.find(b=>b.id===assignmentId)?renderAssignment(assignmentId):''}</div><div id="service-status-editor">${serviceStatusId&&canOperateFloor()&&state.bookings.find(b=>b.id===serviceStatusId)?statusEditor(state.bookings.find(b=>b.id===serviceStatusId),state,data.serviceStages?.[serviceStatusId],{esc,form,select,field,who,time}):''}</div>${canSeat() && s.status === 'published' && !s.closedAt ? `<details><summary>Add a walk-in</summary>${form('booking.walkin', serviceField() + personFields() + startField() + tableField() + field('Required table access tags (comma separated)','requiredAccessTags') + field('Manager rule override reason (only if needed)','overrideReason','text','','maxlength="1000"'), 'Seat walk-in')}</details>` : ''}`;
}
function renderAssignment(id) {return assignmentEditor(state.bookings.find(b=>b.id===id),state,data.version,{esc,guest,time,form,field,select,tableField,who,tableNames,canOperate:canOperateFloor(),canPrepare:canPrepare()});}
function serviceTime(value){const offset=new Intl.DateTimeFormat('en-US',{timeZone:zone(),timeZoneName:'shortOffset'}).formatToParts(new Date(value)).find(p=>p.type==='timeZoneName')?.value;return `${time(value)} (${offset})`;}
async function renderServices() {
  const openExperiences=[...document.querySelectorAll('#experiences-content [data-experience-entry][open]')].map(card=>card.dataset.experienceEntry);
  const editable = canEdit();
  $('#services-content').innerHTML = `<div id="pacing-trials-content"></div><div class="columns"><div><h3>Services</h3>${state.services.map(s => `<article class="card"><div class="split-heading"><h4>${esc(s.name)}</h4>${badge(s.closedAt?'closed':s.status)}</div><p>${esc(serviceTime(s.startAt))}<br>until ${esc(serviceTime(s.endAt))}</p><p class="help">${s.turnMinutes} minute turns · ${s.coverLimit} covers · version ${s.version}</p><div class="actions">${editable && s.status === 'draft' ? button('Edit service','edit-service',s.id) : ''}${canPrepare() && s.status === 'draft' ? button('Prepare publication','publish',s.id) : ''}${editable && s.status === 'published' && !s.closedAt ? button('Review turn rules','edit-turns',s.id)+button('Edit pacing','edit-pacing',s.id) : ''}</div></article>`).join('') || empty('Create your first service with its opening hours and capacity.')}<div id="service-editor">${editable ? serviceEditor() : ''}</div></div><div><h3>Tables</h3>${state.tables.length ? `<div class="table-scroll"><table><thead><tr><th>Table</th><th>Seats / shape</th><th>Area / position</th>${editable ? '<th></th>' : ''}</tr></thead><tbody>${state.tables.map(t => `<tr><td>${esc(t.label)}</td><td>${t.seats} · ${esc(t.shape || 'square')}${t.retiredAt?'<br><span class="badge">Retired</span>':''}</td><td>${esc(t.area || 'Dining room')}<br>${t.x}%, ${t.y}%</td>${editable ? `<td>${t.inventoryId?'<span class="help">Inventory unit</span>':t.retiredAt ? '<span class="help">History retained</span>' : button('Edit','edit-table',t.id)}</td>` : ''}</tr>`).join('')}</tbody></table></div>` : empty('Add each physical table. Bookings can combine tables when needed.')}<div id="table-editor">${editable ? tableEditor() : ''}</div>${inventoryEditor()}${renderCombinations(state,editable,{esc,field,select,form,button,empty})}${renderRooms(state,editable,{esc,field,select,form,button,empty})}</div></div>${renderSchedules(state,{canEdit:editable,form,field,select,esc,button})}<div id="service-changes-content"></div><div id="experiences-content"></div>`;
  renderExperiences({root:$('#experiences-content'),state,canEdit:editable&&!actor.deviceId,command:execute,refresh:loadStaff,esc,notice,who,openEntries:openExperiences,contactFor:booking=>data.bookingContacts?.[booking.id]||guest(booking.guestId)});
  renderServiceChanges({root:$('#service-changes-content'),state,refunds:data.refunds,canEdit:editable,command:execute,refresh:loadStaff,esc,who,guest,time,notice});
  if(editable){
    const target=$('#pacing-trials-content'),services=state.services;
    const report=await api('/api/pacing-trials');
    if(target.isConnected)target.innerHTML=renderPacingTrials(report,services,{esc,time,field,select,form,badge,button});
  }
}
function inventoryEditor(){
 const summary=(state.inventories||[]).map(i=>`<article class="card"><h4>${esc(i.name)}</h4><p>${i.capacity} ${i.kind==='counter'?'counter seats':'unassigned covers'} · ${i.turnMinutes} minute turns · ${i.arrivalCovers} arrival covers / ${i.intervalMinutes} minutes${i.adjacent?' · adjacent seats required':''}</p></article>`).join('');
 return `<section aria-label="Counters and pools"><h3>Counters & unassigned pools</h3>${summary}${canEdit()?`<details><summary>Define counter or pool</summary><p class="help">Inventory settings stay fixed for booking history. Pools reserve covers without physical seats; move a party to seats or a table before seating.</p>${form('inventory.create',field('Inventory name','name','text','','required maxlength="60"')+select('Inventory kind','kind',[['counter','Counter seats'],['pool','Unassigned cover pool']])+field('Inventory capacity','capacity','number',10,'required min="1" max="40"')+field('Inventory turn minutes','turnMinutes','number',90,'required min="15" max="360"')+field('Inventory arrival covers','arrivalCovers','number',20,'required min="1" max="500"')+field('Inventory interval minutes','intervalMinutes','number',30,'required min="5" max="120"')+select('Adjacent counter seats required','adjacent',[['true','Yes'],['false','No']])+field('Inventory access tags (comma separated)','accessTags'), 'Create inventory')}</details>`:''}</section>`;
}
function serviceEditor(s) {
  return `<details ${s || !state.services.length ? 'open' : ''}><summary>${s ? `Edit ${esc(s.name)}` : 'Create service'}</summary>${form('service.save', `<input type="hidden" name="id" value="${esc(s?.id || '')}">` + field('Service name','name','text',s?.name || '', 'required maxlength="120"') + field('Turn duration (minutes)','turnMinutes','number',s?.turnMinutes || 90,'required min="15" max="360"') + field(`Starts (${zone()})`,'startAt','datetime-local',s ? localTime(s.startAt) : '', 'required') + field('Start UTC offset (required only for repeated time)','startOffset','text','','placeholder="-04:00"') + field(`Ends (${zone()})`,'endAt','datetime-local',s ? localTime(s.endAt) : '', 'required') + field('End UTC offset (required only for repeated time)','endOffset','text','','placeholder="-05:00"') + field('Cover limit','coverLimit','number',s?.coverLimit || '', 'required min="1" max="500"') + pacingFields(s,state,{field,esc}) + bookingRuleFields(s??{bookingRules:state.venue.setup?.bookingDefaults??onboardingRules},{field}) + turnPolicyFields(s,state,{field,esc,localTime}), 'Save service')}<p class="help">Preview uses the entered service and your real tables, without saving a service, guest or booking.</p><button type="button" class="secondary" data-action="onboarding-preview">Preview booking page</button><div data-onboarding-preview></div></details>`;
}
function tableEditor(t) { return physicalTableEditor(t,state,{esc,field,select,form,guest,time}); }

function renderWaitlist() {
  const rows = state.waitlist.filter(w => w.serviceId === serviceId),s=service();
  $('#waitlist-content').innerHTML = `<p class="help">${esc(s?.name || 'Choose or create a service first.')} · arrival times use ${esc(zone())}</p>${canIntake()?queueOfferForm(s,{esc,form,tableFields:tableField([],true)}):''}${renderQueue(rows,{bookings:state.bookings,order:data.queueOrder,esc,who,time,guest,canReviewWait:canIntake()&&s?.status==='published'&&!s.closedAt&&Date.parse(s.endAt)>Date.now(),canEdit:canEdit(),canSeat:canSeat(),canIntake:canIntake(),form,field,select,tableNames,seatFields:()=>startField()+tableField()+field('Manager rule override reason (only if needed)','overrideReason','text','','maxlength="1000"')})}${canIntake() && s?.status === 'published' && !s.closedAt ? `<details><summary>Add a waiting party</summary>${form('waitlist.add',serviceField()+personFields()+queueIntakeFields({field,timezone:zone()}),'Add to waitlist')}</details>` : ''}<div id="queue-management-link"></div>${canEdit()?intakeSettings(s,{esc,form}):''}${canEdit()&&s?.status==='published'?queueCloseForm(s,{esc,form,field,time}):''}`;
}

function expandedGuests() {return [...document.querySelectorAll('#guest-results > details[open]')].map(card=>card.querySelector('[data-action=guest-review]')?.dataset.id);}
function checkUI() {
  return {esc,field,select,form,who,time,zone,localTime,tables:state.tables.filter(t=>t.inventoryKind!=='pool')};
}
let updateGuestSegments;
function renderGuests(checkResult) {
  const expanded=expandedGuests();
  const reviewOpen=$('#check-review')?.open??false;
  const openGroups=new Set([...document.querySelectorAll('[data-check-group][open]')].map(el=>el.dataset.checkGroup));
  checkData=checkResult?.data;
  const segments=$('#guest-segments');
  if(canEdit()){
    updateGuestSegments??=mountGuestSegments(segments,{api,esc,field,select});
    updateGuestSegments(data.version);
  }else if(updateGuestSegments){
    segments.replaceChildren();updateGuestSegments=undefined;
  }
  $('#guests-content').innerHTML = `${canEdit()?'<p><a href="/feedback/manage">Visit feedback and recovery</a> · <a href="/reviews/manage">Public reviews and replies</a></p>':''}<label class="search-field"><span class="search-label">${searchIcon}Find a guest</span><input type="search" id="guest-search" value="${esc(guestQuery)}" placeholder="Name, email or phone"></label><label>Filter by guest tag<input type="search" id="guest-tag" value="${esc(guestTag)}" maxlength="40" placeholder="Exact tag"></label><div id="guest-results"></div>`;
  if(checkData){
    $('#guests-content > .search-field').insertAdjacentHTML('beforebegin',checkReviewQueue(checkData,data.guests,checkUI()));
    $('#check-review').open=reviewOpen;
    for(const el of document.querySelectorAll('[data-check-group]'))el.open=openGroups.has(el.dataset.checkGroup);
  }else if(checkResult?.error){
    $('#guests-content > .search-field').insertAdjacentHTML('beforebegin','<p role="status">Check matches are unavailable. Refresh the venue to try again.</p>');
  }
  return renderGuestResults(expanded);
}
async function renderGuestResults(expanded=expandedGuests()) {
  const request=++guestResultsRequest;
  const query=guestQuery,tag=guestTag;
  const params=new URLSearchParams({search:query});
  if(tag.trim())params.set('tag',tag);
  const {guests:rows,returnOfferHistory}=await api('/api/guests?'+params);
  if(request!==guestResultsRequest)return;
  $('#guest-results').innerHTML = rows.map(g => {
    const visits = [...(g.history || []), ...state.bookings.filter(b => b.guestId === g.id).map(b => ({date:b.startAt, partySize:b.partySize, status:b.status}))].sort((a,b) => b.date.localeCompare(a.date));
    const spend=checkData?`<p data-check-spend>Attributed check spend ${checkSpend(checkData.spendByGuest[g.id]??0)}</p>`:'';
    return `<details class="card guest"${expanded.includes(g.id)?' open':''}><summary><span class="guest-name">${esc(g.name)}</span> <span class="muted">${esc([g.email, g.phone].filter(Boolean).join(' · '))}</span></summary><div class="guest-body"><div class="guest-visits">${spend}<p>${visits.length} recorded visits</p>${visits.length ? `<ul class="visits">${visits.map(v => `<li><span>${esc(v.date.length === 10 ? v.date : time(v.date))} · ${v.partySize} guests</span>${badge(v.status)}</li>`).join('')}</ul>` : ''}</div><div class="guest-notes">${g.openTable?`<p class="help">OpenTable email status · ${esc(g.openTable.consentStatus??'Unknown')} (export status only)${g.openTable.visitCount===undefined?'':` · ${esc(g.openTable.visitCount)} reported visits`}</p>`:''}${guestProfile(g,{esc,who,time,canEdit:canEdit(),form,field,select})}${returnOffers(g.id,returnOfferHistory?.[g.id],{esc,time,who,form,field,select,zone:zone()})}<button type="button" data-action="guest-review" data-id="${esc(g.id)}" aria-expanded="false">Review possible duplicates</button><div data-guest-review aria-live="polite"></div>${canEdit()?`<button type="button" class="secondary" data-action="guest-merge-journal" data-id="${esc(g.id)}" aria-expanded="false">Review merge journal</button><div data-merge-journal aria-live="polite"></div>`:''}</div></div>${isOwner() ? `<details><summary>Erase personal details</summary><p class="help">Erases this guest’s personal details and notes, including reviewed aliases and unresolved merged identities. Merge snapshots are removed and reversal becomes unavailable. Booking records remain anonymous.</p>${form('guest.erase', `<input type="hidden" name="guestId" value="${esc(g.id)}">${field('Type ERASE to confirm','confirm','text','','required pattern="ERASE" autocomplete="off"')}`, 'Erase guest')}</details>` : ''}</details>`;
  }).join('') || empty(query||tag.trim() ? 'No guests match your search.' : 'Guests appear here after a booking, walk-in, waitlist entry or import.');
}
async function loadGuestReview(button) {
  const target=button.parentElement.querySelector('[data-guest-review]');
  target.textContent='Loading current duplicate review…';button.setAttribute('aria-expanded','true');
  try{const {review}=await api('/api/guests?review='+encodeURIComponent(button.dataset.id));target.innerHTML=duplicatePreview(review,{esc,time,canEdit:canEdit(),spend:checkData?.spendByGuest});}
  catch(error){target.textContent='Duplicate review unavailable. Try again with current guest records.';throw error;}
}
async function loadGuestMergeJournal(button) {
  if(!canEdit())return;
  const target=button.parentElement.querySelector('[data-merge-journal]');
  target.textContent='Loading merge journal…';button.setAttribute('aria-expanded','true');
  try{const {merges}=await api('/api/guests/merges?guestId='+encodeURIComponent(button.dataset.id));target.innerHTML=mergeJournal(merges,{esc,time,who});}
  catch(error){target.textContent='Merge journal unavailable. Try again with current records.';throw error;}
}
function proposalDescription(p) {
  if(p.kind==='pacing.trial')return 'Approve a pacing trial';
  if(p.kind==='inventory.protect')return `${p.plan.action==='release'?'Release':'Protect'} direct website inventory · ${state.services.find(s=>s.id===p.plan.serviceId)?.name||'Service'}`;
  if(p.kind==='service.adjust')return `Extend service end to ${time(p.plan.endAt)} · ${state.services.find(s=>s.id===p.plan.serviceId)?.name||'Service'}`;
  if(p.kind==='allocation.improve')return `Review seating alternatives · ${state.services.find(s=>s.id===p.plan.serviceId)?.name||'Service'}`;
  if(p.kind==='floor.change')return `${p.plan.retire?'Retire':'Change'} table ${state.tables.find(table=>table.id===p.plan.tableId)?.label || p.plan.tableId}`;
  if(p.kind==='schedule.publish')return `Publish recurring services · ${p.plan.fromDate} through ${p.plan.toDate}`;
  const s = p.plan.service || state.services.find(s => s.id === p.plan.serviceId);
  if (p.kind === 'service.publish') return `Publish ${s?.name || p.plan.serviceId}${s ? ` · ${time(s.startAt)} to ${time(s.endAt)} · ${s.coverLimit} covers` : ''}`;
  if (p.kind === 'service.turns') return `Change future turn rules for ${s?.name || p.plan.serviceId} · ${(p.plan.impacts||[]).filter(i=>i.changed).length} existing reservations keep their original times`;
  if (p.kind === 'reminders') return `Prepare reminders for ${s?.name || p.plan.serviceId}`;
  const b = p.plan.booking || state.bookings.find(b => b.id === p.plan.bookingId);
  return `Move ${guest(b?.guestId)?.name || 'Erased guest'}${b ? ` · ${b.partySize} guests · ${time(b.startAt)}` : ''} to ${tableNames(p.plan.tableIds || [])}`;
}
function renderApprovals(polling = false) {
  if(polling && document.querySelector("#allocation-content")) return;
  $('#approvals-content').innerHTML = `${canPrepare() && service()?.status === 'published' ? `<div class="toolbar"><p>Prepare reminders for <strong>${esc(service().name)}</strong>.</p>${select('Reminder language','reminderLanguage',[['en','English'],['es','Spanish']],'en','required aria-label="Reminder language"')}${button('Prepare reminder batch','reminders',serviceId,false)}</div>` : ''}${state.proposals.filter(p=>!['allocation.improve','inventory.protect','service.adjust'].includes(p.kind)||!canEdit()).slice().reverse().map(p => `<article class="card"><div class="split-heading"><h4>${esc(proposalDescription(p))}</h4>${badge(p.status)}</div><p>${esc(p.reason)}</p><p class="help">Prepared by ${esc(p.preparation?.label||who(p.preparedBy))} · ${esc(time(p.preparedAt))}${p.approvedBy ? `<br>${p.status === 'declined' ? 'Declined' : 'Approved'} by ${esc(who(p.approvedBy))} · ${esc(time(p.approvedAt))}` : ''}</p>${p.kind==='reminders'&&p.plan.messages?reminderPreview(p.plan,{esc}):''}${p.kind==='pacing.trial'?pacingTrialTerms(p.plan,{esc,time}):p.kind==='schedule.publish'?schedulePlan(p.plan,{esc,time,field}):p.kind==='floor.change'?floorPlanPreview(p.plan,{esc,state,guest,time,tableNames}):''}<details><summary>Exact plan</summary><pre class="code-block">${esc(JSON.stringify(p.plan,null,2))}</pre></details>${p.status === 'pending' && canEdit() ? `<div class="actions">${p.kind==='floor.change'&&p.plan.approvable===false?'<p class="help">Resolve the conflicts and prepare a new floor plan before approval.</p>':button('Approve plan','approve',p.id,false)}${button('Decline','decline',p.id)}</div>` : ''}</article>`).join('') || empty('No proposals yet. Prepare a service publication, table reassignment or reminder batch.')}<h3>Approved reminders</h3><p>${state.reminders.length} reminders ready or previously exported.</p>${canEdit() ? '<a class="button-link" href="/api/reminders.csv" download>Download reminders CSV</a>' : ''}<details><summary>Reminder messages</summary>${state.reminders.map(r => `<div class="card"><p lang="${esc(r.language??'en')}" style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(r.message)}</p><p>${esc(r.language??'English')} · template version ${esc(r.templateVersion??'legacy')}${(r.policies??[]).map(p=>' · '+esc(p.source)+' policy version '+esc(p.version)).join('')}</p>${badge(r.status)}<p class="help">Approved by ${esc(who(r.approvedBy))} · ${esc(time(r.approvedAt))}</p></div>`).join('') || '<p>No approved reminders.</p>'}</details>`;
  if(canEdit()){const root=document.createElement('section');root.id='allocation-content';$('#approvals-content').prepend(root);renderAllocation({root,state,api,esc,select,field,empty,tableNames,time,who});}
}
function venueDiscoverySettings(profile) {
  return `<details><summary>Public venue listing</summary><p class="help">Publish your venue in diner discovery and in your company’s directory.</p>
    ${form('venue.discovery',
      `<label><input type="checkbox" name="enabled" value="true"${profile?.enabled?' checked':''}> List this venue publicly</label>`
      + field('Neighborhood','neighborhood','text',profile?.neighborhood??'','maxlength="120"')
      + field('Cuisine','cuisine','text',profile?.cuisine??'','maxlength="120"')
      + `<label>Menu<textarea name="menu" maxlength="5000">${esc(profile?.menu??'')}</textarea></label>`
      + `<label>Photo URLs (one HTTPS URL per line)<textarea name="photos" maxlength="12300">${esc(profile?.photos.join('\n')??'')}</textarea></label>`,
      'Save public listing')}
    ${profile?.enabled?'<p><a href="/venues/profile">Open public venue page</a> · <a href="/venues">Find a venue</a></p>':''}</details>`;
}
function renderSettings(polling=false) {
  if(polling && document.querySelector('#settings-content details'))return;
  const socialLinksOpen = $('#social-booking-settings')?.open;
  $('#settings-content').innerHTML = `${canEdit()?templateSettings(data.reminderTemplates,{esc,form}):''}${isOwner()?'<p><a href="/feedback/settings">Visit feedback settings</a></p>':''}${merchantSettings(data.merchantWork,{esc,form})}${deviceSettings(actor,{form,field})}${restaurantSetup(state,onboardingRules,{esc,field,form,isOwner:isOwner(),time,who})}${canEdit() ? form('venue.update', field('Venue name','name','text',state.venue.name,'required maxlength="120"') + field('Venue timezone','timezone','text',state.venue.timezone,'required placeholder="America/New_York"'), 'Save venue') : empty('Venue settings can be changed by an owner or admin.')}${isOwner()?delegationSettings(state,data.people,{esc,field,select,form}):''}${isOwner() ? `<details><summary>Agent preparation keys</summary><p class="help">Keys can read operations and prepare proposals. A signed-in person must approve each plan. Copy a new key immediately; it is shown once.</p>${form('key.create',field('Key name','name','text','','required maxlength="80"'),'Create preparation key')}<div id="key-result"></div>${(data.keys || []).map(k => `<article class="card"><strong>${esc(k.name)}</strong><p class="help">${esc(k.id)}</p>${badge(k.revoked_at ? 'Revoked' : 'Active')}${!k.revoked_at ? button('Revoke key','revoke-key',k.id) : ''}</article>`).join('')}</details>${widgetSettings(state,{esc,form,who,time})}${socialBookingSettings(state,{esc,form,field,select},socialLinksOpen)}${analyticsSettings(state,data,{esc,form,field,who,time})}${businessExports(data.businessExportKinds||[],esc)}<details><summary>Backup & restore</summary><p><a href="/costs">Operating costs and budgets</a></p><p><a href="/privacy">Guest privacy and retention</a></p><p><a href="/api/backup" download>Download venue backup</a></p><p class="help">Restore requires an empty product destination. Choose a backup archive and type RESTORE. The server validates its integrity and erasure fences.</p><form data-command="backup.restore"><label>Backup archive<input type="file" name="archiveFile" accept=".json,application/json" required></label>${field('Type RESTORE to confirm','confirm','text','','required pattern="RESTORE" autocomplete="off"')}<label>Trusted later backup for erasure journal (optional)<input type="file" name="journalFile" accept=".json,application/json"></label><button type="submit">Restore backup</button></form></details>` : ''}${canEdit() ? `<details><summary>People & invitations</summary><p class="help">Admin manages the floor. Hosts can change assignments and record service observations. Servers open only their own section sheet and kitchen view. Finance reads reconciliation and finance exports only. Members can read operations. Invitations need your configured production mail; local development suppresses mail.</p>${form('people.invite',field('Person name','displayName','text','','required maxlength="120"')+field('Email','email','email','','required')+select('Role','role',isOwner()?[['member','Read-only staff'],['admin','Manager'],['owner','Owner']]:[['member','Read-only staff']]),'Invite person',false,'inline')}<div>${data.people.map(p=>`<article class="card"><p><strong>${esc(p.displayName)}</strong> · ${esc(p.email)} · ${esc((state.leadIds||[]).includes(p.id)?'seating lead':(state.hostIds||[]).includes(p.id)?'host':(state.serverIds||[]).includes(p.id)?'server':(state.financeIds||[]).includes(p.id)?'finance':p.role)} · ${esc(p.status)}</p>${isOwner()?hostGrant(p,state,{esc,form})+leadGrant(p,state,{esc,form})+serverGrant(p,state,{esc,form})+financeGrant(p,state,{esc,form}):''}</article>`).join('')}</div></details>` : ''}`;
  const history=document.createElement('div');history.id='audit-content';$('#settings-content').append(history);audit.mount(history,state,who);
  if(isOwner())$('#settings-content').insertAdjacentHTML('afterbegin',venueDiscoverySettings(state.discovery));
  if(canEdit()){const schedules=document.createElement('div');$('#settings-content').prepend(schedules);void mountReportSchedules(schedules,{api,esc,field,notice});}
  if(isOwner()||data.groupAdmin){const group=document.createElement('div');group.id='group-content';$('#settings-content').prepend(group);void mountGroup(group,{api,esc,field,people:data.people||[],notice,reload:()=>loadStaff()});}
  if(canEdit())api('/api/hoststand/security-events').then(result=>{const target=$('#host-security-events');if(target)target.innerHTML=result.events.map(e=>`<p>${esc(e.action)} · ${esc(time(e.at))}${e.operator_id?' · '+esc(e.operator_id):''}</p>`).join('')||'<p>No host-stand security events.</p>'}).catch(error=>notice(error.message,'error'));
  if(isOwner())api('/api/hoststand/devices').then(result=>{const target=$('#registered-devices');if(target)target.innerHTML=result.devices.map(d=>`<article class="card"><strong>${esc(d.label)}</strong><p>${d.revoked_at?'Revoked':'Active'} · Expires ${esc(time(d.expires_at))}</p>${d.revoked_at?'':(Date.parse(d.expires_at)||Number(d.expires_at))<=Date.now()+7*86400000?'<p role="status">Lease renewal due: expires within seven days.</p>':''}${d.revoked_at?'':form('hoststand.renew',`<input type="hidden" name="deviceId" value="${esc(d.id)}">`+field('Renew lease (days)','days','number',30,'required min="1" max="30"'),'Renew host stand')+button('Revoke device','device-revoke',d.id)}</article>`).join('')}).catch(error=>notice(error.message,'error'));
}
function renderMoveIn() {
  const root = $('#move-in-content');
  const owner = isOwner();
  if (root.dataset.owner === String(owner)) return;
  root.dataset.owner = String(owner);
  root.innerHTML = owner ? `${openTableForm({esc,timezone:zone()})}<p class="help">Upload a Resy CSV from Guests → Guestbook, an OpenTable CSV from Reporting → Guest Export, or a Tablein-shaped guest CSV. Each file can contain up to 100 data rows and 64 KiB. Previewing does not change your venue.</p><form data-command="import.preview"><label>CSV file<input type="file" name="csvFile" accept=".csv,text/csv" required></label><button type="submit">Preview import</button></form><div id="import-plan"></div><details id="import-journal-section"><summary>Import journal & undo</summary><p class="help">Undo removes imported guest profiles that have no later edits or linked records.</p>${button('Load import journal','import-journal')}<div id="import-journal"></div></details>` : empty('The venue owner can preview, apply and undo a move-in import.');
  clearImportPlan();
  openTableInput=undefined;openTablePlan=undefined;
}
function renderOpenTablePlan(){
  $('#opentable-plan').innerHTML=openTablePlan?openTablePreview(openTablePlan,{esc,select,button}):'';
}
async function previewOpenTable(input){
  openTablePlan=undefined;renderOpenTablePlan();
  openTableInput=input;
  openTablePlan=(await api('/api/import/opentable/dry-run',input)).result;
  renderOpenTablePlan();
  notice(openTablePlan.canApply?'OpenTable preview ready for approval.':'Review the OpenTable CSV row report.',openTablePlan.canApply?'success':'error');
}
function clearImportPlan() {
  importPlan = undefined;
  importCsv = '';
  $('#import-plan')?.replaceChildren();
}
function renderImportPlan() {
  const plan = importPlan;
  const source = plan.sourceSummary;
  const rowLabel = plan.sourceRows === 1 ? 'data row' : 'data rows';
  const guestLabel = plan.counts.effects === 1 ? 'guest profile' : 'guest profiles';
  const counts = source
    ? `<p>CSV: ${source.rows} data rows, ${source.rowsWithNotes} with guestbook notes and ${source.rowsWithTags} with tags.</p>
       <p>Import plan: ${source.guests} guest profiles, ${source.guestsWithNotes} with notes or visit summaries and ${source.guestsWithTags} with tags.</p>
       ${source.sourceOnly.length ? `<details open><summary>Fields kept in the source CSV only</summary><ul>${source.sourceOnly.map(({column, heading, rows}) =>
         `<li>Column ${column}${heading ? ` (${esc(heading)})` : ''} · ${rows} ${rows === 1 ? 'row' : 'rows'}</li>`).join('')}</ul></details>` : ''}`
    : `<p>CSV: ${plan.sourceRows} ${rowLabel}. Import plan: ${plan.counts.effects} ${guestLabel}.</p>`;
  $('#import-plan').innerHTML = `<article class="card"><h3>Import preview</h3>${counts}${plan.diagnostics.map(d => `<p>${badge(d.severity)} ${d.location?.row ? `Row ${d.location.row}: ` : ''}${esc(d.message)}</p>`).join('')}<details><summary>Guest preview</summary><pre class="code-block">${esc(JSON.stringify(plan.preview,null,2))}</pre></details><p class="help">Plan fingerprint: ${esc(plan.fingerprint)}</p>${plan.canApply ? `<label><input type="checkbox" id="import-confirm"> I reviewed this plan and want to import these records.</label><div class="actions">${button('Apply reviewed import','import-apply','',false)}</div>` : '<p>Resolve the reported errors and preview the file again before applying.</p>'}</article>`;
}
const reversingImport = state => ['undoing', 'rolling_back'].includes(state);
async function loadJournal() {
  const result = (await api('/api/import/journal')).result;
  $('#import-journal').innerHTML = result.jobs.map(job => {
    const undo = ['undone', 'rolled_back'].includes(job.state) ? '' : button(
      reversingImport(job.state) ? 'Resume undo' : 'Review undo', 'import-review-undo', job.id,
    );
    return `<article class="card"><h4>${job.namespace === 'resy-guestbook' ? 'Resy Guestbook' : job.namespace === 'opentable-guest-export' ? 'OpenTable Guest Export' : 'Tablein guest import'}</h4><p>State: ${esc(job.state)} · ${esc(job.checkpoint)} / ${esc(job.total)}</p><p class="help">Fingerprint: ${esc(job.fingerprint)}</p><div class="actions">${button('View journal','import-job',job.id)}${undo}</div><div data-job-detail="${esc(job.id)}"></div></article>`;
  }).join('') || empty('No imports have been applied.');
}
function payloadFrom(formEl) {
  const values = Object.fromEntries(new FormData(formEl));
  if(formEl.dataset.command==='venue.discovery'&&values.enabled===undefined)values.enabled='false';
  if(formEl.querySelector('[name=guestVisible]'))values.guestVisible=new FormData(formEl).has('guestVisible');
  if(formEl.querySelector('[name=guestConfirmed]'))values.guestConfirmed=new FormData(formEl).has('guestConfirmed');
  if(formEl.querySelector('[name=acknowledged]'))values.acknowledged=new FormData(formEl).has('acknowledged');
  parseSchedule(formEl,values);
  if('amountCents' in values)values.amountCents=Number(values.amountCents);
  if('pacingInterval' in values)values.pacing=parsePacing(values);
  parseBookingRules(values);
  parseTurnPolicy(values,toUtc);
  for (const name of ['partySize','seats','x','y','turnMinutes','coverLimit','capacity','setupMinutes','coverCap','refundLimitCents','arrivalCovers','intervalMinutes']) if (name in values) values[name] = Number(values[name]);
  for(const name of ['tags','accessTags','requiredAccessTags'])if(name in values)values[name]=values[name].split(',').map(s=>s.trim()).filter(Boolean);
  for(const name of ['locked','enabled','onBreak','adjacent'])if(name in values)values[name]=values[name]==='true';
  if(formEl.querySelector('input[type=checkbox][name=adjacent]'))values.adjacent=new FormData(formEl).has('adjacent');
  if('version' in values)values.version=Number(values.version);
  if(formEl.querySelector('[name=contactConsent]'))values.contactConsent=new FormData(formEl).has('contactConsent');
  if('paused' in values)values.paused=values.paused==='true';
  if(formEl.querySelector('[name=serviceIds]'))values.serviceIds=new FormData(formEl).getAll('serviceIds');
  if(formEl.querySelector('[name=controlServiceIds]'))values.controlServiceIds=new FormData(formEl).getAll('controlServiceIds');
  if ('tableIds' in values) values.tableIds = new FormData(formEl).getAll('tableIds');
  if (values.tableIds?.length === 0) delete values.tableIds;
  if (values.id === '') delete values.id;
  parsePhone(formEl,values);
  return parseFeeForm(formEl.dataset.command,values);
}
async function execute(command, payload) {
  return (await api('/api/commands', {command,payload})).result;
}
async function busy(work, message = 'Saving…') {
  const controls = [...document.querySelectorAll('button:not(:disabled)')];
  busyCount++; controls.forEach(el => el.disabled = true);
  document.querySelectorAll('.app-main > section').forEach(section=>section.inert=true);
  document.querySelector('.app-main')?.setAttribute('aria-busy','true');
  notice(message);
  try { await work(); }
  catch (error) { notice(error.message, 'error'); }
  finally { busyCount--; controls.forEach(el => { if (el.isConnected) el.disabled = false; });
    document.querySelectorAll('.app-main > section').forEach(section=>section.inert=busyCount>0);
    document.querySelector('.app-main')?.setAttribute('aria-busy',String(busyCount>0));
  }
}
async function prepare(kind, plan, reason) {
  await execute('proposal.prepare', {kind,plan,reason}); await loadStaff();
  notice('Plan prepared. Review its exact details under Approvals before approving.', 'success');
  location.hash = 'approvals';
}
async function submitForm(el) {
  const command = el.dataset.command;
  if(command.startsWith('check.')){
    const result=await execute(command,checkCommandPayload(el,toUtc));
    await loadStaff();
    if(command==='check.record'){
      const group=$(`[data-check-group="${result.id}"]`);
      if(group)group.open=true;
    }
    notice({'check.record':'Checks recorded. Review each split below.','check.match':'Split matched. Guest spend updated.','check.reverse':'Match reversed. The split is ready for review.'}[command],'success');
    return;
  }
  const payload = payloadFrom(el);
  if(command==='return-offer.issue'||command==='return-offer.redeem'){
    await execute(command,payload);
    await loadStaff();
    notice(command==='return-offer.issue'?'Return offer issued.':'Return offer redeemed.','success');
    return;
  }
  if(['guest.merge','guest.unmerge'].includes(command)) {
    if(!canEdit())throw new Error('A venue manager must review guest merges.');
    const guestId=payload.guestId;
    if(command==='guest.unmerge')delete payload.guestId;
    const result=await execute(command,payload);
    await loadStaff();
    const button=[...document.querySelectorAll('[data-action="guest-merge-journal"]')].find(el=>el.dataset.id===guestId);
    if(button)await loadGuestMergeJournal(button);
    notice(command==='guest.merge'?'Reviewed profiles merged. Marketing permission remains not recorded.':`Unmerge complete. ${result.laterRecords.length} later records need assignment.`,'success');return;
  }
  if(['payment.guarantee-end','payment.guarantee-sync'].includes(command)){
   try{await execute(command,payload);}catch(error){await loadStaff();throw error;}
   await loadStaff();notice(command==='payment.guarantee-end'?'Guarantee authority ended. Review the recorded release outcome.':'Guarantee collection checked.','success');return;
  }
  if(command==='payment.guarantee-issue'){
   const result=await execute(command,payload);await loadStaff();const container=$('#guarantee-result');container.innerHTML='<label>Private guest collection link<input type="url" readonly></label><p>Copy this link now. No message has been sent.</p>';container.querySelector('input').value=result.guestUrl;notice('Private collection link created. Copy it now.','success');return;
  }
  if(command==='venue.onboard'){await execute(command,await onboardingPayload(el,payload));await loadStaff();notice('Restaurant setup and policy acknowledgment saved.','success');return;}
  if (command === 'floor.change') {
    const proposal=floorChangePayload(el);
    await prepare(proposal.kind,proposal.plan,proposal.reason); return;
  }
  if (command === 'combination.save') validateCombination(payload,state);
  if (command === 'embed.origins') payload.origins = parseOrigins(payload.origins);
  if (command === 'analytics.settings') { await execute(command, analyticsPayload(el)); await loadStaff(); notice('Saved successfully.', 'success'); return; }
  if (command === 'analytics.remove-key') { await execute(command, payload); await loadStaff(); notice('Saved key removed.', 'success'); return; }
  if(command==='opentable.preview'){
    const [guestbook,reservations]=await Promise.all([payload.guestbook.text(),payload.reservations.text()]);
    return previewOpenTable({guestbook,reservations});
  }
  if(command==='opentable.map')return previewOpenTable({...openTableInput,...openTableMappings(el)});
  if (command === 'import.preview') {
    clearImportPlan();
    if (payload.csvFile.size > 64 * 1024) throw new Error('CSV exceeds 64 KiB.');
    let csv;
    try { csv = new TextDecoder('utf-8', {fatal:true, ignoreBOM:true}).decode(await payload.csvFile.arrayBuffer()); }
    catch { throw new Error('Choose a UTF-8 CSV file.'); }
    importPlan = (await api('/api/import/dry-run',{csv})).result;
    importCsv = csv;
    renderImportPlan(); notice(importPlan.canApply ? 'Preview ready. Review the plan before applying.' : 'The preview found issues. Review the diagnostics.', importPlan.canApply ? 'success' : 'error'); return;
  }
  if (command === 'import.undo') {
    const {job} = (await api('/api/import/undo',payload)).result;
    clearImportPlan();
    await loadStaff();
    await loadJournal();
    notice(reversingImport(job.state) ? 'Undo paused between batches. Choose Resume undo to continue.' : `Import ${job.id}: ${job.state}.`, 'success');
    return;
  }
  if (command === 'backup.restore') {
    let archive;
    try { archive = JSON.parse(await payload.archiveFile.text()); } catch { throw new Error('Choose a valid JSON backup archive.'); }
    const journal=payload.journalFile?.size?JSON.parse(await payload.journalFile.text()):undefined;
    await api('/api/restore',{archive,confirm:payload.confirm,...(journal?{journal}:{})}); await loadStaff(); notice('Backup restored.', 'success'); return;
  }
  if(command==='hoststand.renew'){await api('/api/hoststand/renew',{deviceId:payload.deviceId,days:Number(payload.days)});await loadStaff();notice('Host stand lease renewed.','success');return;}
  if(command==='hoststand.pin'){await api('/api/hoststand/pin',{pin:payload.pin});el.reset();notice('Personal PIN saved. Previous stand sessions are locked.','success');return;}
  if(command==='hoststand.register'){const result=await api('/api/hoststand/devices',payload);$('#device-registration').innerHTML=`<p>Copy this one-use device code now. It expires in ten minutes.</p><pre class="code-block"></pre><button type="button" class="secondary" data-action="device-clear-code">Clear registration code</button>`;$('#device-registration pre').textContent=result.claimCode;notice('Device registered. Copy its code to the dedicated host stand.','success');return;}
  if (command === 'people.invite') {
    await api('/auth/invite',{...payload,returnTo:'/app'});await loadStaff();notice('Invitation recorded. Production sends a sign-in email; local development suppresses mail.','success');return;
  }
  if (command === 'key.create') {
    const result = (await api('/api/agent-keys',payload)).result;
    await loadStaff();
    $('#key-result').innerHTML = '<p>Copy this preparation key now. It will only be shown once.</p><pre class="code-block"></pre>';
    $('#key-result pre').textContent = result.key;
    notice('Preparation key created. Copy it before leaving this page.', 'success'); return;
  }
  if(command==='pacing.trial.prepare'){
    const {serviceIds,controlServiceIds,arrivalCovers,reason}=payload;
    await prepare('pacing.trial',{serviceIds,controlServiceIds,arrivalCovers},reason);return;
  }
  if(command==='schedule.preview'){await execute(command,payload);await loadStaff();location.hash='approvals';notice('Generated services ready for review. Approve the exact plan to publish.','success');return;}
  if (command === 'service.turns') {
    await prepare('service.turns',{serviceId:payload.serviceId,turnPolicy:payload.turnPolicy},payload.reason);return;
  }
  if (command === 'table.assign') {
    await prepare(command,{bookingId:payload.bookingId,tableIds:payload.tableIds},payload.reason); return;
  }
  for (const name of ['startAt','endAt','expectedEndAt','preferredAt','dueAt']) if (command!=='service.save'&&payload[name]) payload[name] = toUtc(payload[name],payload[name==='endAt'?'endOffset':'startOffset']);
  const retry = prepareFloorAction(el, command, payload, data.version);
  if(!retry&&['booking.walkin','waitlist.seat','booking.phone'].includes(command)&&(command!=='booking.phone'||canSeat())){
    const reviewPayload={...payload};delete reviewPayload.pacingReason;delete reviewPayload.pacingConfirm;
    const stamp=JSON.stringify(reviewPayload),previous=pacingReviews.get(el);
    if(previous?.stamp===stamp&&payload.pacingConfirm==='yes'){payload.pacingReview=previous.review;}
    else{
      const preview=await api('/api/pacing/preview',{command,payload:reviewPayload});
      if(preview.violations.length){
        pacingReviews.set(el,{stamp,review:preview.review});
        let target=el.querySelector('[data-pacing-warning]');if(!target){target=document.createElement('div');target.dataset.pacingWarning='';target.className='wide';const grid=el.querySelector('.form-grid');grid.insertBefore(target,grid.lastElementChild);}
        target.innerHTML=renderPacingWarning(preview.violations,{esc,field});target.scrollIntoView({block:'center'});notice('Review the pacing warning, add a reason and confirm before submitting again.');return;
      }
    }
  }
  if(['waitlist.pace-quote','waitlist.pace-decline'].includes(command)){
    await execute(command,payload);await loadStaff();
    notice(command==='waitlist.pace-decline'?'Suggestion declined.':'Revised wait quote recorded.','success');return;
  }
  let saved;
  try{saved=await saveFloorAction(el,payload,()=>execute(command,payload));}
  catch(error){
    // A default seat needs no input. Protect its retry from a polling refresh too.
    if(unconfirmedFloorAction(el))floorSync.unsaved(el);
    else{pacingReviews.delete(el);el.querySelector('[data-pacing-warning]')?.remove();}
    throw error;
  }
  try { await loadStaff(); }
  catch (error) {
    if (el.dataset.requestId) throw new Error('Saved, but the latest floor could not load. Refresh to check the result.');
    throw error;
  }
  if(command==='waitlist.add'&&saved.token)$('#queue-management-link').innerHTML=queueManagementLink(saved.token,{esc,origin:location.origin});
  notice(saved?.replayed ? 'Already saved. The floor has been refreshed. Check the current party and table before proceeding.' : 'Saved successfully.', 'success');
}
document.addEventListener('submit', event => {
  const el = event.target.closest('form[data-command]'); if (!el) return;
  event.preventDefault(); busy(async () => { await submitForm(el); floorSync.saved(el); });
});
document.addEventListener('change', event => {
  selectReturningGuest(event);
  const el = event.target;
  if (el.name === 'csvFile' && el.form?.dataset.command === 'import.preview') clearImportPlan();
  if(el.closest('form[data-command="opentable.preview"]')){
    openTableInput=undefined;openTablePlan=undefined;renderOpenTablePlan();
  }
  if(el.closest('form[data-command="opentable.map"]')){
    const approval=$('#opentable-confirm'),apply=$('[data-action="opentable-apply"]');
    if(approval){approval.checked=false;approval.disabled=true;}
    if(apply)apply.disabled=true;
  }
  if (el.matches('.service-choice select')) el.nextElementSibling.textContent = el.selectedOptions[0]?.textContent || '';
  if (el.name === 'floor-service') { serviceStatusId='';assignmentId='';floorSection='';floorServer='';serviceId = el.value; floorTime = floorStart(service()); renderFloor(); renderWaitlist(); renderApprovals(); $('[name=floor-service]')?.focus({preventScroll:true}); }
  if (el.name === 'floor-section') { floorSection=el.value; renderRoom(); }
  if (el.name === 'floor-server') { floorServer=el.value; renderRoom(); }
  if (el.name === 'floor-area') { floorArea=el.value; renderRoom(); }
  if (el.name === 'floor-time') {
    floorTime = el.value;
    // Follow View at until staff have chosen a different arrival on a form.
    for (const input of document.querySelectorAll('form:is([data-command="waitlist.seat"],[data-command="booking.walkin"]) [name=startAt]')) {
      if (input.value === input.defaultValue && !unconfirmedFloorAction(input.form)) input.value = input.defaultValue = floorTime;
    }
    renderRoom();
  }
});
document.addEventListener('input', event => {
  const setup=event.target.closest('form[data-command="venue.onboard"]');if(setup&&event.target.name!=='acknowledge')updatePolicySummary(setup);
  if (event.target.id === 'guest-search') { guestQuery = event.target.value; renderGuestResults().catch(error=>notice(error.message,'error')); }
  if (event.target.id === 'guest-tag') { guestTag = event.target.value; renderGuestResults().catch(error=>notice(error.message,'error')); }
});
document.addEventListener('click', event => {
  const el = event.target.closest('[data-action]'); if (!el) return;
  const action = el.dataset.action, id = el.dataset.id;
  if(action==='live-wait'){
    busy(async()=>{
      const review=await api('/api/live-wait?'+new URLSearchParams({waitlistId:id}));
      el.nextElementSibling.innerHTML=renderLiveWait(review,{esc,time,form});
      notice('Live wait estimate ready for review.');
    },'Checking service pace…');return;
  }
  if(action==='check-add-row'){
    const rows=el.form.querySelector('[data-check-fields]');
    if(rows.children.length>=8){notice('Record up to 8 checks at a time.','error');return;}
    rows.insertAdjacentHTML('beforeend',checkFields(checkUI(),true));
    rows.lastElementChild.querySelector('input').focus();
    return;
  }
  if(action==='check-remove-row'){
    const form=el.form;
    el.closest('[data-pos-check]').remove();
    form.querySelector('[data-action="check-add-row"]').focus();
    return;
  }
  if(action==='device-clear-code'){$('#device-registration').textContent='';return;}
  if(action==='device-revoke'){busy(async()=>{await api('/api/hoststand/revoke',{deviceId:id});await loadStaff();notice('Host stand revoked.','success')});return;}
  if(action==='guest-review'){
    busy(async()=>{await loadGuestReview(el);notice('Duplicate review loaded. Profiles and permissions are unchanged.','success');},'Loading duplicate review…');return;
  }
  if(action==='guest-merge-journal'){
    if(!canEdit())return;
    busy(async()=>{await loadGuestMergeJournal(el);notice('Merge journal loaded.');},'Loading merge journal…');return;
  }
  if(action==='guest-merge-preview'){
    if(!canEdit())return;
    busy(async()=>{
      const target=el.parentElement.querySelector('[data-merge-preview]');target.innerHTML='';
      const preview=await api('/api/guests/merge-preview?guestId='+encodeURIComponent(id)+'&duplicateId='+encodeURIComponent(el.dataset.duplicateId));
      target.innerHTML=mergePreview(preview,{esc,field,form});target.scrollIntoView({block:'center'});notice('Review conflicts and contact permissions, then type MERGE to confirm.');
    },'Preparing merge preview…');return;
  }
  if(action==='guest-unmerge-preview'){
    if(!canEdit())return;
    busy(async()=>{
      const target=el.parentElement.querySelector('[data-unmerge-preview]');target.innerHTML='';
      const preview=await api('/api/guests/unmerge-preview?mergeId='+encodeURIComponent(id));
      target.innerHTML=unmergePreview(preview,{esc,field,form});target.scrollIntoView({block:'center'});notice('Review unchanged and later records, then type UNMERGE to confirm.');
    },'Preparing unmerge preview…');return;
  }
  if(action==='service-status'){serviceStatusId=id;const b=state.bookings.find(b=>b.id===id);$('#service-status-editor').innerHTML=statusEditor(b,state,data.serviceStages?.[id],{esc,form,select,field,who,time});$('#service-status-editor').scrollIntoView({block:'center'});return;}
  if(action==='edit-schedule'){$('#schedule-editor').innerHTML=scheduleEditor(state.schedules.find(s=>s.id===id),{form,field,select,esc});$('#schedule-editor').scrollIntoView({block:'center'});return;}
  if (action === 'edit-service') { $('#service-editor').innerHTML = serviceEditor(state.services.find(s => s.id === id)); $('#service-editor').scrollIntoView({block:'center'}); return; }
  if(action==='edit-pacing'){
    const s=state.services.find(s=>s.id===id);$('#service-editor').innerHTML=form('service.pacing',`<input type="hidden" name="serviceId" value="${esc(id)}">`+pacingFields(s,state,{field,esc}),'Save pacing');$('#service-editor details').open=true;$('#service-editor').scrollIntoView({block:'center'});return;
  }
  if (action === 'edit-turns') {
    const s=state.services.find(s=>s.id===id);
    $('#service-editor').innerHTML=`<article class="card"><h3>Review future turn rules for ${esc(s.name)}</h3>${form('service.turns',`<input type="hidden" name="serviceId" value="${esc(id)}">`+turnPolicyFields(s,state,{field,esc,localTime})+field('Review reason','reason','text','','required maxlength="1000"'),'Prepare turn policy')}</article>`;$('#service-editor').scrollIntoView({block:'center'});return;
  }
  if (action === 'edit-combination' || action === 'disable-combination') {
    if (!canEdit()) return;
    const combination = state.combinations.find(row => row.id === id);
    if (!combination) { notice('This combination is no longer available. Refresh the venue.', 'error'); return; }
    $('#combination-editor').innerHTML = combinationEditor(action === 'disable-combination' ? {...combination,enabled:false} : combination,state,{esc,field,select,form});
    $('#combination-editor').scrollIntoView({block:'center'}); return;
  }
  if(action==='edit-room' && canEdit()){ $('#room-editor').innerHTML=roomEditor(state.rooms.find(room=>room.id===id),{esc,field,select,form}); $('#room-editor').scrollIntoView({block:'center'}); return; }
  if(action==='cancel-table-edit'){ $('#table-editor').innerHTML=tableEditor(); return; }
  if (action === 'edit-table' && canEdit() && state.tables.some(table=>table.id===id&&!table.retiredAt)) { $('#table-editor').innerHTML = tableEditor(state.tables.find(t => t.id === id)); $('#table-editor').scrollIntoView({block:'center'}); return; }
  if (action === 'reassign') {
    const booking = state.bookings.find(b => b.id === id);
    assignmentId=id; $('#reassignment').innerHTML = renderAssignment(id);
    $('#reassignment').scrollIntoView({block:'center'}); return;
  }
  busy(async () => {
    if(action==='onboarding-preview'){const container=el.closest('details'),form=container.querySelector('form[data-command="service.save"]');if(!form.reportValidity())return;const payload=payloadFrom(form);const preview=await api('/api/onboarding/preview',payload);container.querySelector('[data-onboarding-preview]').innerHTML=bookingPreview(preview,{esc,select});notice('Booking page preview ready. No records were created.','success');return;}
    if (action === 'refresh') { await loadStaff(); notice('Venue refreshed.', 'success'); }
    if (action === 'publish') await prepare('service.publish',{serviceId:id},'Publish the reviewed service hours, capacity and table plan.');
    if (action === 'reminders') await prepare('reminders',{serviceId:id,language:document.querySelector('[name=reminderLanguage]').value},'Prepare a reminder batch for this service for export to the venue’s own sender.');
    if(action==='stop-pacing-trial'){await execute('pacing.trial.stop',{trialId:id});await loadStaff();notice('Pacing trial stopped. Normal arrival limits apply to new bookings.','success');}
    if (['approve','decline'].includes(action)) { await execute(`proposal.${action}`,{proposalId:id}); await loadStaff(); notice(action === 'approve' ? 'Plan approved and applied.' : 'Plan declined.', 'success'); }
    if (action === 'revoke-key') { await api(`/api/agent-keys/${encodeURIComponent(id)}`,{},'DELETE'); await loadStaff(); notice('Key revoked.', 'success'); }
    if(action==='opentable-apply'){
      if(!openTablePlan?.canApply||!$('#opentable-confirm')?.checked)throw new Error('Confirm that you reviewed the OpenTable import plan.');
      const result=(await api('/api/import/opentable/apply',{...openTableInput,confirm:openTablePlan.fingerprint})).result;
      openTablePlan=undefined;openTableInput=undefined;
      await loadStaff();
      renderOpenTablePlan();
      notice(result.replayed?'These OpenTable records were already reconciled.':'OpenTable import applied. Review your reservations on the floor.','success');
    }
    if (action === 'import-apply') {
      if (!$('#import-confirm')?.checked) throw new Error('Confirm that you reviewed the import plan before applying it.');
      const result = (await api('/api/import/apply',{csv:importCsv,confirm:importPlan.fingerprint})).result;
      const job = result.job;
      if (['queued', 'applying'].includes(job.state)) {
        $('#import-confirm').checked = false;
        await loadJournal();
        $('#import-journal-section').open = true;
        notice(`Imported ${job.checkpoint} of ${job.total} records. Confirm and apply the reviewed import again to resume.`, 'success');
        return;
      }
      clearImportPlan();
      await loadStaff();
      await loadJournal();
      $('#import-journal-section').open = true;
      notice(`Import ${job.id}: ${job.state}.`, 'success');
    }
    if (action === 'import-journal') { await loadJournal(); notice('Import journal loaded.'); }
    if (['import-job','import-review-undo'].includes(action)) {
      const job = (await api(`/api/import/journal/${encodeURIComponent(id)}`)).result.job;
      const target = [...document.querySelectorAll('[data-job-detail]')].find(node => node.dataset.jobDetail === id);
      target.innerHTML = `<pre class="code-block">${esc(JSON.stringify(job,null,2))}</pre>${action === 'import-review-undo' ? `<form data-command="import.undo"><input type="hidden" name="jobId" value="${esc(id)}"><input type="hidden" name="fingerprint" value="${esc(job.fingerprint)}">${field('Type UNDO to remove this import’s records','confirm','text','','required pattern="UNDO" autocomplete="off"')}<button type="submit" class="danger">Undo import</button></form>` : ''}`;
      notice('Journal details loaded.');
    }
  });
});
// The current section in the staff navigation: the hash, then whichever section is in view.
function markNav(id) {
  document.querySelectorAll('.app-nav a').forEach(a => { if (a.hash === `#${id}`) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
  $('.operations-menu span').textContent = $('.app-nav a[aria-current]')?.textContent || 'Operations';
}
if (!isPublic) {
  const menu = $('.operations-menu'), nav = $('.app-nav');
  const toggle = open => menu.setAttribute('aria-expanded', String(open));
  menu.addEventListener('click', () => toggle(menu.getAttribute('aria-expanded') !== 'true'));
  nav.addEventListener('click', event => {
    if (event.target.closest('a')) toggle(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu.offsetWidth && menu.getAttribute('aria-expanded') === 'true') {
      toggle(false);
      menu.focus();
    }
  });
  markNav((location.hash || '#floor').slice(1).replace(/^bookings$/, 'floor'));
  addEventListener('hashchange', () => markNav(location.hash.slice(1)));
  const spy = new IntersectionObserver(entries => { for (const entry of entries) if (entry.isIntersecting) markNav(entry.target.id === 'bookings' ? 'floor' : entry.target.id); }, {rootMargin:'-20% 0px -70% 0px'});
  document.querySelectorAll('.app-main > section').forEach(section => spy.observe(section));
}
if (isPublic) {publicSearch.load();if(!document.body.hasAttribute('data-checkout-recovery-only'))mountPublicReviews();}
if (document.body.dataset.embedOrigin) reportHeight(document.body.dataset.embedOrigin);
else if(!isPublic) busy(async () => { await loadStaff(); floorSync.start(); notice(''); },'Loading…');

// Keep course timers advancing without replacing a host's open form.
if (!isPublic) setInterval(() => {
  for (const el of document.querySelectorAll('[data-stage-since]')) {
    const since = Date.parse(el.dataset.stageSince);
    if (Number.isFinite(since)) el.textContent = duration(Math.floor((Date.now() - since) / 60000));
  }
}, 30000);
