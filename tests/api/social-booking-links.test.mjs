import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {test} from 'node:test'
import {installation,publicGuest,service} from './harness.mjs'

test('DIST-002: owners manage venue-scoped profile links and only stored campaigns are attributed',async()=>{
 const h=await installation(),other=await installation({origin:'https://other-venue.example.test'})
 try{
  const {service:dinner}=await service(h,{tables:1,covers:40})
  const otherDinner=(await service(other,{tables:1,covers:40})).service
  const manager=await h.signIn('manager@example.test','admin')
  const input={channel:'facebook',campaign:'  Patio season  '}
  await h.command('social-link.create',input,{as:manager,status:403})
  await h.command('social-link.create',input,{as:'',status:401})
  await h.command('social-link.create',{...input,channel:'tiktok'},{status:400})
  await h.command('social-link.create',{...input,campaign:' '},{status:400})
  const link=await h.command('social-link.create',input),path='/book?social='+link.id
  assert.deepEqual([link.channel,link.campaign],['facebook','Patio season'])
  assert.match(await (await h.request(path,{as:''})).text(),new RegExp(`data-social-link-id="${link.id}"`))
  assert.equal((await other.request(path,{as:''})).status,410)
  await other.api('/api/public/book',publicGuest(otherDinner,0,{socialLinkId:link.id}),{as:'',status:409})
  await h.command('social-link.revoke',{id:link.id},{as:manager,status:403})
  await h.api('/api/public/book',publicGuest(dinner,0,{socialLinkId:link.id,embedOrigin:'https://example.test'}),{as:'',status:400})

  const booking=publicGuest(dinner,0,{socialLinkId:link.id,channel:'instagram',campaign:'Client claim'})
  const checkout={requestId:randomUUID(),token:randomBytes(32).toString('hex')}
  await h.api('/api/public/booking-holds',{...checkout,booking},{as:''})
  const reservation=(await h.api('/api/public/book',{...booking,checkout},{as:'',status:201})).result
  const later=new Date(Date.parse(dinner.startAt)+120*60000).toISOString()
  const heldBooking=publicGuest(dinner,1,{startAt:later,socialLinkId:link.id})
  const pending={requestId:randomUUID(),token:randomBytes(32).toString('hex')}
  await h.api('/api/public/booking-holds',{...pending,booking:heldBooking},{as:''})
  await h.command('social-link.revoke',{id:link.id})
  const revoked=await h.request(path,{as:''})
  assert.equal(revoked.status,410)
  assert.match(await revoked.text(),/href="\/book">Open the direct booking page/)
  await h.api('/api/public/book',{...heldBooking,checkout:pending},{as:'',status:409})
  await h.api('/api/public/booking-holds',{requestId:randomUUID(),token:randomBytes(32).toString('hex'),booking:heldBooking},{as:'',status:409})
  await h.api('/api/public/booking-holds/abandon',pending,{as:''})
  assert.equal((await h.api('/api/public/book',{...booking,checkout},{as:'',status:201})).result.id,reservation.id)
  await h.api('/api/public/book',publicGuest(dinner,1,{startAt:later,channel:'instagram',campaign:'Client claim'}),{as:'',status:201})
  const {state,actor}=await h.api('/api/state')
  assert.deepEqual(state.bookings.map(b=>b.attribution),[
   {door:'social-link',linkId:link.id,channel:'facebook',campaign:'Patio season'},
   {door:'booking-page'},
  ])
  assert.deepEqual(state.audit.filter(a=>a.subject===link.id).map(a=>[a.action,a.actor]),[
   ['social-link.create',actor.id],['social-link.revoke',actor.id],
  ])
 }finally{await h.close();await other.close()}
})
