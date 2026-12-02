import {saveMessageTemplate,approveReminders} from './message-templates'
import {proposedPlan} from './proposal-preparation'
import {normalizeExperienceCart} from './experience-cart'
import {experienceContext} from './experience-fit'
import {cancelExperienceSeating,executeExperience,followUpExperienceSeating,previewExperienceSeating} from './experiences'
import {reviewRelocation,cancelAffected} from './service-relocation'
import {executeLate} from './late-arrivals'
import {executeNeeds} from './needs'
import {outageSheet,outageOwner,approveOutage} from './outage'
import {holdForCompletion,completionResult,completionStatements,abandonSocialLinkHolds} from './booking-holds'
import {phoneBooking} from './phone-bookings'
import {executeDelegation} from './delegation'
import {deviceFence} from './shared-device'
import {executeHandover} from './handover'
import {createInventory} from './seat-inventory'
import {saveOnboarding} from './onboarding'
import {validateGuestProfile} from './guest-profile.mjs'
import {saveVenueDiscovery} from './venue-discovery'
import {serviceInput} from './service-input'
import {executeServiceNotes,normalizePreorders} from './service-notes'
import {prepareCloseReport} from './service-close-report'
import {shortenServiceAuthority} from './fee-expiry'
import {approveClosure,followupChange,approveAmendment} from './service-changes'
import {normalizeBookingRequests,requestTerms} from './booking-requests'
import {executeInquiry} from './inquiries'
import {approveInventory} from './inventory-advisor'
import {approveShiftAdjustment} from './shift-advisor'
import {approveAllocation} from './allocation-advisor'
import {decideRisk} from './no-show'
import {activePacingTrial,assertPacing,normalizePacing,preparePacingTrial,trialOpen,type PacingTrial} from './pacing'
import {pacingTrialResults} from './performance'
import {seatingPreview,approvePacing,mayPace} from './pacing-review'
import {normalizeIntake,assertNoActiveDuplicate,issueQueueToken,executeIntake} from './wait-join'
import {extendTurn} from './timeline'
import {executeCheckMatch} from './check-matches'
import {executeAssignment,validateAssignment,validateAssignments,applyAssignment,assignmentSnapshot,accessTags} from './assignments'
import {executeServiceStatus} from './service-status'
import {executeSchedule,approveSchedule} from './schedules'
import {initializeQueue,queueCanSeat,markQueueSeated,executeQueue} from './queue'
import {postQueueOffer} from './queue-offers'
import {normalizeRules,checkBookingRules} from './booking-rules'
import {canReviewLiveWait,liveWait,reviewedWaitQuote} from './live-wait'
import type { BookingProfile } from './booking-profile'
import {setEmbedOrigins,bookingAttribution} from './embed'
import {changeSocialBookingLink,socialBookingAttribution} from './social-booking-links'
import {setAnalytics,removeAnalyticsKey,savedKeys} from './analytics'
import { fail,id,text,number,type State,type Actor,type Booking } from './model'
import { instant,bookingFit,serviceBy } from './availability'
import { guestFor,guestInsert,guestGuard } from './guests'
import {bookingSmsChoices} from './guest-sms'
import { load,save,guests,hash } from './store'
import { updateGuestProfile } from './profiles'
import {prepareReturnOffer} from './return-offers'
import {mergeGuests,unmergeGuests} from './guest-merge'
import {saveGuestSegment} from './guest-segments'
import {searchTables} from './reservation-search'
import {saveCombination} from './combinations'
import {executeStaffing} from './staffing'
import {checkStaffing,recordServing,servingFor} from './staffing-capacity'
import {approveFloorChange,saveRoom,tableShape} from './floor-plan'

/** The approved reminder text a venue exports for its own sender. */
export const reminderMessage=(s:State,b:Booking)=>`Your table at ${s.venue.name} is booked for ${new Intl.DateTimeFormat('en-US',{timeZone:s.venue.timezone,dateStyle:'medium',timeStyle:'short'}).format(new Date(b.startAt))} (${s.venue.timezone}), party of ${b.partySize}.`
function booking(s:State,bookingId:unknown){return s.bookings.find(b=>b.id===bookingId)??fail(404,'Booking not found.')}
const plain=(v:any)=>JSON.stringify(v)
export async function execute(db:D1Database,actor:Actor,command:string,p:any,pacingSecret?:string,commitStatements?:(result:any)=>D1PreparedStatement[]){
 const {state:s,version}=await load(db),now=new Date().toISOString(),before:D1PreparedStatement[]=[]
 const priorAuditIds=new Set(s.audit.map(e=>e.id))
 if(actor.deviceId)before.push(deviceFence(db,actor,Date.parse(now)))
 if(actor.agent&&command!=='proposal.prepare')fail(403,'Agents prepare proposals; a person must approve them.')
 const leadCommands=['booking.move','booking.swap','booking.lock','booking.stage','booking.status','booking.extend','booking.walkin','waitlist.seat']
 const hostCommands=['booking.late','waitlist.quote','waitlist.pace-quote','waitlist.pace-decline','waitlist.priority','waitlist.status','waitlist.followup','booking.needs','booking.phone','booking.phone.change','booking.handover','booking.handover.assign','booking.handover.complete','booking.move','booking.swap','booking.lock','booking.stage','booking.status','booking.extend','waitlist.add','waitlist.party','waitlist.offer','inquiry.reply']
 if(!actor.agent&&!['owner','admin'].includes(actor.role)&&!(actor.role==='lead'&&s.leadIds?.includes(actor.id)&&leadCommands.includes(command))&&!(actor.role==='host'&&s.hostIds?.includes(actor.id)&&(hostCommands.includes(command)||['booking.walkin','waitlist.seat'].includes(command)&&mayPace(s,actor))))fail(403,'A venue manager is required.')
 if(['experienceId','ticketClassId','experienceVersion'].some(key=>p[key]!==undefined))fail(400,'Experience reservations use the guest experience availability and booking doors. No reservation was made.')
 let result:any,guestChange:import('./audit').AuditChange|undefined,mergeChanges:import('./audit').AuditChange[]=[]
 let checkCommit:(()=>void)|undefined
 switch(command){
 case 'check.record':case 'check.match':case 'check.reverse':{result=await executeCheckMatch(db,s,actor,command,p,now,before);break}
 case 'message-template.save':{result=saveMessageTemplate(s,actor,p,now);break}
 case 'guest.segment.save':{
  if(actor.deviceId)fail(403,'Use your personal manager session.')
  result=saveGuestSegment(s,p,now);break
 }
 case 'experience.save':case 'experience.publish':case 'experience.withdraw':{result=executeExperience(s,actor,command,p,now);break}
 case 'experience.seating.preview':return previewExperienceSeating(db,s,actor,p,now,version)
 case 'experience.seating.cancel':{result=await cancelExperienceSeating(db,s,actor,p,now,version,before);break}
 case 'experience.seating.followup':{result=followUpExperienceSeating(s,actor,p,now);break}
 case 'booking.late':{result=executeLate(s,actor,p,now);break}
 case 'booking.needs':{result=executeNeeds(s,actor,p,now);break}
 case 'outage.sheet':{result=outageSheet(s,actor,p,version,now);break}
 case 'booking.phone':case 'booking.phone.change':{const changed=await phoneBooking(db,s,actor,command,p,version,now,pacingSecret);before.push(...changed.statements);result=changed.booking;break}
 case 'team.lead':case 'team.server':case 'team.finance':case 'team.reports':case 'team.manager-limit':{result=await executeDelegation(db,s,actor,command,p);break}
 case 'booking.handover':case 'booking.handover.assign':case 'booking.handover.complete':{result=await executeHandover(db,s,actor,command,p,now,before);break}
 case 'service.note':case 'service.preorder-item':case 'service.preorder-active':case 'service.preorder-count':{result=executeServiceNotes(s,actor,command,p,now);break}
 case 'embed.origins':{result=setEmbedOrigins(s,actor,p,now);break}
 case 'social-link.create':case 'social-link.revoke':{
  result=changeSocialBookingLink(s,actor,command,p,now)
  before.push(db.prepare("INSERT INTO pm_assertions(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM oa_operators WHERE id=? AND status='active' AND role='owner') THEN 1 ELSE 0 END").bind(actor.id))
  if(command==='social-link.revoke')before.push(abandonSocialLinkHolds(db,result.id))
  break
 }
 case 'analytics.settings':{const change=setAnalytics(db,s,actor,p,await savedKeys(db),version,now);before.push(...change.statements);result=change.result;break}
 case 'analytics.remove-key':{const change=removeAnalyticsKey(db,s,actor,p,await savedKeys(db),version,now);before.push(...change.statements);result=change.result;break}
 case 'service.relocation':{result=reviewRelocation(s,actor,p,now);break}
 case 'service.cancel':{result=await cancelAffected(db,s,actor,p,now);break}
 case 'service.followup':{result=followupChange(s,actor,p,now);break}
 case 'inquiry.assign':case 'inquiry.reply':case 'inquiry.convert':case 'inquiry.close':{
  result=await executeInquiry(s,actor,command,p,now,db,before)
  break
 }
 case 'risk.decide':case 'risk.complete':{result=decideRisk(s,await guests(db),actor,command,p,now);break}
 case 'booking.move':case 'booking.swap':case 'booking.lock':{
  result=executeAssignment(s,actor,p,command,version,now);break
 }
 case 'waitlist.intake-pause':case 'waitlist.party':{
  result=executeIntake(s,actor,p,command,now);break
 }
 case 'booking.extend':{
  result=extendTurn(s,actor,p,now);break
 }
 case 'team.pacing':case 'team.host':{
  if(actor.agent||actor.role!=='owner')fail(403,'The venue owner must grant host access.')
  if(typeof p.enabled!=='boolean')fail(400,'Choose whether host access is enabled.')
  const operatorId=text(p.operatorId,'Team member',100)
  const operator=await db.prepare("SELECT id,role,status FROM oa_operators WHERE id=?").bind(operatorId).first<{id:string;role:string;status:string}>()
  if(!operator||operator.role!=='member'||operator.status!=='active')fail(409,'Choose an active native team member for host access.')
  if(command==='team.host'&&p.enabled&&(s.leadIds?.includes(operatorId)||s.serverIds?.includes(operatorId)||s.financeIds?.includes(operatorId)))fail(409,'Remove the separate shift-lead, server or finance grant before granting host access.')
  if(command==='team.pacing'){
   if(!s.hostIds?.includes(operatorId))fail(409,'Grant host access before granting pacing overrides.')
   s.pacingHostIds=[...new Set([...(s.pacingHostIds??[]).filter(id=>id!==operatorId),...(p.enabled?[operatorId]:[])])]
  }else{
   s.hostIds=[...new Set([...(s.hostIds??[]).filter(id=>id!==operatorId),...(p.enabled?[operatorId]:[])])]
   if(!p.enabled){s.pacingHostIds=s.pacingHostIds?.filter(id=>id!==operatorId);before.push(db.prepare('DELETE FROM pm_host_pins WHERE operator_id=?').bind(operatorId),db.prepare('UPDATE pm_host_devices SET operator_id=NULL,generation=generation+1 WHERE operator_id=?').bind(operatorId))}
  }
  result={id:operatorId,operatorId,enabled:p.enabled};break
 }
 case 'schedule.save':case 'schedule.preview':case 'schedule.publish':{
  result=executeSchedule(s,actor,p,command,now);break
 }
 case 'venue.onboard':{result=saveOnboarding(s,actor,p,now);break}
 case 'venue.discovery':{result=saveVenueDiscovery(s,actor,p);break}
 case 'venue.update':{
  const name=text(p.name,'Venue name',120),timezone=text(p.timezone,'Timezone',80)
  try{new Intl.DateTimeFormat('en',{timeZone:timezone}).format()}catch{fail(400,'Use an IANA timezone such as America/New_York.')}
  if(s.services.length&&timezone!==s.venue.timezone)fail(409,'Keep the venue timezone after creating a service; existing services retain their instants.')
  if(p.guestProfile!==undefined){
   if(!s.venue.guestProfile||!p.guestProfile||typeof p.guestProfile!=='object'||Array.isArray(p.guestProfile))fail(400,'Open the public reservation details before editing them.')
   const {about,hours,offers}=p.guestProfile
   const guestProfile={...s.venue.guestProfile,about,hours,offers}
   try{validateGuestProfile(guestProfile)}catch(error){fail(400,(error as Error).message)}
   s.venue.guestProfile=guestProfile
  }
  result=s.venue={...s.venue,name,timezone};break
 }
 case 'server.save':case 'server.break':case 'section.save':case 'kitchen.save':{result=executeStaffing(s,actor,command,p,now);break}
 case 'inventory.create':{result=createInventory(s,p);break}
 case 'room.save':{result=saveRoom(s,p);break}
 case 'combination.save':{result=saveCombination(s,p);break}
 case 'table.save':{
  const current=p.id?s.tables.find(t=>t.id===p.id):null
  if(p.id&&!current)fail(404,'Table not found.')
  if(current?.inventoryId)fail(409,'Inventory units keep their reviewed configuration.')
  if(current?.retiredAt)fail(409,'A retired table is retained unchanged for history.')
  if(current&&s.combinations?.some(c=>c.tableIds.includes(current.id)))fail(409,'Remove this table from approved combinations before changing its settings.')
  if(current&&s.bookings.some(b=>b.tableIds.includes(current.id)))fail(409,'A table with booking history is kept unchanged. Add a new table instead.')
  if(!current&&s.tables.filter(t=>!t.retiredAt&&!t.inventoryId).length>=40)fail(400,'This release supports up to 40 tables.')
  const table={id:current?.id??id(),shape:tableShape(p.shape??current?.shape??'rectangle'),label:text(p.label,'Table label',40),area:p.area===undefined?(current?.area??'Dining room'):text(p.area,'Area',80),seats:number(p.seats,'Seats',1,20),accessTags:accessTags(p.accessTags??current?.accessTags,'Table access tags'),x:number(p.x,'Floor X',0,100),y:number(p.y,'Floor Y',0,100)}
  if(s.tables.some(t=>t.id!==table.id&&t.label===table.label))fail(409,'Table labels must be distinct.')
  if(current)Object.assign(current,table);else s.tables.push(table)
  result=table;break
 }
 case 'service.pacing':{
  const service=serviceBy(s,p.serviceId)
  if(service.closedAt)fail(409,'A closed service keeps its pacing policy.')
  if(activePacingTrial(s,service,now))fail(409,'Stop the pacing trial before editing this service’s underlying limits.')
  service.pacing=normalizePacing(p.pacing);service.version++;result=service;break
 }
 case 'pacing.trial.stop':{
  const trial=s.pacingTrials?.find(t=>t.id===p.trialId)??fail(404,'Pacing trial not found.')
  if(trial.stop)return {id:trial.id,stoppedAt:trial.stop.at}
  if(!trial.plan.services.some(v=>trialOpen(s.services.find(service=>service.id===v.id),v,now)))fail(409,'This pacing trial has ended.')
  trial.stop={at:now,by:actor.id,results:pacingTrialResults(s,trial.plan,now)}
  result={id:trial.id,stoppedAt:now};break
 }
 case 'service.save':{
  const current=p.id?serviceBy(s,p.id):null
  if(current?.status==='published')fail(409,'Published services keep their exact settings. Create another service for a different sitting.')
  const service={id:current?.id??id(),...serviceInput(s,p,current),status:'draft' as const,version:(current?.version??0)+1}
  if(current)Object.assign(current,service);else s.services.push(service)
  result=service;break
 }
 case 'proposal.prepare':{
  result=await proposedPlan(s,actor,p,now,db,before)
  if(actor.preparation)result.preparation=actor.preparation
  s.proposals.push(result);break
 }
 case 'proposal.approve':case 'proposal.decline':{
  const proposal=s.proposals.find(x=>x.id===p.proposalId)??fail(404,'Proposal not found.')
  if(proposal.status!=='pending')fail(409,'This proposal has already been decided.')
  if(command==='proposal.decline'){proposal.status='declined';proposal.approvedBy=actor.id;proposal.approvedAt=now;result=proposal;break}
  const plan=proposal.plan
  if(proposal.kind==='service.amend'){
   approveAmendment(s,actor,proposal,now)
   if(Date.parse(plan.after.endAt)<Date.parse(plan.before.endAt))before.push(...await shortenServiceAuthority(db,actor,plan.serviceId,plan.after.endAt))
  }else if(proposal.kind==='service.closure'){
   approveClosure(s,actor,proposal,now)
  }else if(proposal.kind==='inventory.protect'){
   approveInventory(s,actor,proposal,now)
  }else if(proposal.kind==='service.adjust'){
   approveShiftAdjustment(s,actor,proposal,now)
  }else if(proposal.kind==='pacing.trial'){
   const current=preparePacingTrial(s,{arrivalCovers:plan.arrivalCovers,serviceIds:plan.services.map((v:{id:string})=>v.id),controlServiceIds:plan.controls.map((v:{id:string})=>v.id)},now)
   if(plain(current)!==plain(plan))fail(409,'The reviewed services or pacing limits changed. Prepare the trial again.')
   const trial:PacingTrial={id:proposal.id,plan:current,approvedAt:now,approvedBy:actor.id}
   s.pacingTrials=[...(s.pacingTrials??[]),trial]
  }else if(proposal.kind==='allocation.improve'){
   approveAllocation(s,actor,proposal,now)
  }else if(proposal.kind==='floor.change'){
   approveFloorChange(s,actor,proposal,now)
  }else if(proposal.kind==='schedule.publish'){
   approveSchedule(s,actor,proposal,now)
  }else if(proposal.kind==='service.publish'){
   const service=serviceBy(s,plan.serviceId)
   if(plain(service)!==plain(plan.service)||plain(s.tables)!==plain(plan.tables)||plain(s.combinations??[])!==plain(plan.combinations??[])||plain(s.venue)!==plain(plan.venue))fail(409,'This draft changed. Prepare and review the service again.')
   service.status='published';service.version++
  }else if(proposal.kind==='service.turns'){
   const service=serviceBy(s,plan.serviceId)
   if(plain(service)!==plain(plan.service)||plain(s.bookings)!==plain(plan.bookings)||plain(s.tables)!==plain(plan.tables)||plain(s.combinations??[])!==plain(plan.combinations??[]))fail(409,'The service or bookings changed. Review the turn policy again.')
   service.turnPolicy=plan.turnPolicy;service.version++
  }else if(proposal.kind==='reminders'){
   await approveReminders(db,s,plan,actor,now,before)
  }else{
   const b=booking(s,plan.bookingId)
   if(plan.assignmentInputs&&plain({services:s.services,bookings:s.bookings,tables:s.tables,serviceEvents:s.serviceEvents??[]})!==plain(plan.assignmentInputs))fail(409,'Shift staffing, kitchen limits, floor or commitments changed. Prepare a new assignment.')
   if(!plan.assignmentInputs&&s.services.find(v=>v.id===b.serviceId)?.staffing)fail(409,'Review a new assignment with the current shift staffing.')
   if(plain(s.combinations??[])!==plain(plan.combinations??[]))fail(409,'Approved combinations changed. Prepare a new table assignment.')
   if(plain(b)!==plain(plan.booking))fail(409,'This booking changed. Prepare a new table assignment.')
   if(b.assignmentLocked)fail(409,'Unlock this assignment before approving a table change.')
   const before=assignmentSnapshot(b),destination=validateAssignments(s,[{booking:b,tableIds:plan.tableIds}],now)[0]
   applyAssignment(b,destination,{actor:actor.id,at:now,action:'table.assign',reason:proposal.reason})
   s.audit.push({id:id(),at:now,actor:actor.id,action:'table.assign',subject:b.id,before:[before],after:[assignmentSnapshot(b)],reason:proposal.reason})
  }
  proposal.status='approved';proposal.approvedBy=actor.id;proposal.approvedAt=now;result=proposal;break
 }
 case 'booking.outage':case 'booking.walkin':case 'waitlist.seat':{
  if(command==='booking.outage'){
   outageOwner(actor,p.expectedOwnerId)
   const prior=s.audit.find(e=>e.id===p.actionId&&e.action==='booking.outage')
   if(prior){if(prior.actor!==actor.id)fail(409,'This pending action was already reconciled by another owner.');return {id:prior.subject,replayed:true}}
   p=await approveOutage(s,actor,p,version,pacingSecret,now)
  }
  const preview=seatingPreview(s,actor,command==='booking.outage'?'booking.walkin':command,p,now),{waiting,service,partySize,requiredArea,requiredAccessTags,ruleOverride,violations,fit}=preview
  if('offer' in preview&&preview.offer){
   const {expiresAt}=preview.offer
   checkCommit=()=>{if(expiresAt<=new Date().toISOString())fail(409,'This table offer expired. It can no longer be seated.')}
   s.holds=preview.available!.holds
  }
  const pacingOverride=await approvePacing(pacingSecret,actor,command,p,version,now,violations),{tables,...slot}=fit
  const entry=waiting?{guest:{id:waiting.guestId},fresh:false,hashes:[]}:await guestFor(db,p,actor)
  before.push(guestGuard(db,entry))
  if(entry.fresh)before.push(guestInsert(db,entry.guest as any,version))
  result={id:id(),serviceId:service.id,guestId:entry.guest.id,partySize,requiredAccessTags,...(requiredArea?{requiredArea}:{}),...slot,tableIds:tables.map(t=>t.id),status:'seated',source:waiting?'waitlist':'walk-in',createdAt:now,...(pacingOverride?{pacingOverride}:{}),...(ruleOverride?{ruleOverride}:{})} satisfies Booking
  checkStaffing(s,[result],now,new Set(),Boolean(pacingOverride))
  recordServing(result,servingFor(s,service.id,result.tableIds),actor.id,now,command)
  if(pacingOverride)s.audit.push({id:id(),at:now,actor:actor.id,action:'booking.pacing-override',subject:result.id,pacing:pacingOverride})
  s.bookings.push(result);executeServiceStatus(s,actor,{bookingId:result.id,stage:'seated'},now);if(ruleOverride)s.audit.push({id:id(),at:now,actor:actor.id,action:'booking.rule-override',subject:result.id});if(waiting)markQueueSeated(waiting,actor,now,result.id);break
 }
 case 'waitlist.add':{
  const service=serviceBy(s,p.serviceId);if(service.status!=='published')fail(409,'Publish the service first.');if(service.closedAt)fail(409,'This service is closed. Choose an open service.')
  const partySize=number(p.partySize,'Party size',1,500),entry=await guestFor(db,p,actor)
  before.push(guestGuard(db,entry))
  if(entry.fresh)before.push(guestInsert(db,entry.guest,version))
  assertNoActiveDuplicate(s,entry.guest.id,service.id)
  const row=initializeQueue({id:id(),serviceId:service.id,guestId:entry.guest.id,partySize,status:'queued'},actor,{...p,phone:entry.guest.phone},now)
  Object.assign(row,normalizeIntake(s,p),{source:'staff'})
  const token=await issueQueueToken(row);s.waitlist.push(row);result={...row,token};break
 }
 case 'waitlist.offer':{result=postQueueOffer(s,actor,p,now);break}
 case 'waitlist.status':case 'waitlist.priority':case 'waitlist.quote':case 'waitlist.followup':case 'service.close':{
  result=executeQueue(s,actor,p,command,now);
  if(command==='service.close'){const report=prepareCloseReport(db,s,actor,result.id,version,now);before.push(report.statement);result={...result,closeSnapshotId:report.snapshotId}}
  break
 }
 case 'waitlist.pace-quote':case 'waitlist.pace-decline':{
  if(!canReviewLiveWait(actor,s))fail(403,'A host or venue manager must review service pace.')
  const waitlistId=text(p.waitlistId,'Waiting party')
  if(p.version!==version)fail(409,'The floor changed. Review the current suggestion again.')
  if(command==='waitlist.pace-decline'){
   const {suggestionRef}=liveWait(s,waitlistId,now)
   if(!suggestionRef||suggestionRef!==p.suggestionRef)fail(409,'The seating suggestion changed. Review the current suggestion again.')
   result={id:waitlistId};break
  }
  result=executeQueue(s,actor,{...reviewedWaitQuote(s,waitlistId,now,p.quoteKey),guestVisible:p.guestVisible},'waitlist.quote',now)
  break
 }
 case 'booking.stage':case 'booking.status':{
  const changed=executeServiceStatus(s,actor,{...p,stage:p.stage??p.status},now);result=command==='booking.status'?changed.booking:changed;break
 }
 case 'guest.merge':case 'guest.unmerge':{
  const identities=new Map(s.bookings.map(b=>[b.id,b.guestId]))
  const change=await (command==='guest.merge'?mergeGuests:unmergeGuests)(db,s,version,actor,p,now)
  before.push(...change.statements)
  // Follow the reviewed booking identity atomically, without transferring private link authority
  // or changing the original delivery recipient and provider binding.
  for(const b of s.bookings)if(identities.get(b.id)!==b.guestId)before.push(
   db.prepare('DELETE FROM pm_feedback_credentials WHERE visit_id IN (SELECT id FROM pm_feedback_visits WHERE booking_id=?)').bind(b.id),
   db.prepare('UPDATE pm_feedback_visits SET guest_id=? WHERE booking_id=?').bind(b.guestId,b.id),
   db.prepare('UPDATE pm_booking_mail SET guest_id=? WHERE booking_id=? AND guest_id=?').bind(b.guestId,b.id,identities.get(b.id)))
  result=change.result;mergeChanges=change.changes;break
 }
 case 'return-offer.issue':case 'return-offer.redeem':{
  const offer=await prepareReturnOffer(db,s,actor,command,p,now)
  before.push(...offer.statements);result=offer.result;guestChange=offer.change;break
 }
 case 'guest.update':case 'guest.profile':{
  const update=await updateGuestProfile(db,p.guestId,p,actor,version,now)
  before.push(...update.statements);result=update.guest;guestChange={kind:'guests',id:result.id,before:update.previous,after:structuredClone(result)};break
 }
 default:fail(400,'Unknown command.')
 }
 if(command!=='booking.extend')s.audit.push(['booking.move','booking.swap','booking.lock','embed.origins','analytics.settings','analytics.remove-key'].includes(command)?result.audit:{id:command==='booking.outage'?p.actionId:id(),at:now,actor:actor.id,action:command,subject:result?.id??result?.booking?.id??'venue'})
 for(const entry of s.audit)if(entry.at===now&&entry.actor===actor.id){entry.source=actor.companyAgent?'company-agent':actor.agent?'preparation-key':'person';if(actor.deviceId&&!priorAuditIds.has(entry.id))entry.deviceId=actor.deviceId}
 if(guestChange)s.audit.at(-1)!.changes=[guestChange]
 if(mergeChanges.length)s.audit.at(-1)!.changes=mergeChanges
 if(['message-template.save','guest.segment.save','proposal.approve','proposal.decline','experience.seating.cancel','experience.seating.followup','pacing.trial.stop'].includes(command))before.push(db.prepare("INSERT INTO pm_assertions(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM oa_operators WHERE id=? AND status='active' AND role IN ('owner','admin')) THEN 1 ELSE 0 END").bind(actor.id))
 if(commitStatements)before.push(...commitStatements(result))
 if(actor.preparation)for(const entry of s.audit)if(!priorAuditIds.has(entry.id))entry.preparation=actor.preparation
 try{await save(db,s,version,before,checkCommit)}catch(error){if(actor.deviceId&&String(error).includes('CHECK constraint failed'))fail(409,'Host stand authorization changed. Unlock again.');throw error}
 return result
}
export async function onlineBook(db:D1Database,input:any,profile?:BookingProfile):Promise<{partySize:number;[key:string]:any}>{
 const {checkout,...p}=input
 const held=checkout?await holdForCompletion(db,{...checkout,booking:p}):undefined
 if(held?.replay)return Object.defineProperty(held.replay,'checkoutReplay',{value:true}) as {partySize:number;[key:string]:any}
 if(profile?.requiresArea)text(p.area,profile.areaLabel,80)
 const {state:s,version}=await load(db),service=serviceBy(s,p.serviceId)
 if(held)s.holds=s.holds?.filter(h=>h.id!==held.hold.id)
 if(service.status!=='published')fail(404,'This service is not open for bookings.')
 if(service.closedAt)fail(409,'This service is closed. Choose an open service; no booking has been made.')
 const partySize=number(p.partySize,'Party size',1,500)
 const attribution=socialBookingAttribution(s,p.socialLinkId,p.embedOrigin)??bookingAttribution(s,p.embedOrigin)
 checkBookingRules(s,service,partySize,instant(p.startAt,'Start'),'online')
 const experience=experienceContext(s,service,p,partySize)
 if(experience.experience&&p.acknowledgedExperienceTerms!==true)fail(400,'Acknowledge this experience menu, dining time and cancellation terms before booking.')
 const {state:filtered,requiredArea,requiredAccessTags}=searchTables(experience.state,p.area,p.requiredAccessTags)
 const {tables,...slot}=bookingFit(filtered,experience.service,partySize,p.startAt,'online',held?.hold.tableIds??p.tableIds,Boolean(held))
 if(held){
  for(const key of ['startAt','endAt','cleanupEndAt','setupStartAt'] as const)if((slot[key]??slot.startAt)!==(held.hold[key]??held.hold.startAt))fail(409,'The held turn changed. Release this checkout and choose availability again; no payment was made.')
  const now=new Date().toISOString()
  // Checkout already reserved its arrival covers. Recheck all other pacing limits.
  assertPacing(filtered,experience.service,{...slot,partySize,tableIds:tables.map(t=>t.id)},now,filtered,held.hold.pacingArrivalCovers??service.pacing?.arrivalCovers??500)
 }
 if(Date.parse(slot.startAt)<Date.now())fail(409,'Choose a future booking time.')
 if(!p.email)fail(400,'Email is required for an online booking.')
 if(p.requests!==undefined&&p.requestsAcknowledged!==true)fail(400,'Acknowledge required guarantees and requested preferences before booking.')
 const requests=p.requests===undefined?undefined:normalizeBookingRequests(p)
 const preorders=normalizePreorders(service,p.preorders)
 const experienceCart=normalizeExperienceCart(s,service.id,experience.experience,partySize,p)
 const entry=await guestFor(db,p)
 if(s.bookings.some(b=>b.guestId===entry.guest.id&&b.startAt===slot.startAt&&!['cancelled','no-show'].includes(b.status)))fail(409,'A booking already exists for this guest at that time.')
 const b:Booking={...(p.feedbackEmailConsent===true?{feedbackEmailConsent:{at:new Date().toISOString(),emailHash:await hash(entry.guest.email.toLowerCase()),source:'guest-supplied' as const}}:{}),...(experienceCart?{experienceCart}:{}),...(experience.experience?{experience:experience.experience}:{}),...(p.closureEmailConsent===true?{closureEmailConsent:{at:new Date().toISOString(),emailHash:await hash(entry.guest.email.toLowerCase()),source:'guest-supplied' as const}}:{}),preorders,...requests?{requests,requestsAcknowledgedAt:new Date().toISOString()}:{},id:id(),serviceId:service.id,guestId:entry.guest.id,partySize,requiredAccessTags,...(requiredArea&&!tables[0].inventoryId?{requiredArea}:{}),...slot,tableIds:tables.map(t=>t.id),status:'booked',source:'online',attribution,createdAt:new Date().toISOString()}
 recordServing(b,servingFor(s,service.id,b.tableIds),'guest',b.createdAt,'booking.online')
 s.bookings.push(b);s.audit.push({id:id(),at:b.createdAt,actor:'guest',action:'booking.online',subject:b.id})
 const result={...(experienceCart?{experienceCart:{...experienceCart,dietaryChoices:[]}}:{}),...(experience.experience?{experienceId:experience.experience.id,ticketClassId:experience.experience.classId,experienceName:experience.experience.name,className:experience.experience.className}:{}),assignment:tables.map(t=>t.label).join(', '),id:b.id,startAt:b.startAt,endAt:b.endAt,cleanupEndAt:b.cleanupEndAt,partySize,preorders,area:requiredArea??null,requiredAccessTags,...requests?{requests,requestTerms:requestTerms(requests)}:{},confirmation:tables[0].inventoryKind==='pool'?`Your unassigned pool covers at ${s.venue.name} are reserved. Physical seats are assigned by the host on arrival.`:tables[0].inventoryKind==='counter'?`Your counter seats at ${s.venue.name} are booked.`:`Your ${profile?.bookingNoun??'table'} at ${s.venue.name} is booked.`,timezone:s.venue.timezone}
 const sms=await bookingSmsChoices(db,p,b,entry.contactGuestId,checkout?.token)
 const response=held?completionResult(result):result
 try{await save(db,s,version,[guestGuard(db,entry),...(entry.fresh?[guestInsert(db,entry.guest,version)]:[]),...sms.statements,...(held?completionStatements(db,held,response,version):[])])}
 catch(error){if(held){const recovered=await holdForCompletion(db,{...checkout,booking:p});if(recovered.replay)return Object.defineProperty(recovered.replay,'checkoutReplay',{value:true}) as {partySize:number;[key:string]:any}}throw error}
 return {...response,...sms.url?{smsPreferencesUrl:sms.url}:{}} as {partySize:number;[key:string]:any}
}
