import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {installation,publicGuest} from './harness.mjs'

test('WAIT-004: an expired guest and the next fitting guest race their replies and seating on a fixed clock',async()=>{
 const startAt='2026-12-04T18:00:00.000Z'
 let now=Date.parse(startAt)-60*60_000
 const h=await installation({entry:'tests/api/clock-worker.mjs',clock:()=>now})
 try{
  const table=await h.command('table.save',{label:'Dining 2',seats:2,area:'Dining',accessTags:['step-free'],x:60,y:40})
  const service=await h.command('service.save',{name:'Dinner',startAt,endAt:'2026-12-04T23:00:00.000Z',turnMinutes:90,coverLimit:40})
  const otherService=await h.command('service.save',{name:'Brunch',startAt:'2026-12-05T14:00:00.000Z',endAt:'2026-12-05T18:00:00.000Z',turnMinutes:90,coverLimit:40})
  for(const shift of [service,otherService]){
   const proposal=await h.command('proposal.prepare',{kind:'service.publish',plan:{serviceId:shift.id},reason:'Open for arrivals'})
   await h.command('proposal.approve',{proposalId:proposal.id})
  }
  const host=await h.signIn('offer-host@example.test')
  const operator=(await h.api('/auth/operators')).find(person=>person.email==='offer-host@example.test')
  const offerPayload={serviceId:service.id,tableIds:[table.id]}
  await h.command('waitlist.offer',offerPayload,{as:'',status:401})
  await h.command('waitlist.offer',offerPayload,{as:host,status:403})
  await h.command('team.host',{operatorId:operator.id,enabled:true})

  const {result:booking}=await h.api('/api/public/book',publicGuest(service,0),{as:''})
  const join=(i,preferences={})=>h.api('/api/public/queue/join',{...publicGuest(service,i),contactConsent:false,...preferences},{as:'',status:201})
  const tooLarge=await join(1,{partySize:6})
  const first=await join(2,{requiredAccessTags:['step-free']})
  const next=await join(3)
  const elsewhere=await join(4,{serviceId:otherService.id})
  for(const [entry,priority] of [[tooLarge.entry,20],[elsewhere.entry,10],[first.entry,5]]){
   await h.command('waitlist.priority',{waitlistId:entry.id,priority,reason:'Retain queue order'})
  }
  const status=async party=>(await h.api('/api/public/queue/status',{token:party.token},{as:''})).entry
  now=Date.parse(startAt)
  await h.command('waitlist.offer',offerPayload,{as:host,status:409})
  await h.command('booking.status',{bookingId:booking.id,status:'no-show'})
  assert.equal((await h.command('waitlist.offer',offerPayload,{as:host})).id,first.entry.id)
  await h.command('waitlist.seat',{waitlistId:first.entry.id},{as:host,status:403})
  await h.command('team.pacing',{operatorId:operator.id,enabled:true})
  const current=await status(first)
  assert.equal(current.status,'offered')
  assert.equal(current.offer.expiresAt,new Date(now+10*60_000).toISOString())
  assert.deepEqual(Object.keys(current.offer).sort(),['expiresAt','id'])
  assert.equal((await status(next)).offer,null)
  const pacing=await h.api('/api/pacing?serviceId='+service.id)
  assert.equal(pacing.waitlistHeldCovers,2)
  assert.equal(pacing.totalCovers,0,'Held covers stay out of booked covers')
  await h.command('waitlist.seat',{waitlistId:first.entry.id,startAt},{as:host,status:409})
  await h.command('waitlist.status',{waitlistId:first.entry.id,status:'accepted',reason:'Attempt to bypass the guest reply'},{as:host,status:409})
  await h.command('waitlist.party',{waitlistId:first.entry.id,partySize:1},{as:host,status:409})
  await h.command('booking.walkin',{...publicGuest(service,5),tableIds:[table.id]},{as:host,status:409})
  const checkout={requestId:'waitlist-offer-checkout',token:randomBytes(32).toString('hex'),booking:publicGuest(service,6,{startAt:'2026-12-04T18:15:00.000Z'})}
  await h.api('/api/public/booking-holds',checkout,{as:'',status:409})
  await h.api('/api/public/book',publicGuest(service,9,{startAt:'2026-12-04T19:30:00.000Z'}),{as:'',status:409})
  const reply=async(party,offer,extra={})=>h.request('/api/public/queue/reply',{method:'POST',as:'',body:{token:party.token,offerId:offer.id,reply:'accept',...extra}})

  now=Date.parse(current.offer.expiresAt)
  const [late,{successor,accepted}]=await Promise.all([reply(first,current.offer),(async()=>{
   const successor=await status(next)
   return {successor,accepted:await reply(next,successor.offer)}
  })()])
  const expired=await status(first)
  assert.equal(expired.status,'expired')
  assert.equal(successor.status,'offered')
  assert.notEqual(successor.offer.id,current.offer.id)
  assert.equal(successor.offer.expiresAt,new Date(now+10*60_000).toISOString())
  assert.equal((await status(tooLarge)).status,'queued')
  assert.equal((await status(elsewhere)).status,'queued')
  assert.equal((await reply(next,current.offer)).status,409,'A private link also requires its own current offer ID')
  assert.equal(late.status,409)
  assert.match((await late.json()).error,/offer expired/i)
  assert.equal((await reply(first,current.offer)).status,409,'Retrying a late reply does not repeat its history')
  assert.equal((await reply(first,current.offer,{reply:'message',message:'Can we wait for another table?'})).status,200)
  assert.equal(accepted.status,200)
  assert.equal((await accepted.json()).entry.status,'accepted')
  assert.equal((await reply(next,successor.offer)).status,200,'Replaying acceptance preserves the original hold')
  await h.api('/api/public/booking-holds',checkout,{as:'',status:409})

  const seat=(party,offer)=>h.request('/api/commands',{method:'POST',as:host,body:{command:'waitlist.seat',payload:{waitlistId:party.entry.id,offerId:offer.id}}})
  assert.equal((await seat(next,current.offer)).status,409)
  const [refused,seated]=await Promise.all([seat(first,current.offer),seat(next,successor.offer)])
  assert.equal(refused.status,409)
  assert.match((await refused.json()).error,/offer expired/i)
  assert.equal(seated.status,200)
  const reservation=(await seated.json()).result
  assert.deepEqual(reservation.tableIds,[table.id])
  assert.equal(reservation.endAt,'2026-12-04T19:40:00.000Z','The turn lasts a full 90 minutes from check-in')
  assert.equal((await seat(next,successor.offer)).status,409)
  await h.restart()
  const {state}=await h.api('/api/state')
  assert.equal(state.bookings.filter(row=>row.status==='seated').length,1)
  const previous=state.waitlist.find(row=>row.id===first.entry.id)
  assert.equal(previous.resolvedAt,current.offer.expiresAt)
  assert.equal(previous.followUps.at(-1).kind,'missed-offer')
  assert.equal(previous.history.filter(event=>event.action==='offer-late-reply').length,1)
  assert.equal(previous.history.at(-1).reason,'Can we wait for another table?')
  assert.deepEqual(state.waitlist.find(row=>row.id===next.entry.id).history.map(event=>event.action),['joined','offer-posted','offer-replied','seated'])
  assert.equal((await status(next)).status,'seated')
  await h.command('guest.erase',{guestId:previous.guestId,confirm:'ERASE'})
  await h.api('/api/public/queue/status',{token:first.token},{as:'',status:404})
  assert.ok(!JSON.stringify(await h.api('/api/backup')).includes('Can we wait for another table?'))
 }finally{await h.close()}
})

test("WAIT-004: decline, service close and deadline protect held capacity and restored queue history", async () => {
 // WAIT-004: decline and shift close release offers and a backup brings back queue history without a live hold
 {
  const startAt='2026-12-04T18:00:00.000Z',now=Date.parse(startAt)
  const options={entry:'tests/api/clock-worker.mjs',clock:()=>now}
  const h=await installation(options),restored=await installation({...options,origin:'https://restored.example.test'})
  try{
   const table=await h.command('table.save',{label:'Dining 2',seats:2,x:60,y:40})
   const service=await h.command('service.save',{name:'Dinner',startAt,endAt:'2026-12-04T23:00:00.000Z',turnMinutes:90,coverLimit:40})
   const proposal=await h.command('proposal.prepare',{kind:'service.publish',plan:{serviceId:service.id},reason:'Open for arrivals'})
   await h.command('proposal.approve',{proposalId:proposal.id})
   const first=await h.command('waitlist.add',publicGuest(service,7))
   const second=await h.command('waitlist.add',publicGuest(service,8))
   await h.command('waitlist.priority',{waitlistId:first.id,priority:5,reason:'First in line'})
   const offer=()=>h.command('waitlist.offer',{serviceId:service.id,tableIds:[table.id]})
   const status=(venue,token,expected=200)=>venue.api('/api/public/queue/status',{token},{as:'',status:expected})
   assert.equal((await offer()).id,first.id)
   const held=(await status(h,first.token)).entry.offer
   await status(restored,first.token,404)
   const firstReply={token:first.token,offerId:held.id,reply:'decline'}
   await restored.api('/api/public/queue/reply',firstReply,{as:'',status:404})
   await h.api('/api/public/queue/reply',firstReply,{as:'',headers:{origin:restored.origin},status:403})
   const declined=await h.api('/api/public/queue/reply',{token:first.token,offerId:held.id,reply:'decline'},{as:''})
   assert.equal(declined.entry.status,'declined')
   assert.equal((await offer()).id,second.id,'Declining releases the exact table')

   await restored.api('/api/restore',{archive:await h.api('/api/backup'),confirm:'RESTORE'})
   const portable=(await status(restored,second.token)).entry
   assert.equal(portable.status,'queued')
   assert.equal(portable.offer,null)
   const restoredEvent=(await restored.api('/api/state')).state.waitlist.find(row=>row.id===second.id).history.at(-1)
   assert.equal(restoredEvent.action,'offer-posted')
   assert.deepEqual(restoredEvent.details.tableIds,[table.id])

   const next=(await status(h,second.token)).entry.offer
   await h.api('/api/public/queue/reply',{token:second.token,offerId:next.id,reply:'accept'},{as:''})
   await h.command('service.close',{serviceId:service.id,reason:'End of shift'})
   assert.equal((await status(h,second.token)).entry.status,'expired')
   await h.command('waitlist.seat',{waitlistId:second.id},{status:409})
   await h.api('/api/public/queue/reply',{token:second.token,offerId:next.id,reply:'accept'},{as:'',status:409})
  }finally{await Promise.all([restored.close(),h.close()])}
 }

 // WAIT-004: service close time shortens the deadline to preserve the full turn and reset
 {
  let now=Date.parse('2026-12-04T18:00:00.000Z')
  const h=await installation({entry:'tests/api/clock-worker.mjs',clock:()=>now})
  try{
   const table=await h.command('table.save',{label:'Dining 2',seats:2,x:60,y:40})
   const service=await h.command('service.save',{name:'Short dinner',startAt:new Date(now).toISOString(),endAt:'2026-12-04T19:50:00.000Z',turnMinutes:90,coverLimit:20,
    turnPolicy:{cleanupMinutes:15,partyTurns:[],tableTurns:{},areaTurns:{}}})
   const proposal=await h.command('proposal.prepare',{kind:'service.publish',plan:{serviceId:service.id},reason:'Open for arrivals'})
   await h.command('proposal.approve',{proposalId:proposal.id})
   const party=await h.command('waitlist.add',publicGuest(service,10))
   await h.command('waitlist.offer',{serviceId:service.id,tableIds:[table.id]})
   const {entry:{offer}}=await h.api('/api/public/queue/status',{token:party.token},{as:''})
   assert.equal(offer.expiresAt,'2026-12-04T18:05:00.000Z')
   now=Date.parse(offer.expiresAt)-1000
   await h.api('/api/public/queue/reply',{token:party.token,offerId:offer.id,reply:'accept'},{as:''})
   const booking=await h.command('waitlist.seat',{waitlistId:party.id,offerId:offer.id})
   assert.equal(booking.endAt,'2026-12-04T19:34:59.000Z')
   assert.equal(booking.cleanupEndAt,'2026-12-04T19:49:59.000Z')
  }finally{await h.close()}
 }
})
