import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {installation,publicGuest} from './harness.mjs'
import {makePart,ContentVerifier,ArchiveVerifier} from '../../src/modules/portability/format.mjs'

const after=(start,minutes)=>new Date(Date.parse(start)+minutes*60_000).toISOString()
const pacing=arrivalCovers=>({intervalMinutes:30,arrivalCovers,arrivalParties:6,concurrentCovers:24,areaArrivalCaps:{}})
async function publish(h,name,startAt,arrivalCovers=6){
 const service=await h.command('service.save',{name,startAt,endAt:after(startAt,120),coverLimit:24,turnMinutes:30,pacing:pacing(arrivalCovers)})
 const proposal=await h.command('proposal.prepare',{kind:'service.publish',plan:{serviceId:service.id},reason:'Review service for publication'})
 await h.command('proposal.approve',{proposalId:proposal.id})
 return service
}
async function seatAfterWait(h,party,tableId,startAt,expectedKinds){
 const payload={waitlistId:party.id,startAt,tableIds:[tableId]}
 const review=await h.api('/api/pacing/preview',{command:'waitlist.seat',payload})
 assert.deepEqual(review.violations.map(v=>v.kind).sort(),expectedKinds)
 return h.command('waitlist.seat',{...payload,pacingReview:review.review,pacingConfirm:'yes',pacingReason:'Manager reviewed the kitchen exception'})
}
const compare=h=>h.api('/api/pacing-trials').then(result=>result.trials)
const floorRow=archive=>archive.flatMap(part=>part.items??[]).find(item=>item.table==='pm_state').row

async function archiveWithMissingTrialService(archive){
 const altered=structuredClone(archive),row=floorRow(altered),state=JSON.parse(row.data)
 const trial=state.pacingTrials[0],proposal=state.proposals.find(p=>p.id===trial.id)
 for(const plan of [trial.plan,proposal.plan])plan.services[0].id='missing-service'
 row.data=JSON.stringify(state)
 const content=new ContentVerifier(altered[0]),integrity=new ArchiveVerifier(altered[0])
 for(let i=1;i<altered.length-1;i++){
  const part=altered[i]=await makePart(altered[i].index,altered[i].items)
  integrity.add(part)
  for(const item of part.items)content.add(item)
 }
 altered.at(-1).contentHash=content.digest()
 altered.at(-1).archiveHash=integrity.digest()
 return altered
}

test('AGENT-008: manager approval applies a multi-service trial and stopping preserves commitments and the two observed periods',async()=>{
 const controlStart='2030-11-06T18:00:00.000Z',trialStart='2030-11-07T18:00:00.000Z'
 let now=Date.parse(after(controlStart,-60))
 const moveClock=(start,minutes)=>{now=Date.parse(after(start,minutes))}
 const h=await installation({entry:'tests/api/clock-worker.mjs',clock:()=>now})
 try{
  const tables=[]
  for(const [index,area] of ['Dining','Dining','Patio','Patio'].entries())tables.push(await h.command('table.save',{label:`T${index+1}`,area,seats:4,x:10+index*20,y:20}))
  const [diningA,diningB,patioA,patioB]=tables
  const control=await publish(h,'Control supper',controlStart)
  const trial=await publish(h,'Trial supper',trialStart)
  const later=await publish(h,'Second week trial supper',after(trialStart,13*1440))
  const other=await publish(h,'Unselected supper',after(trialStart,2*1440))
  for(const service of [control,trial])await h.command('kitchen.save',{serviceId:service.id,area:'Dining',coverCap:2})
  const booked=(payload,options={})=>h.api('/api/public/book',payload,{as:'',status:201,...options}).then(v=>v.result)
  const confirmed=await booked(publicGuest(trial,0,{tableIds:[diningA.id]}))
  const laterConfirmed=await booked(publicGuest(trial,1,{startAt:after(trialStart,45),tableIds:[patioA.id]}))

  moveClock(controlStart,0)
  const controlWalkin=await h.command('booking.walkin',publicGuest(control,2,{tableIds:[diningA.id]}))
  moveClock(controlStart,5)
  const controlParty=await h.command('waitlist.add',publicGuest(control,3))
  moveClock(controlStart,15)
  const controlSeated=await seatAfterWait(h,controlParty,diningB.id,after(controlStart,15),['area-concurrent-covers'])
  moveClock(controlStart,45)
  for(const booking of [controlWalkin,controlSeated]){
   await h.command('booking.stage',{bookingId:booking.id,stage:'completed'})
   await h.command('booking.stage',{bookingId:booking.id,stage:'ready'})
  }
  moveClock(controlStart,121)
  const manager=await h.signIn('trial-manager@example.test','admin')
  const member=await h.signIn('trial-member@example.test')
  const key=(await h.api('/api/agent-keys',{name:'Pacing trial preparer'})).result
  const agent={as:'',headers:{authorization:'Bearer '+key.key}}
  const plan={serviceIds:[trial.id,later.id],controlServiceIds:[control.id],arrivalCovers:2}
  const prepare=(changes={},opts={})=>h.command('proposal.prepare',{kind:'pacing.trial',plan:{...plan,...changes},reason:'Compare two weeks of selected dinners with the prior supper' },opts)
  await prepare({controlServiceIds:[trial.id]},{status:409})
  await prepare({serviceIds:[trial.id,trial.id]},{status:400})
  await prepare({serviceIds:[randomUUID()]},{status:404})
  const stale=await prepare()
  await h.command('service.pacing',{serviceId:later.id,pacing:pacing(8)})
  await h.command('proposal.approve',{proposalId:stale.id},{as:manager,status:409})
  const document={schema:'rer-agent-policy/1',catalogue:'rer-agent-classes/1',rules:[{id:'native-preparation',class:'*',do:'autonomous'}],spend:{none:true}}
  await h.api('/agents/api/policy',{document},{method:'PUT'})
  const {version:revision}=await h.api('/api/state')
  const args={kind:'pacing.trial',plan,reason:'Compare selected dinners with the prior supper',expected_revision:revision,idempotency_key:randomUUID()}
  const agentPrepare=()=>h.api('/mcp',{jsonrpc:'2.0',id:randomUUID(),method:'tools/call',params:{name:'placemat.plans.prepare',arguments:args}},
   {...agent,headers:{...agent.headers,'mcp-protocol-version':'2025-11-25'}})
  const prepared=await agentPrepare()
  assert.equal(prepared.result?.isError,false)
  const proposal=prepared.result.structuredContent.data
  assert.equal(proposal.status,'pending')
  assert.equal(proposal.plan.services[1].arrivalCovers,8)
  assert.deepEqual(await compare(h),[])
  assert.equal((await h.api('/api/pacing?serviceId='+trial.id)).policy.arrivalCovers,6)
  await h.command('proposal.approve',{proposalId:proposal.id},{...agent,status:403})
  await h.command('proposal.approve',{proposalId:proposal.id},{as:member,status:403})
  const approved=await h.command('proposal.approve',{proposalId:proposal.id},{as:manager})
  assert.equal(approved.status,'approved')
  assert.equal((await agentPrepare()).result.structuredContent.data.id,proposal.id)
  await prepare({},{status:409})
  await h.command('service.pacing',{serviceId:trial.id,pacing:pacing(10)},{status:409})
  for(const [service,limit] of [[trial,2],[later,2],[other,6],[control,6]]){
   const result=await h.api('/api/pacing?serviceId='+service.id)
   assert.equal(result.policy.arrivalCovers,limit)
  }
  const rejected=publicGuest(trial,4,{startAt:laterConfirmed.startAt,tableIds:[patioB.id]})
  assert.match((await h.api('/api/public/book',rejected,{as:'',status:409})).error,/Arrival interval covers: limit 2/)
  await h.api('/api/pacing-trials',undefined,{as:'',status:401})
  await h.api('/api/pacing-trials',undefined,{as:member,status:403})
  await h.api('/api/pacing-trials',undefined,{...agent,status:403})
  await h.command('pacing.trial.stop',{trialId:proposal.id},{...agent,status:403})
  const unrelated=await installation({entry:'tests/api/clock-worker.mjs',clock:()=>now,origin:'https://other-venue.example.test'})
  try{assert.deepEqual(await compare(unrelated),[])}finally{await unrelated.close()}

  moveClock(trialStart,0)
  await h.command('booking.stage',{bookingId:confirmed.id,stage:'seated'})
  moveClock(trialStart,8)
  const trialParty=await h.command('waitlist.add',publicGuest(trial,5))
  moveClock(trialStart,15)
  await seatAfterWait(h,trialParty,diningB.id,after(trialStart,15),['area-concurrent-covers','arrival-covers'])
  moveClock(trialStart,20)
  await h.command('waitlist.add',publicGuest(trial,6))
  moveClock(trialStart,25)
  const [live]=await compare(h)
  assert.equal(live.status,'active')
  assert.deepEqual(live.results,{
   trial:{services:2,observedMinutes:25,attendedCovers:4,attendedParties:2,waits:{sampleSize:1,missing:1,median:7,min:7,max:7},abandonedParties:0,kitchenCapExceptions:1},
   control:{services:1,observedMinutes:120,attendedCovers:4,attendedParties:2,waits:{sampleSize:1,missing:0,median:10,min:10,max:10},abandonedParties:0,kitchenCapExceptions:1}
  })
  const managerId=(await h.api('/api/state',undefined,{as:manager})).actor.id
  await h.command('team.reports',{operatorId:managerId,serviceIds:[trial.id,later.id]})
  assert.equal((await h.api('/api/pacing-trials',undefined,{as:manager})).trials[0].results,null)
  const {state:before}=await h.api('/api/state')
  const stopped=await h.command('pacing.trial.stop',{trialId:proposal.id},{as:manager})
  assert.deepEqual(stopped,{id:proposal.id,stoppedAt:after(trialStart,25)})
  assert.deepEqual(await h.command('pacing.trial.stop',{trialId:proposal.id},{as:manager}),stopped)
  const {state:afterStop}=await h.api('/api/state')
  assert.deepEqual(afterStop.bookings,before.bookings)
  assert.deepEqual(afterStop.services,before.services)
  for(const [service,limit] of [[trial,6],[later,8]])assert.equal((await h.api('/api/pacing?serviceId='+service.id)).policy.arrivalCovers,limit)

  const newcomer=await booked(rejected)
  moveClock(trialStart,45)
  await h.command('booking.stage',{bookingId:newcomer.id,stage:'seated'})
  await h.restart()
  const [saved]=await compare(h)
  assert.equal(saved.status,'stopped')
  assert.equal(saved.stoppedAt,stopped.stoppedAt)
  assert.deepEqual(saved.results,live.results)
  const audit=(await h.api('/api/audit?action=pacing.trial.stop')).rows
  assert.equal(audit.length,1)
  assert.equal(audit[0].actor,managerId)
  assert.ok(!JSON.stringify(audit).includes('kitchenCapExceptions'))
  const archive=await h.api('/api/backup')
  const destination=await installation({entry:'tests/api/clock-worker.mjs',clock:()=>now,origin:'https://restored-venue.example.test'})
  try{
   const refused=await destination.api('/api/restore',{archive:await archiveWithMissingTrialService(archive),confirm:'RESTORE'},{status:400})
   assert.match(refused.error,/pacing trial service selection/i)
   assert.deepEqual(await compare(destination),[])
   await destination.api('/api/restore',{archive,confirm:'RESTORE'})
   assert.deepEqual(await compare(destination),[saved])
   const restored=await destination.api('/api/backup')
   assert.deepEqual(JSON.parse(floorRow(restored).data).pacingTrials,JSON.parse(floorRow(archive).data).pacingTrials)
  }finally{await destination.close()}
 }finally{await h.close()}
})

test('AGENT-008: a service without pacing keeps a preapproval checkout and returns to its original limits',async()=>{
 const startAt='2030-11-06T18:00:00.000Z'
 let now=Date.parse(after(startAt,-1440))
 const h=await installation({entry:'tests/api/clock-worker.mjs',clock:()=>now})
 try{
  for(const [index,x] of [15,35,55].entries())await h.command('table.save',{label:`T${index+1}`,seats:4,x,y:20})
  const control=await publish(h,'Control supper',after(startAt,-360))
  const trial=await publish(h,'Legacy supper',startAt)
  const stored=JSON.parse((await h.db.prepare('SELECT data FROM pm_state WHERE id=1').first()).data)
  delete stored.services.find(s=>s.id===trial.id).pacing
  await h.db.prepare('UPDATE pm_state SET data=? WHERE id=1').bind(JSON.stringify(stored)).run()
  now=Date.parse(after(startAt,-120))
  const book=(booking,options={})=>h.api('/api/public/book',booking,{as:'',status:201,...options})
  const heldBooking=publicGuest(trial,0),checkout={requestId:randomUUID(),token:randomBytes(32).toString('hex')}
  await h.api('/api/public/booking-holds',{...checkout,booking:heldBooking},{as:'',status:200})
  const plan=await h.command('proposal.prepare',{kind:'pacing.trial',plan:{serviceIds:[trial.id],controlServiceIds:[control.id],arrivalCovers:1},reason:'Review an arrival limit for an older service'})
  assert.equal(plan.plan.services[0].arrivalCovers,null)
  await h.command('proposal.approve',{proposalId:plan.id})
  await book({...heldBooking,checkout})
  assert.match((await book(publicGuest(trial,1),{status:409})).error,/Arrival interval covers: limit 1/)
  await h.command('pacing.trial.stop',{trialId:plan.id})
  await book(publicGuest(trial,1))
  assert.equal((await h.api('/api/state')).state.services.find(s=>s.id===trial.id).pacing,undefined)
 }finally{await h.close()}
})

test('AGENT-008: stopping honors in-flight checkouts, and scheduled limits expire at the service end',async()=>{
 const startAt='2030-11-06T18:00:00.000Z'
 let now=Date.parse(after(startAt,-1440))
 const h=await installation({entry:'tests/api/clock-worker.mjs',clock:()=>now})
 try{
  for(const [index,x] of [15,35,55].entries())await h.command('table.save',{label:`T${index+1}`,seats:4,x,y:20})
  const control=await publish(h,'Control supper',after(startAt,-360),2)
  const trial=await publish(h,'Higher arrival cover trial',startAt,2)
  const future=await publish(h,'Another supper',after(startAt,1440),2)
  now=Date.parse(after(startAt,-120))
  const p=await h.command('proposal.prepare',{kind:'pacing.trial',plan:{serviceIds:[trial.id],controlServiceIds:[control.id],arrivalCovers:4},reason:'Review additional arrival capacity'})
  await h.command('proposal.approve',{proposalId:p.id})
  await h.api('/api/public/book',publicGuest(trial,0),{as:'',status:201})
  const checkout={requestId:randomUUID(),token:randomBytes(32).toString('hex')},booking=publicGuest(trial,1)
  assert.equal((await h.api('/api/public/booking-holds',{...checkout,booking},{as:'',status:200})).status,'active')
  await h.command('pacing.trial.stop',{trialId:p.id})
  assert.match((await h.api('/api/public/book',publicGuest(trial,2),{as:'',status:409})).error,/Arrival interval covers: limit 2/)
  assert.equal((await h.api('/api/public/book',{...booking,checkout},{as:'',status:201})).result.partySize,2)
  const repeat=await h.command('proposal.prepare',{kind:'pacing.trial',plan:{serviceIds:[trial.id],controlServiceIds:[control.id],arrivalCovers:5},reason:'Try a revised cover cap'})
  await h.command('proposal.approve',{proposalId:repeat.id})
  assert.equal((await h.api('/api/pacing?serviceId='+trial.id)).policy.arrivalCovers,5)
  now=Date.parse(trial.endAt)
  assert.equal((await compare(h))[0].status,'ended')
  assert.equal((await h.api('/api/pacing?serviceId='+trial.id)).policy.arrivalCovers,2)
  await h.command('pacing.trial.stop',{trialId:repeat.id},{status:409})
  await h.command('proposal.prepare',{kind:'pacing.trial',plan:{serviceIds:[future.id],controlServiceIds:[trial.id],arrivalCovers:5},reason:'Review control eligibility'},{status:409})
 }finally{await h.close()}
})
