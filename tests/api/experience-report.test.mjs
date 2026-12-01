import test from 'node:test'
import assert from 'node:assert/strict'
import {csvRecords} from './business-fixture.mjs'
import {experienceReportInstallation,tastingSettlement,seatAndCloseTasting} from './experience-report-fixture.mjs'
import {installation,publicGuest} from './harness.mjs'

test('REPORT-004 reconciles experience inventory, attendance and signed money by seating in manager JSON and CSV',async()=>{
 const fixture=await experienceReportInstallation(),{h,advanceTo,post}=fixture
 try{
  const f=await tastingSettlement(h),query='?serviceId='+f.service.id
  const path='/api/reports/experiences'+query,csvPath='/api/reports/experiences.csv'+query
  const otherService=await h.command('service.save',{name:'Saturday dinner',startAt:f.at(1440),endAt:f.at(1680),turnMinutes:90,coverLimit:40})
  const proposal=await h.command('proposal.prepare',{kind:'service.publish',plan:{serviceId:otherService.id},reason:'Review Saturday dinner'})
  await h.command('proposal.approve',{proposalId:proposal.id})
  const otherExperience=await f.create({...f.draft('Saturday tasting',['Dining room'],90,15),serviceIds:[otherService.id],
   lastSeatingAt:{[otherService.id]:f.at(1575)}})
  const otherBooking=(await h.api('/api/public/book',publicGuest(otherService,4,{experienceId:otherExperience.id,
   experienceVersion:otherExperience.version,ticketClassId:otherExperience.ticketClasses[0].id,
   acknowledgedExperienceTerms:true,tableIds:[f.floor[0].id]}),{as:'',status:201})).result
  const manager=await h.signIn('settlement-manager@example.test','admin')
  const member=await h.signIn('settlement-member@example.test')
  const managerId=(await h.api('/api/state',undefined,{as:manager})).actor.id
  for(const reportPath of [path,csvPath]){
   assert.equal((await h.request(reportPath,{as:''})).status,401)
   assert.equal((await h.request(reportPath,{as:member})).status,403)
   assert.equal((await h.request(reportPath,{as:manager,method:'POST',body:{serviceId:f.service.id}})).status,405)
  }
  await h.api('/api/reports/experiences',undefined,{status:400})
  await h.api('/api/reports/experiences?serviceId=unavailable',undefined,{status:404})
  await h.api('/api/payments/ledger',undefined,{as:manager,status:403})
  await h.command('team.reports',{operatorId:managerId,serviceIds:[f.service.id]})
  await h.api('/api/reports/experiences?serviceId=unavailable',undefined,{as:manager,status:403})
  assert.equal((await h.request('/api/reports/experiences.csv?serviceId=unavailable',{as:manager})).status,403)
  for(const route of ['/api/reports/experiences','/api/reports/experiences.csv']){
   assert.equal((await h.request(route+'?serviceId='+otherService.id,{as:manager})).status,403)
  }

  const get=async()=>(await h.api(path,undefined,{as:manager})).experiences[0]
  const active=await get()
  assert.equal(active.bookedTickets,4);assert.equal(active.heldTickets,2);assert.equal(active.attendedTickets,0)
  assert.deepEqual(active.ticketInventory,[{id:f.tasting.ticketClasses[0].id,name:'Dinner seating',limit:8,bookedTickets:4,heldTickets:2,unusedTickets:2}])
  assert.deepEqual(active.seatings.map(s=>[s.startAt,s.bookedTickets,s.heldTickets]),[[f.at(0),2,0],[f.at(30),0,2],[f.at(120),2,0]])
  assert.deepEqual(active.addOns.map(a=>[a.name,a.bookedQuantity,a.heldQuantity]),[['Seasonal pairing',3,3]])
  assert.equal(active.seatings[1].addOns[0].heldQuantity,3)
  advanceTo(f.expiresAt)
  assert.equal((await h.api('/api/public/booking-holds/status',f.hold,{as:''})).status,'expired')
  const expired=await get()
  assert.equal(expired.heldTickets,0);assert.equal(expired.ticketInventory[0].unusedTickets,4)
  assert.deepEqual(expired.seatings.map(s=>s.startAt),[f.at(0),f.at(120)])
  assert.equal(expired.addOns[0].heldQuantity,0)

  const {arrival,seated}=await seatAndCloseTasting(f,fixture)
  await post('evt_refund','refund.created',f.refund)
  assert.equal((await get()).netReceiptCents,0,'Unattributed refund awaits its recorded charge')
  await post('evt_charge','charge.succeeded',f.charge)
  await post('evt_refund','refund.created',f.refund)
  await post('evt_pending','refund.created',{...f.refund,id:'re_pending',status:'pending',amount:4000})
  await post('evt_ordinary','charge.succeeded',f.chargeFor('ch_ordinary',f.ordinary.id,7000))
  await post('evt_unlinked','charge.succeeded',f.chargeFor('ch_unlinked','unavailable',8000))
  const otherCharge=f.chargeFor('ch_saturday',otherBooking.id,6000)
  const mismatchedRefund={...f.refund,id:'re_mismatched',charge:otherCharge.id,metadata:{placemat_booking_id:f.booking.id}}
  await post('evt_mismatched','refund.created',mismatchedRefund)
  assert.equal((await get()).netReceiptCents,9500,'A refund reference cannot claim a charge that has not been recorded')
  await post('evt_saturday','charge.succeeded',otherCharge)
  const otherReport=await h.api('/api/reports/experiences?serviceId='+otherService.id)
  assert.equal(otherReport.experiences[0].netReceiptCents,6000,'Conflicting booking references require owner review')

  const report=await h.api(path,undefined,{as:manager})
  assert.equal(report.service.closedAt,f.at(240))
  const [experience]=report.experiences,[first,later]=experience.seatings
  assert.equal(experience.attendedTickets,2);assert.equal(first.attendedTickets,2);assert.equal(later.attendedTickets,0)
  assert.deepEqual(first.bookings,[{id:f.booking.id,status:'completed',tickets:2,ticketClass:'Dinner seating',
   checkIns:[arrival,seated].map(e=>({id:e.id,at:e.at,stage:e.after.status,source:'staff-recorded',correctsEventId:null}))}])
  assert.equal(later.bookings[0].id,f.later.id)
  assert.deepEqual([experience.chargeCents,experience.refundCents,experience.netReceiptCents],[12000,2500,9500])
  assert.deepEqual(later.transactions,[])
  assert.deepEqual(first.transactions.map(t=>[t.id,t.chargeId,t.bookingId,t.kind,t.amountCents]),[
   ['ch_tasting','ch_tasting',f.booking.id,'charge',12000],['re_tasting','ch_tasting',f.booking.id,'refund',-2500]
  ])
  assert.equal(first.transactions.reduce((sum,t)=>sum+t.amountCents,0),first.netReceiptCents)
  assert.ok(first.transactions.every(t=>t.recordedAt===f.at(240)),'A refund posted after close appears against its original seating')

  const csvResponse=await h.request(csvPath,{as:manager})
  assert.equal(csvResponse.status,200)
  assert.match(csvResponse.headers.get('content-disposition'),/placemat-experience-settlement\.csv/)
  const csv=await csvResponse.text(),rows=csvRecords(csv)
  assert.deepEqual(rows.map(r=>[r.rowType,r.seatingStartAt,r.bookedTickets,r.heldTickets,r.attendedTickets,r.chargeCents,r.refundCents,r.netReceiptCents]),[
   ['experience','','4','0','2','12000','2500','9500'],
   ['seating',f.at(0),'2','0','2','12000','2500','9500'],['seating',f.at(120),'2','0','0','0','0','0']
  ])
  assert.deepEqual(JSON.parse(rows[0].ticketInventoryJson),experience.ticketInventory)
  assert.deepEqual(JSON.parse(rows[1].bookingsJson),first.bookings)
  assert.deepEqual(JSON.parse(rows[1].addOnsJson),first.addOns)
  assert.deepEqual(JSON.parse(rows[1].transactionsJson),first.transactions)
  for(const value of [f.ordinary.id,f.hold.requestId,f.hold.token,'guest0@example.test','Alex Rowan','Private dietary choice',
   'Private attendance note','ch_ordinary','ch_unlinked','re_pending',otherCharge.id,mismatchedRefund.id,otherBooking.id]){
   assert.ok(!JSON.stringify(report).includes(value));assert.ok(!csv.includes(value))
  }
  await h.command('team.reports',{operatorId:managerId,serviceIds:[]})
  for(const reportPath of [path,csvPath])assert.equal((await h.request(reportPath,{as:manager})).status,403)

  const other=await installation({origin:'https://other-venue.example.test'})
  try{
   await other.api(path,undefined,{status:404});assert.equal((await other.request(csvPath)).status,404)
   const archive=await h.api('/api/backup')
   await other.api('/api/restore',{archive,confirm:'RESTORE'})
   const restored=await other.api(path)
   assert.deepEqual({...restored,generatedAt:report.generatedAt},report)
  }
  finally{await other.close()}
 }finally{await h.close()}
})
