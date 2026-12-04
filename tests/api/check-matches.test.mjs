import {test} from 'node:test'
import assert from 'node:assert/strict'
import {ArchiveVerifier,ContentVerifier,makePart} from '../../src/modules/portability/format.mjs'
import {installation,publicGuest,service} from './harness.mjs'
import {checkMatchesFixture} from './check-matches-fixture.mjs'
import {guestReviewFixture} from './guest-review-fixture.mjs'

async function matchAndReverseSplits(){
 const {h,alex,sam,checks,afterShift}=await checkMatchesFixture()
 let other
 try{
  const queue=(opts={})=>h.api('/api/check-matches',undefined,opts)
  const manager=await h.signIn('checks-admin@example.test','admin')
  const member=await h.signIn('checks-reader@example.test')
  await queue({as:'',status:401})
  await queue({as:member,status:403})
  await h.command('check.record',{checks},{as:member,status:403})
  await h.command('check.record',{checks},{as:manager,headers:{origin:'https://other.example.test'},status:403})
  await h.command('check.record',{checks:[checks[0],{...checks[1],amountsCents:[1.5]}]},{status:400})
  assert.deepEqual((await queue()).checks,[],'An invalid split rejects the entire group')
  const group=await h.command('check.record',{checks},{as:manager})
  await h.command('check.record',{checks},{status:409})
  const recorded=await queue(),[later,earlier]=recorded.checks
  assert.deepEqual(recorded.spendByGuest,{})
  assert.deepEqual(recorded.checks.map(check=>check.groupId),[group.id,group.id])
  assert.deepEqual(later.suggestions.map(s=>[s.bookingId,s.confidence]),[[sam.id,'Strong'],[alex.id,'Possible']])
  assert.match(later.suggestions[1].reasons[0],/earlier in the visit/)
  assert.deepEqual(earlier.suggestions.map(s=>[s.bookingId,s.confidence]),[[alex.id,'Strong']])
  const [moved,stays]=later.splits
  const match=(split,guest,revision=0,opts={})=>h.command('check.match',{splitId:split.id,guestId:guest.guestId,bookingId:guest.id,revision},opts)
  await match(moved,{guestId:alex.guestId,id:sam.id},0,{status:409})
  await match(moved,sam,0,{as:member,status:403})
  await match(moved,sam,0,{as:manager})
  await match(moved,alex,0,{status:409})
  await match(stays,sam)
  await match(earlier.splits[0],alex)
  assert.deepEqual((await queue()).spendByGuest,{[sam.guestId]:10000,[alex.guestId]:2000})

  const reverse={splitId:moved.id,revision:1,reason:'The first split belongs to the party that moved'}
  await h.command('check.reverse',{...reverse,reason:' '},{status:400})
  await h.command('check.reverse',reverse)
  await h.command('check.reverse',reverse,{status:409})
  assert.deepEqual((await queue()).spendByGuest,{[sam.guestId]:3750,[alex.guestId]:2000})
  await match(moved,alex,2)
  const corrected=await queue()
  assert.deepEqual(corrected.spendByGuest,{[sam.guestId]:3750,[alex.guestId]:8250})
  assert.deepEqual(corrected.checks[0].splits[0].history.map(e=>[e.action,e.guestId,e.reason]),[
   ['matched',sam.guestId,''],['reversed',sam.guestId,reverse.reason],['matched',alex.guestId,''],
  ])
  assert.equal(corrected.checks[0].splits[1].amountCents,3750)
  assert.equal(corrected.checks[0].splits[1].match.bookingId,sam.id)
  assert.equal(corrected.checks[1].reference,earlier.reference)
  const csv=await(await h.request('/api/business-export/pos-check-splits.csv')).text()
  assert.match(csv,/T1-104/)
  assert.ok(csv.includes(reverse.reason))
  assert.match(csv,/3750/)

  other=await installation()
  assert.deepEqual((await other.api('/api/check-matches')).checks,[])
  await other.command('check.reverse',reverse,{status:404})
  const archive=await h.api('/api/backup')
  const invalid=structuredClone(archive)
  const corrupted=invalid.flatMap(part=>part.items??[]).find(item=>item.table==='pm_pos_match_events'&&item.row.split_id===stays.id)
  corrupted.row.booking_id=alex.id
  const content=new ContentVerifier(invalid[0]),integrity=new ArchiveVerifier(invalid[0])
  for(let i=1;i<invalid.length-1;i++){
   invalid[i]=await makePart(invalid[i].index,invalid[i].items)
   integrity.add(invalid[i]);for(const item of invalid[i].items)content.add(item)
  }
  invalid.at(-1).contentHash=content.digest();invalid.at(-1).archiveHash=integrity.digest()
  const refusal=await other.api('/api/restore',{archive:invalid,confirm:'RESTORE'},{status:400})
  assert.match(refusal.error,/Invalid POS split guest or visit/)
  assert.deepEqual((await other.api('/api/check-matches')).checks,[])
  await other.api('/api/restore',{archive,confirm:'RESTORE'})
  assert.deepEqual(await other.api('/api/check-matches'),corrected)
  assert.equal(await(await other.request('/api/business-export/pos-check-splits.csv')).text(),csv)
  await h.command('guest.erase',{guestId:sam.guestId,confirm:'ERASE'})
  const erased=await queue()
  assert.deepEqual(erased.spendByGuest,{[alex.guestId]:8250})
  assert.equal(erased.checks[0].splits[1].match,null)
  assert.equal(erased.checks[0].splits[1].amountCents,3750)
  assert.ok(!JSON.stringify(erased).includes(reverse.reason))
  await h.command('check.record',{checks:[{...checks[0],reference:'After this shift',checkedAt:afterShift}]})
  assert.deepEqual((await queue()).checks.find(check=>check.reference==='After this shift').suggestions,[])
 }finally{if(other)await other.close();await h.close()}
}

async function supersedeTableMove(){
 let now=Date.now()
 const h=await installation({entry:'tests/api/clock-worker.mjs',clock:()=>now})
 try{
  const day=new Date(now+86400000).toISOString().slice(0,10)
  const {service:shift,floor,startAt}=await service(h,{day})
  const booking=await h.command('booking.phone',publicGuest(shift,0,{tableIds:[floor[0].id]}))
  now+=60_000
  const floorVersion=async()=>(await h.api('/api/state')).version
  await h.command('booking.move',{bookingId:booking.id,tableIds:[floor[1].id],version:await floorVersion()})
  now+=60_000
  await h.command('booking.phone.change',{bookingId:booking.id,tableIds:[floor[2].id],partySize:booking.partySize,startAt,version:await floorVersion()})
  now=Date.parse(startAt)+10*60_000
  const checkedAt=new Date(now).toISOString()
  const checks=floor.slice(0,3).map((table,i)=>({reference:`T${i+1}-50`,tableId:table.id,checkedAt,amountsCents:[1000]}))
  await h.command('check.record',{checks})
  const result=await h.api('/api/check-matches')
  assert.deepEqual(result.checks.map(check=>check.suggestions.map(visit=>visit.bookingId)),[[],[],[booking.id]])
 }finally{await h.close()}
}

async function reverseGuestMergeAndEraseAttribution(){
 const h=await installation()
 let other
 try{
  const {a,b,booking}=await guestReviewFixture(h)
  const state=async()=>(await h.api('/api/state')).state
  const queue=()=>h.api('/api/check-matches')
  const visit=(await state()).bookings.find(row=>row.id===booking.id)
  await h.command('check.record',{checks:[{reference:'MERGE-1',tableId:visit.tableIds[0],checkedAt:visit.startAt,amountsCents:[1000,2000]}]})
  const [original,later]=(await queue()).checks[0].splits
  const match=(split,guestId)=>h.command('check.match',{splitId:split.id,revision:0,guestId,bookingId:visit.id})
  await match(original,a.id)
  const {review}=await h.api(`/api/guests/merge-preview?guestId=${b.id}&duplicateId=${a.id}`)
  const merge=await h.command('guest.merge',{guestId:b.id,duplicateId:a.id,review,confirm:'MERGE'})
  await match(later,b.id)
  assert.deepEqual((await queue()).spendByGuest,{[b.id]:3000})
  const unmerge=await h.api(`/api/guests/unmerge-preview?mergeId=${merge.id}`)
  await h.command('guest.unmerge',{mergeId:merge.id,review:unmerge.review,confirm:'UNMERGE'})
  const unmerged=await queue()
  assert.equal((await state()).bookings.find(row=>row.id===visit.id).guestId,a.id)
  assert.deepEqual(unmerged.spendByGuest,{[a.id]:1000,[b.id]:2000})
  assert.equal(unmerged.checks[0].splits[1].match.bookingId,visit.id)
  other=await installation()
  await other.api('/api/restore',{archive:await h.api('/api/backup'),confirm:'RESTORE'})
  assert.deepEqual(await other.api('/api/check-matches'),unmerged)
  await h.command('guest.erase',{guestId:a.id,confirm:'ERASE'})
  const erased=await queue()
  assert.deepEqual(erased.spendByGuest,{[b.id]:2000})
  assert.equal(erased.checks[0].splits[0].match,null)
  assert.equal(erased.checks[0].splits[1].match.bookingId,null)
 }finally{if(other)await other.close();await h.close()}
}

test('POS-006: check splits follow table history, support reviewed reassignment and preserve guest privacy',async()=>{
 await matchAndReverseSplits()
 await supersedeTableMove()
 await reverseGuestMergeAndEraseAttribution()
})
