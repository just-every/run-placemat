import assert from 'node:assert/strict'
import test from 'node:test'
import {installation,publicGuest,service} from './harness.mjs'
import {guestReviewFixture} from './guest-review-fixture.mjs'
import {csvRecords} from './business-fixture.mjs'
import {ArchiveVerifier,ContentVerifier,makePart} from '../../src/modules/portability/format.mjs'

const historyPath = guestId => '/api/guests/checks?guestId='+encodeURIComponent(guestId)
const line = (h,splitId,entryId,kind,amountCents,details,options) =>
 h.command('check.entry',{splitId,entryId,kind,amountCents,...details},options)
const addSplit = (h,bookingId,checkReference,splitReference,guestId,options) =>
 h.command('check.split',{bookingId,checkReference,splitReference,guestId},options)

async function changeArchiveState(archive,change){
 const modified=structuredClone(archive)
 const stateRow=modified.filter(part=>part.kind==='part').flatMap(part=>part.items).find(item=>item.table==='pm_state').row
 const state=JSON.parse(stateRow.data)
 change(state)
 stateRow.data=JSON.stringify(state)
 const content=new ContentVerifier(modified[0]),integrity=new ArchiveVerifier(modified[0])
 for(let i=1;i<modified.length-1;i++){
  modified[i]=await makePart(modified[i].index,modified[i].items)
  integrity.add(modified[i])
  for(const item of modified[i].items)content.add(item)
 }
 modified.at(-1).contentHash=content.digest()
 modified.at(-1).archiveHash=integrity.digest()
 return modified
}

test('GUEST-005: an item refund reduces the payer’s visit spend once and an unmatched split stays out',async()=>{
 const h=await installation()
 try{
  const {service:s}=await service(h)
  const csv='guest_id,name,email,phone,notes,visit_date,party_size,visit_status\nreturning,Alex Rowan,guest0@example.test,,,2026-10-24,2,completed\n'
  const {fingerprint}=(await h.api('/api/import/dry-run',{csv})).result
  const {job}=(await h.api('/api/import/apply',{csv,confirm:fingerprint})).result
  await h.api('/api/public/book',publicGuest(s,0),{as:'',status:201})
  await h.api('/api/public/book',publicGuest(s,1),{as:'',status:201})
  const [booking,companion]=(await h.api('/api/state')).state.bookings
  const path=historyPath(booking.guestId)
  assert.deepEqual((await h.api(path)).visits,[])
  await addSplit(h,booking.id,'2026-76','A',booking.guestId,{status:409})
  await h.command('booking.status',{bookingId:booking.id,status:'seated'})
  await addSplit(h,booking.id,'2026-76','A',companion.guestId,{status:409})
  const admin=await h.signIn('check-manager@example.test','admin')
  const payer=await addSplit(h,booking.id,'2026-76','A',booking.guestId,{as:admin})
  assert.equal((await addSplit(h,booking.id,'2026-76','A',booking.guestId)).id,payer.id)
  const unmatched=await addSplit(h,booking.id,'2026-76','B',null)
  await line(h,payer.id,'halibut','item',4000,{name:'Halibut',category:'Main'})
  await line(h,payer.id,'sancerre','item',1500,{name:'Sancerre',category:'Beverage'})
  await line(h,payer.id,'discount','discount',500,{name:'Regular guest discount'})
  await line(h,payer.id,'gratuity','tip',1000,{name:'Gratuity'})
  await line(h,unmatched.id,'steak','item',4500,{name:'Steak'})
  assert.equal((await h.api(path)).lifetimeNetCents,6000)
  const blockedUndo=await h.api('/api/import/undo',{jobId:job.id,fingerprint,confirm:'UNDO'},{status:409})
  assert.match(blockedUndo.error,/recorded check requires an imported guest/)
  assert.equal((await h.api(path)).lifetimeNetCents,6000)

  const refund={splitId:payer.id,entryId:'REF-911',kind:'refund',itemId:'halibut',amountCents:1200}
  const submit=()=>h.request('/api/commands',{method:'POST',body:{command:'check.entry',payload:refund}})
  const statuses=(await Promise.all([submit(),submit()])).map(response=>response.status)
  assert.ok(statuses.includes(200)&&statuses.every(status=>[200,409].includes(status)),statuses.join(', '))
  const {version}=await h.api('/api/state')
  await h.command('check.entry',refund)
  assert.equal((await h.api('/api/state')).version,version)
  await h.command('check.entry',{...refund,amountCents:1201},{status:409})
  await line(h,payer.id,'REF-912','refund',2801,{itemId:'halibut'},{status:409})
  await line(h,payer.id,'too-much','discount',3801,{name:'Exceeds the remaining receipt balance'},{status:409})
  await line(h,unmatched.id,'REF-911','refund',1200,{itemId:'steak'},{status:409})
  await line(h,unmatched.id,'REF-913','refund',1200,{itemId:'halibut'},{status:409})
  await h.command('booking.status',{bookingId:booking.id,status:'completed'})
  const history=await h.api(path,undefined,{as:admin}),[visit]=history.visits
  assert.equal(history.currency,'USD')
  assert.equal(history.visits.length,1)
  assert.equal(visit.netCents,4800)
  assert.equal(history.lifetimeNetCents,4800)
  assert.equal(history.averageVisitNetCents,4800)
  const paid=visit.splits.find(split=>split.id===payer.id)
  assert.deepEqual([paid.subtotalCents,paid.discountCents,paid.tipCents,paid.refundCents],[5500,500,1000,1200])
  assert.equal(paid.entries.filter(entry=>entry.kind==='refund').length,1)
  assert.equal(visit.splits.find(split=>split.id===unmatched.id).netCents,4500)
  assert.equal((await h.api(historyPath(companion.guestId))).lifetimeNetCents,null)
  const audit=await h.api('/api/audit?action=check.entry')
  assert.equal(audit.rows.filter(event=>event.changes[0].after.lastEntry.id==='REF-911').length,1)

  const member=await h.signIn('check-member@example.test')
  await h.api(path,undefined,{as:member,status:403})
  await h.api(path,undefined,{as:'',status:401})
  await h.command('check.entry',refund,{as:member,status:403})
  await h.command('check.entry',refund,{headers:{origin:'https://other-venue.example.test'},status:403})
  const key=(await h.api('/api/agent-keys',{name:'Receipt isolation test'})).result
  const agent={as:'',headers:{authorization:'Bearer '+key.key}}
  await h.api(path,undefined,{...agent,status:403})
  await h.command('check.entry',refund,{...agent,status:403})
  assert.ok(!JSON.stringify(await h.api('/api/audit',undefined,agent)).includes('REF-911'))
  const shared=await h.api('/api/state',undefined,{as:member})
  assert.equal(shared.state.checkSplits,undefined)
  assert.ok(!JSON.stringify(shared).includes('REF-911'))
  assert.ok(!JSON.stringify(await h.api('/api/audit',undefined,{as:member})).includes('REF-911'))
  const access=await h.api('/api/privacy/access',{guestId:booking.guestId})
  assert.deepEqual(access.checkVisits[0].splits.map(split=>split.id),[payer.id])
  assert.ok(!JSON.stringify(access).includes('Steak'))
  await h.command('check.match',{splitId:payer.id,expectedGuestId:booking.guestId,guestId:null})
  assert.equal((await h.api(path)).lifetimeNetCents,null)
  await h.command('check.match',{splitId:payer.id,expectedGuestId:booking.guestId,guestId:booking.guestId},{status:409})
  await h.command('check.match',{splitId:payer.id,expectedGuestId:null,guestId:booking.guestId})
  await h.restart()
  assert.deepEqual(await h.api(path),history)
 }finally{await h.close()}
})

test('GUEST-005: check history follows reviewed merges, stays with later edits, and exports and erases safely',async()=>{
 const h=await installation(),restored=await installation({origin:'https://other-venue.example.test'})
 try{
  const {a,b,booking}=await guestReviewFixture(h)
  const aPath=historyPath(a.id),bPath=historyPath(b.id)
  await h.command('booking.status',{bookingId:booking.id,status:'seated'})
  const keep=await addSplit(h,booking.id,'VISIT-31','1',a.id)
  const edit=await addSplit(h,booking.id,'VISIT-31','2',a.id)
  await line(h,keep.id,'soup','item',1000,{name:'Split one soup'})
  await line(h,edit.id,'salad','item',2000,{name:'Split two salad'})
  const reviewPath='/api/guests/merge-preview?guestId='+b.id+'&duplicateId='+a.id
  let preview=await h.api(reviewPath)
  assert.equal(preview.linkedCounts.checkSplits,2)
  assert.equal(preview.spend.duplicate,3000)
  const merge=()=>h.command('guest.merge',{guestId:b.id,duplicateId:a.id,review:preview.review,confirm:'MERGE'})
  const journal=await merge()
  await h.api(aPath,undefined,{status:404})
  assert.equal((await h.api(bPath)).lifetimeNetCents,3000)
  const undoPath='/api/guests/unmerge-preview?mergeId='+journal.id
  const before=await h.api(undoPath)
  assert.ok(before.restorable.some(row=>row.kind==='checkSplits'&&row.id===edit.id))
  await line(h,edit.id,'REF-432','refund',500,{itemId:'salad'})
  await h.command('guest.unmerge',{mergeId:journal.id,review:before.review,confirm:'UNMERGE'},{status:409})
  const after=await h.api(undoPath)
  assert.deepEqual(after.laterRecords.filter(row=>row.kind==='checkSplits'),[{kind:'checkSplits',id:edit.id,reason:'edited'}])
  await h.command('guest.unmerge',{mergeId:journal.id,review:after.review,confirm:'UNMERGE'})
  assert.equal((await h.api(aPath)).lifetimeNetCents,1000)
  assert.equal((await h.api(bPath)).lifetimeNetCents,1500)
  await h.command('check.match',{splitId:edit.id,expectedGuestId:b.id,guestId:a.id})
  assert.equal((await h.api(aPath)).lifetimeNetCents,2500)
  assert.equal((await h.api(bPath)).lifetimeNetCents,null)

  const splitsPath='/api/business-export/check-splits.csv'
  const splitCsv=async venue=>csvRecords(await (await venue.request(splitsPath)).text())
  const rows=await splitCsv(h)
  assert.deepEqual(rows.map(row=>row.guestId),[a.id,a.id])
  const journalPath='/api/guests/merges?guestId='+b.id
  assert.ok((await h.api(journalPath)).merges[0].snapshots.records.some(row=>row.kind==='checkSplits'))
  const archive=await h.api('/api/backup')
  await restored.api(aPath,undefined,{status:404})
  await restored.api(aPath,undefined,{as:h.cookie,status:401})
  await line(restored,edit.id,'foreign-line','item',500,{name:'Foreign check'},{status:404})
  assert.deepEqual(await splitCsv(restored),[])
  const invalid=await changeArchiveState(archive,state=>{state.checkSplits[1].entries[1].itemId='unknown-item'})
  await restored.api('/api/restore',{archive:invalid,confirm:'RESTORE'},{status:400})
  const unseated=await changeArchiveState(archive,state=>{state.bookings.find(row=>row.id===booking.id).status='booked'})
  const refused=await restored.api('/api/restore',{archive:unseated,confirm:'RESTORE'},{status:400})
  assert.match(refused.error,/Invalid check split/)
  assert.deepEqual(await splitCsv(restored),[])
  await restored.api('/api/restore',{archive,confirm:'RESTORE'})
  assert.deepEqual(await splitCsv(restored),rows)
  assert.deepEqual(await restored.api(aPath),await h.api(aPath))
  assert.deepEqual(await restored.api(journalPath),await h.api(journalPath))

  await h.command('guest.erase',{guestId:a.id,confirm:'ERASE'})
  await h.api(aPath,undefined,{status:404})
  const erased=JSON.stringify([await h.api('/api/backup'),await h.api(journalPath),await h.api('/api/audit')])
  for(const value of ['VISIT-31','REF-432','Split one soup','Split two salad'])assert.ok(!erased.includes(value),value)
  await h.api('/api/restore',{archive,confirm:'RESTORE'},{status:400})
 }finally{await h.close();await restored.close()}
})
