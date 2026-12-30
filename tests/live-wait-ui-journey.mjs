import assert from 'node:assert/strict'
import {installation} from './api/harness.mjs'

export async function liveWaitBrowserJourney(browser,transport){
 const start=Date.parse('2026-11-04T18:00:00Z'),at=minutes=>new Date(start+minutes*60000).toISOString()
 let now=start
 const h=await installation({entry:'tests/api/clock-worker.mjs',clock:()=>now})
 const ownerContext=await browser.newContext(),hostContext=await browser.newContext()
 try{
  const advance=async minutes=>{
   now=Date.parse(at(minutes))
   for(const context of [ownerContext,hostContext]){
    await context.clock.setFixedTime(new Date(now))
    await context.setExtraHTTPHeaders({'x-placemat-test-clock':String(now)})
   }
  }
  await advance(-60)
  await h.command('venue.update',{name:'Cedar & Salt',timezone:'UTC'})
  const table=await h.command('table.save',{label:'Window Six',area:'Dining',seats:6,x:20,y:30})
  await h.command('table.save',{label:'Corner Four',area:'Dining',seats:4,x:40,y:30})
  const service=await h.command('service.save',{name:'Dinner',startAt:at(0),endAt:at(300),turnMinutes:60,coverLimit:40,turnPolicy:{cleanupMinutes:5}})
  await h.command('kitchen.save',{serviceId:service.id,area:'Dining',coverCap:6})
  const publish=await h.command('proposal.prepare',{kind:'service.publish',plan:{serviceId:service.id},reason:'Dinner ready'})
  await h.command('proposal.approve',{proposalId:publish.id})
  const hostCookie=await h.signIn('pace-host@example.test'),memberCookie=await h.signIn('pace-reader@example.test')
  const host=(await h.api('/auth/operators')).find(p=>p.email==='pace-host@example.test')
  await h.command('team.host',{operatorId:host.id,enabled:true})
  const asHost={as:hostCookie}
  await transport(ownerContext,h,h.cookie);await transport(hostContext,h,hostCookie)
  const owner=await ownerContext.newPage(),hostPage=await hostContext.newPage(),errors=[]
  hostPage.on('pageerror',error=>errors.push(error.message))
  await owner.goto(h.origin+'/setup');await owner.getByRole('checkbox').check();await owner.getByRole('button',{name:'Finish setup'}).click()
  await owner.getByRole('heading',{name:'Cedar & Salt',exact:true}).waitFor()
  await advance(0)
  const six=await h.command('booking.walkin',{serviceId:service.id,tableIds:[table.id],name:'Seated six',email:'seated@example.test',partySize:6,startAt:at(0)})
  const waiting=await h.command('waitlist.add',{serviceId:service.id,name:'Waiting six',email:'waiting@example.test',partySize:6,quoteMin:20,quoteMax:30,basis:'Original walk-in quote',guestVisible:true},asHost)
  const path='/api/live-wait?'+new URLSearchParams({waitlistId:waiting.id})
  const read=()=>h.api(path,undefined,asHost)
  const guestView=()=>h.api('/api/public/queue/status',{token:waiting.token},{as:''})
  await h.api(path,undefined,{as:'',status:401})
  await h.api(path,undefined,{as:memberCookie,status:403})
  await h.api('/api/live-wait?waitlistId=unavailable',undefined,{...asHost,status:404})
  await advance(55)
  assert.deepEqual((await read()).range,{minMinutes:20,maxMinutes:35})
  await h.command('booking.stage',{bookingId:six.id,floorStage:'mains'},asHost)
  const course=await read()
  assert.deepEqual(course.range,{minMinutes:35,maxMinutes:50})
  assert.deepEqual(course.sources[0].course,{stage:'mains',at:at(55)})
  assert.equal(course.sources[0].departureAt,at(75))
  await h.command('booking.extend',{bookingId:six.id,expectedEndAt:at(100),reason:'The six-top needs longer for dinner'},asHost)
  const revised=await read()
  assert.deepEqual(revised.range,{minMinutes:50,maxMinutes:65})
  assert.equal(revised.sources[0].extendedAt,at(55))
  assert.deepEqual(revised.suggestion,{at:at(120),tables:[table.label],tableIds:[table.id]})
  await h.command('waitlist.pace-quote',{waitlistId:waiting.id,version:course.version,quoteKey:course.quoteKey},{...asHost,status:409})
  await h.command('waitlist.pace-decline',{waitlistId:waiting.id,version:course.version,suggestionRef:course.suggestionRef},{...asHost,status:409})
  await h.command('waitlist.pace-decline',{waitlistId:waiting.id,version:revised.version,suggestionRef:course.suggestionRef},{...asHost,status:409})
  const before=await h.api('/api/state'),guestBefore=await guestView(),messages=h.messages.length
  await hostPage.goto(h.origin+'/app#waitlist')
  const card=hostPage.locator('#waitlist-content article').filter({has:hostPage.getByRole('heading',{name:'Waiting six · 6 guests',exact:true})})
  await card.getByRole('button',{name:'Review live wait'}).click()
  await card.getByText('Revised wait estimate: 50–65 minutes',{exact:true}).waitFor()
  assert.match(await card.locator('[data-live-wait]').innerText(),/Suggested seating: .*8:00 PM at Window Six/)
  assert.match(await card.getByRole('list',{name:'Recorded service pace'}).innerText(),/Staff recorded mains at .*6:55 PM · Staff extended the turn at .*6:55 PM/)
  await card.getByRole('button',{name:'Decline suggestion'}).click()
  await hostPage.getByRole('status').filter({hasText:'Suggestion declined.'}).waitFor()
  const after=await h.api('/api/state')
  assert.deepEqual(after.state.waitlist,before.state.waitlist)
  assert.deepEqual(after.state.bookings,before.state.bookings)
  assert.deepEqual((await guestView()).entry.quote,guestBefore.entry.quote)
  assert.equal(h.messages.length,messages)
  assert.deepEqual(after.state.audit.slice(-1).map(({actor,action,subject})=>({actor,action,subject})),[{actor:host.id,action:'waitlist.pace-decline',subject:waiting.id}])
  await card.getByRole('button',{name:'Review live wait'}).click()
  await card.getByRole('checkbox',{name:'Share on the private guest status page'}).check()
  await card.getByRole('button',{name:'Record revised quote'}).click()
  await hostPage.getByRole('status').filter({hasText:'Revised wait quote recorded.'}).waitFor()
  const applied=await h.api('/api/state'),quote=applied.state.waitlist.find(w=>w.id===waiting.id).quote
  assert.deepEqual([quote.minMinutes,quote.maxMinutes,quote.actor],[50,65,host.id])
  assert.equal((await guestView()).entry.quote.maxMinutes,65)
  assert.deepEqual(applied.state.bookings,before.state.bookings)

  await advance(56)
  const accidental=await h.command('booking.stage',{bookingId:six.id,floorStage:'dessert'},asHost)
  await advance(57)
  await h.command('booking.stage',{bookingId:six.id,correctsEventId:accidental.event.id,reason:'The mains are still on the table'},asHost)
  const corrected=await read()
  assert.deepEqual(corrected.sources[0].course,{stage:'mains',at:at(55)})
  assert.deepEqual(corrected.range,{minMinutes:48,maxMinutes:63})

  const commitment=(await h.api('/api/public/book',{serviceId:service.id,startAt:at(180),partySize:6,name:'Later reservation',email:'later@example.test'},{as:'',status:201})).result
  const uncertain=await read()
  assert.deepEqual(uncertain.range,{minMinutes:48,maxMinutes:null})
  assert.equal(uncertain.suggestion,null)
  assert.equal(uncertain.quoteKey,null)
  await card.getByRole('button',{name:'Review live wait'}).click()
  await card.getByText('At least 48 minutes. No seating fits in the slower scenario.',{exact:true}).waitFor()
  assert.equal(await card.getByRole('button',{name:'Record revised quote'}).count(),0)
  assert.equal(await card.getByRole('button',{name:'Decline suggestion'}).count(),0)
  await h.command('booking.stage',{bookingId:commitment.id,stage:'cancelled'})

  const peer=await installation({entry:'tests/api/clock-worker.mjs',clock:()=>now,origin:'https://other-venue.example.test'})
  try{
   await h.api(path,undefined,{as:peer.cookie,status:401})
   await peer.api(path,undefined,{as:hostCookie,status:401})
   await peer.api(path,undefined,{status:404})
   const archive=await h.api('/api/backup'),original=(await h.api('/api/state')).state
   await peer.api('/api/restore',{archive,confirm:'RESTORE'})
   const restored=(await peer.api('/api/state')).state
   for(const field of ['bookings','waitlist','serviceEvents','audit'])assert.deepEqual(restored[field],original[field],field)
   const forecast=await peer.api(path)
   assert.deepEqual(forecast.sources,corrected.sources)
   assert.deepEqual(forecast.range,corrected.range)
  }finally{await peer.close()}

  const smaller=await h.command('waitlist.add',{serviceId:service.id,name:'Waiting four',email:'smaller@example.test',partySize:4})
  const smallerReview=await h.api('/api/live-wait?waitlistId='+smaller.id,undefined,asHost)
  assert.ok(smallerReview.suggestion.at>=at(180),'A physically free table still waits for kitchen capacity and the earlier queued party.')
  await advance(110)
  const overdue=await read()
  assert.equal(overdue.range,null)
  assert.equal(overdue.suggestion,null)
  assert.equal(overdue.sources[0].departureAt,null)

  await h.command('booking.stage',{bookingId:six.id,floorStage:'needs-bussing'},asHost)
  await h.command('booking.stage',{bookingId:six.id,floorStage:'ready'},asHost)
  assert.equal((await read()).suggestion.at,at(120))
  await h.command('kitchen.save',{serviceId:service.id,area:'Dining',coverCap:12})
  const early=(await h.api('/api/public/book',{serviceId:service.id,startAt:at(210),partySize:6,name:'Early arrival',email:'early@example.test'},{as:'',status:201})).result
  await h.command('booking.stage',{bookingId:early.id,stage:'seated'},asHost)
  assert.equal((await read()).suggestion,null,'An already seated table is occupied even before the reservation start.')
  assert.deepEqual(errors,[])
  console.log('AGENT-003 host review, stale decline refusal, revised quote, kitchen capacity, observation correction and isolated backup restore passed')
 }finally{
  for(const context of [ownerContext,hostContext]){await context.unrouteAll({behavior:'ignoreErrors'});await context.close()}
  await h.close()
 }
}
