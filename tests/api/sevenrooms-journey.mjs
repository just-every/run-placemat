import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {installation} from './harness.mjs'
import {sevenRoomsReconciliation} from './sevenrooms-reconciliation.mjs'

const route='/api/import/sevenrooms'
export const orchardArrival='2026-12-11T23:00:00.000Z'
export const orchardFixtures=async()=>({
 sourceVenue:'Orchard & Tide',
 clients:await readFile(new URL('../../fixtures/sevenrooms/clients.csv',import.meta.url),'utf8'),
 reservations:await readFile(new URL('../../fixtures/sevenrooms/reservations.csv',import.meta.url),'utf8'),
})

export async function prepareOrchard(command){
 await command('venue.update',{name:'Orchard & Tide',timezone:'America/New_York'})
 const tables=[]
 for(let i=0;i<4;i++)tables.push(await command('table.save',{label:`T${i+1}`,seats:4,x:20+i*20,y:35}))
 const draft=await command('service.save',{name:'Dinner',startAt:orchardArrival,endAt:'2026-12-12T03:00:00.000Z',turnMinutes:90,coverLimit:30})
 const proposal=await command('proposal.prepare',{kind:'service.publish',plan:{serviceId:draft.id},reason:'Orchard & Tide service before move-in'})
 await command('proposal.approve',{proposalId:proposal.id})
 return {service:draft,tables}
}

export function checkReceipt(result){
 assert.deepEqual(result.counts,{
  clients:{exported:324,carried:320,notCarried:4},
  reservations:{exported:653,carried:647,notCarried:6},
 })
 assert.deepEqual(result.uncarried.filter(r=>r.entity==='clients').map(r=>r.code).sort(),['DUPLICATE_ROW','INACTIVE_CLIENT','INACTIVE_CLIENT','OTHER_VENUE'])
 assert.deepEqual(result.uncarried.filter(r=>r.entity==='reservations').map(r=>r.code).sort(),
  ['ALLOCATION_CONFLICT','DUPLICATE_ROW','INVALID_LOCAL_TIME','UNMAPPED_RESERVATION_STATUS','UNMAPPED_TABLE','UNRESOLVED_CLIENT'])
 assert.equal(new Set(result.uncarried.map(row=>row.entity+':'+row.row)).size,10)
 assert.ok(result.fieldIssues.some(row=>row.id==='SR-C0001'&&row.column==='Photo URL'))
 assert.ok(result.fieldIssues.some(row=>row.id==='SR-R00001'&&row.column==='Confirmation Link'))
 assert.ok(result.fieldIssues.some(row=>row.id==='SR-R00001'&&row.column==='Spend'))
 assert.ok(!JSON.stringify(result).includes('https://example.com/private/'))
}

export function checkOrchard({state,guests},tables){
 const clients=guests.filter(g=>g.sevenRooms),bookings=state.bookings.filter(b=>b.sevenRooms)
 const history=clients.flatMap(g=>g.history).filter(row=>row.sevenRooms)
 assert.deepEqual([clients.length,history.length,bookings.length],[320,643,4])
 const guest=id=>clients.find(g=>g.sevenRooms.sourceId===id)
 const client=guest('SR-C0001')
 assert.deepEqual([client.name,client.email,client.phone,client.notes,client.profile.tags,client.profile.vipLevel,client.sevenRooms.marketing,client.sevenRooms.visits],
  ['Zoë D’Amico','orchard.guest001@example.com','+1 212 555 0100','Window requested, "if available".\nAllergic to walnuts. <host only>',
   ['VIP','Dietary Restrictions: Tree nuts'],'vip','Subscribed',3])
 assert.deepEqual([guest('SR-C0002').name,guest('SR-C0002').notes,guest('SR-C0002').sevenRooms.marketing],
  ['Renée 李','Ask first about seating near the patio. '.repeat(90).trimEnd(),'Unsubscribed'])
 const historical=client.history.find(row=>row.sevenRooms.sourceId==='SR-R00001')
 assert.deepEqual([historical.date,historical.status,historical.partySize,historical.sevenRooms.sourceTables,historical.sevenRooms.notes,historical.sevenRooms.tags,historical.sevenRooms.bookedBy],
  ['2026-05-08T22:00:00.000Z','completed',1,['T1'],'Anniversary, "quiet corner"\nOwner note only.',['Anniversary'],'Marin Field'])
 const repeated=guest('SR-C0003').history.filter(row=>row.sevenRooms.sourceId==='SR-R00641'||row.sevenRooms.sourceId==='SR-R00642')
 assert.deepEqual(repeated.map(row=>[row.date,row.partySize,row.status,row.sevenRooms.offset,row.sevenRooms.timezone,row.sevenRooms.notes]),[
  ['2026-11-01T05:30:00.000Z',3,'completed','-04:00','America/New_York','First 1:30 during fall-back'],
  ['2026-11-01T06:30:00.000Z',3,'completed','-05:00','America/New_York','Second 1:30 during fall-back'],
 ])
 const live=bookings.find(row=>row.sevenRooms.sourceId==='SR-R00643')
 assert.deepEqual([live.guestId,live.source,live.status,live.startAt,live.endAt,live.partySize,live.tableIds,live.sevenRooms.localDate,live.sevenRooms.offset,live.sevenRooms.notes,live.sevenRooms.tags],
  [client.id,'sevenrooms','booked',orchardArrival,'2026-12-12T00:30:00.000Z',2,[tables[0].id],'2026-12-11','-05:00','Bring a high chair, please.',['First visit']])
 assert.ok(bookings.every(b=>!b.closureEmailConsent&&!b.feedbackEmailConsent&&!b.staffIntake))
 assert.ok(history.some(row=>row.status==='cancelled')&&history.some(row=>row.status==='no-show'))
 assert.ok(history.some(row=>row.date==='2026-11-09'&&row.sevenRooms.sourceId==='SR-R00652'))
 return {client,live}
}

export async function sevenRoomsJourney(){
 // The clock keeps the unchanged cutover fixture usable after its rehearsal date.
 const h=await installation({entry:'tests/api/clock-worker.mjs',clock:()=>Date.parse('2026-12-02T13:00:00Z')})
 try{
  const {service,tables}=await prepareOrchard(h.command),input=await orchardFixtures()
  const result=async(path,payload)=> (await h.api(route+path,payload)).result
  const unchangedTables=['pm_booking_mail','pm_guest_sms_permissions','pm_diner_accounts','oa_operators',
   'pm_payment_requests','pm_fee_assessments','pm_refund_charges','pm_refunds','pm_stripe_collections']
  const snapshot=async()=>Object.fromEntries(await Promise.all(
   ['pm_state','pm_guests','pm_integration_events',...unchangedTables].map(async name=>
    [name,(await h.db.prepare('SELECT * FROM '+name+' ORDER BY rowid').all()).results],
   ),
  ))
  const publicSlots=async()=>(await h.api('/api/public/services',undefined,{as:''})).services.find(s=>s.id===service.id).slots
  assert.ok((await publicSlots()).some(slot=>slot.startAt===orchardArrival))
  const admin=await h.signIn('manager@example.com','admin'),sent=h.messages.length,before=await snapshot()
  await h.api(route+'/dry-run',input,{as:'',status:401})
  await h.api(route+'/dry-run',input,{as:admin,status:403})
  await h.api(route+'/apply',input,{headers:{Origin:'https://wrong.example.com'},status:403})
  const preview=await result('/dry-run',input)
  checkReceipt(preview)
  const ambiguous=await result('/dry-run',{...input,clients:input.clients.replace('orchard.guest003@example.com','orchard.guest004@example.com')})
  assert.deepEqual(ambiguous.uncarried.filter(row=>row.code==='SHARED_EMAIL').map(row=>row.id),['SR-C0003','SR-C0004'])
  const missing=await result('/dry-run',{...input,clients:input.clients+','.repeat(input.clients.split('\n',1)[0].split(',').length-1)+'\n'})
  assert.equal(missing.counts.clients.exported,325)
  assert.equal(missing.uncarried.at(4).code,'INVALID_NAME')
  const mapped=await result('/dry-run',{
   ...input,clients:input.clients.replace('Profile Notes','Private Notes'),
   reservations:input.reservations.replace('Status (4-tier)','Reservation Outcome').replaceAll(',T9,',',Patio Nine,'),
   columns:{clients:{notes:'Private Notes'},reservations:{status:'Reservation Outcome'}},
   tables:{'Patio Nine':tables[1].id},
  })
  assert.ok(mapped.uncarried.some(row=>row.id==='SR-R00648'&&row.code==='ALLOCATION_CONFLICT'))
  assert.ok(!mapped.fieldIssues.some(row=>row.column==='Private Notes'||row.column==='Reservation Outcome'))
  await h.api(route+'/apply',{...input,confirm:mapped.fingerprint},{status:409})
  await h.api(route+'/apply',{...input,confirm:preview.fingerprint},{as:admin,status:403})
  assert.deepEqual(await snapshot(),before)
  const accepted={...input,confirm:preview.fingerprint}
  const [applied,replayed]=await Promise.all([result('/apply',accepted),result('/apply',accepted)])
  assert.deepEqual([applied.replayed,replayed.replayed].sort(),[false,true])
  checkReceipt(applied)
  assert.equal(h.messages.length,sent)
  const stored=await snapshot()
  for(const name of unchangedTables)assert.deepEqual(stored[name],before[name])
  await h.restart()
  const {client,live}=checkOrchard(await h.api('/api/state'),tables)
  const archive=await h.api('/api/backup')
  const restored=await installation({origin:'https://restored.example.test'})
  try{
   await restored.api('/api/restore',{archive,confirm:'RESTORE'})
   checkOrchard(await restored.api('/api/state'),tables)
  }finally{await restored.close()}
  const guestPage=await h.api('/api/guests?search='+encodeURIComponent(client.email))
  assert.equal(guestPage.guests[0].id,client.id)
  assert.equal((await h.api('/api/timeline?date=2026-12-11&source=sevenrooms')).rows.length,4)
  const publicResult=await h.api('/api/public/services',undefined,{as:''})
  assert.equal(publicResult.venue.name,'Orchard & Tide')
  const slots=publicResult.services.find(s=>s.id===service.id).slots
  assert.ok(!slots.some(slot=>slot.startAt===orchardArrival))
  assert.ok(slots.some(slot=>slot.startAt===live.endAt))
  const publicData=JSON.stringify(publicResult)
  for(const privateValue of [client.name,client.email,client.notes,live.sevenRooms.notes,live.sevenRooms.sourceId])assert.ok(!publicData.includes(privateValue))
  const again=await result('/dry-run',input)
  checkReceipt(again)
  assert.ok([...again.rows.clients,...again.rows.reservations].every(row=>row.existing))
  assert.equal((await result('/apply',{...input,confirm:again.fingerprint})).replayed,true)
  assert.deepEqual(await snapshot(),stored)
  await h.command('table.save',{label:'T9',seats:2,x:95,y:75})
  await h.api(route+'/apply',accepted,{status:409})
  const catchUp=await result('/dry-run',input)
  assert.ok(catchUp.rows.reservations.some(row=>row.id==='SR-R00648'&&!row.existing))
  assert.equal((await h.api('/api/state')).state.bookings.length,4)
  const edited={...input,clients:input.clients.replace('Window requested','Window guaranteed')}
  const conflict=await result('/dry-run',edited)
  assert.ok(conflict.uncarried.some(row=>row.id==='SR-C0001'&&row.code==='CLIENT_CHANGED'))
  await h.command('guest.erase',{guestId:client.id,confirm:'ERASE'})
  const erased=await h.api('/api/state')
  assert.ok(!erased.state.bookings.find(b=>b.id===live.id).sevenRooms)
  assert.deepEqual(erased.guests.find(g=>g.id===client.id).history,[])
  const changedContact={...input,clients:input.clients.replaceAll(client.email,'changed@example.com').replaceAll(client.phone,'+1 212 555 0199')}
  const afterErasure=await result('/dry-run',changedContact)
  assert.ok(afterErasure.uncarried.some(row=>row.id==='SR-C0001'&&row.code==='ERASED_IDENTITY'))
  const other=erased.state.bookings.find(b=>b.sevenRooms?.sourceId==='SR-R00644')
  const spare=await h.command('table.save',{label:'Spare',seats:4,x:5,y:5})
  await h.command('booking.move',{bookingId:other.id,tableIds:[spare.id],version:(await h.api('/api/floor-version')).version,reason:'Dining room reassignment'})
  const moved=await result('/dry-run',input)
  assert.deepEqual(moved.rows.reservations.find(r=>r.id==='SR-R00644').assignment.tableIds,[spare.id])
  assert.ok(moved.fieldIssues.some(r=>r.id==='SR-R00644'&&r.code==='NATIVE_BOOKING_CHANGED'))
  assert.equal(moved.rows.reservations.find(r=>r.id==='SR-R00644').assignment.partySize,other.partySize)
  for(const id of ['SR-R00001','SR-R00643'])assert.ok(afterErasure.uncarried.some(row=>row.id===id&&row.code==='ERASED_RESERVATION'))
 }finally{await h.close()}
 await sevenRoomsReconciliation()
}
