import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {installation,publicGuest,service} from './harness.mjs'
import {feedbackFixture} from './feedback-fixture.mjs'
import {csvRecords} from './business-fixture.mjs'
import {makePart,ContentVerifier,ArchiveVerifier} from '../../src/modules/portability/format.mjs'

const issue='return-offer.issue',redeem='return-offer.redeem'
const localDate=(at,timezone='Australia/Brisbane')=>new Intl.DateTimeFormat('en-CA',{timeZone:timezone,dateStyle:'short'}).format(new Date(at))
const history=async(h,guestId,query='')=>(await h.api('/api/guests?search='+query)).returnOfferHistory[guestId]
const readCsv=async h=>csvRecords(await (await h.request('/api/business-export/return-offers.csv')).text()).map(row=>JSON.parse(row.data_json))

test("CRM-006 issue and redeem a recovery perk once within the venue-local expiry", async () => {
 // CRM-006 managers issue a recovery perk in Guest History and only one attended return redemption succeeds
 {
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
   const auditPath='/api/audit?subject='+offer.id
   const {rows}=await h.api(auditPath,undefined,{as:manager})
   assert.equal(rows.length,2)
   assert.deepEqual(rows.map(row=>row.action),[redeem,issue])
   assert.equal(rows[0].changes[0].before.perk,perk)
   assert.deepEqual(rows[0].changes[0].after.redemption,saved.redemption)
   assert.equal(rows[1].changes[0].before,null)
   assert.deepEqual((await h.api(auditPath,undefined,{as:member})).rows,[])
   assert.ok(!(await h.api('/api/state',undefined,{as:member})).state.audit.some(row=>row.subject===offer.id))
   assert.equal(h.messages.length,messageCount,'Issuing and redeeming never sends a message or changes permission')
   await assertPortability(h,saved,other)
  }finally{await h.close()}
 }

 // CRM-006 expiry includes the named venue date and changes at venue midnight
 {
  const day='2030-01-04'
  // The owner signs in on the service day, so the midnight check is inside the session.
  let now=Date.parse(day+'T00:00:00Z')
  const h=await installation({entry:'tests/api/clock-worker.mjs',clock:()=>now})
  try{
   const f=await service(h,{day})
   const booking=(await h.api('/api/public/book',publicGuest(f.service,0),{as:'',status:201})).result
   const {guestId}=(await h.api('/api/state')).state.bookings.find(b=>b.id===booking.id)
   const expiresOn=localDate(booking.startAt),midnight=Date.parse(expiresOn+'T00:00:00+10:00')+86_400_000
   const payload={guestId,perk:'Complimentary starter',expiresOn}
   const valid=await h.command(issue,payload),expired=await h.command(issue,{...payload,perk:'Complimentary dessert'})
   now+=1000
   const seating=await h.command('booking.stage',{bookingId:booking.id,stage:'seated'})
   now+=1000
   const afterSeating=await h.command(issue,{...payload,perk:'Complimentary coffee'})
   assert.ok(booking.startAt>afterSeating.issuedAt,'The scheduled start is still in the future')
   assert.deepEqual((await history(h,guestId)).offers.find(o=>o.id===afterSeating.id).bookings,[])
   await h.command(redeem,{guestId,offerId:afterSeating.id,bookingId:booking.id},{status:409})
   now+=1000
   const correction=await h.command('booking.stage',{bookingId:booking.id,correctsEventId:seating.event.id,reason:'Review the seating observation'})
   await h.command('booking.stage',{bookingId:booking.id,correctsEventId:correction.event.id,reason:'Confirm the original seating time'})
   await h.command('booking.status',{bookingId:booking.id,status:'completed'})
   assert.deepEqual((await history(h,guestId)).offers.find(o=>o.id===afterSeating.id).bookings,[])
   await h.command(redeem,{guestId,offerId:afterSeating.id,bookingId:booking.id},{status:409})
   now=midnight-1
   await h.command(redeem,{guestId,offerId:valid.id,bookingId:booking.id})
   now=midnight
   assert.equal((await history(h,guestId)).offers.find(o=>o.id===expired.id).status,'expired')
   await h.command(redeem,{guestId,offerId:expired.id,bookingId:booking.id},{status:409})
   await h.command(issue,payload,{status:400})
  }finally{await h.close()}
 }
})

async function assertPortability(h,offer,other){
 const copy=await installation(),refused=await installation()
 try{
  await refused.command(redeem,{guestId:offer.guestId,offerId:offer.id,bookingId:offer.redemption.bookingId},{status:404})
  assert.deepEqual(await readCsv(refused),[])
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

test("CRM-006 restore redemption history after guest splits and across the additive migrations", async () => {
 // CRM-006 reviewed guest splits preserve redeemed offer history without reviving redemption
 {
  const h=await installation(),restored=await installation()
  try{
   const f=await feedbackFixture(h,{count:1}),original=f.bookings[0]
   await h.api('/api/public/feedback/submit',{token:f.tokens[0],rating:1,comment:'Please follow up'},{as:''})
   const startAt=new Date(Date.parse(original.startAt)+60*60_000).toISOString()
   const {id:bookingId}=(await h.api('/api/public/book',publicGuest(f.service,0,{startAt}),{as:'',status:201})).result
   const guest=(await h.api('/api/guests?search=guest0')).guests[0]
   const csv='guest_id,name,email,phone,notes,visit_date,party_size,visit_status\noffer-duplicate,'+[guest.name,guest.email,'','','','',''].join(',')+'\n'
   const {fingerprint}=(await h.api('/api/import/dry-run',{csv})).result
   await h.api('/api/import/apply',{csv,confirm:fingerprint})
   const {id:guestId}=(await h.api('/api/guests?search=guest0')).guests.find(g=>g.id!==guest.id)
   const offer=await h.command(issue,{guestId,perk:'Complimentary appetizer',expiresOn:localDate(startAt)})
   await h.command('booking.status',{bookingId,status:'seated'})
   const {review}=await h.api('/api/guests/merge-preview?guestId='+guestId+'&duplicateId='+guest.id)
   const {id:mergeId}=await h.command('guest.merge',{guestId,duplicateId:guest.id,review,confirm:'MERGE'})
   const open=await h.command(issue,{guestId,perk:'Complimentary dessert',expiresOn:localDate(startAt),recoveryId:f.visits[0].id})
   await h.command(redeem,{guestId,offerId:offer.id,bookingId})

   const undo=await h.api('/api/guests/unmerge-preview?mergeId='+mergeId)
   await h.command('guest.unmerge',{mergeId,review:undo.review,confirm:'UNMERGE'})
   assert.equal((await h.api('/api/state')).state.bookings.find(b=>b.id===bookingId).guestId,guest.id)
   assert.deepEqual((await history(h,guest.id)).offers,[])
   assert.deepEqual((await history(h,guestId)).recoveryCases,[])
   const subject=(await h.api('/api/privacy/access',{guestId})).returnOffers.find(r=>r.id===offer.id)
   assert.equal(subject.booking_id,null)
   assert.ok(subject.redeemed_at)
   assert.equal((await h.api('/api/privacy/access',{guestId})).returnOffers.find(r=>r.id===open.id).recovery_id,null)
   await h.command(redeem,{guestId,offerId:open.id,bookingId},{status:404})
   const thirdProfile=csv.replace('offer-duplicate','offer-third-profile')
   const thirdPreview=(await h.api('/api/import/dry-run',{csv:thirdProfile})).result
   await h.api('/api/import/apply',{csv:thirdProfile,confirm:thirdPreview.fingerprint})
   const thirdId=(await h.api('/api/guests?search=guest0')).guests.find(g=>g.id!==guest.id&&g.id!==guestId).id
   const thirdReview=await h.api('/api/guests/merge-preview?guestId='+thirdId+'&duplicateId='+guest.id)
   await h.command('guest.merge',{guestId:thirdId,duplicateId:guest.id,review:thirdReview.review,confirm:'MERGE'})
   assert.equal((await h.api('/api/state')).state.bookings.find(b=>b.id===bookingId).guestId,thirdId)
   await restored.api('/api/restore',{archive:await h.api('/api/backup'),confirm:'RESTORE'})
   assert.deepEqual(await readCsv(restored),await readCsv(h))
   assert.equal((await history(restored,guestId)).offers.find(o=>o.id===offer.id).redemption.bookingId,bookingId)
   await restored.command(redeem,{guestId,offerId:offer.id,bookingId},{status:409})
   await h.command('guest.erase',{guestId:thirdId,confirm:'ERASE'})
   assert.deepEqual(await readCsv(h),[])
   const erased=JSON.stringify(await h.api('/api/backup'))
   assert.ok(!erased.includes('Complimentary appetizer'))
   assert.ok(!erased.includes('Complimentary dessert'))
  }finally{await restored.close();await h.close()}
 }

 // CRM-006 restores a backup from before the additive return-offer migration
 {
  const before='0059_return_offers.sql'
  const source=await installation({migrationHistory:{before}}),destination=await installation({migrationHistory:{}})
  try{
   const {migrations}=JSON.parse(await readFile('management/integration/deployment-spec.json','utf8'))
   const names=migrations.filter(file=>file.binding==='DB').map(file=>file.name)
   const returnOffersMigration=names.indexOf(before)
   assert.ok(returnOffersMigration>0)
   const earlier=names.slice(0,returnOffersMigration)
   const f=await service(source)
   const booking=(await source.api('/api/public/book',publicGuest(f.service,0),{as:'',status:201})).result
   const archive=await source.api('/api/backup')
   assert.deepEqual(archive[0].migrations,earlier)
   assert.ok(!archive[0].tables.some(table=>table.name==='pm_return_offers'))
   const {result}=await destination.api('/api/restore',{archive,confirm:'RESTORE'})
   // The older archive predates bearer denials. Installer grants stay local.
   assert.deepEqual(result.bridged.tables.toSorted(),['agent_door_access_revocations','agent_door_retired_refs','pm_guest_sms_permissions','pm_pos_check_splits','pm_pos_checks','pm_pos_match_events','pm_return_offers'])
   assert.equal((await destination.db.prepare('SELECT COUNT(*) AS n FROM agent_door_access_revocations').first()).n,0)
   assert.equal((await destination.db.prepare('SELECT COUNT(*) AS n FROM agent_door_installer_grants').first()).n,0)
   assert.deepEqual(result.bridged.columns,{agent_door_agents:['tombstone'],agent_door_calls:['expires_at'],rer_dependency_installation:['keys_sealed','key_ids']})
   assert.deepEqual((await destination.api('/api/state')).state.bookings,(await source.api('/api/state')).state.bookings)
   const {guestId}=(await destination.api('/api/state')).state.bookings.find(b=>b.id===booking.id)
   assert.deepEqual((await history(destination,guestId)).offers,[])
  }finally{await source.close();await destination.close()}
 }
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
