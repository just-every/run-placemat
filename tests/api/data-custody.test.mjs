import { checkDenialRecovery } from './agent-access.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {installation,service,publicGuest} from './harness.mjs'

test('GUEST-001: authorized guest/state reads retain contact, edited notes, imported dated visits and current completed, cancelled and no-show reservations on one guest',async()=>{
 const h=await installation();try{
  const {service:s}=await service(h,{covers:12}),manager=await h.signIn('history-manager@example.test','admin'),reader=await h.signIn('history-reader@example.test')
  const csv='guest_id,name,email,phone,notes,visit_date,party_size,visit_status\nsynthetic-history-1,Alex History,alex.history@example.test,+1 415 555 0101,Imported window preference,2026-08-10,2,completed\nsynthetic-history-1,Alex History,alex.history@example.test,+1 415 555 0101,Imported window preference,2026-09-05,4,cancelled\nsynthetic-history-1,Alex History,alex.history@example.test,+1 415 555 0101,Imported window preference,2026-09-12,3,no-show\n'
  const expectedHistory=[{date:'2026-08-10',partySize:2,status:'completed'},{date:'2026-09-05',partySize:4,status:'cancelled'},{date:'2026-09-12',partySize:3,status:'no-show'}]
  const dry=(await h.api('/api/import/dry-run',{csv})).result
  assert.equal(dry.canApply,true);await h.api('/api/import/apply',{csv,confirm:dry.fingerprint})
  const guest=(await h.api('/api/guests?search=alex.history',undefined,{as:reader})).guests[0]
  assert.equal(guest.name,'Alex History');assert.equal(guest.email,'alex.history@example.test');assert.equal(guest.phone,'+1 415 555 0101')
  assert.equal(guest.notes,'Imported window preference');assert.deepEqual(guest.history,expectedHistory)
  const bookings=[]
  for(let i=0;i<3;i++)bookings.push((await h.api('/api/public/book',publicGuest(s,i,{name:guest.name,email:i===1?'ALEX.HISTORY@example.test':guest.email,phone:guest.phone,startAt:new Date(Date.parse(s.startAt)+i*15*60000).toISOString()}),{as:'',status:201})).result)
  await h.command('booking.status',{bookingId:bookings[0].id,status:'seated'},{as:manager})
  await h.command('booking.status',{bookingId:bookings[0].id,status:'completed'},{as:manager})
  await h.command('booking.status',{bookingId:bookings[1].id,status:'cancelled'},{as:manager})
  await h.command('booking.status',{bookingId:bookings[2].id,status:'no-show'},{as:manager})
  const statuses=['completed','cancelled','no-show']
  const assertHistory=async notes=>{
   for(const as of [h.cookie,manager,reader]){
    const fromDoor=(await h.api('/api/guests?search='+encodeURIComponent(guest.email),undefined,{as})).guests
    const {state,guests}=await h.api('/api/state',undefined,{as}),stored=guests.find(g=>g.id===guest.id)
    assert.equal(fromDoor.length,1);assert.equal(guests.length,1,'GUEST-001: repeat reservations reuse the imported guest identity')
    for(const g of [fromDoor[0],stored]){
     assert.equal(g.id,guest.id);assert.equal(g.name,guest.name);assert.equal(g.email,guest.email);assert.equal(g.phone,guest.phone)
     assert.equal(g.notes,notes);assert.deepEqual(g.history,expectedHistory,'GUEST-001: editing current notes and statuses preserves every imported visit')
    }
    const linked=state.bookings.filter(b=>b.guestId===guest.id)
    assert.equal(linked.length,3);assert.deepEqual(linked.map(b=>b.id).sort(),bookings.map(b=>b.id).sort())
    for(const [i,b] of bookings.entries()){
     const current=linked.find(v=>v.id===b.id)
     assert.equal(current.status,statuses[i]);assert.equal(current.serviceId,s.id);assert.equal(current.startAt,b.startAt);assert.equal(current.partySize,2)
    }
   }
  }
  await assertHistory('Imported window preference')
  for(const notes of ['Staff recorded a quiet-window request','Manager corrected the service note']){
   await h.command('guest.update',{guestId:guest.id,notes},{as:manager})
   await assertHistory(notes)
  }
  const final=await h.api('/api/state',undefined,{as:manager}),current=final.guests[0]
  assert.deepEqual(current.notesHistory.map(n=>n.notes),['Staff recorded a quiet-window request','Manager corrected the service note'])
  for(const revision of current.notesHistory){assert.equal(final.names[revision.provenance.actor],'Floor manager');assert.ok(Number.isFinite(Date.parse(revision.provenance.at)))}
  await h.api('/api/guests',undefined,{as:'',status:401});await h.api('/api/state',undefined,{as:'',status:401})
 }finally{await h.close()}
})

test('Owner backup restores real product data into an empty installation and refuses corruption or overwrite',async t=>{
 const h=await installation(),other=await installation(),broken=await installation();try{
  const {service:s}=await service(h);await h.api('/api/public/book',publicGuest(s,0),{as:'',status:201})
  const archive=await h.api('/api/backup');assert.equal(archive[0].format,'runeditrun-portability')
  await other.api('/api/restore',{archive,confirm:'RESTORE'})
  const restored=await other.api('/api/state');assert.equal(restored.state.bookings.length,1);assert.equal(restored.guests[0].email,'guest0@example.test')
  await other.api('/api/restore',{archive,confirm:'RESTORE'},{status:409})
  const bad=structuredClone(archive),part=bad.find(x=>x.kind==='part');part.items.find(x=>x.table==='pm_guests').row.data='{}'
  await broken.api('/api/restore',{archive:bad,confirm:'RESTORE'},{status:400})
  assert.equal((await broken.api('/api/state')).state.bookings.length,0)
 }finally{await h.close();await other.close();await broken.close()}
 await checkDenialRecovery(t)
})

test('Tablein dry-run, exact apply, durable journal, undo and edited-row conflict use Base import-kit',async()=>{
 const h=await installation();try{
  const csv=await readFile('fixtures/tablein-guests.csv','utf8'),dry=(await h.api('/api/import/dry-run',{csv})).result
  assert.equal(dry.canApply,true);assert.equal((await h.api('/api/state')).guests.length,0)
  const emptyJournal=(await h.api('/api/import/journal')).result.jobs
  assert.deepEqual(emptyJournal,[],'Dry-run creates no import job')
  await h.api('/api/import/apply',{csv,confirm:'wrong'},{status:409})
  assert.equal((await h.api('/api/state')).guests.length,0,'Refused confirmation imports no guest')
  assert.deepEqual((await h.api('/api/import/journal')).result.jobs,emptyJournal,'Refused confirmation creates no journal entry')
  const invalid=csv+'shape-invalid,Invalid Visit,invalid@example.test,+12025550199,,2026-02-30,2,completed\n'
  const rejected=(await h.api('/api/import/dry-run',{csv:invalid})).result
  assert.equal(rejected.canApply,false)
  await h.api('/api/import/apply',{csv:invalid,confirm:rejected.fingerprint},{status:422})
  assert.equal((await h.api('/api/state')).guests.length,0,'A bad history row prevents the valid rows from being imported too')
  assert.deepEqual((await h.api('/api/import/journal')).result.jobs,emptyJournal)
  const applied=(await h.api('/api/import/apply',{csv,confirm:dry.fingerprint})).result.job
  assert.equal(applied.state,'completed')
  const imported=(await h.api('/api/guests')).guests
  assert.equal(imported.length,2)
  const alex=imported.find(g=>g.email==='alex.sample@example.test'),sam=imported.find(g=>g.email==='sam.example@example.test')
  assert.equal(alex.name,'Alex Sample');assert.equal(alex.phone,'+61 400 000 001');assert.equal(alex.notes,'Window seat preferred, historical note')
  assert.deepEqual(alex.history,[{date:'2026-08-10',partySize:2,status:'completed'},{date:'2026-09-05',partySize:4,status:'cancelled'}])
  assert.deepEqual(sam.history,[{date:'2026-09-12',partySize:3,status:'no-show'}])
  for(const guest of imported)for(const field of ['name','email','phone','notes'])assert.equal(guest.provenance[field].source,'imported')
  assert.equal((await h.api('/api/state')).state.bookings.length,0,'Historical visits never become live reservations')
  const jobs=(await h.api('/api/import/journal')).result.jobs;assert.ok(jobs.some(j=>j.id===applied.id))
  assert.equal(jobs.length,1);assert.equal(jobs[0].state,'completed');assert.equal(jobs[0].checkpoint,jobs[0].total)
  assert.deepEqual((await h.api('/api/import/journal/'+applied.id)).result.job,jobs[0],'The retained job is readable through its documented journal door')
  const undone=(await h.api('/api/import/undo',{jobId:applied.id,confirm:'UNDO',fingerprint:dry.fingerprint})).result.job
  assert.equal(undone.state,'undone');assert.equal((await h.api('/api/state')).guests.length,0)
  assert.equal((await h.api('/api/import/journal/'+applied.id)).result.job.state,'undone')
  const csv2=csv.replaceAll('example.test','example.org'),dry2=(await h.api('/api/import/dry-run',{csv:csv2})).result
  const job=(await h.api('/api/import/apply',{csv:csv2,confirm:dry2.fingerprint})).result.job
  const guest=(await h.api('/api/state')).guests[0];await h.command('guest.update',{guestId:guest.id,notes:'Staff edited this record after move-in'})
  const edited=(await h.api('/api/state')).guests
  await h.api('/api/import/undo',{jobId:job.id,confirm:'UNDO',fingerprint:dry2.fingerprint},{status:409})
  assert.ok((await h.api('/api/state')).guests.some(g=>g.notes.includes('Staff edited')))
  assert.deepEqual((await h.api('/api/state')).guests,edited,'A conflict preserves both the staff edit and every other imported guest')
 }finally{await h.close()}
})

test('Erasure removes guest and imported custody, blocks reimport and fences old backup restore',async()=>{
 const h=await installation(),empty=await installation();try{
  const csv=await readFile('fixtures/tablein-guests.csv','utf8'),dry=(await h.api('/api/import/dry-run',{csv})).result
  await h.api('/api/import/apply',{csv,confirm:dry.fingerprint})
  const archive=await h.api('/api/backup'),guest=(await h.api('/api/state')).guests[0],member=await h.signIn('staff@example.test')
  await h.command('guest.erase',{guestId:guest.id,confirm:'ERASE'},{as:member,status:403})
  await h.command('guest.erase',{guestId:guest.id,confirm:'ERASE'})
  const after=await h.api('/api/state'),erased=after.guests.find(g=>g.id===guest.id);assert.equal(erased.erased,true);assert.equal(erased.email,'');assert.equal(erased.notes,'')
  const nextDry=(await h.api('/api/import/dry-run',{csv})).result;assert.equal(nextDry.canApply,false)
  const later=await h.api('/api/backup'),afterArchive=JSON.stringify(later);assert.ok(!afterArchive.includes(guest.email));assert.ok(!afterArchive.includes(guest.name))
  await empty.api('/api/restore',{archive,journal:later,confirm:'RESTORE'},{status:400})
 }finally{await h.close();await empty.close()}
})

test('A guest re-imported under a new id can be erased, then a booked guest too; refusals and approvals read in plain language',async()=>{
 const h=await installation(),empty=await installation();try{
  const {service:s}=await service(h),amelia=(await h.api('/api/public/book',publicGuest(s,0,{name:'Amelia Patel',phone:'0412 345 603'}),{as:'',status:201})).result
  const csv=id=>`guest_id,name,email,phone,notes,visit_date,party_size,visit_status\n${id},Grace Wilson,grace@example.test,+61 400 111 301,,2026-08-10,2,completed\n`
  for(const id of ['g-1','g-2']){
   const dry=(await h.api('/api/import/dry-run',{csv:csv(id)})).result,job=(await h.api('/api/import/apply',{csv:csv(id),confirm:dry.fingerprint})).result.job
   if(id==='g-1'){await h.api('/api/import/undo',{jobId:job.id,confirm:'UNDO',fingerprint:dry.fingerprint});continue}
   const grace=(await h.api('/api/state')).guests.find(g=>g.name==='Grace Wilson');await h.command('guest.update',{guestId:grace.id,notes:'Edited by staff'})
   const refused=await h.api('/api/import/undo',{jobId:job.id,confirm:'UNDO',fingerprint:dry.fingerprint},{status:409});assert.match(refused.error,/Grace Wilson/);assert.ok(!/NATIVE_EDIT_CONFLICT/.test(refused.error))
   const archive=await h.api('/api/backup');await h.api('/api/restore',{archive,confirm:'RESTORE'},{status:409}).then(r=>assert.ok(!/ik_batches|target_not_empty/.test(r.error)))
   await h.command('guest.erase',{guestId:grace.id,confirm:'ERASE'})
   const later=await h.api('/api/backup');assert.ok(!/erasure_epoch/.test((await empty.api('/api/restore',{archive,journal:later,confirm:'RESTORE'},{status:400})).error))
  }
  const key=(await h.api('/api/agent-keys',{name:'Dinner planning assistant'})).result,agent={as:'',headers:{authorization:'Bearer '+key.key}}
  const p=await h.command('proposal.prepare',{kind:'table.assign',plan:{bookingId:amelia.id,tableIds:[(await h.api('/api/state')).state.tables.at(-1).id]},reason:'Move the booking'},agent);await h.command('proposal.approve',{proposalId:p.id})
  const state=await h.api('/api/state');assert.equal(state.names[p.preparedBy],'Dinner planning assistant (preparation key)');assert.equal(state.names[state.state.proposals.at(-1).approvedBy],'Venue owner')
  await h.command('guest.erase',{guestId:state.guests.find(g=>g.name==='Amelia Patel').id,confirm:'ERASE'})
  const csvNow=await (await h.request('/api/reminders.csv')).text();assert.ok(!csvNow.includes('Amelia'))
 }finally{await h.close();await empty.close()}
})
