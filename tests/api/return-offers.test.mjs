import {test} from 'node:test'
import assert from 'node:assert/strict'
import {installation,publicGuest,service} from './harness.mjs'
import {feedbackFixture} from './feedback-fixture.mjs'
import {csvRecords} from './business-fixture.mjs'
import {makePart,ContentVerifier,ArchiveVerifier} from '../../src/modules/portability/format.mjs'

const issue='return-offer.issue',redeem='return-offer.redeem'
const localDate=(at,timezone='Australia/Brisbane')=>new Intl.DateTimeFormat('en-CA',{timeZone:timezone,dateStyle:'short'}).format(new Date(at))
const history=async(h,guestId,query='')=>(await h.api('/api/guests?search='+query)).returnOfferHistory[guestId]
const readCsv=async h=>csvRecords(await (await h.request('/api/business-export/return-offers.csv')).text()).map(row=>JSON.parse(row.data_json))

test('CRM-006 managers issue a recovery perk in Guest History and only one attended return redemption succeeds',async()=>{
 const h=await installation()
 try{
  const f=await feedbackFixture(h)
  for(const token of f.tokens)await h.api('/api/public/feedback/submit',{token,rating:1,comment:'Please follow up'},{as:''})
  const [original,other]=f.bookings,guestId=original.guestId
  const returnAt=new Date(Date.parse(original.startAt)+60*60_000).toISOString()
  const returnBooking=(await h.api('/api/public/book',publicGuest(f.service,0,{startAt:returnAt}),{as:'',status:201})).result
  const manager=await h.signIn('return-offer-manager@example.test','admin'),member=await h.signIn('return-offer-reader@example.test')
  const perk='Complimentary dessert for two',payload={guestId,perk,expiresOn:localDate(returnAt),recoveryId:f.visits[0].id}
  const messageCount=h.messages.length
  await h.command(issue,payload,{as:'',status:401})
  await h.command(issue,payload,{as:member,status:403})
  await h.command(issue,payload,{as:manager,headers:{origin:'https://foreign.example'},status:403})
  await h.command(issue,{...payload,recoveryId:f.visits[1].id},{as:manager,status:404})
  await h.command(issue,{...payload,expiresOn:'2026-02-30'},{as:manager,status:400})
  const offer=await h.command(issue,payload,{as:manager})
  const listed=await history(h,guestId,'guest0')
  assert.deepEqual(listed.offers,[{...offer,bookings:[]}])
  assert.equal(listed.recoveryCases[0].id,payload.recoveryId)
  assert.deepEqual((await history(h,other.guestId,'guest1')).offers,[])
  assert.equal((await h.api('/api/guests?search=guest0',undefined,{as:member})).returnOfferHistory,undefined)
  await h.api('/api/guests?search=guest0',undefined,{as:'',status:401})
  const redemption={guestId,offerId:offer.id,bookingId:returnBooking.id}
  await h.command(redeem,{...redemption,bookingId:other.id},{as:manager,status:404})
  await h.command(redeem,{...redemption,bookingId:original.id},{as:manager,status:409})
  await h.command(redeem,redemption,{as:manager,status:409})
  await h.command('booking.status',{bookingId:returnBooking.id,status:'seated'})
  assert.deepEqual((await history(h,guestId)).offers[0].bookings.map(b=>b.id),[returnBooking.id])
  await h.command(redeem,redemption,{as:member,status:403})
  const attempts=await Promise.all([h.cookie,manager].map(as=>h.request('/api/commands',{method:'POST',body:{command:redeem,payload:redemption},as})))
  assert.deepEqual(attempts.map(r=>r.status).sort(),[200,409])
  const saved=(await history(h,guestId)).offers[0]
  assert.equal(saved.status,'redeemed')
  assert.equal(saved.redemption.bookingId,returnBooking.id)
  assert.equal(saved.redemption.visitAt,returnAt)
  assert.ok(saved.redemption.at&&saved.redemption.by)
  assert.deepEqual(saved.bookings,[])
  await h.command(redeem,redemption,{as:manager,status:409})
  assert.equal(h.messages.length,messageCount,'Issuing and redeeming never sends a message or changes permission')
  await assertPortability(h,saved,other)
 }finally{await h.close()}
})

test('CRM-006 expiry includes the named venue date and changes at venue midnight',async()=>{
 let now=Date.now()
 const h=await installation({entry:'tests/api/clock-worker.mjs',clock:()=>now})
 try{
  const f=await service(h)
  const booking=(await h.api('/api/public/book',publicGuest(f.service,0),{as:'',status:201})).result
  const {guestId}=(await h.api('/api/state')).state.bookings.find(b=>b.id===booking.id)
  const expiresOn=localDate(booking.startAt),midnight=Date.parse(expiresOn+'T00:00:00+10:00')+86_400_000
  const payload={guestId,perk:'Complimentary starter',expiresOn}
  const valid=await h.command(issue,payload),expired=await h.command(issue,{...payload,perk:'Complimentary dessert'})
  await h.command('booking.status',{bookingId:booking.id,status:'seated'})
  await h.command('booking.status',{bookingId:booking.id,status:'completed'})
  now=midnight-1
  await h.command(redeem,{guestId,offerId:valid.id,bookingId:booking.id})
  now=midnight
  assert.equal((await history(h,guestId)).offers.find(o=>o.id===expired.id).status,'expired')
  await h.command(redeem,{guestId,offerId:expired.id,bookingId:booking.id},{status:409})
  await h.command(issue,payload,{status:400})
 }finally{await h.close()}
})

async function assertPortability(h,offer,other){
 const copy=await installation(),refused=await installation()
 try{
  const access=await h.api('/api/privacy/access',{guestId:offer.guestId})
  assert.deepEqual(access.returnOffers.map(row=>row.id),[offer.id])
  assert.deepEqual((await h.api('/api/privacy/access',{guestId:other.guestId})).returnOffers,[])
  const csv=await readCsv(h)
  assert.equal(csv[0].booking_id,offer.redemption.bookingId)
  assert.equal(csv[0].recovery_id,offer.recoveryId)
  const archive=await h.api('/api/backup')
  await copy.api('/api/restore',{archive,confirm:'RESTORE'})
  assert.deepEqual(await readCsv(copy),csv)
  assert.deepEqual((await history(copy,offer.guestId)).offers,[offer])
  await copy.command(redeem,{guestId:offer.guestId,offerId:offer.id,bookingId:offer.redemption.bookingId},{status:409})

  const altered=structuredClone(archive),content=new ContentVerifier(altered[0]),integrity=new ArchiveVerifier(altered[0])
  for(let i=1;i<altered.length-1;i++){
   const part=altered[i],row=part.items.find(item=>item.table==='pm_return_offers')?.row
   if(row)row.booking_id=other.id
   altered[i]=await makePart(part.index,part.items)
   integrity.add(altered[i])
   for(const item of part.items)content.add(item)
  }
  altered.at(-1).contentHash=content.digest()
  altered.at(-1).archiveHash=integrity.digest()
  await refused.api('/api/restore',{archive:altered,confirm:'RESTORE'},{status:400})
  assert.deepEqual(await readCsv(refused),[])

  await h.command('guest.erase',{guestId:offer.guestId,confirm:'ERASE'})
  assert.deepEqual(await readCsv(h),[])
  const later=await h.api('/api/backup')
  assert.ok(!JSON.stringify(later).includes(offer.perk))
  await refused.api('/api/restore',{archive,journal:later,confirm:'RESTORE'},{status:400})
 }finally{await copy.close();await refused.close()}
}

test('CRM-006 reviewed guest splits preserve redeemed offer history without reviving redemption',async()=>{
 const h=await installation(),restored=await installation()
 try{
  const f=await feedbackFixture(h,{count:1}),original=f.bookings[0]
  await h.api('/api/public/feedback/submit',{token:f.tokens[0],rating:1,comment:'Please follow up'},{as:''})
  const startAt=new Date(Date.parse(original.startAt)+60*60_000).toISOString()
  const {id:bookingId}=(await h.api('/api/public/book',publicGuest(f.service,0,{startAt}),{as:'',status:201})).result
  await h.command('booking.status',{bookingId,status:'seated'})
  const guest=(await h.api('/api/guests?search=guest0')).guests[0]
  const csv='guest_id,name,email,phone,notes,visit_date,party_size,visit_status\noffer-duplicate,'+[guest.name,guest.email,'','','','',''].join(',')+'\n'
  const {fingerprint}=(await h.api('/api/import/dry-run',{csv})).result
  await h.api('/api/import/apply',{csv,confirm:fingerprint})
  const {id:guestId}=(await h.api('/api/guests?search=guest0')).guests.find(g=>g.id!==guest.id)
  const {review}=await h.api('/api/guests/merge-preview?guestId='+guestId+'&duplicateId='+guest.id)
  const {id:mergeId}=await h.command('guest.merge',{guestId,duplicateId:guest.id,review,confirm:'MERGE'})
  const offer=await h.command(issue,{guestId,perk:'Complimentary appetizer',expiresOn:localDate(startAt),recoveryId:f.visits[0].id})
  const open=await h.command(issue,{guestId,perk:'Complimentary dessert',expiresOn:localDate(startAt),recoveryId:f.visits[0].id})
  await h.command(redeem,{guestId,offerId:offer.id,bookingId})

  const undo=await h.api('/api/guests/unmerge-preview?mergeId='+mergeId)
  await h.command('guest.unmerge',{mergeId,review:undo.review,confirm:'UNMERGE'})
  assert.equal((await h.api('/api/state')).state.bookings.find(b=>b.id===bookingId).guestId,guest.id)
  assert.deepEqual((await history(h,guest.id)).offers,[])
  assert.deepEqual((await history(h,guestId)).recoveryCases,[])
  const subject=(await h.api('/api/privacy/access',{guestId})).returnOffers.find(r=>r.id===offer.id)
  assert.equal(subject.booking_id,null)
  assert.equal(subject.recovery_id,null)
  assert.ok(subject.redeemed_at)
  await h.command(redeem,{guestId,offerId:open.id,bookingId},{status:404})
  await restored.api('/api/restore',{archive:await h.api('/api/backup'),confirm:'RESTORE'})
  assert.deepEqual(await readCsv(restored),await readCsv(h))
  assert.equal((await history(restored,guestId)).offers.find(o=>o.id===offer.id).redemption.bookingId,bookingId)
  await restored.command(redeem,{guestId,offerId:offer.id,bookingId},{status:409})
  await h.command('guest.erase',{guestId:guest.id,confirm:'ERASE'})
  assert.deepEqual(await readCsv(h),[])
 }finally{await restored.close();await h.close()}
})

test('CRM-006 undoing an import cannot remove a later manager-issued offer',async()=>{
 const h=await installation()
 try{
  const csv='guest_id,name,email,phone,notes,visit_date,party_size,visit_status\noffer-import,Robin Smith,robin@example.test,,,,,\n'
  const {fingerprint}=(await h.api('/api/import/dry-run',{csv})).result
  const {job}=(await h.api('/api/import/apply',{csv,confirm:fingerprint})).result
  const {id:guestId}=(await h.api('/api/guests?search=robin')).guests[0]
  const timezone=(await h.api('/api/state')).state.venue.timezone
  const offer=await h.command(issue,{guestId,perk:'Complimentary appetizer',expiresOn:localDate(Date.now(),timezone)})
  await h.api('/api/import/undo',{jobId:job.id,confirm:'UNDO',fingerprint},{status:409})
  assert.equal((await history(h,guestId)).offers[0].id,offer.id)
 }finally{await h.close()}
})
