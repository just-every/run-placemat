import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {installation} from './harness.mjs'
import {inquiryService,inquiryPayload,requests} from './inquiries-fixture.mjs'

test('BOOK-007: required access and requested patio stay distinct; owned scoped inquiry offers need guest acceptance and fresh capacity before conversion',async()=>{
 const h=await installation();try{
  await h.command('venue.update', { name: 'Quay Kitchen', timezone: 'America/Los_Angeles' })
  const day = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  const requestedLocalStart = day + 'T18:30'
  const payload = { name: 'Taylor Lake', email: 'taylor@example.test', partySize: 2, requestedLocalStart, requestedTimeZone: 'America/Los_Angeles' }
  const path = '/api/public/inquiries/create'
  await h.api(path, { ...payload, requestedLocalStart: '9999-12-31T23:45' }, { as: '', status: 400 })
  await h.api(path, { ...payload, requestedTimeZone: 'America/New_York' }, { as: '', status: 409 })
  const beforeRequest = await h.api('/api/state')
  assert.deepEqual(beforeRequest.state.inquiries ?? [], [])
  assert.deepEqual(beforeRequest.guests, [])
  await h.api(path, { ...payload, requestedStartAt: day + 'T18:30:00Z' }, { as: '', status: 400 })
  const { inquiry: earlyInquiry } = await h.api(path, payload, { as: '', status: 201 })
  const { state: initialState } = await h.api('/api/state')
  assert.equal(earlyInquiry.status, 'open')
  assert.equal(earlyInquiry.serviceId, null)
  const localTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  assert.equal(localTime.format(new Date(earlyInquiry.requestedStartAt)), '18:30')
  assert.equal(initialState.inquiries[0].requestedStartAt, earlyInquiry.requestedStartAt)
  assert.deepEqual(initialState.bookings, [])

  const {service,small,large}=await inquiryService(h)
  const publicCall=(name,p,status=200)=>h.api('/api/public/inquiries/'+name,p,{as:'',status})
  const direct={serviceId:service.id,startAt:service.startAt,name:'Nora Lane',email:'nora@example.test',partySize:4,area:'Dining room',requiredAccessTags:['step-free'],requests,requestsAcknowledged:true}
  await h.api('/api/public/book',{...direct,requestsAcknowledged:false},{as:'',status:400})
  const normal=(await h.api('/api/public/book',direct,{as:'',status:201})).result
  assert.deepEqual(normal.requiredAccessTags,['step-free']);assert.equal(normal.area,'Dining room');assert.equal(normal.requests.requestedArea,'Patio');assert.ok(normal.requestTerms.some(t=>/not guaranteed/.test(t)))
  const booked=(await h.api('/api/state')).state.bookings.find(b=>b.id===normal.id)
  assert.deepEqual(booked.tableIds,[small.id]);assert.deepEqual(booked.requests,requests);assert.ok(booked.requestsAcknowledgedAt)
  await h.api('/api/public/book',{...direct,email:'too-large@example.test',partySize:16},{as:'',status:409})
  await publicCall('create',{...inquiryPayload(service),requestsAcknowledged:false},400)
  const created=await publicCall('create',inquiryPayload(service),201),token=created.token
  assert.match(token,/^[a-f0-9]{64}$/);assert.equal(created.inquiry.status,'open');assert.equal(created.inquiry.partySize,16);assert.ok(created.inquiry.replyDueAt)
  const manager=await h.signIn('inquiry-manager@example.test','admin'),reader=await h.signIn('inquiry-reader@example.test')
  const native=(await h.api('/auth/operators')).find(o=>o.email==='inquiry-manager@example.test')
  const key=(await h.api('/api/agent-keys',{name:'Inquiry reader'})).result,agent={as:'',headers:{authorization:'Bearer '+key.key}}
  let state=(await h.api('/api/state')).state,row=state.inquiries.find(i=>i.id===created.id)
  assert.ok(row.ownerId);assert.equal(row.tokenHash,createHash('sha256').update(token).digest('hex'));assert.ok(!JSON.stringify(state).includes(token))
  assert.equal(created.inquiry.tokenHash,undefined);assert.equal(created.inquiry.guestId,undefined)
  for(const opts of [{as:''},{as:reader},agent])await h.command('inquiry.assign',{inquiryId:created.id,ownerId:native.id},{...opts,status:opts.as===''&&!opts.headers?401:403})
  const replyDueAt=new Date(Date.now()+2*86400000).toISOString()
  await h.command('inquiry.assign',{inquiryId:created.id,ownerId:native.id,replyDueAt},{as:manager})
  row=(await h.api('/api/state')).state.inquiries.find(i=>i.id===created.id);assert.equal(row.ownerId,native.id);assert.equal(row.replyDueAt,replyDueAt)
  const offered=await h.command('inquiry.reply',{inquiryId:created.id,serviceId:service.id,startAt:service.startAt,message:'An accessible dining-room table is offered; patio and equipment remain requests.'},{as:manager})
  assert.ok(offered.offer.guarantees.some(t=>t.includes('step-free')));assert.ok(offered.offer.guarantees.some(t=>t.includes('Dining room')))
  const guest=await publicCall('status',{token});assert.match(guest.inquiry.messages[1].message,/offered/);assert.equal(guest.inquiry.messages[1].actorId,undefined);assert.deepEqual(guest.inquiry.offer,offered.offer)
  await h.command('inquiry.convert',{inquiryId:created.id},{as:manager,status:409})
  await publicCall('reply',{token,acceptOfferVersion:offered.offer.version-1},409)
  await publicCall('reply',{token,message:'Thank you; we accept the exact required guarantees.',acceptOfferVersion:offered.offer.version})
  const other=await publicCall('create',inquiryPayload(service,'Racing group','racing@example.test'),201)
  assert.equal((await publicCall('status',{token:other.token,inquiryId:created.id})).inquiry.id,other.id,'A token cannot read a different inquiry')
  const otherOffer=await h.command('inquiry.reply',{inquiryId:other.id,serviceId:service.id,startAt:service.startAt,message:'Alternative group offer'})
  await publicCall('reply',{token:other.token,acceptOfferVersion:otherOffer.offer.version})
  const raced=await h.command('inquiry.convert',{inquiryId:other.id})
  await h.command('inquiry.convert',{inquiryId:created.id},{as:manager,status:409})
  assert.equal((await h.api('/api/state')).state.inquiries.find(i=>i.id===created.id).status,'accepted')
  await h.command('booking.stage',{bookingId:raced.booking.id,stage:'cancelled'})
  const converted=await h.command('inquiry.convert',{inquiryId:created.id},{as:manager})
  assert.equal(converted.inquiry.status,'converted');assert.deepEqual(converted.booking.tableIds,[large.id]);assert.deepEqual(converted.booking.requiredAccessTags,['step-free']);assert.equal(converted.booking.requiredArea,'Dining room');assert.deepEqual(converted.booking.requests,requests);assert.ok(converted.booking.requestsAcknowledgedAt)
  await publicCall('status',{token},404);await publicCall('reply',{token,message:'Expired'},404);await h.command('inquiry.convert',{inquiryId:created.id},{status:409})
  const closed=await publicCall('create',inquiryPayload(service,'Closing guest','closing@example.test'),201)
  await h.command('inquiry.close',{inquiryId:closed.id});await publicCall('status',{token:closed.token},404);await publicCall('status',{token:'0'.repeat(64)},404)
  const guestId=converted.booking.guestId
  await h.command('guest.erase',{guestId,confirm:'ERASE'})
  state=(await h.api('/api/state')).state;row=state.inquiries.find(i=>i.id===created.id)
  assert.equal(row.tokenHash,undefined);assert.deepEqual(row.messages,[]);assert.deepEqual(row.requiredAccessTags,[]);assert.equal(row.requests.allergyNotes,'');assert.deepEqual(row.offer.guarantees,[])
  assert.equal(state.bookings.find(b=>b.id===converted.booking.id).requests.occasion,'')
 }finally{await h.close()}
})

test('ROLE-009: the assigned host replies in the guest thread and managers own offers and conversion',async()=>{
 const h=await installation();let copy;try{
  const {service}=await inquiryService(h)
  const publicCall=(name,p,status=200)=>h.api('/api/public/inquiries/'+name,p,{as:'',status})
  const manager=await h.signIn('inquiry-manager@example.test','admin')
  const host=await h.signIn('inquiry-host@example.test'),otherHost=await h.signIn('other-host@example.test'),reader=await h.signIn('inquiry-reader@example.test')
  const operators=await h.api('/auth/operators')
  const operator=email=>operators.find(o=>o.email===email)
  const hostId=operator('inquiry-host@example.test').id,otherHostId=operator('other-host@example.test').id
  for(const operatorId of [hostId,otherHostId])await h.command('team.host',{operatorId,enabled:true})
  const {id:inquiryId,token}=await publicCall('create',inquiryPayload(service),201)
  const unrelated=await publicCall('create',{...inquiryPayload(service,'Another group','another@example.test'),message:'A separate private conversation.'},201)
  const reply={inquiryId,message:'I will check options for your anniversary dinner.'}
  const assign={inquiryId,ownerId:hostId,replyDueAt:new Date(Date.now()+2*86400000).toISOString()}
  await h.command('inquiry.reply',reply,{as:host,status:403})
  await h.command('inquiry.assign',assign,{as:host,status:403})
  await h.command('inquiry.assign',{...assign,ownerId:operator('inquiry-reader@example.test').id},{as:manager,status:409})
  const assigned=await h.command('inquiry.assign',assign,{as:manager})
  assert.equal(assigned.ownerId,hostId);assert.equal(assigned.replyDueAt,assign.replyDueAt)
  const hostState=(await h.api('/api/state',undefined,{as:host})).state
  assert.deepEqual(hostState.inquiries.map(i=>i.id),[inquiryId])
  assert.equal(hostState.inquiries[0].tokenHash,undefined)
  assert.ok(!JSON.stringify(hostState).includes('A separate private conversation.'))
  const otherState=(await h.api('/api/state',undefined,{as:otherHost})).state
  assert.deepEqual(otherState.inquiries,[])
  assert.ok(!otherState.audit.some(row=>row.subject===inquiryId||row.subject===unrelated.id))
  await h.command('inquiry.reply',reply,{as:otherHost,status:403})
  await h.command('inquiry.reply',reply,{as:reader,status:403})
  const offer={serviceId:service.id,startAt:service.startAt}
  for(const extra of [offer,{offer},{replyDueAt:assign.replyDueAt}])await h.command('inquiry.reply',{...reply,...extra},{as:host,status:403})
  await h.command('inquiry.close',{inquiryId},{as:host,status:403})
  const posted=await h.command('inquiry.reply',reply,{as:host})
  assert.equal(posted.messages.at(-1).actorId,hostId)
  assert.equal(posted.tokenHash,undefined)
  const guest=(await publicCall('status',{token})).inquiry
  assert.equal(guest.status,'open');assert.equal(guest.offer,null);assert.equal(guest.replyDueAt,assign.replyDueAt)
  assert.equal(guest.messages.length,2);assert.equal(guest.messages.at(-1).author,'venue')
  assert.equal(guest.messages.at(-1).message,reply.message);assert.equal(guest.messages.at(-1).actorId,undefined)
  assert.equal((await publicCall('status',{token:unrelated.token})).inquiry.messages.length,1)
  assert.ok(!JSON.stringify((await h.api('/api/state',undefined,{as:otherHost})).state).includes(reply.message))
  const audit=(await h.api('/api/audit?subject='+inquiryId,undefined,{as:manager})).rows.find(row=>row.action==='inquiry.reply')
  assert.equal(audit.actor,hostId)
  assert.ok((await h.api('/api/audit?subject='+inquiryId,undefined,{as:host})).rows.some(row=>row.action==='inquiry.reply'))
  assert.deepEqual((await h.api('/api/audit?subject='+inquiryId,undefined,{as:otherHost})).rows,[])
  const credential=(await h.api('/api/agent-keys',{name:'Inquiry privacy check'})).result
  await h.api('/agents/api/policy',{document:{schema:'rer-agent-policy/1',catalogue:'rer-agent-classes/1',spend:{none:true},rules:[{id:'all',class:'*',do:'autonomous'}]}},{method:'PUT'})
  const agentRead=async(name,args)=>{
   const body={jsonrpc:'2.0',id:name,method:'tools/call',params:{name,arguments:args}}
   const response=await h.api('/mcp',body,{as:'',headers:{authorization:'Bearer '+credential.key,'mcp-protocol-version':'2025-11-25'}})
   assert.equal(response.result.isError,false)
   return response.result.structuredContent.data
  }
  const snapshot=await agentRead('placemat.workspace.snapshot',{})
  assert.ok(snapshot.audit.some(row=>row.action==='table.save'),'Ordinary operational audit remains available')
  assert.ok(!JSON.stringify(snapshot).includes(reply.message))
  assert.deepEqual((await agentRead('placemat.audit.inspect',{subject:inquiryId})).rows,[])
  await h.command('inquiry.assign',{...assign,ownerId:otherHostId},{as:manager})
  await h.command('inquiry.reply',reply,{as:host,status:403})
  assert.deepEqual((await h.api('/api/state',undefined,{as:host})).state.inquiries,[])
  await h.command('inquiry.assign',assign,{as:manager})
  await h.command('team.host',{operatorId:hostId,enabled:false})
  await h.command('inquiry.reply',reply,{as:host,status:403})
  await h.command('inquiry.assign',assign,{as:manager,status:409})
  await h.command('team.host',{operatorId:hostId,enabled:true})
  const offered=await h.command('inquiry.reply',{inquiryId,...offer},{as:manager})
  await publicCall('reply',{token,acceptOfferVersion:offered.offer.version})
  await h.command('inquiry.convert',{inquiryId},{as:host,status:403})
  await h.command('inquiry.reply',{inquiryId,message:'Thank you for accepting.'},{as:host})
  copy=await installation({origin:'https://other-venue.example.test'})
  await copy.api('/api/state',undefined,{as:host,status:401})
  await copy.api('/api/public/inquiries/status',{token},{as:'',status:404})
  const saved=(await h.api('/api/state')).state.inquiries
  const archive=await h.api('/api/backup')
  assert.ok(!JSON.stringify(archive).includes(token),'Only the link digest travels in the structured archive')
  await copy.api('/api/restore',{archive,confirm:'RESTORE'})
  assert.deepEqual((await copy.api('/api/state')).state.inquiries,saved,'Restore keeps all inquiry fields')
  const restored=await copy.api('/api/public/inquiries/status',{token},{as:''})
  assert.deepEqual(restored.inquiry,(await publicCall('status',{token})).inquiry,'The restored private thread still opens with the original link')
  const converted=await h.command('inquiry.convert',{inquiryId},{as:manager})
  assert.equal(converted.inquiry.status,'converted');assert.equal(converted.booking.partySize,16)
  await h.command('inquiry.reply',reply,{as:host,status:409})
  assert.deepEqual((await h.api('/api/state',undefined,{as:host})).state.inquiries,[])
  assert.deepEqual((await h.api('/api/audit?subject='+inquiryId,undefined,{as:host})).rows,[])
  assert.ok((await h.api('/api/audit?subject='+inquiryId,undefined,{as:manager})).rows.some(row=>row.action==='inquiry.reply'))
  await publicCall('status',{token},404)
 }finally{if(copy)await copy.close();await h.close()}
})
