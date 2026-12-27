import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {installation,service,publicGuest} from './harness.mjs'
import {csvRecords} from './business-fixture.mjs'
import {waitlistSeatingJourney} from './waitlist-seating-journey.mjs'
import {phoneBookingJourney} from './phone-booking-journeys.mjs'

test('BOOK-001: three public reservations and a race for the last fitting combination return one real confirmation and current availability',async()=>{
 const h=await installation();try{
  const {service:s,floor}=await service(h,{tables:5,seats:2,covers:20})
  const combination=floor.slice(3).map(t=>t.id)
  await h.command('combination.save',{tableIds:combination,capacity:4,accessTags:[],setupMinutes:0,enabled:true,adjacent:true})
  const available=async size=>(await h.api('/api/public/services?partySize='+size,undefined,{as:''})).services.find(v=>v.id===s.id)
  assert.ok((await available(2)).slots.some(slot=>slot.startAt===s.startAt),'BOOK-001: published service offers the requested arrival')
  const first=[]
  for(let i=0;i<3;i++){
   const confirmation=(await h.api('/api/public/book',publicGuest(s,i),{as:'',status:201})).result
   assert.match(confirmation.confirmation,/Your table at Cedar & Salt is booked/);assert.equal(confirmation.partySize,2);assert.equal(confirmation.startAt,s.startAt)
   const booking=(await h.api('/api/state')).state.bookings.find(b=>b.id===confirmation.id)
   assert.ok(booking,'BOOK-001: public confirmation points to a durable reservation')
   assert.equal(booking.status,'booked');assert.equal(booking.serviceId,s.id);assert.equal(booking.startAt,s.startAt)
   assert.equal(booking.partySize,2);assert.equal(booking.tableIds.length,1)
   assert.ok(floor.some(table=>table.id===booking.tableIds[0]&&table.seats>=booking.partySize),'BOOK-001: confirmation has a fitting real table')
   first.push(booking)
  }
  assert.equal(new Set(first.flatMap(b=>b.tableIds)).size,3,'BOOK-001: all three confirmed reservations occupy distinct tables')
  assert.ok(first.every(b=>!b.tableIds.some(id=>combination.includes(id))),'BOOK-001: only the final two-table combination remains')
  assert.ok((await available(4)).slots.some(slot=>slot.startAt===s.startAt),'BOOK-001: the last fitting combination is currently bookable')
  const race=await Promise.all([3,4].map(i=>h.request('/api/public/book',{method:'POST',as:'',body:publicGuest(s,i,{partySize:4})})))
  assert.deepEqual(race.map(r=>r.status).sort(),[201,409],'BOOK-001: concurrent guests receive exactly one confirmation and one conflict')
  const answers=await Promise.all(race.map(r=>r.json())),winner=answers[race.findIndex(r=>r.status===201)].result,loser=answers[race.findIndex(r=>r.status===409)]
  assert.match(winner.confirmation,/Your table at Cedar & Salt is booked/);assert.equal(winner.partySize,4);assert.equal(winner.startAt,s.startAt)
  assert.ok(loser.error,'BOOK-001: losing guest gets an actionable conflict');assert.equal(loser.result,undefined,'BOOK-001: conflict is never a false confirmation')
  const state=(await h.api('/api/state')).state
  const assigned=state.bookings.find(b=>b.id===winner.id)
  assert.ok(assigned,'BOOK-001: winning confirmation points to a durable reservation');assert.equal(assigned.status,'booked');assert.equal(assigned.serviceId,s.id);assert.equal(assigned.partySize,4)
  assert.deepEqual([...assigned.tableIds].sort(),[...combination].sort(),'BOOK-001: winner is assigned the exact fitting combination')
  assert.equal(state.bookings.length,4);assert.equal(state.bookings.reduce((sum,b)=>sum+b.partySize,0),10)
  assert.equal(new Set(state.bookings.flatMap(b=>b.tableIds)).size,5)
  assert.deepEqual(state.bookings.map(b=>b.id).sort(),[...first.map(b=>b.id),winner.id].sort(),'BOOK-001: confirmations match durable reservations')
  for(const size of [2,4]){
   const current=await available(size)
   assert.ok(!current.slots.some(slot=>slot.startAt===s.startAt),'BOOK-001: next availability excludes the occupied arrival for party '+size)
   assert.ok(current.slots.some(slot=>slot.startAt===new Date(Date.parse(s.startAt)+90*60000).toISOString()),'BOOK-001: later capacity remains genuinely available')
  }
  await h.api('/api/public/book',publicGuest(s,5),{as:'',status:409})
  assert.deepEqual((await h.api('/api/state')).state,state,'BOOK-001: a full-floor request creates no booking or other state change')
 }finally{await h.close()}
})

test('SERVICE-001: exact dated venue, floor and service publication rejects changed drafts and exposes only the approved service',async()=>{
 const h=await installation();try{
  const manager=await h.signIn('publication-manager@example.test','admin')
  await h.command('venue.update',{name:'Synthetic Friday Bistro',timezone:'America/New_York'})
  const table=await h.command('table.save',{label:'Window 1',seats:4,x:25,y:45},{as:manager})
  const date=new Date();date.setUTCDate(date.getUTCDate()+((5-date.getUTCDay()+7)%7||7));const day=date.toISOString().slice(0,10)
  let draft=await h.command('service.save',{name:'Friday dinner',startAt:day+'T22:00:00Z',endAt:day+'T23:59:00Z',turnMinutes:60,coverLimit:12},{as:manager})
  const hidden=async()=>assert.equal((await h.api('/api/public/services',undefined,{as:''})).services.length,0,'SERVICE-001: an unpublished or merely prepared service is not offered')
  await hidden()
  const prepare=async()=>h.command('proposal.prepare',{kind:'service.publish',plan:{serviceId:draft.id},reason:'Review the exact Friday restaurant, tables and service'},{as:manager})
  for(const change of ['service','floor','venue']){
   const proposal=await prepare(),snapshot=(await h.api('/api/state')).state
   assert.deepEqual(proposal.plan.service,snapshot.services.find(v=>v.id===draft.id))
   assert.deepEqual(proposal.plan.tables,snapshot.tables);assert.deepEqual(proposal.plan.venue,snapshot.venue)
   await hidden()
   if(change==='service')draft=await h.command('service.save',{...draft,name:'Revised Friday dinner',turnMinutes:75,coverLimit:8},{as:manager})
   if(change==='floor')await h.command('table.save',{...table,x:40,y:55},{as:manager})
   if(change==='venue')await h.command('venue.update',{name:'Synthetic Revised Bistro',timezone:'America/New_York'})
   const before=(await h.api('/api/state')).state
   await h.command('proposal.approve',{proposalId:proposal.id},{as:manager,status:409})
   assert.deepEqual((await h.api('/api/state')).state,before,'SERVICE-001: stale '+change+' approval changes nothing')
   await hidden()
  }
  const other=await h.command('service.save',{name:'Unapproved second sitting',startAt:day+'T20:00:00Z',endAt:day+'T21:30:00Z',turnMinutes:60,coverLimit:4})
  const exact=await prepare(),decision=await h.command('proposal.approve',{proposalId:exact.id},{as:manager})
  const {state,names}=await h.api('/api/state'),published=state.services.find(v=>v.id===draft.id)
  assert.equal(decision.status,'approved');assert.equal(names[decision.approvedBy],'Floor manager')
  assert.equal(published.status,'published');assert.equal(published.turnMinutes,75);assert.equal(published.coverLimit,8)
  assert.equal(published.startAt,day+'T22:00:00.000Z');assert.equal(published.endAt,day+'T23:59:00.000Z')
  assert.equal(state.venue.timezone,'America/New_York');assert.equal(state.venue.name,'Synthetic Revised Bistro')
  assert.deepEqual(state.tables.map(t=>({id:t.id,x:t.x,y:t.y})),[{id:table.id,x:40,y:55}])
  assert.equal(state.services.find(v=>v.id===other.id).status,'draft')
  const available=(await h.api('/api/public/services?partySize=4',undefined,{as:''})).services
  assert.deepEqual(available.map(v=>v.id),[draft.id]);assert.ok(available[0].slots.some(v=>v.startAt===published.startAt))
  await h.api('/api/public/book',publicGuest(other,0),{as:'',status:404})
  const booked=(await h.api('/api/public/book',publicGuest(published,0,{partySize:4}),{as:'',status:201})).result
  assert.deepEqual((await h.api('/api/state')).state.bookings.find(v=>v.id===booked.id).tableIds,[table.id])
 }finally{await h.close()}
})

test('WAIT-001 / OSS-001: Friday service without a license/payment account; fitting walk-in, no-show queue seating, atomic statuses, reminders, calendar and close',async()=>{
 const h=await installation();try{
  const manager=await h.signIn('queue-manager@example.test','admin'),{service:s,floor}=await service(h),online=[]
  assert.equal((await h.api('/api/public/services',undefined,{as:''})).services.length,1)
  assert.equal(new Date(s.startAt).getUTCDay(),5,'WAIT-001: this is the dated Friday journey')
  for(let i=0;i<3;i++)online.push((await h.api('/api/public/book',publicGuest(s,i),{as:'',status:201})).result)
  const walkin=await h.command('booking.walkin',publicGuest(s,3),{as:manager})
  assert.equal(walkin.status,'seated');assert.equal(walkin.source,'walk-in');assert.equal(walkin.partySize,2)
  assert.ok(walkin.tableIds.every(id=>floor.some(t=>t.id===id&&t.seats>=walkin.partySize)),'WAIT-001: manager walk-in receives a fitting physical table')
  const waiting=await h.command('waitlist.add',publicGuest(s,4),{as:manager})
  let state=(await h.api('/api/state')).state
  assert.equal(state.bookings.length,4);assert.equal(new Set(state.bookings.flatMap(b=>b.tableIds)).size,4)
  assert.equal(state.waitlist.find(w=>w.id===waiting.id).status,'queued')
  assert.equal(state.waitlist.find(w=>w.id===waiting.id).serviceId,s.id)
  assert.equal((await h.api('/api/state')).guests.find(g=>g.email==='guest0@example.test').name,'Alex Rowan')
  const refuse=async(command,payload)=>{
   const before=(await h.api('/api/state')).state
   await h.command(command,payload,{as:manager,status:409})
   assert.deepEqual((await h.api('/api/state')).state,before,'WAIT-001: refused '+command+' writes neither business state nor history')
  }
  await refuse('booking.status',{bookingId:online[1].id,status:'completed'})
  await refuse('waitlist.seat',{waitlistId:waiting.id,startAt:s.startAt})
  await refuse('booking.walkin',publicGuest(s,5))
  const released=state.bookings.find(b=>b.id===online[0].id).tableIds
  await h.command('booking.status',{bookingId:online[0].id,status:'no-show'},{as:manager})
  const seated=await h.command('waitlist.seat',{waitlistId:waiting.id,startAt:s.startAt},{as:manager})
  assert.equal(seated.status,'seated');assert.equal(seated.source,'waitlist');assert.equal(seated.guestId,waiting.guestId)
  assert.equal(seated.serviceId,s.id);assert.equal(seated.partySize,waiting.partySize);assert.deepEqual(seated.tableIds,released,'WAIT-001: waiting party uses exactly the no-show capacity')
  state=(await h.api('/api/state')).state
  assert.equal(state.waitlist.find(w=>w.id===waiting.id).status,'seated')
  assert.equal(state.bookings.find(b=>b.id===online[0].id).status,'no-show')
  assert.equal(new Set(state.bookings.filter(b=>['booked','seated'].includes(b.status)).flatMap(b=>b.tableIds)).size,4)
  await refuse('waitlist.seat',{waitlistId:waiting.id,startAt:s.startAt})
  // OSS-001 uses this same Friday flow; retain its distinct download and close proof.
  const p=await h.command('proposal.prepare',{kind:'reminders',plan:{serviceId:s.id},reason:'Remind the remaining booked guests'})
  await h.command('proposal.approve',{proposalId:p.id})
  const csv=await (await h.request('/api/reminders.csv')).text();assert.ok(csv.includes('guest1@example.test'));assert.ok(!csv.includes('guest0@example.test'))
  const ics=await (await h.request('/api/calendar/'+online[1].id)).text();assert.ok(ics.includes('BEGIN:VEVENT'));assert.ok(ics.includes('DTSTART:'))
  assert.ok((await h.api('/api/state')).state.proposals.every(p=>p.approvedBy&&p.approvedAt))
  await h.command('booking.status',{bookingId:online[1].id,status:'cancelled'},{as:manager})
  await h.command('booking.status',{bookingId:online[2].id,status:'seated'},{as:manager})
  await h.command('booking.status',{bookingId:online[2].id,status:'completed'},{as:manager})
  await h.command('booking.status',{bookingId:seated.id,status:'completed'},{as:manager})
  for(const [bookingId,terminal] of [[online[0].id,'no-show'],[online[1].id,'cancelled'],[online[2].id,'completed']]){
   for(const status of ['seated','completed','cancelled','no-show'].filter(v=>v!==terminal))await refuse('booking.status',{bookingId,status})
   assert.equal((await h.api('/api/state')).state.bookings.find(b=>b.id===bookingId).status,terminal)
  }
  const final=(await h.api('/api/state')).state
  assert.equal(final.bookings.find(b=>b.id===seated.id).status,'completed')
  assert.ok(final.serviceEvents.some(e=>e.bookingId===seated.id&&e.after.bookingStatus==='seated'))
  assert.ok(final.serviceEvents.some(e=>e.bookingId===seated.id&&e.after.bookingStatus==='completed'))
  for(const b of final.bookings.filter(b=>b.status==='booked'||b.status==='seated')){if(b.status==='booked')await h.command('booking.status',{bookingId:b.id,status:'seated'});await h.command('booking.status',{bookingId:b.id,status:'completed'});await h.command('booking.stage',{bookingId:b.id,stage:'ready'})}
  for(const b of final.bookings.filter(b=>b.status==='completed'))await h.command('booking.stage',{bookingId:b.id,stage:'ready'})
  await h.command('service.close',{serviceId:s.id,reason:'Friday service finished without a payment or license setup'})
  const closed=(await h.api('/api/state')).state;assert.ok(closed.services.find(v=>v.id===s.id).closedAt);assert.equal(closed.bookings.length,final.bookings.length);for(const b of closed.bookings)assert.equal(b.status,b.id===online[0].id?'no-show':b.id===online[1].id?'cancelled':'completed')
 }finally{await h.close()}
 await waitlistSeatingJourney()
})

test('FLOOR-001: combinations, UTC turn bounds, service-wide table conflicts, cover cap and stale review protect capacity',async()=>{
 const h=await installation();try{
  const {service:s,floor}=await service(h,{tables:2,seats:2,covers:8})
  await h.command('combination.save',{tableIds:floor.map(t=>t.id),capacity:4,accessTags:[],setupMinutes:0,enabled:true,adjacent:true})
  const results=await Promise.all([0,1].map(i=>h.request('/api/public/book',{method:'POST',as:'',body:publicGuest(s,i,{partySize:4})})))
  assert.equal(results.filter(r=>r.status===201).length,1);assert.equal(results.filter(r=>r.status===409).length,1)
  let state=(await h.api('/api/state')).state;assert.equal(state.bookings[0].tableIds.length,2)
  const b=state.bookings[0]
  const key=(await h.api('/api/agent-keys',{name:'Floor capacity planner'})).result,agent={as:'',headers:{authorization:'Bearer '+key.key}}
  assert.equal(b.startAt,s.startAt);assert.equal(b.endAt,new Date(Date.parse(s.startAt)+90*60000).toISOString())
  const later=new Date(Date.parse(s.startAt)+90*60000).toISOString()
  const availability=(await h.api('/api/public/services?partySize=4',undefined,{as:''})).services.find(v=>v.id===s.id)
  assert.ok(availability.slots.some(slot=>slot.startAt===later),'A turn ending at the next start does not overlap it')
  assert.ok(!availability.slots.some(slot=>slot.startAt===new Date(Date.parse(s.startAt)+75*60000).toISOString()),'An overlapping turn still holds both physical tables')
  await h.api('/api/public/book',publicGuest(s,2,{startAt:new Date(Date.parse(s.startAt)+5*60000).toISOString()}),{as:'',status:400})
  await h.api('/api/public/book',publicGuest(s,2,{startAt:new Date(Date.parse(s.endAt)-75*60000).toISOString()}),{as:'',status:400})
  await h.command('proposal.prepare',{kind:'table.assign',plan:{bookingId:b.id,tableIds:[floor[0].id,floor[0].id]},reason:'Reject a duplicate physical table'},{...agent,status:400})
  const overlapping=await h.command('service.save',{name:'Private dining shares the floor',startAt:s.startAt,endAt:s.endAt,turnMinutes:90,coverLimit:8})
  const publication=await h.command('proposal.prepare',{kind:'service.publish',plan:{serviceId:overlapping.id},reason:'Review overlapping service capacity'})
  await h.command('proposal.approve',{proposalId:publication.id})
  await h.api('/api/public/book',publicGuest(overlapping,2,{partySize:4}),{as:'',status:409})
  assert.equal((await h.api('/api/state')).state.bookings.length,1,'A second service cannot sell the same physical tables')
  const stale=await h.command('proposal.prepare',{kind:'table.assign',plan:{bookingId:b.id,tableIds:floor.map(t=>t.id)},reason:'Review exact booked party'},agent)
  await h.command('proposal.prepare',{kind:'table.assign',plan:{bookingId:b.id,tableIds:[floor[0].id]},reason:'Too few seats'},{...agent,status:409})
  await h.command('booking.status',{bookingId:b.id,status:'completed'},{status:409})
  await h.command('booking.status',{bookingId:b.id,status:'seated'})
  await h.command('proposal.approve',{proposalId:stale.id},{status:409})
  await h.command('booking.status',{bookingId:b.id,status:'completed'})
  await h.command('booking.stage',{bookingId:b.id,stage:'ready'})
  const next=(await h.api('/api/public/book',publicGuest(s,2,{partySize:4,startAt:later}),{as:'',status:201})).result
  await h.command('booking.status',{bookingId:next.id,status:'seated'});await h.command('booking.status',{bookingId:next.id,status:'completed'})
  await h.api('/api/public/book',publicGuest(s,3,{startAt:new Date(Date.parse(s.startAt)+150*60000).toISOString()}),{as:'',status:409})
  const after=await h.api('/api/state')
  assert.ok(after.state.bookings.every(b=>b.status==='completed'),'The cover cap still applies after physical tables become free')
  assert.equal(after.state.proposals.find(p=>p.id===stale.id).status,'pending','A changed plan requires renewed review')
  assert.equal((await h.api('/api/state')).state.bookings.reduce((n,b)=>n+b.partySize,0),8)
 }finally{await h.close()}
})

test('BOUND-001: public reservations, staff actions and exports cannot create gift cards, stored value, vouchers or food orders',async()=>{
 const h=await installation();try{
  const setup=await h.mf.dispatchFetch(h.origin+'/setup',{method:'POST',redirect:'manual',headers:{origin:h.origin,host:new URL(h.origin).host,cookie:h.cookie,'content-type':'application/x-www-form-urlencoded'},body:'confirm=yes'})
  assert.equal(setup.status,303);assert.equal(setup.headers.get('location'),'/app')
  const {service:s}=await service(h)
  const financial={giftCard:{amount:10000},storedValue:10000,voucher:'DINNER',order:{items:[{name:'Halibut',quantity:2}]},payment:{amount:10000},balance:10000,transferTo:'another-booking'}
  const booking=(await h.api('/api/public/book',publicGuest(s,0,financial),{as:'',status:201})).result
  const before=await h.api('/api/state')
  assert.equal(before.state.bookings.length,1)
  assert.equal(before.state.bookings[0].id,booking.id)
  for(const field of Object.keys(financial)){
   assert.equal(Object.hasOwn(booking,field),false,`BOUND-001: confirmation has no ${field}`)
   assert.equal(Object.hasOwn(before.state.bookings[0],field),false,`BOUND-001: reservation has no ${field}`)
  }
  for(const command of ['giftCard.issue','storedValue.topup','voucher.redeem','balance.transfer','order.create']){
   await h.command(command,{bookingId:booking.id,...financial},{status:400})
  }
  assert.deepEqual(await h.api('/api/state'),before,'BOUND-001: unsupported value/order actions make no changes')
  for(const path of ['/api/gift-cards','/api/stored-value','/api/vouchers','/api/orders']){
   assert.equal((await h.request(path,{method:'POST',body:financial})).status,404,`BOUND-001: ${path} is not a product door`)
  }
  const forbidden=/gift[-_ ]?cards?|stored[-_ ]?value|vouchers?|(?:food|online)[-_ ]?orders?|transferTo/i
  for(const path of ['/app','/book']){
   const response=await h.request(path);assert.equal(response.status,200,`BOUND-001: ${path} is an actual product screen`)
   const html=await response.text()
   assert.match(html,/<main\b/,'BOUND-001: product document was rendered; browser journey inspects hydrated controls')
   const controls=[...html.matchAll(/<(?:button|a|input|select)\b[^>]*>(?:[^<]*)/g)].map(m=>m[0]).join(' ')
   assert.doesNotMatch(controls,forbidden,`BOUND-001: ${path} exposes no value or food-order controls`)
  }
  for(const path of ['/api/backup','/api/reports/reservations.csv','/api/reminders.csv','/api/calendar/'+booking.id]){
   const response=await h.request(path);assert.equal(response.status,200)
   assert.doesNotMatch(await response.text(),forbidden,`BOUND-001: ${path} exports no injected value or order`)
  }
  const http=await readFile(new URL('../../docs/HTTP-CONTRACT.md',import.meta.url),'utf8')
  const doors=[...http.matchAll(/`((?:GET|POST|DELETE) )?\/?api\/[^`]+`/g)].map(m=>m[0]).join(' ')
  assert.ok(doors.length,'BOUND-001: documented doors were inspected')
  assert.doesNotMatch(doors,forbidden,'BOUND-001: documented API has no value or food-order doors')
 }finally{await h.close()}
})

test('Future staff reservations retain returning-guest identity, concierge source, declared requests and reviewed pacing without bypassing hard capacity',async()=>{const h=await installation();try{await phoneBookingJourney(h)}finally{await h.close()}})

test('DIST-004: staff referral sources are validated, immutable and retained through backup and restore',async()=>{
 const h=await installation();let restored
 try{
  const {service:s}=await service(h)
  const intake=source=>({source,contactPreference:'email',confirmationConsent:true})
  const referrals=[]
  await h.command('booking.phone',{...publicGuest(s,0),staffIntake:intake('website')},{status:400})
  for(const [index,source] of ['google','instagram'].entries()){
   const payload={...publicGuest(s,index),staffIntake:intake(source)}
   const booking=await h.command('booking.phone',payload)
   assert.equal(booking.source,'phone')
   assert.deepEqual(booking.staffIntake,intake(source))
   const startAt=new Date(Date.parse(s.startAt)+15*60000).toISOString()
   const change={bookingId:booking.id,startAt,partySize:2,version:(await h.api('/api/state')).version}
   const refused=await h.api('/api/commands',{command:'booking.phone.change',payload:{...change,staffIntake:intake('phone')}},{status:409})
   assert.match(refused.error,/original reservation source/)
   const changed=await h.command('booking.phone.change',change)
   assert.equal(changed.startAt,startAt)
   assert.deepEqual(changed.staffIntake,booking.staffIntake)
   referrals.push(changed)
  }
  const download=async venue=>{
   const response=await venue.request('/api/business-export/bookings.csv')
   assert.equal(response.status,200)
   return csvRecords(await response.text())
  }
  const exported=await download(h)
  for(const {id,staffIntake} of referrals){
   const row=exported.find(row=>row.id===id)
   assert.equal(row.source,'phone')
   assert.deepEqual(JSON.parse(row.staffIntake_json),staffIntake)
  }
  const archive=await h.api('/api/backup')
  restored=await installation({origin:'https://other-venue.example.test'})
  await restored.api('/api/state',undefined,{as:h.cookie,status:401})
  assert.deepEqual(await download(restored),[])
  await restored.api('/api/restore',{archive,confirm:'RESTORE'})
  const {state}=await restored.api('/api/state')
  for(const {id,startAt,staffIntake} of referrals){
   const booking=state.bookings.find(b=>b.id===id)
   assert.equal(booking.startAt,startAt)
   assert.deepEqual(booking.staffIntake,staffIntake)
  }
  assert.deepEqual(await download(restored),exported)
 }finally{if(restored)await restored.close();await h.close()}
})

test('Late arrivals: host grace and contact log, running-late hold refuses clashes, no-show history releases capacity',async()=>{
 const h=await installation();try{
  const {service:s,floor}=await service(h,{tables:1,seats:4,covers:30})
  const first=(await h.api('/api/public/book',publicGuest(s,92,{partySize:4}),{as:'',status:201})).result
  const next=(await h.api('/api/public/book',publicGuest(s,93,{startAt:first.endAt}),{as:'',status:201})).result
  const host=await h.signIn('late@example.test'),op=(await h.api('/auth/operators')).find(p=>p.email==='late@example.test');await h.command('team.host',{operatorId:op.id,enabled:true})
  const command=(payload,options={})=>h.command('booking.late',{bookingId:first.id,reason:'Guest running late',...payload},{as:host,...options})
  await command({action:'grace',minutes:15})
  for(let i=0;i<2;i++)await command({action:'contact',method:'phone',outcome:'Unanswered call '+(i+1)})
  const until=new Date(Date.parse(first.startAt)+15*60000).toISOString()
  await command({action:'hold',until},{status:409})
  assert.equal((await h.api('/api/state')).state.bookings.find(b=>b.id===first.id).lateOperations.history.length,3)
  await h.command('booking.status',{bookingId:next.id,status:'cancelled'})
  const held=await command({action:'hold',until});assert.equal(held.startAt,first.startAt);assert.equal(held.endAt,first.endAt);assert.equal(held.expectedEndAt,new Date(Date.parse(first.endAt)+15*60000).toISOString())
  await h.command('booking.status',{bookingId:first.id,status:'no-show'},{as:host,status:409})
  const timeline=await h.api('/api/timeline?serviceId='+s.id+'&date='+new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Brisbane'}).format(new Date(s.startAt)))
  assert.equal(timeline.rows.find(b=>b.id===first.id).lateOperations.history.length,4)
  assert.ok(held.lateOperations.history.every(e=>e.actor===op.id&&Date.parse(e.at)))
  // Another ordinary no-show retains the existing explicit staff release path.
  const other=await h.command('booking.phone',{...publicGuest(s,94,{startAt:new Date(Date.parse(held.expectedEndAt)+15*60000).toISOString()}),staffIntake:{source:'phone',contactPreference:'none',confirmationConsent:false}})
  await h.command('booking.status',{bookingId:other.id,status:'no-show'},{as:host})
  const queue=await h.command('waitlist.add',publicGuest(s,95));const seated=await h.command('waitlist.seat',{waitlistId:queue.id,startAt:other.startAt,tableIds:floor.map(t=>t.id)})
  assert.equal(seated.status,'seated');assert.equal((await h.api('/api/state')).state.serviceEvents.find(e=>e.bookingId===other.id).after.status,'no-show')
 }finally{await h.close()}
})
