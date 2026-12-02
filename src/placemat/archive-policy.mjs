import {PortabilityError} from '../modules/portability/storage.mjs'
import {validateBookingMail} from './booking-management-mail-archive.mjs'
import {validateReviews} from './reviews-archive.mjs'
import {validateFeedback,portableFeedbackState} from './feedback-archive.mjs'
import {validateReturnOffers} from './return-offers-archive.mjs'
import {validateDiners} from './diner-archive.mjs'
import {validateExperiences,validateExperienceBookings} from './experiences-archive.mjs'
import {portableServiceChanges,validateServiceDecisions} from './service-change-archive.mjs'
import {validatePaymentOperations} from './payment-operations-archive.mjs'
import {validateMoneyLedger} from './money-ledger-archive.mjs'
import {validateMerchantCollections} from './stripe-merchant-archive.mjs'
import {validateCosts} from './costs-archive.mjs'
import {validatePrivacy} from './privacy/archive.mjs'
import {validateFees} from './fee-archive.mjs'
import {validateGuestMerges} from './guest-merge-archive.mjs'
import {validSegmentCriteria} from './guest-segment-criteria.mjs'
import {validateServiceNotes} from './service-notes-archive.mjs'
import {validateOnboarding} from './onboarding-archive.mjs'
import {validateGuestProfile} from './guest-profile.mjs'
import {validateVenueDiscovery} from './venue-discovery-fields.mjs'
import {validatePayments} from './payment-archive.mjs'
function validateSocialBookingLinks(state){
 const invalid=()=>Object.assign(new Error('The backup contains invalid social booking links or attribution. Nothing was restored. Download a fresh backup from the original venue.'),{status:400})
 const links=state.socialBookingLinks===undefined?[]:state.socialBookingLinks
 if(!Array.isArray(links))throw invalid()
 const byId=new Map()
 const instant=value=>typeof value==='string'&&/(Z|[+-]\d\d:\d\d)$/.test(value)&&Number.isFinite(Date.parse(value))
 for(const link of links){
  if(!link||typeof link.id!=='string'||!link.id||byId.has(link.id)||!['instagram','facebook'].includes(link.channel)||
   typeof link.campaign!=='string'||!link.campaign.trim()||link.campaign.length>80||!instant(link.createdAt)||
   link.revokedAt!==undefined&&(!instant(link.revokedAt)||Date.parse(link.revokedAt)<Date.parse(link.createdAt)))throw invalid()
  byId.set(link.id,link)
 }
 for(const booking of state.bookings){
  const attribution=booking.attribution
  if(attribution?.door!=='social-link')continue
  const link=byId.get(attribution.linkId)
  if(!link||booking.source!=='online'||attribution.channel!==link.channel||attribution.campaign!==link.campaign)throw invalid()
 }
}
function validateMessageTemplates(s){
 const templates=s.messageTemplates??[],versions={en:0,es:0},templateIds=new Set()
 if(!Array.isArray(templates))throw Error('Invalid message templates')
 for(const t of templates){
  if(!t||!['en','es'].includes(t.language)||t.version!==versions[t.language]+1||typeof t.id!=='string'||!t.id||templateIds.has(t.id)||typeof t.body!=='string'||!t.body.trim()||t.body.length>4000||typeof t.createdBy!=='string'||!Number.isFinite(Date.parse(t.createdAt)))throw Error('Invalid message template version')
  const tokens=[...t.body.matchAll(/\{\{([^{}]+)\}\}/g)].map(m=>m[1])
  if(tokens.some(k=>!['guest_name','venue_name','date_time','party_size','guest_phone','venue_phone','cancellation_terms'].includes(k))||/[{}]/.test(t.body.replace(/\{\{([^{}]+)\}\}/g,''))||['venue_name','date_time','party_size','cancellation_terms'].some(k=>!tokens.includes(k)))throw Error('Invalid template substitutions')
  versions[t.language]=t.version;templateIds.add(t.id)
 }
 const messages=[...s.reminders,...s.proposals.filter(p=>p.kind==='reminders').flatMap(p=>p.plan?.messages??[])]
 for(const m of messages){
  if(m.templateVersion===undefined)continue // Earlier approved CSV records remain portable.
  if(!s.bookings.some(b=>b.id===m.bookingId)||!['en','es'].includes(m.language)||typeof m.message!=='string'||!Number.isSafeInteger(m.templateVersion)||m.templateVersion<0||!(m.templateVersion===0?m.templateId==='reminder-'+m.language:templates.some(t=>t.id===m.templateId&&t.language===m.language&&t.version===m.templateVersion))||!Array.isArray(m.policies)||m.policies.some(p=>!p||!['fee','experience'].includes(p.source)||typeof p.id!=='string'||!Number.isSafeInteger(p.version)||p.version<1||typeof p.terms!=='string'||!p.terms.trim()))throw Error('Invalid reviewed reminder')
 }
}
function validateGuestSegments(segments){
 if(segments===undefined)return
 if(!Array.isArray(segments))throw Error('Invalid guest segments')
 const ids=new Set()
 for(const segment of segments){
  if(!segment||typeof segment.id!=='string'||!segment.id.trim()||segment.id.length>80||ids.has(segment.id)||
     typeof segment.name!=='string'||!segment.name.trim()||segment.name.length>80||
     typeof segment.createdAt!=='string'||!Number.isFinite(Date.parse(segment.createdAt))||
     !validSegmentCriteria(segment.criteria))throw Error('Invalid guest segment')
  ids.add(segment.id)
 }
}
function validatePacing(s){
 for(const service of s.services){
  const p=service.pacing;if(p===undefined)continue
  if(!p||!Number.isInteger(p.intervalMinutes)||p.intervalMinutes<5||p.intervalMinutes>120||['arrivalCovers','arrivalParties','concurrentCovers'].some(k=>!Number.isInteger(p[k])||p[k]<1||p[k]>500)||!p.areaArrivalCaps||typeof p.areaArrivalCaps!=='object'||Array.isArray(p.areaArrivalCaps)||Object.entries(p.areaArrivalCaps).some(([area,n])=>!area.trim()||!Number.isInteger(n)||n<1||n>500))throw Error('Invalid service pacing')
 }
 for(const key of ['hostIds','pacingHostIds','leadIds','serverIds','financeIds'])if(s[key]!==undefined&&(!Array.isArray(s[key])||s[key].some(id=>typeof id!=='string')||new Set(s[key]).size!==s[key].length))throw Error('Invalid host grant')
 for(const b of s.bookings){const p=b.pacingOverride;if(p===undefined)continue
  if(!p||typeof p.actor!=='string'||!Number.isFinite(Date.parse(p.at))||typeof p.reason!=='string'||!Array.isArray(p.violations)||!p.violations.length||p.violations.some(v=>!v||typeof v.kind!=='string'||typeof v.label!=='string'||['limit','current','projected','excess'].some(k=>!Number.isInteger(v[k])||v[k]<0)||v.projected-v.limit!==v.excess||v.excess<1))throw Error('Invalid pacing override')
 }
}
function validServing(value){return value===null||value&&['serverId','sectionId','serverName','sectionName'].every(key=>typeof value[key]==='string'&&value[key].trim())}
function validateStaffing(s,tables){
 for(const service of s.services){
  const policy=service.staffing;if(policy===undefined)continue
  if(!policy||!Array.isArray(policy.servers)||!Array.isArray(policy.sections)||!policy.kitchenAreaCaps||typeof policy.kitchenAreaCaps!=='object'||Array.isArray(policy.kitchenAreaCaps))throw Error('Invalid shift staffing')
  const servers=new Set(),sections=new Set(),assigned=new Set(),linked=new Set()
  for(const server of policy.servers){
   if(server?.operatorId!==undefined&&(typeof server.operatorId!=='string'||!s.serverIds?.includes(server.operatorId)||linked.has(server.operatorId)))throw Error('Invalid server link')
   if(server?.operatorId!==undefined)linked.add(server.operatorId)
   if(!server||typeof server.id!=='string'||!server.id||servers.has(server.id)||typeof server.name!=='string'||!server.name.trim()||typeof server.onBreak!=='boolean'||!Number.isInteger(server.coverCap)||server.coverCap<1||server.coverCap>500)throw Error('Invalid shift server')
   servers.add(server.id)
  }
  for(const section of policy.sections){
   if(!section||typeof section.id!=='string'||!section.id||sections.has(section.id)||typeof section.name!=='string'||!section.name.trim()||!servers.has(section.serverId)||!Array.isArray(section.tableIds)||section.tableIds.some(id=>!tables.has(id)||assigned.has(id)||typeof id!=='string')||new Set(section.tableIds).size!==section.tableIds.length)throw Error('Invalid shift section')
   sections.add(section.id);for(const id of section.tableIds)assigned.add(id)
  }
  if(Object.entries(policy.kitchenAreaCaps).some(([area,cap])=>!area.trim()||!Number.isInteger(cap)||cap<1||cap>500))throw Error('Invalid kitchen cover cap')
  for(const b of s.bookings.filter(b=>b.serviceId===service.id)){
   if(b.serverId!==undefined&&(!servers.has(b.serverId)||!sections.has(b.sectionId)))throw Error('Broken serving relationship')
   if(policy.sections.length&&['booked','seated'].includes(b.status)&&!policy.sections.some(section=>section.id===b.sectionId&&section.serverId===b.serverId&&b.tableIds.every(id=>section.tableIds.includes(id))))throw Error('Broken active section assignment')
  }
 }
 for(const b of s.bookings)if(b.servingHistory!==undefined&&(!Array.isArray(b.servingHistory)||b.servingHistory.some(e=>!e||typeof e.id!=='string'||typeof e.at!=='string'||!Number.isFinite(Date.parse(e.at))||typeof e.actor!=='string'||typeof e.action!=='string'||!validServing(e.from)||!validServing(e.to)||e.reason!==undefined&&typeof e.reason!=='string')))throw Error('Invalid serving history')
}
async function validateCheckMatches(read,state,guests,merges){
 const [checks,splits,events]=await Promise.all(['pm_pos_checks','pm_pos_check_splits','pm_pos_match_events'].map(read))
 const checkIds=new Set(checks.map(row=>row.id)),splitIds=new Set(splits.map(row=>row.id)),checksWithSplits=new Set(splits.map(row=>row.check_id))
 const tableIds=new Set(state.tables.filter(table=>table.inventoryKind!=='pool').map(table=>table.id))
 const activeIds=new Set(guests.filter(row=>!JSON.parse(row.data).erased).map(row=>row.id))
 const bookingGuests=new Map(state.bookings.map(row=>[row.id,new Set([row.guestId])]))
 // A confirmed match retains its original guest and visit after a reviewed merge or reversal.
 for(const {data} of merges)for(const record of JSON.parse(data).snapshots?.records??[]){
  if(record.kind!=='bookings')continue
  bookingGuests.get(record.id)?.add(record.before.guestId).add(record.after.guestId)
 }
 const invalid=message=>{throw Object.assign(new Error(`${message}. Nothing was restored. Download a fresh backup and try again.`),{status:400})}
 const hasTime=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value
 const hasDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&hasTime(`${value}T00:00:00.000Z`)
 const hasText=(value,max=Infinity)=>typeof value==='string'&&value.trim().length>0&&value.length<=max
 if(checks.some(row=>!checksWithSplits.has(row.id)||!hasText(row.reference,120)||!hasText(row.group_id)||!tableIds.has(row.table_id)||!hasText(row.table_label)||!hasText(row.recorded_by)||!hasDate(row.local_date)||!hasTime(row.checked_at)||!hasTime(row.recorded_at))||splits.some(row=>!checkIds.has(row.check_id)||!Number.isInteger(row.amount_cents)||row.amount_cents<1||row.amount_cents>100000000))invalid('Invalid recorded POS check or split')
 const latest=new Map()
 for(const row of events.sort((a,b)=>a.revision-b.revision)){
  const prior=latest.get(row.split_id)
  if(!splitIds.has(row.split_id)||row.revision!==(prior?.revision??0)+1||!hasText(row.actor_id)||!hasTime(row.at))invalid('Invalid POS split match history')
  if(row.guest_id===null?row.booking_id!==null||row.reason!=='':!activeIds.has(row.guest_id)||row.booking_id!==null&&!bookingGuests.get(row.booking_id)?.has(row.guest_id))invalid('Invalid POS split guest or visit')
  if(row.action==='reversed'){
   if(prior?.action!=='matched'||row.guest_id!==prior.guest_id||row.booking_id!==prior.booking_id||row.guest_id!==null&&!hasText(row.reason,1000))invalid('Invalid POS split reversal')
  }else if(row.action!=='matched'||row.reason!==''||prior?.action==='matched'&&prior.guest_id!==null)invalid('Invalid POS split match history')
  latest.set(row.split_id,row)
 }
}
// Both native rer export/import and the owner HTTP backup use this policy.
export default {
 product:'hospitality/placemat',
 // BOOK-002/DATA-003: analytics keys are write-only secrets and never leave the installation; a restore needs them entered again.
 excludeTables:['rer_first_run','agent_door_relay','pm_group_guest_codes','pm_feedback_settings','pm_feedback_credentials','pm_diner_mail_limits','pm_diner_sessions','pm_diner_challenges','pm_payment_operation_custody','pm_report_schedules','pm_report_deliveries','pm_stripe_merchant','pm_stripe_collection_custody','pm_reservation_requests','pm_integration_keys','pm_integration_limits','pm_integration_audit','pm_integration_events','pm_integration_subscriptions','pm_integration_deliveries','pm_booking_holds','pm_guest_sms_links','pm_fee_credentials','pm_booking_management','pm_group_invites','pm_group_links','pm_group_admins','pm_group_tokens','pm_group_home','pm_group_benchmark','pm_host_pins','pm_host_devices','pm_host_security_events','pm_agent_keys','pm_public_limits','pm_assertions','pm_analytics_keys','pm_analytics_results'],
 exportRow(table,row){
  if(table==='pm_group_guests')return {...row,preferences:0,visits:0,rebooking:0}
  if(table==='pm_guest_sms_permissions')return {...row,historical:1}
  if(table==='pm_booking_mail')return {...row,historical:1}
  if(table==='pm_reviews')return {...row,historical:1}
  if(table==='pm_state'){
   const state=portableFeedbackState(JSON.parse(row.data))
   if(state.serviceChanges)state.serviceChanges=portableServiceChanges(state.serviceChanges)
   for(const p of state.proposals??[])if(p.plan?.snapshot?.serviceChanges)p.plan.snapshot.serviceChanges=portableServiceChanges(p.plan.snapshot.serviceChanges)
   for(const entry of state.waitlist??[])if(entry.offer){
    if(['offered','accepted'].includes(entry.status))entry.status='queued'
    delete entry.offer
   }
   return {...row,data:JSON.stringify(state)}
  }
  if(table==='pm_fee_assessments')return {...row,processing_until:0}
  if(table==='pm_refund_webhooks')return {...row,claim:''}
  if(table==='pm_payment_requests')return {...row,provider_url:null}
  return table==='pm_refunds'?{...row,processing_until:0}:row
 },
 requiredConfiguration:['OWNER_EMAIL','SESSION_SECRET','SETUP_TOKEN','AUTH_ORIGIN','MAIL_PROVIDER','MAIL_FROM'],
 async validateStaged({read,tables:stagedTables}) {
  const rows=await read('pm_state'),guests=await read('pm_guests'),reports=await read('pm_performance_reports')
  await validateMoneyLedger(read,rows)
  await validatePaymentOperations(read,rows,guests)
  await validateMerchantCollections(read,guests,rows)
  await validatePrivacy(read,guests)
  await validateCosts(read)
  if(rows.length>1)throw Error('Invalid floor state')
  const ids=new Set(guests.map(row=>row.id))
  await validateDiners(read,rows,guests)
  await validateFeedback(read,rows,guests)
  await validateReviews(read,rows,guests)
  await validateBookingMail(read,rows,guests)
  const bookingContacts=await read('pm_booking_contacts')
  const smsPermissions=await read('pm_guest_sms_permissions'),retainedGuests=new Set(guests.filter(row=>!JSON.parse(row.data).erased).map(row=>row.id))
  const smsBookings=new Map((rows.length?JSON.parse(rows[0].data).bookings:[]).map(booking=>[booking.id,booking]))
  for(const permission of smsPermissions){
   const booking=smsBookings.get(permission.booking_id)
   if(!retainedGuests.has(permission.guest_id)||booking?.source!=='online'||booking.createdAt!==permission.granted_at
    ||!/^\+1[0-9]{10}$/.test(permission.phone)
    ||permission.historical!==1||permission.policy!=='booking-sms-v1'||!['reservation','marketing'].includes(permission.purpose)
    ||!Number.isFinite(Date.parse(permission.granted_at))
    ||(permission.withdrawn_at===null?permission.withdrawal_source!==null:!Number.isFinite(Date.parse(permission.withdrawn_at))||!['guest-preferences','guest-merge'].includes(permission.withdrawal_source)))throw new PortabilityError('guest_sms_permission')
  }
  for(const row of guests){const g=JSON.parse(row.data);if(g.id!==row.id||typeof g.name!=='string'||typeof g.email!=='string'||typeof g.notes!=='string')throw Error('Invalid guest')}
  const merges=await read('pm_guest_merges')
  if(!rows.length){
   if(reports.length||merges.length||(await read('pm_return_offers')).length)throw Error('Business journals need their venue state')
   if(stagedTables?.pm_pos_checks)await validateCheckMatches(read,{bookings:[],tables:[]},guests,merges)
   await validatePayments({bookings:[]},read);await validateFees({bookings:[]},read);return
  }
  const s=JSON.parse(rows[0].data)
  if(!s.venue||!['tables','services','bookings','waitlist','proposals','reminders','audit'].every(k=>Array.isArray(s[k])))throw Error('Invalid floor state')
  validateGuestMerges(guests,merges,s)
  if(stagedTables?.pm_pos_checks)await validateCheckMatches(read,s,guests,merges)
  validateSocialBookingLinks(s)
  await validateReturnOffers(read,s,guests)
  validateOnboarding(s)
  if(s.venue.guestProfile!==undefined)validateGuestProfile(s.venue.guestProfile)
  validateGuestSegments(s.guestSegments)
  validateVenueDiscovery(s.discovery)
  if(s.schedules!==undefined){
   if(!Array.isArray(s.schedules)||s.schedules.some(t=>!t||typeof t!=='object'||Array.isArray(t)))throw Object.assign(new Error('Nothing was restored. This backup has invalid recurring schedules. Download a fresh backup from the original installation.'),{status:400})
   if(s.schedules.some(({onlineLeadMinutes:lead})=>lead!==undefined&&(!Number.isInteger(lead)||lead<0||lead>525600)))throw Object.assign(new Error('Nothing was restored. A recurring schedule has an invalid online lead time. Correct the schedule and download a fresh backup.'),{status:400})
  }
  validateMessageTemplates(s)
  if(s.leadIds?.some(id=>s.hostIds?.includes(id))||s.serverIds?.some(id=>s.hostIds?.includes(id)||s.leadIds?.includes(id))||s.financeIds?.some(id=>s.hostIds?.includes(id)||s.leadIds?.includes(id)||s.serverIds?.includes(id)))throw Error('Conflicting staff grants')
  if(s.reportScopes!==undefined&&(!s.reportScopes||typeof s.reportScopes!=='object'||Array.isArray(s.reportScopes)||Object.entries(s.reportScopes).some(([id,ids])=>!id||!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.some(id=>!s.services.some(service=>service.id===id)))))throw Error('Invalid report scope')
  if(s.managerRefundLimits!==undefined&&(!s.managerRefundLimits||typeof s.managerRefundLimits!=='object'||Array.isArray(s.managerRefundLimits)||Object.entries(s.managerRefundLimits).some(([id,cents])=>!id||!Number.isInteger(cents)||cents<0||cents>100000000)))throw Error('Invalid refund authority limit')
  const inventoryIds=new Set()
  for(const i of s.inventories??[]){
   if(!i||typeof i.id!=='string'||inventoryIds.has(i.id)||typeof i.name!=='string'||!i.name.trim()||!['counter','pool'].includes(i.kind)||!Number.isInteger(i.capacity)||i.capacity<1||i.capacity>40||!Number.isInteger(i.turnMinutes)||i.turnMinutes<15||i.turnMinutes>360||!Number.isInteger(i.arrivalCovers)||i.arrivalCovers<1||i.arrivalCovers>500||!Number.isInteger(i.intervalMinutes)||i.intervalMinutes<5||i.intervalMinutes>120||typeof i.adjacent!=='boolean')throw Error('Invalid seat inventory')
   inventoryIds.add(i.id)
   const units=s.tables.filter(t=>t.inventoryId===i.id)
   if(units.length!==i.capacity||new Set(units.map(t=>t.ordinal)).size!==i.capacity||units.some(t=>t.inventoryKind!==i.kind||t.inventoryTurnMinutes!==i.turnMinutes||t.seats!==1||!Number.isInteger(t.ordinal)||t.ordinal<1||t.ordinal>i.capacity||t.area!==i.name||t.retiredAt))throw Error('Invalid inventory units')
  }
  if(s.tables.some(t=>(t.inventoryId!==undefined||t.inventoryKind!==undefined)&&!inventoryIds.has(t.inventoryId)))throw Error('Unknown seat inventory')
  if(s.bookings.some(b=>b.staffIntake!==undefined&&(!b.staffIntake||!['phone','concierge','offline','google','instagram'].includes(b.staffIntake.source)||!['email','sms','none'].includes(b.staffIntake.contactPreference)||typeof b.staffIntake.confirmationConsent!=='boolean'||b.source!=='phone')))throw Error('Invalid staff reservation intake')
  for(const b of s.bookings){
   const units=b.tableIds.map(id=>s.tables.find(t=>t.id===id))
   if(!units.some(t=>t?.inventoryId))continue
   const inventory=(s.inventories??[]).find(i=>i.id===units[0]?.inventoryId)
   if(!inventory||units.some(t=>t?.inventoryId!==inventory.id)||units.length!==b.partySize||new Set(b.tableIds).size!==b.tableIds.length||inventory.kind==='pool'&&b.status==='seated')throw Error('Invalid inventory booking')
   const ordinals=units.map(t=>t.ordinal).sort((a,b)=>a-b)
   if(inventory.adjacent&&ordinals.some((n,index)=>n!==ordinals[0]+index))throw Error('Invalid adjacent seats')
  }
  if(s.rooms!==undefined&&(!Array.isArray(s.rooms)||s.rooms.some(r=>!r||typeof r.id!=='string'||typeof r.name!=='string'||!r.name.trim()||!['indoor','outdoor','bar'].includes(r.kind))||new Set(s.rooms.map(r=>r.id)).size!==s.rooms.length||new Set(s.rooms.map(r=>r.name.toLowerCase())).size!==s.rooms.length))throw Error('Invalid rooms')
  if(s.tables.some(t=>!t||t.shape!==undefined&&!['round','square','rectangle','bar'].includes(t.shape)||t.retiredAt!==undefined&&(typeof t.retiredAt!=='string'||!Number.isFinite(Date.parse(t.retiredAt)))))throw Error('Invalid table shape or retirement')
  const tables=new Set(s.tables.map(t=>t.id)),services=new Set(s.services.map(t=>t.id))
  for(const row of reports){
   const report=JSON.parse(row.data)
   if(!services.has(row.service_id)||report.serviceId!==row.service_id||typeof row.id!=='string'||!Number.isFinite(Date.parse(row.published_at))||typeof row.published_by!=='string'||!Number.isInteger(row.floor_version)||!Array.isArray(report.rows)||!Array.isArray(report.queue?.rows)||!report.distributions||!Number.isFinite(Date.parse(report.generatedAt)))throw Error('Invalid published performance report')
   if(report.closure&&(!Number.isFinite(Date.parse(report.closure.at))||report.closure.at!==row.published_at||report.closure.actor!==row.published_by||report.closure.coverReport?.filters?.serviceId!==row.service_id||!Array.isArray(report.closure.coverReport?.rows)||report.closure.coverReport.rows.some(b=>!s.bookings.some(v=>v.id===b.bookingId&&v.serviceId===row.service_id))))throw Error('Invalid service closing report')
  }
  if(s.bookings.some(b=>!ids.has(b.guestId)||!services.has(b.serviceId)||!b.tableIds.every(id=>tables.has(id))))throw Error('Broken booking relationships')
  for(const service of s.services)if(service.directInventory!==undefined&&(!Array.isArray(service.directInventory)||new Set(service.directInventory.map(p=>p.id)).size!==service.directInventory.length||service.directInventory.some(p=>!p||typeof p.id!=='string'||!p.id||!Array.isArray(p.tableIds)||!p.tableIds.length||new Set(p.tableIds).size!==p.tableIds.length||p.tableIds.some(id=>!tables.has(id))||!Number.isInteger(p.partySize)||p.partySize<1||!Number.isFinite(Date.parse(p.startAt))||!Number.isFinite(Date.parse(p.endAt))||p.startAt<service.startAt||p.endAt>service.endAt||p.startAt>=p.endAt||p.releaseAt!==undefined&&(typeof p.releaseAt!=='string'||!/(Z|[+-]\d\d:\d\d)$/.test(p.releaseAt)||!Number.isFinite(Date.parse(p.releaseAt))||p.releaseAt>p.endAt))))throw Error('Invalid direct inventory')
  const requestShape=r=>r&&['occasion','dietaryNotes','allergyNotes','seatingPreference','requestedArea'].every(k=>typeof r[k]==='string')&&['stroller','highchair','wheelchair'].every(k=>typeof r[k]==='boolean')
  if(s.waitlist.some(w=>w.entryKind!==undefined&&!['walk-in','reservation-request'].includes(w.entryKind)||w.quote?.guestVisible!==undefined&&typeof w.quote.guestVisible!=='boolean'))throw Error('Invalid queue quote visibility or type')
  if(s.waitlist.some(w=>w.offer!==undefined))throw Error('Live queue offers are excluded from portable state')
  if(s.bookings.some(b=>b.requests!==undefined&&!requestShape(b.requests)))throw Error('Invalid booking requests')
  if(s.inquiries!==undefined&&(!Array.isArray(s.inquiries)||new Set(s.inquiries.map(i=>i.id)).size!==s.inquiries.length||s.inquiries.some(i=>!i||typeof i.id!=='string'||!ids.has(i.guestId)||typeof i.ownerId!=='string'||!['open','offered','accepted','converted','closed'].includes(i.status)||!Number.isInteger(i.partySize)||i.partySize<1||!requestShape(i.requests)||!Array.isArray(i.requiredAccessTags)||i.requiredAccessTags.some(t=>typeof t!=='string')||!Number.isFinite(Date.parse(i.replyDueAt))||!Array.isArray(i.messages)||i.messages.some(m=>!m||!['guest','venue'].includes(m.author)||typeof m.message!=='string'||!Number.isFinite(Date.parse(m.at)))||i.tokenHash!==undefined&&!/^[a-f0-9]{64}$/.test(i.tokenHash)||['converted','closed'].includes(i.status)&&i.tokenHash!==undefined||i.bookingId!==undefined&&!s.bookings.some(b=>b.id===i.bookingId&&b.guestId===i.guestId)||i.offer&&(!services.has(i.offer.serviceId)||i.offer.partySize!==i.partySize||!Number.isInteger(i.offer.version)||!Number.isFinite(Date.parse(i.offer.startAt))||!Number.isFinite(Date.parse(i.offer.endAt))||!Array.isArray(i.offer.requiredAccessTags)||!Array.isArray(i.offer.guarantees)))))throw Error('Invalid inquiries')
  if(s.serviceChanges!==undefined&&(!Array.isArray(s.serviceChanges)||new Set(s.serviceChanges.map(c=>c.id)).size!==s.serviceChanges.length||s.serviceChanges.some(c=>!c||typeof c.id!=='string'||!services.has(c.serviceId)||!['service','room','arrival','private'].includes(c.scope)||!Array.isArray(c.tableIds)||!c.tableIds.length||new Set(c.tableIds).size!==c.tableIds.length||c.tableIds.some(id=>!tables.has(id))||!Number.isFinite(Date.parse(c.startAt))||!Number.isFinite(Date.parse(c.endAt))||c.startAt>=c.endAt||typeof c.reason!=='string'||typeof c.approvedBy!=='string'||!Number.isFinite(Date.parse(c.approvedAt))||!Array.isArray(c.tasks)||c.tasks.some(t=>!t||typeof t.id!=='string'||!s.bookings.some(b=>b.id===t.bookingId)||!['open','failed-contact','resolved'].includes(t.status)||typeof t.ownerId!=='string'||typeof t.reason!=='string'||typeof t.updatedBy!=='string'||!Number.isFinite(Date.parse(t.updatedAt))||t.outcome!==undefined&&typeof t.outcome!=='string'))))throw Error('Invalid service changes')
  for(const b of s.bookings)if(b.handover!==undefined&&(!Array.isArray(b.handover)||b.handover.length>40||new Set(b.handover.map(t=>t.id)).size!==b.handover.length||b.handover.some(t=>!t||typeof t.id!=='string'||!['request','callback'].includes(t.kind)||typeof t.text!=='string'||typeof t.ownerId!=='string'||!Number.isFinite(Date.parse(t.dueAt))||!Array.isArray(t.history)||!t.history.length||t.history[0].action!=='assigned'||t.history.filter(e=>e.action==='completed').length>1||t.history.some(e=>!e||typeof e.actor!=='string'||!Number.isFinite(Date.parse(e.at))||!['assigned','completed'].includes(e.action)||e.action==='completed'&&typeof e.outcome!=='string'))))throw Error('Invalid handover task')
  validateExperiences(s)
  validateExperienceBookings(s)
  validateServiceDecisions(s)
  validateServiceNotes(s)
  validateStaffing(s,tables)
  validatePacing(s)
  if(s.riskDecisions!==undefined&&(!Array.isArray(s.riskDecisions)||s.riskDecisions.some(d=>!s.bookings.some(b=>b.id===d.bookingId)||!['contact','policy-review'].includes(d.kind)||!['accepted','declined'].includes(d.decision)||typeof d.id!=='string'||typeof d.actor!=='string'||typeof d.reason!=='string'||!Number.isFinite(Date.parse(d.at))||!d.snapshot||!Array.isArray(d.snapshot.flags)||d.snapshot.flags.some(f=>typeof f!=='string')||typeof d.snapshot.status!=='string'||d.decision==='accepted'&&!Number.isFinite(Date.parse(d.dueAt))||d.completedAt!==undefined&&(!Number.isFinite(Date.parse(d.completedAt))||typeof d.completedBy!=='string'||typeof d.outcome!=='string'))))throw Error('Invalid no-show review work')
  const bookingIds=new Set(s.bookings.map(b=>b.id))
  for(const row of bookingContacts){const b=s.bookings.find(b=>b.id===row.booking_id),g=guests.find(g=>g.id===row.guest_id),contact=JSON.parse(row.data);if(!b||b.guestId!==row.guest_id||!g||JSON.parse(g.data).erased||!contact||['name','email','phone'].some(k=>typeof contact[k]!=='string')||!Number.isFinite(Date.parse(row.updated_at)))throw Error('Invalid reservation contact')}
  await validatePayments(s,read,new Set(guests.filter(row=>JSON.parse(row.data).erased===true).map(row=>row.id)))
  await validateFees(s,read,new Set(guests.filter(row=>JSON.parse(row.data).erased===true).map(row=>row.id)))
  if(s.serviceEvents!==undefined&&(!Array.isArray(s.serviceEvents)||s.serviceEvents.some(e=>!bookingIds.has(e.bookingId))))throw Error('Broken service observation relationships')
  if(s.waitlist.some(w=>!ids.has(w.guestId)||!services.has(w.serviceId)))throw Error('Broken waitlist relationships')
 },
}
