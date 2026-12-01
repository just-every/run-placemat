import {test} from 'node:test'
import assert from 'node:assert/strict'
import {installation} from './harness.mjs'
import {checkMatchesFixture} from './check-matches-fixture.mjs'

test('POS-006: moved parties suggest both visits, and reversing a split moves only its attributed spend',async()=>{
 const {h,alex,sam,checks,afterShift}=await checkMatchesFixture()
 let other
 try{
  const queue=(opts={})=>h.api('/api/check-matches',undefined,opts)
  const manager=await h.signIn('checks-admin@example.test','admin')
  const member=await h.signIn('checks-reader@example.test')
  await queue({as:'',status:401})
  await queue({as:member,status:403})
  await h.command('check.record',{checks},{as:member,status:403})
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
  await other.api('/api/restore',{archive,confirm:'RESTORE'})
  assert.deepEqual(await other.api('/api/check-matches'),corrected)
  await h.command('guest.erase',{guestId:sam.guestId,confirm:'ERASE'})
  const erased=await queue()
  assert.deepEqual(erased.spendByGuest,{[alex.guestId]:8250})
  assert.equal(erased.checks[0].splits[1].match,null)
  assert.equal(erased.checks[0].splits[1].amountCents,3750)
  assert.ok(!JSON.stringify(erased).includes(reverse.reason))
  await h.command('check.record',{checks:[{...checks[0],reference:'After this shift',checkedAt:afterShift}]})
  assert.deepEqual((await queue()).checks.find(check=>check.reference==='After this shift').suggestions,[])
 }finally{if(other)await other.close();await h.close()}
})
