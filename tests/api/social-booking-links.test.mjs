import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {test} from 'node:test'
import {installation,publicGuest,service} from './harness.mjs'
import {csvRecords} from './business-fixture.mjs'
import {makePart,ContentVerifier,ArchiveVerifier} from '../../src/modules/portability/format.mjs'

test("DATA-003 / DIST-002 manage venue-scoped links and restore campaign attribution with integrity checks", async () => {
 // DIST-002: owners manage venue-scoped profile links and only stored campaigns are attributed
 {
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
   await other.api('/api/public/book',publicGuest(otherDinner,0,{socialLinkId:link.id}),{as:'',status:410})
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
   assert.equal((await h.api('/api/public/booking-holds/status',pending,{as:''})).status,'abandoned')
   await h.api('/api/public/book',{...heldBooking,checkout:pending},{as:'',status:410})
   await h.api('/api/public/booking-holds',{...pending,booking:heldBooking},{as:'',status:410})
   await h.api('/api/public/booking-holds',{requestId:randomUUID(),token:randomBytes(32).toString('hex'),booking:heldBooking},{as:'',status:410})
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
 }

 // DATA-003 / DIST-002: social links and reservation attribution round-trip, with broken attribution refused atomically
 {
  const h=await installation(),restored=await installation({origin:'https://restored-venue.example.test'})
  try{
   const {service:dinner}=await service(h,{tables:1,covers:40})
   const active=await h.command('social-link.create',{channel:'instagram',campaign:'Weekend dining'})
   const link=await h.command('social-link.create',{channel:'facebook',campaign:'Patio season'})
   const booking=(await h.api('/api/public/book',publicGuest(dinner,0,{socialLinkId:link.id}),{as:'',status:201})).result
   const revoked=await h.command('social-link.revoke',{id:link.id})
   const attribution={door:'social-link',linkId:link.id,channel:link.channel,campaign:link.campaign}
   const readCsv=async(venue,kind)=>csvRecords(await (await venue.request('/api/business-export/'+kind+'.csv')).text())
   const links=await readCsv(h,'social-booking-links')
   assert.deepEqual(links.map(row=>JSON.parse(row.data_json)),[active,revoked])
   const bookings=await readCsv(h,'bookings')
   assert.deepEqual(JSON.parse(bookings.find(row=>row.id===booking.id).attribution_json),attribution)

   const archive=await h.api('/api/backup')
   const invalid=structuredClone(archive)
   const row=invalid.slice(1,-1).flatMap(part=>part.items).find(item=>item.table==='pm_state').row
   const state=JSON.parse(row.data)
   state.socialBookingLinks=state.socialBookingLinks.filter(value=>value.id!==link.id)
   row.data=JSON.stringify(state)
   const content=new ContentVerifier(invalid[0]),integrity=new ArchiveVerifier(invalid[0])
   for(let i=1;i<invalid.length-1;i++){
    invalid[i]=await makePart(invalid[i].index,invalid[i].items)
    integrity.add(invalid[i])
    for(const item of invalid[i].items)content.add(item)
   }
   invalid.at(-1).contentHash=content.digest()
   invalid.at(-1).archiveHash=integrity.digest()
   await restored.api('/api/restore',{archive:invalid,confirm:'RESTORE'},{status:400})
   assert.equal((await restored.api('/api/state')).state.bookings.length,0)
   assert.deepEqual(await readCsv(restored,'social-booking-links'),[])

   await restored.api('/api/restore',{archive,confirm:'RESTORE'})
   const after=(await restored.api('/api/state')).state
   assert.deepEqual(after.socialBookingLinks,[active,revoked])
   assert.deepEqual(after.bookings.find(value=>value.id===booking.id).attribution,attribution)
   assert.deepEqual(await readCsv(restored,'social-booking-links'),links)
   assert.deepEqual(await readCsv(restored,'bookings'),bookings)
   assert.equal((await restored.request('/book?social='+active.id,{as:''})).status,200)
   assert.equal((await restored.request('/book?social='+revoked.id,{as:''})).status,410)
  }finally{await h.close();await restored.close()}
 }
})
