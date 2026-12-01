import {test} from 'node:test'
import assert from 'node:assert/strict'
import {installation,service,publicGuest} from './harness.mjs'

test('AGENT-007: managers review completed visits, decide Regular tags and undo only the approved change',async()=>{
 const h=await installation()
 try{
  const {service:firstService}=await service(h)
  const manager=await h.signIn('regular-manager@example.test','admin')
  const member=await h.signIn('regular-reader@example.test')
  const {key}=(await h.api('/api/agent-keys',{name:'Guest visit assistant'})).result
  const agent={as:'',headers:{authorization:'Bearer '+key}}
  const book=async (s)=> (await h.api('/api/public/book',publicGuest(s,0),{as:'',status:201})).result
  const complete=async bookingId=>{
   await h.command('booking.status',{bookingId,status:'seated'})
   await h.command('booking.status',{bookingId,status:'completed'})
   await h.command('booking.stage',{bookingId,stage:'ready'})
  }
  const nextService=async days=>{
   const startAt=new Date(Date.parse(firstService.startAt)+days*86400000).toISOString()
   const endAt=new Date(Date.parse(firstService.endAt)+days*86400000).toISOString()
   const draft=await h.command('service.save',{name:'Dinner',startAt,endAt,turnMinutes:90,coverLimit:8})
   const proposal=await h.command('proposal.prepare',{kind:'service.publish',plan:{serviceId:draft.id},reason:'Dinner reviewed by the manager'})
   await h.command('proposal.approve',{proposalId:proposal.id})
   return draft
  }
  const first=await book(firstService)
  const guestId=(await h.api('/api/guests?search=guest0@example.test')).guests[0].id
  const guestProfile=async()=> (await h.api('/api/guests?search=guest0@example.test',undefined,{as:manager})).guests[0]
  const prepare={kind:'guest.regular',plan:{guestId,tag:'Inferred dietary tag',visits:[{bookingId:first.id,startAt:first.startAt}]},reason:'Review repeat visits'}
  await h.command('guest.profile',{guestId,tags:['Window'],notes:'Regular guest, visits every Friday. Might have a food allergy.'},{as:manager})
  await h.command('proposal.prepare',prepare,{...agent,status:409})
  await complete(first.id)
  const cancelled=await book(await nextService(1))
  await h.command('booking.status',{bookingId:cancelled.id,status:'cancelled'})
  await h.command('proposal.prepare',prepare,{...agent,status:409})
  const second=await book(await nextService(2))
  await h.command('proposal.prepare',prepare,{...agent,status:409})
  await complete(second.id)

  await h.command('proposal.prepare',prepare,{as:member,status:403})
  await h.command('proposal.prepare',prepare,{as:manager,status:403})
  const declined=await h.command('proposal.prepare',prepare,agent)
  const decision=proposal=>({proposalId:proposal.id})
  assert.equal((await h.command('proposal.decline',decision(declined),{as:manager})).status,'declined')
  await h.command('proposal.approve',decision(declined),{as:manager,status:409})
  assert.deepEqual((await guestProfile()).profile.tags,['Window'])

  const proposed=await h.command('proposal.prepare',prepare,agent)
  const managerView=await h.api('/api/state',undefined,{as:manager})
  const reviewed=managerView.state.proposals.find(p=>p.id===proposed.id)
  const visits=[second,first].map(({id,startAt})=>({bookingId:id,startAt}))
  assert.deepEqual(reviewed.plan,{guestId,tag:'Regular',visits})
  assert.equal(reviewed.status,'pending')
  assert.deepEqual((await guestProfile()).profile.tags,['Window'])
  for(const opts of [{...agent,status:403},{as:member,status:403},{as:'',status:401}]){
   await h.command('proposal.approve',decision(proposed),opts)
   await h.command('proposal.decline',decision(proposed),opts)
   await h.command('proposal.undo',decision(proposed),opts)
  }
  await h.command('proposal.undo',decision(proposed),{as:manager,status:409})
  const applied=await h.command('proposal.approve',decision(proposed),{as:manager})
  const approved=(await guestProfile()).profile
  assert.deepEqual(approved.tags,['Window','Regular'])
  assert.deepEqual(approved.regularTagEvidence,{proposalId:proposed.id,approvedBy:applied.approvedBy,approvedAt:applied.approvedAt,visits})
  await h.command('proposal.approve',decision(proposed),{as:manager,status:409})
  const staffEdit={guestId,tags:['Regular','Patio','Window'],vipLevel:'vip',seatingPreference:'Patio near the garden',notes:'Staff correction after approval'}
  const edited=await h.command('guest.profile',staffEdit,{as:manager})
  assert.deepEqual(edited.profile.regularTagEvidence,approved.regularTagEvidence)
  const undone=await h.command('proposal.undo',decision(proposed),{as:manager})
  assert.equal(undone.status,'undone')
  assert.equal(undone.undoneBy,applied.approvedBy)
  const after=await guestProfile()
  assert.deepEqual(after.profile.tags,['Patio','Window'])
  assert.equal(after.profile.regularTagEvidence,undefined)
  assert.deepEqual(after.profile.provenance,edited.profile.provenance)
  assert.equal(after.profile.vipLevel,staffEdit.vipLevel)
  assert.equal(after.profile.seatingPreference,staffEdit.seatingPreference)
  assert.equal(after.notes,staffEdit.notes)
  await h.command('proposal.undo',decision(proposed),{as:manager,status:409})
 }finally{await h.close()}
})
