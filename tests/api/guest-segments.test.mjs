import {test} from 'node:test'
import assert from 'node:assert/strict'
import {installation} from './harness.mjs'
import {guestSegmentsFixture,lapsedRegulars} from './guest-segments-fixture.mjs'
import {csvRecords} from './business-fixture.mjs'

const segments='/api/guests/segments',preview=segments+'/preview'

test('CRM-001: managers save visit segments whose live previews track a returning diner and omit erasures',async()=>{
 const h=await installation(),other=await installation({origin:'https://other-venue.example.test'})
 try{
  const {returning,toErase,occasional,booking}=await guestSegmentsFixture(h)
  const manager=await h.signIn('segment-manager@example.test','admin'),member=await h.signIn('segment-member@example.test')
  const key=(await h.api('/api/agent-keys',{name:'Preparation assistant'})).result
  const refused=[{as:'',status:401},{as:member,status:403},{as:'',headers:{authorization:'Bearer '+key.key},status:403}]
  for(const opts of refused){
   await h.api(segments,undefined,opts)
   await h.api(segments,lapsedRegulars,opts)
   await h.api(preview+'?id=absent',undefined,opts)
   await h.api(preview,lapsedRegulars,opts)
  }
  await h.api(segments,lapsedRegulars,{as:manager,headers:{origin:other.origin},status:403})
  await h.api(preview,lapsedRegulars,{as:manager,headers:{origin:other.origin},status:403})
  await h.api('/api/commands',{command:'guest.segment.save',payload:lapsedRegulars},{as:member,status:403})
  for(const criteria of [{},{minVisits:0},{minVisits:'2'},{minVisits:1.5},{minDaysSinceVisit:70,maxDaysSinceVisit:45},{source:'imported'},{source:['online']},{vipLevel:'inferred'},{tag:' '},{minVisits:2,guestIds:[returning.id]}]){
   await h.api(preview,{criteria},{as:manager,status:400})
  }
  assert.deepEqual((await h.api(segments)).segments,[])
  const draft=await h.api(preview,{criteria:lapsedRegulars.criteria},{as:manager})
  assert.equal(draft.segment,null)
  assert.deepEqual(draft.counts,{matched:2,excluded:1,unknownConsent:2,unknownSpend:2})
  assert.deepEqual(draft.matches.map(g=>g.guestId).sort(),[returning.id,toErase.id].sort())
  const match=draft.matches.find(g=>g.guestId===returning.id)
  assert.equal(match.reasons.length,4)
  assert.match(match.reasons.join(' '),/completed visits.*VIP level.*“Patio”/)
  assert.equal(match.marketingConsent,null)
  assert.equal(match.spend,null)
  assert.equal(draft.excluded[0].guestId,occasional.id)
  assert.match(draft.excluded[0].reasons.join(' '),/requires at least 2/)
  assert.doesNotMatch(JSON.stringify(draft),/example\.test|Private fixture note/)
  const {segment}=await h.api(segments,lapsedRegulars,{as:manager,status:201})
  const saved=preview+'?id='+segment.id
  assert.deepEqual((await h.api(segments)).segments,[segment])
  assert.ok(!JSON.stringify(await h.api('/api/state',undefined,{as:member})).includes(segment.name))
  assert.deepEqual((await h.api('/api/audit?action=guest.segment.save',undefined,{as:member})).rows,[])
  const {rows:[savedEvent]}=await h.api('/api/audit?action=guest.segment.save',undefined,{as:manager})
  assert.equal(savedEvent.subject,segment.id)
  assert.deepEqual(savedEvent.changes.find(change=>change.id===segment.id).after,segment)
  assert.equal((await h.request('/api/business-export/guest-segments.csv',{as:manager})).status,403)
  assert.deepEqual((await h.api(saved)).matches,draft.matches)
  assert.deepEqual((await other.api(segments)).segments,[])
  await other.api(segments,undefined,{as:manager,status:401})
  await other.api(saved,undefined,{status:404})

  await h.command('booking.status',{bookingId:booking.id,status:'seated'})
  assert.deepEqual((await h.api(saved)).matches,draft.matches,'A seated reservation has yet to become a completed visit')
  await h.command('booking.status',{bookingId:booking.id,status:'completed'})
  const live=await h.api(saved)
  assert.ok(live.version>draft.version)
  assert.deepEqual(live.matches.map(g=>g.guestId),[toErase.id])
  const lapsed=live.excluded.find(g=>g.guestId===returning.id)
  assert.equal(lapsed.completedVisits,3)
  assert.match(lapsed.reasons.join(' '),/0 days ago/)
  const recent=await h.api(preview,{criteria:{source:'online',maxDaysSinceVisit:0,minVisits:3}})
  assert.deepEqual(recent.matches.map(g=>g.guestId),[returning.id])
  assert.match(recent.matches[0].reasons.join(' '),/booked through Online/)
  assert.match(recent.excluded.find(g=>g.guestId===toErase.id).reasons.join(' '),/No booking source is recorded/)
  for(const criteria of [{source:'phone'},{tag:'Window'},{vipLevel:'vip'}]){
   assert.deepEqual((await h.api(preview,{criteria})).matches,[],JSON.stringify(criteria))
  }
  await h.command('guest.erase',{guestId:toErase.id,confirm:'ERASE'})
  const erased=await h.api(saved)
  assert.deepEqual(erased.counts,{matched:0,excluded:2,unknownConsent:0,unknownSpend:0})
  assert.ok(!JSON.stringify(erased).includes(toErase.id))
  assert.ok(!JSON.stringify(erased).includes(toErase.name))
  assert.ok(!JSON.stringify(await h.api(preview,{criteria:{tag:'patio'}})).includes(toErase.id))
  const exported=csvRecords(await (await h.request('/api/business-export/guest-segments.csv')).text())
  assert.equal(exported.length,1)
  assert.equal(exported[0].id,segment.id)
  assert.equal(exported[0].name,segment.name)
  assert.equal(exported[0].createdAt,segment.createdAt)
  assert.deepEqual(JSON.parse(exported[0].criteria_json),segment.criteria)
  assert.deepEqual(JSON.parse(exported[0].data_json),segment)
  const archive=await h.api('/api/backup')
  await other.api('/api/restore',{archive,confirm:'RESTORE'})
  assert.deepEqual((await other.api(segments)).segments,[segment])
  assert.deepEqual(await other.api(saved),erased)
 }finally{await h.close();await other.close()}
})

test("CRM-001: older archives and corrected visits preserve the guest history used by segments", async () => {
 // CRM-001: a backup without segment definitions restores existing guest history
 {
  const h=await installation(),restored=await installation({origin:'https://restored-venue.example.test'})
  try{
   const {returning}=await guestSegmentsFixture(h)
   const archive=await h.api('/api/backup')
   const rows=archive.filter(line=>line.kind==='part').flatMap(part=>part.items)
   const floor=rows.find(item=>item.kind==='row'&&item.table==='pm_state')
   assert.ok(floor,'The backup includes the venue state')
   assert.doesNotMatch(JSON.stringify(floor),/guestSegments/)
   await restored.api('/api/restore',{archive,confirm:'RESTORE'})
   assert.deepEqual((await restored.api(segments)).segments,[])
   const draft=await restored.api(preview,{criteria:lapsedRegulars.criteria})
   assert.ok(draft.matches.some(guest=>guest.guestId===returning.id))
  }finally{await h.close();await restored.close()}
 }

 // CRM-001: correcting a correction restores the original visit date
 {
  const h=await installation()
  try{
   const {returning,booking}=await guestSegmentsFixture(h)
   await h.command('booking.stage',{bookingId:booking.id,stage:'seated'})
   const {event:completed}=await h.command('booking.stage',{bookingId:booking.id,stage:'completed'})
   // Age the recorded service observations before exercising the real correction door.
   const {data}=await h.db.prepare('SELECT data FROM pm_state WHERE id=1').first()
   const state=JSON.parse(data)
   for(const event of state.serviceEvents.filter(event=>event.bookingId===booking.id)){
    event.at=new Date(Date.parse(event.at)-2*86_400_000).toISOString()
   }
   await h.db.prepare('UPDATE pm_state SET data=? WHERE id=1').bind(JSON.stringify(state)).run()
   const run=()=>h.api(preview,{criteria:{source:'online',minDaysSinceVisit:1,maxDaysSinceVisit:3}})
   const original=(await run()).matches
   assert.deepEqual(original.map(guest=>guest.guestId),[returning.id])
   const {event:correction}=await h.command('booking.stage',{bookingId:booking.id,correctsEventId:completed.id,reason:'Undo departure observation'})
   assert.deepEqual((await run()).matches,[])
   await h.command('booking.stage',{bookingId:booking.id,correctsEventId:correction.id,reason:'Restore the verified departure'})
   assert.deepEqual((await run()).matches,original)
  }finally{await h.close()}
 }
})
