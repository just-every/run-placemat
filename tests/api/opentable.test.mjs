import assert from 'node:assert/strict'
import {test} from 'node:test'
import {randomBytes,randomUUID} from 'node:crypto'
import {installation,service,publicGuest} from './harness.mjs'
import {openTableFiles} from './opentable-fixture.mjs'
import {csvRecords} from './business-fixture.mjs'
import {sevenRoomsJourney} from './sevenrooms-journey.mjs'

const root='/api/import/opentable'
const preview=async(h,input)=>(await h.api(root+'/dry-run',input)).result
const floor=h=>h.api('/api/state')
const database=async h=>Object.fromEntries(await Promise.all(['pm_state','pm_guests','ik_jobs','pm_integration_events'].map(async table=>[
 table,(await h.db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()).results,
])))

test("MIG-002 and MIG-004: reconcile and apply venue migrations with capacity and replay checks", async () => {
 // MIG-002 previews, reconciles and atomically publishes exactly one OpenTable booking per source reservation
 {
  const h=await installation();try{
   const {service:s,floor:tables}=await service(h,{covers:12})
   const existing=(await h.api('/api/public/book',publicGuest(s,0,{name:'Ada R.',email:'ada@example.test',startAt:s.endAt.replace('T12:','T10:')}),{as:'',status:201})).result
   const ada=(await floor(h)).guests.find(g=>g.email==='ada@example.test')
   await h.command('guest.update',{guestId:ada.id,notes:'Native note'})
   const {guestbook,reservations,date,services,tables:tableMap}=openTableFiles(s,tables)
   const input={guestbook,reservations,services,tables:tableMap}
   const before=await database(h)
   const unmapped=await preview(h,{guestbook,reservations})
   assert.equal(unmapped.canApply,false)
   assert.ok(unmapped.diagnostics.some(d=>d.code==='UNMAPPED_TABLE'&&d.location.artifact==='Reservations CSV'&&d.location.row===2))
   assert.ok(unmapped.diagnostics.some(d=>d.code==='UNMAPPED_SERVICE'&&d.location.row===3))
   const plan=await preview(h,input)
   assert.equal(plan.canApply,true,JSON.stringify(plan.diagnostics))
   assert.deepEqual(plan.counts,{
    guests:{exported:2,reconciled:2},reservations:{exported:2,reconciled:2},covers:{exported:4,reconciled:4},
    tags:{exported:2,reconciled:2},notes:{exported:3,reconciled:3},optedIn:{exported:1,reconciled:1},
    optedOut:{exported:1,reconciled:1},unknown:{exported:0,reconciled:0},
   })
   assert.deepEqual(plan.days,[{day:date,reservations:plan.counts.reservations,covers:plan.counts.covers}])
   assert.equal(plan.excludedReservations,1)
   assert.equal(plan.guests[0].name,'Ada R.')
   assert.equal(plan.guests[0].change,'Update existing')
   assert.equal(plan.bookings[0].startAt,s.startAt)
   assert.equal(plan.bookings[0].localTime,'18:00')
   assert.equal(plan.bookings[0].offset,'+10:00')
   assert.equal(plan.bookings[0].timezone,'Australia/Brisbane')
   assert.ok(plan.diagnostics.some(d=>d.code==='INACTIVE_RESERVATION'&&d.location.row===4))
   const admin=await h.signIn('opentable-admin@example.test','admin')
   await h.api(root+'/dry-run',input,{as:admin,status:403})
   await h.api(root+'/apply',{...input,confirm:plan.fingerprint},{as:admin,status:403})
   await h.api(root+'/apply',{...input,confirm:plan.fingerprint},{headers:{Origin:'https://other.example.test'},status:403})
   await h.api(root+'/apply',{...input,reservations:reservations.replace('Anniversary','Changed'),confirm:plan.fingerprint},{status:409})
   assert.deepEqual(await database(h),before,'Preview and refused changes write no domain state, import job or integration event')

   const approved={...input,confirm:plan.fingerprint}
   const [one,two]=await Promise.all([h.api(root+'/apply',approved),h.api(root+'/apply',approved)])
   assert.deepEqual([one.result.replayed,two.result.replayed].sort(),[false,true])
   await h.restart()
   const after=await floor(h),imported=after.state.bookings.filter(b=>b.source==='opentable')
   assert.equal(after.state.bookings.length,3)
   assert.equal(after.state.audit.filter(entry=>entry.action==='import.opentable').length,1)
   assert.deepEqual(imported.map(b=>[b.openTable.sourceId,b.tableIds,b.partySize,b.status]),[
    ['r-1',[tables[0].id],2,'booked'],['r-2',[tables[1].id],2,'booked'],
   ])
   assert.equal(imported[0].guestId,ada.id)
   assert.equal(imported[0].openTable.notes,'Anniversary')
   const download=await h.request('/api/business-export/bookings.csv')
   assert.equal(download.status,200)
   const exported=csvRecords(await download.text()).find(row=>row.id===imported[0].id)
   const provenance=JSON.parse(exported.openTable_json)
   assert.deepEqual([provenance.sourceService,provenance.sourceTables,provenance.sourceStatus,provenance.timezone],['OT Dinner',['Window A'],'Confirmed','Australia/Brisbane'])
   assert.equal(imported[0].closureEmailConsent,undefined)
   assert.equal(imported[0].feedbackEmailConsent,undefined)
   assert.equal(after.state.bookings.find(b=>b.id===existing.id).guestId,ada.id)
   assert.equal(after.guests.length,2)
   assert.deepEqual(after.guests.find(g=>g.id===ada.id).openTable,{sourceId:'g-1',consentStatus:'opted-in',visitCount:3})
   assert.deepEqual(after.guests.find(g=>g.id===ada.id).profile.tags,['Regular','Window'])
   assert.equal(after.guests.find(g=>g.id===ada.id).notes,'Native note\n\nPrefers the window, if free')
   const day=await h.api('/api/timeline?serviceId='+s.id+'&date='+date+'&source=opentable')
   assert.deepEqual(day.rows.map(b=>b.id).sort(),imported.map(b=>b.id).sort())
   assert.equal((await h.api(root+'/apply',approved)).result.replayed,true)
   const snapshot=await database(h)
   const repeated=await preview(h,input)
   assert.equal(repeated.canApply,true)
   assert.ok(repeated.bookings.every(b=>b.existing))
   assert.equal((await h.api(root+'/apply',{...input,confirm:repeated.fingerprint})).result.replayed,true)
   assert.deepEqual(await database(h),snapshot,'A fresh approval of already reconciled rows writes nothing')
   const unknownConsent={...input,guestbook:guestbook.replace(',Yes,3,',',unknown,3,')}
   const unknownPlan=await preview(h,unknownConsent)
   assert.deepEqual(unknownPlan.counts.unknown,{exported:1,reconciled:1})
   await h.api(root+'/apply',{...unknownConsent,confirm:unknownPlan.fingerprint})
   assert.equal((await floor(h)).guests.find(g=>g.id===ada.id).openTable.consentStatus,undefined)
   await h.command('booking.status',{bookingId:imported[0].id,status:'cancelled'})
   const edited=await preview(h,input)
   assert.equal(edited.canApply,false)
   assert.deepEqual(edited.diagnostics.filter(d=>d.code==='RESERVATION_DIVERGED').map(d=>d.location.row),[2])
   await h.command('guest.erase',{guestId:ada.id,confirm:'ERASE'})
   const erased=await floor(h)
   assert.equal(erased.state.bookings.find(b=>b.id===imported[0].id).openTable,undefined)
   assert.equal(erased.guests.find(g=>g.id===ada.id).openTable,undefined)
   assert.ok((await preview(h,input)).diagnostics.some(d=>d.code==='ERASED_IDENTITY'&&d.location.row===2))
   const renamedContact={...input,guestbook:guestbook.replace('ada@example.test,+1 415 555 0123','other@example.test,+1 415 555 0199')}
   assert.ok((await preview(h,renamedContact)).diagnostics.some(d=>d.code==='ERASED_IDENTITY'&&d.location.row===2))
  }finally{await h.close()}
 }

 // MIG-002 gives physical CSV row numbers for conflicting guests, venue scope, holds and stale floor allocations
 {
  const h=await installation();try{
   const {service:s,floor:tables}=await service(h)
   const {guestbook,reservations,date,services,tables:tableMap,second}=openTableFiles(s,tables)
   const input={guestbook,reservations,services,tables:tableMap}
   const start=await database(h)
   const conflict=await preview(h,{...input,
    guestbook:guestbook.replace('Prefers the window, if free','Prefers the window,\r\nif free').replace('morgan@example.test','ada@example.test'),
    reservations:reservations+'\n'+second.replace('r-2','r-4').replace('Cedar & Salt','Other Restaurant'),
   })
   assert.equal(conflict.canApply,false)
   assert.deepEqual(conflict.diagnostics.filter(d=>d.code==='SHARED_GUEST_CONTACT').map(d=>d.location.row),[2,4])
   assert.ok(conflict.diagnostics.some(d=>d.code==='MULTIPLE_VENUES'&&d.location.row===5&&d.location.artifact==='Reservations CSV'))
   const doubleBooked={...input,reservations:reservations.replace('Window B,2,Booked','Window A,2,Booked')}
   const overlapping=await preview(h,doubleBooked)
   assert.ok(overlapping.diagnostics.some(d=>d.code==='ALLOCATION_CONFLICT'&&d.location.row===3&&/occupied/.test(d.message)))
   await h.api(root+'/apply',{...doubleBooked,confirm:overlapping.fingerprint},{status:422})
   assert.deepEqual(await database(h),start,'A conflict cannot partially import otherwise valid rows')
   const offSlot=await preview(h,{...input,reservations:reservations.replace('6:00 PM','6:05 PM')})
   assert.equal(offSlot.canApply,false)
   assert.ok(offSlot.diagnostics.some(d=>d.code==='ALLOCATION_CONFLICT'&&d.location.row===2&&/15-minute/.test(d.message)))
   const mixedIds=await preview(h,{...input,reservations:reservations.split('\n').map((row,index)=>row+','+['Restaurant ID','venue-a','venue-b','venue-a'][index]).join('\n')})
   assert.equal(mixedIds.canApply,false)
   assert.ok(mixedIds.diagnostics.some(d=>d.code==='MULTIPLE_VENUES'&&d.location.row===3))
   const repeatedTag=await preview(h,{...input,guestbook:guestbook.replace('Regular;Window','Regular;regular;Window')})
   assert.deepEqual(repeatedTag.counts.tags,{exported:3,reconciled:2})
   assert.ok(repeatedTag.diagnostics.some(d=>d.code==='DUPLICATE_TAGS'&&d.location.row===2))
   const ready=await preview(h,input)
   assert.equal(ready.canApply,true)
   const hold={requestId:randomUUID(),token:randomBytes(32).toString('hex'),booking:publicGuest(s,2)}
   const reserved=await h.api('/api/public/booking-holds',hold,{as:''})
   assert.deepEqual(reserved.hold.tableIds,[tables[0].id])
   const held=await preview(h,input)
   assert.ok(held.diagnostics.some(d=>d.code==='ALLOCATION_CONFLICT'&&d.location.row===2))
   await h.api('/api/public/booking-holds/abandon',hold,{as:''})
   await h.api('/api/public/book',publicGuest(s,2),{as:'',status:201})
   await h.api(root+'/apply',{...input,confirm:ready.fingerprint},{status:409})
   const stale=await preview(h,input)
   assert.ok(stale.diagnostics.some(d=>d.code==='ALLOCATION_CONFLICT'&&d.location.row===2))
   const after=await floor(h)
   assert.equal(after.guests.length,1)
   assert.equal(after.state.bookings.length,1)
   assert.equal(stale.days[0].day,date)
  }finally{await h.close()}
 }
 await sevenRoomsJourney()
})

test("MIG-002: preview an untouched venue and report unsupported fields before importing a Guestbook", async () => {
 const h=await installation(),other=await installation({origin:'https://other-venue.example.test'})
 try{
  const files=openTableFiles({startAt:'2099-01-02T08:00:00.000Z',id:'missing'},[{id:'missing-a'},{id:'missing-b'}])
  const before=await database(h),otherBefore=await database(other)
  assert.deepEqual(before.pm_state,[])
  const blocked=await preview(h,files)
  assert.equal(blocked.canApply,false)
  assert.deepEqual(await database(h),before)

  const input={
   guestbook:'Guest ID,Name,Email Opt-In,Last Visit,Guest Tier\ng-1,Ada Reed,Yes,2026-06-25,\ng-2,Morgan Lin,No,,Loyal',
   reservations:'Reservation ID,Guest ID,Date,Time,Service,Table,Covers,Status,Experience,Payment Reference',
  }
  const member=await h.signIn('opentable-member@example.test')
  await h.api(root+'/dry-run',input,{as:member,status:403})
  assert.deepEqual(await database(h),before)
  assert.deepEqual(before.pm_state,[])
  const plan=await preview(h,input)
  assert.equal(plan.canApply,true,JSON.stringify(plan.diagnostics))
  assert.deepEqual(plan.counts.reservations,{exported:0,reconciled:0})
  const warnings=plan.diagnostics.filter(d=>d.code==='UNSUPPORTED_COLUMNS')
  assert.deepEqual(warnings.map(d=>d.location),[{artifact:'Guestbook CSV',row:2},{artifact:'Guestbook CSV',row:3}])
  assert.match(warnings[0].message,/Last Visit/)
  assert.match(warnings[1].message,/Guest Tier/)
  assert.doesNotMatch(JSON.stringify(plan),/2026-06-25|Loyal/)
  const approved={...input,confirm:plan.fingerprint}
  await other.api(root+'/apply',approved,{as:h.cookie,status:401})
  await other.api(root+'/apply',approved,{status:409})
  assert.deepEqual(await database(other),otherBefore)
  assert.deepEqual(await database(h),before)
  const [one,two]=await Promise.all([h.api(root+'/apply',approved),h.api(root+'/apply',approved)])
  assert.deepEqual([one.result.replayed,two.result.replayed].sort(),[false,true])
  const state=await floor(h)
  assert.equal(state.guests.length,2)
  assert.equal(state.state.bookings.length,0)
  assert.equal(state.state.audit.filter(entry=>entry.action==='import.opentable').length,1)
  assert.doesNotMatch(JSON.stringify(await database(h)),/2026-06-25|Loyal/)
 }finally{await h.close();await other.close()}
})
