import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {installation,service,publicGuest} from './harness.mjs'
import {csvRecords} from './business-fixture.mjs'
import {makePart,ContentVerifier,ArchiveVerifier} from '../../src/modules/portability/format.mjs'

const tokenFrom=url=>new URLSearchParams(url.split('#')[1]).get('token')
const statusPath='/api/public/sms-preferences/status'
const withdrawPath='/api/public/sms-preferences/withdraw'

test("MSG-008: exact-number SMS choices and withdrawal survive guest merges and portable history", async () => {
 // MSG-008: online booking uses explicit SMS choices for the exact number and private withdrawal survives merge and reversal
 {
  const h=await installation()
  try{
   const {service:s}=await service(h,{tables:4,covers:16}),anonymous={as:''}
   const book=async(p,options={})=>(await h.api('/api/public/book',p,{...anonymous,status:201,...options})).result
   const guest=async email=>(await h.api('/api/guests?search='+encodeURIComponent(email))).guests[0]
   const evidence=async guestId=>(await h.api('/api/privacy/access',{guestId})).smsPermissions
   const starts=offset=>new Date(Date.parse(s.startAt)+offset*60000).toISOString()
   const contact={name:'Alex Rowan',phone:'(212) 555-0101'}

   await book(publicGuest(s,0,{reservationSmsConsent:true}),{status:400})
   await book(publicGuest(s,0,{...contact,phone:'+2125550101',reservationSmsConsent:true}),{status:400})
   await book(publicGuest(s,0,{...contact,marketingSmsConsent:'true'}),{status:400})
   const ordinary=await book(publicGuest(s,0,contact))
   const alex=await guest('guest0@example.test')
   assert.equal(ordinary.smsPreferencesUrl,undefined)
   assert.deepEqual(await evidence(alex.id),[],'Booking with a phone grants neither SMS purpose')

   const both={reservationSmsConsent:true,marketingSmsConsent:true}
   const payload=publicGuest(s,0,{...contact,...both,startAt:starts(90)})
   const checkout={requestId:randomUUID(),token:randomBytes(32).toString('hex')}
   const hold=await h.api('/api/public/booking-holds',{...checkout,booking:payload},anonymous)
   assert.equal(hold.status,'active')
   assert.deepEqual(await evidence(alex.id),[],'A hold grants neither purpose')
   const opted=await book({...payload,checkout}),token=tokenFrom(opted.smsPreferencesUrl)
   const storedCheckout=await h.db.prepare('SELECT result FROM pm_booking_holds WHERE booking_id=?').bind(opted.id).first('result')
   assert.ok(!storedCheckout.includes(token),'Saved checkout recovery contains no preferences bearer')
   const recovered=await h.api('/api/public/booking-holds/status',checkout,anonymous)
   assert.ok(recovered.result.smsPreferencesUrl===opted.smsPreferencesUrl,'The authorized checkout recovers its original preferences link')
   const replay=await book({...payload,checkout})
   assert.ok(replay.smsPreferencesUrl===opted.smsPreferencesUrl,'Booking replay neither issues another link nor changes permission')
   const grants=await evidence(alex.id)
   assert.deepEqual(grants.map(row=>[row.phone,row.purpose,row.booking_id,row.policy]),[
    ['+12125550101','marketing',opted.id,'booking-sms-v1'],['+12125550101','reservation',opted.id,'booking-sms-v1'],
   ])
   assert.ok(grants.every(row=>Number.isFinite(Date.parse(row.granted_at))))
   const expected={phoneEnding:'0101',reservation:'granted',marketing:'granted'}
   assert.deepEqual(await h.api(statusPath,{token},anonymous),expected)
   await h.api(statusPath,{token:randomBytes(32).toString('hex'),bookingId:opted.id},{...anonymous,status:404})
   await h.api(withdrawPath,{token,purpose:'marketing'},{...anonymous,headers:{origin:'https://elsewhere.example.test'},status:403})
   const foreign=await installation({origin:'https://another-venue.example.test'})
   try{await foreign.api(statusPath,{token},{as:'',status:404})}finally{await foreign.close()}

   const duplicate=await book(publicGuest(s,1,{...contact,...both,phone:'+1 212 555 0101'}))
   const duplicateGuest=await guest('guest1@example.test')
   const household=await book(publicGuest(s,2,{...both,phone:contact.phone}))
   const changed=await book(publicGuest(s,0,{...contact,startAt:starts(120),phone:'+1 212 555 0199',marketingSmsConsent:true}))
   const changedToken=tokenFrom(changed.smsPreferencesUrl)
   assert.deepEqual(await h.api(statusPath,{token:changedToken},anonymous),{phoneEnding:'0199',reservation:'unrecorded',marketing:'granted'})
   const profile=await guest('guest0@example.test')
   assert.equal(profile.phone,contact.phone,'The booking phone can differ from the profile phone')
   assert.deepEqual(profile.smsPermissions.map(row=>[row.phone,row.purpose,row.status]),[
    ['+12125550101','marketing','granted'],['+12125550101','reservation','granted'],['+12125550199','marketing','granted'],
   ])

   const mergePath='/api/guests/merge-preview?guestId='+duplicateGuest.id+'&duplicateId='+alex.id
   const mergePayload={guestId:duplicateGuest.id,duplicateId:alex.id,confirm:'MERGE'}
   const beforeWithdrawal=await h.api(mergePath)
   const stopped={...expected,marketing:'withdrawn'}
   assert.deepEqual(await h.api(withdrawPath,{token,purpose:'marketing'},anonymous),stopped)
   assert.deepEqual(await h.api(withdrawPath,{token,purpose:'marketing'},anonymous),stopped,'Withdrawal is idempotent')
   assert.deepEqual((await evidence(alex.id)).filter(row=>row.withdrawn_at).map(row=>[row.phone,row.purpose,row.withdrawal_source]),[['+12125550101','marketing','guest-preferences']])
   assert.deepEqual(await h.api(statusPath,{token:tokenFrom(duplicate.smsPreferencesUrl)},anonymous),expected)

   await h.command('guest.merge',{...mergePayload,review:beforeWithdrawal.review},{status:409})
   const merge=await h.api(mergePath)
   assert.deepEqual(merge.smsPermissions.find(row=>row.profileId===duplicateGuest.id&&row.purpose==='marketing'),{
    profileId:duplicateGuest.id,phone:'+12125550101',purpose:'marketing',status:'granted',afterStatus:'withdrawn',
   })
   const merged=await h.command('guest.merge',{...mergePayload,review:merge.review})
   for(const url of [opted.smsPreferencesUrl,duplicate.smsPreferencesUrl]){
    assert.deepEqual(await h.api(statusPath,{token:tokenFrom(url)},anonymous),stopped,'The survivor cannot restore marketing')
   }
   assert.deepEqual(await h.api(statusPath,{token:tokenFrom(household.smsPreferencesUrl)},anonymous),expected,'An unrelated household profile is separate')
   assert.equal((await h.api(statusPath,{token:changedToken},anonymous)).marketing,'granted','The withdrawal applies only to the exact number')
   const aliasBooking=await book(publicGuest(s,0,{...contact,startAt:starts(150),phone:'+1 212 555 0199',reservationSmsConsent:true}))
   const aliasToken=tokenFrom(aliasBooking.smsPreferencesUrl)
   assert.ok((await evidence(alex.id)).some(row=>row.booking_id===aliasBooking.id),'Opt-in using the alias email stays with the original contact')
   assert.ok(!(await evidence(duplicateGuest.id)).some(row=>row.booking_id===aliasBooking.id))
   const reverse=await h.api('/api/guests/unmerge-preview?mergeId='+merged.id)
   await h.command('guest.unmerge',{mergeId:merged.id,review:reverse.review,confirm:'UNMERGE'})
   assert.deepEqual(await h.api(statusPath,{token:tokenFrom(duplicate.smsPreferencesUrl)},anonymous),stopped,'Reversing the merge preserves the withdrawal')
   assert.deepEqual(await h.api(statusPath,{token:aliasToken},anonymous),{phoneEnding:'0199',marketing:'granted',reservation:'granted'})
   assert.deepEqual(await h.api(withdrawPath,{token:aliasToken,purpose:'reservation'},anonymous),{
    phoneEnding:'0199',marketing:'granted',reservation:'withdrawn',
   })
   const later=await book(publicGuest(s,1,{...contact,marketingSmsConsent:true,startAt:starts(90)}))
   assert.deepEqual(await h.api(statusPath,{token:tokenFrom(later.smsPreferencesUrl)},anonymous),stopped,'Booking again cannot undo a withdrawal')
  }finally{await h.close()}
 }

 // MSG-008: a backup retains inert SMS evidence while credentials and erased contacts stay private
 {
  const h=await installation()
  try{
   const {service:s}=await service(h),p=publicGuest(s,0,{
    startAt:new Date(Date.parse(s.startAt)+90*60_000).toISOString(),
    phone:'212-555-0158',reservationSmsConsent:true,marketingSmsConsent:true,
   })
   await h.api('/api/public/book',publicGuest(s,0,{phone:'212-555-0102'}),{as:'',status:201})
   const book=(await h.api('/api/public/book',p,{as:'',status:201})).result,token=tokenFrom(book.smsPreferencesUrl)
   const guestId=(await h.api('/api/guests')).guests[0].id
   await h.api(withdrawPath,{token,purpose:'marketing'},{as:''})
   const csvPath='/api/business-export/guest-sms-permissions.csv'
   const csv=async target=>csvRecords(await (await target.request(csvPath)).text()).map(row=>JSON.parse(row.data_json))
   const sourceRows=await csv(h)
   assert.deepEqual(sourceRows,(await h.api('/api/privacy/access',{guestId})).smsPermissions.map(row=>({guest_id:guestId,...row})))
   const manager=await h.signIn('manager@example.test','admin')
   assert.equal((await h.request(csvPath,{as:manager})).status,403)
   assert.equal((await h.request(csvPath,{as:''})).status,401)
   const archive=await h.api('/api/backup'),items=archive.filter(p=>p.kind==='part').flatMap(p=>p.items)
   assert.ok(!JSON.stringify(archive).includes(token),'The bearer stays out of the archive')
   assert.ok(archive[0].excludedTables.includes('pm_guest_sms_links'))
   assert.ok(!items.some(item=>item.table==='pm_guest_sms_links'))
   const restored=await installation()
   try{
    const invalid=structuredClone(archive),part=invalid.find(line=>line.items?.some(item=>item.table==='pm_guest_sms_permissions'))
    part.items.find(item=>item.table==='pm_guest_sms_permissions').row.booking_id=randomUUID()
    Object.assign(part,await makePart(part.index,part.items))
    const content=new ContentVerifier(invalid[0]),integrity=new ArchiveVerifier(invalid[0])
    for(const line of invalid.slice(1,-1)){
     integrity.add(line)
     for(const item of line.items)content.add(item)
    }
    invalid.at(-1).contentHash=content.digest();invalid.at(-1).archiveHash=integrity.digest()
    const refused=await restored.api('/api/restore',{archive:invalid,confirm:'RESTORE'},{status:400})
    assert.match(refused.error,/invalid guest text permission evidence/)
    await restored.api('/api/restore',{archive,confirm:'RESTORE'})
    assert.deepEqual(await csv(restored),sourceRows.map(row=>({...row,historical:1})),'Restore retains every consent field and marks the evidence historical')
    await restored.api(statusPath,{token},{as:'',status:404})
   }finally{await restored.close()}
   await h.command('guest.erase',{guestId,confirm:'ERASE'})
   await h.api(statusPath,{token},{as:'',status:404})
   await h.api(withdrawPath,{token,purpose:'reservation'},{as:'',status:404})
   await h.api('/api/public/book',publicGuest(s,1,{phone:p.phone,marketingSmsConsent:true}),{as:'',status:409})
   assert.deepEqual((await h.api('/api/privacy/access',{guestId})).smsPermissions,[])
   assert.ok(!JSON.stringify(await h.api('/api/backup')).includes('+12125550158'),'No SMS contact is retained after erasure')
   assert.deepEqual(await csv(h),[])
  }finally{await h.close()}
 }
})
