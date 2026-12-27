import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {installation} from './harness.mjs'

// WAIT-001 / FLOOR-001. Use the ordinary staff door without identifying parties
// by contact details. Read the same availability that /book searches.
export async function waitlistSeatingJourney(){
 const day='2027-04-09',at=minutes=>new Date(Date.parse(day+'T18:00Z')+minutes*60000).toISOString()
 let now=Date.parse(at(-30))
 const h=await installation({entry:'tests/api/clock-worker.mjs',clock:()=>now})
 try{
  await h.command('venue.update',{name:'Supper room',timezone:'UTC'})
  const small=await h.command('table.save',{label:'T2',seats:2,x:25,y:40})
  const large=await h.command('table.save',{label:'T4',seats:4,x:75,y:40})
  const publish=async(name,start,end)=>{
   const service=await h.command('service.save',{name,startAt:at(start),endAt:at(end),coverLimit:6,turnMinutes:75,turnPolicy:{cleanupMinutes:15}})
   const plan=await h.command('proposal.prepare',{kind:'service.publish',plan:{serviceId:service.id},reason:'Check room and turns'})
   await h.command('proposal.approve',{proposalId:plan.id})
   return service.id
  }
  const dinner=await publish('Dinner',0,180),other=await publish('Second sitting',15,195)
  const view=()=>h.api('/api/state')
  const openings=async size=>(await h.api('/api/public/search?date='+day+'&partySize='+size,undefined,{as:''})).results
  const available=(slots,id,minute)=>slots.some(slot=>slot.serviceId===id&&slot.startAt===at(minute))
  const counts=async(id,total)=>{
   const report=await h.api('/api/pacing?serviceId='+id)
   assert.equal(report.totalCovers,total)
   assert.equal(report.heldCovers,0)
   // Count persisted reservations separately from both the report and the floor.
   const actual=await h.db.prepare(`SELECT COALESCE(SUM(json_extract(b.value,'$.partySize')),0) AS covers
    FROM pm_state s, json_each(s.data,'$.bookings') b
    WHERE json_extract(b.value,'$.serviceId')=? AND json_extract(b.value,'$.status') IN ('booked','seated','completed')`).bind(id).first('covers')
   assert.equal(actual,total)
  }
  const reserve={serviceId:dinner,startAt:at(0),name:'Amber',partySize:4,requestId:randomUUID()}
  assert.ok(available(await openings(4),dinner,0))
  const first=await h.command('booking.phone',reserve)
  assert.deepEqual(first.tableIds,[large.id])
  assert.deepEqual(await h.command('booking.phone',reserve),{id:first.id,replayed:true})
  const second=await h.command('booking.phone',{serviceId:dinner,startAt:at(0),name:'Slate',partySize:2})
  assert.deepEqual(second.tableIds,[small.id])
  await counts(dinner,6)
  assert.equal(available(await openings(2),dinner,0),false)
  assert.equal(available(await openings(4),other,15),false)
  assert.ok(available(await openings(4),other,90),'the adjacent start is outside the reset')
  await h.command('booking.phone',{...reserve,requestId:randomUUID()},{status:409})

  const intake={serviceId:dinner,name:'Spruce',partySize:3,requestId:randomUUID()}
  const attempts=await Promise.all([h.command('waitlist.add',intake),h.command('waitlist.add',intake)])
  const waiting=attempts.find(row=>!row.replayed)
  assert.deepEqual(attempts.find(row=>row.replayed),{id:waiting.id,replayed:true})
  const changed=await h.request('/api/commands',{method:'POST',body:{command:'waitlist.add',payload:{...intake,partySize:4}}})
  assert.equal(changed.status,409)
  const twin=await h.command('waitlist.add',{...intake,requestId:randomUUID()})
  const separate=await h.command('waitlist.add',{...intake,serviceId:other,requestId:randomUUID()})
  assert.notEqual(twin.id,waiting.id)
  assert.notEqual(twin.guestId,waiting.guestId)
  const seat={waitlistId:waiting.id,startAt:at(0),tableIds:[large.id],requestId:randomUUID()}
  await h.command('waitlist.seat',seat,{status:409})
  const old=await view()
  assert.equal(old.state.waitlist.length,3)
  const cancel={bookingId:first.id,stage:'cancelled',version:old.version,requestId:randomUUID()}
  await h.command('booking.phone.change',{bookingId:first.id,partySize:4,startAt:at(15),version:old.version})
  await h.command('booking.stage',cancel,{status:409})
  const moved=(await view()).state.bookings.find(b=>b.id===first.id)
  assert.equal(moved.startAt,at(15))
  assert.equal(moved.status,'booked')
  await h.command('waitlist.party',{waitlistId:waiting.id,partySize:4})
  cancel.version=(await view()).version
  await h.command('booking.stage',cancel)
  assert.deepEqual(await h.command('booking.stage',cancel),{id:first.id,replayed:true})
  await h.command('booking.status',{bookingId:first.id,status:'cancelled'},{status:409})
  await counts(dinner,2)
  const freed=await openings(4)
  assert.ok(available(freed,dinner,0)&&available(freed,other,15))
  const current=await view()
  assert.ok(current.state.waitlist.every(w=>w.status==='queued'))
  assert.equal(current.state.bookings.length,2)
  await h.api('/api/pacing/preview',{command:'waitlist.seat',payload:{...seat,version:old.version}},{status:409})
  await h.command('waitlist.seat',{...seat,version:old.version},{status:409})
  await h.command('waitlist.seat',{...seat,tableIds:[small.id]},{status:409})

  seat.version=current.version
  const seats=await Promise.all([h.command('waitlist.seat',seat),h.command('waitlist.seat',seat)])
  const seated=seats.find(b=>!b.replayed)
  assert.deepEqual(seats.find(b=>b.replayed),{id:seated.id,replayed:true})
  assert.equal(seated.guestId,waiting.guestId)
  assert.deepEqual(seated.tableIds,[large.id])
  assert.equal(seated.partySize,4)
  await h.command('waitlist.seat',{waitlistId:twin.id,startAt:at(0)},{status:409})
  await h.command('waitlist.seat',{waitlistId:waiting.id,startAt:at(0)},{status:409})
  await counts(dinner,6)
  const full=await openings(4)
  assert.equal(available(full,other,75),false,'cleanup remains protected across services')
  assert.ok(available(full,other,90))
  const later=await h.command('booking.phone',{serviceId:other,startAt:at(90),name:'Fern',partySize:4})
  assert.deepEqual(later.tableIds,[large.id])
  await counts(other,4)
  await h.restart()
  const beforeRetry=await view()
  assert.deepEqual(await h.command('waitlist.add',intake),{id:waiting.id,replayed:true})
  assert.deepEqual(await h.command('waitlist.seat',seat),{id:seated.id,replayed:true})
  const {state,version}=await view()
  assert.equal(version,beforeRetry.version)
  assert.equal(state.bookings.length,4)
  assert.equal(state.bookings.find(b=>b.id===first.id).status,'cancelled')
  assert.deepEqual(state.bookings.find(b=>b.id===second.id).tableIds,[small.id])
  assert.equal(state.bookings.find(b=>b.id===seated.id).status,'seated')
  assert.equal(state.bookings.find(b=>b.id===later.id).status,'booked')
  assert.equal(state.waitlist.find(w=>w.id===waiting.id).bookingId,seated.id)
  for(const id of [twin.id,separate.id])assert.equal(state.waitlist.find(w=>w.id===id).status,'queued')
  assert.deepEqual(state.serviceEvents.filter(e=>e.bookingId===first.id).map(e=>e.after.status),['cancelled'])
  assert.deepEqual(state.serviceEvents.filter(e=>e.bookingId===seated.id).map(e=>e.after.status),['seated'])
  const correction={bookingId:first.id,correctsEventId:state.serviceEvents.find(e=>e.bookingId===first.id).id,reason:'Check the original turn'}
  await h.command('booking.stage',correction,{status:409})

  // A different start time cannot take a table occupied at the actual check-in.
  now=Date.parse(at(5))
  const early={serviceId:other,name:'Ochre',partySize:2,startAt:at(90),tableIds:[small.id]}
  await h.command('booking.walkin',early,{status:409})
  await h.command('waitlist.party',{waitlistId:separate.id,partySize:2})
  const earlySeat={waitlistId:separate.id,startAt:at(90),tableIds:[small.id]}
  await h.api('/api/pacing/preview',{command:'waitlist.seat',payload:earlySeat},{status:409})
  await h.command('waitlist.seat',earlySeat,{status:409})
  await counts(other,4)
  await h.command('booking.stage',{bookingId:second.id,stage:'seated'})
  await h.command('booking.stage',{bookingId:second.id,stage:'completed'})
  now=Date.parse(at(90))
  await h.command('waitlist.seat',earlySeat,{status:409})
  await h.command('booking.stage',{bookingId:second.id,stage:'ready'})

  // Two stands act on the same open table with different parties. Only
  // the winning action should have a receipt, a booking and a seated row.
  const rival=await h.command('waitlist.add',{serviceId:other,name:'Violet',partySize:2})
  const fresh=await view()
  const requests=[separate,rival].map(w=>({...earlySeat,waitlistId:w.id,version:fresh.version,requestId:randomUUID()}))
  const race=await Promise.all(requests.map(payload=>h.request('/api/commands',{method:'POST',body:{command:'waitlist.seat',payload}})))
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409])
  const winner=race.findIndex(r=>r.ok)
  const {result}=await race[winner].json()
  assert.deepEqual(result.tableIds,[small.id])
  assert.deepEqual(await h.command('waitlist.seat',requests[winner]),{id:result.id,replayed:true})
  await h.command('waitlist.seat',requests[1-winner],{status:409})
  const after=await view()
  assert.equal(after.state.bookings.length,fresh.state.bookings.length+1)
  assert.equal(after.state.waitlist.find(w=>w.id===requests[winner].waitlistId).bookingId,result.id)
  assert.equal(after.state.waitlist.find(w=>w.id===requests[1-winner].waitlistId).status,'queued')
  await counts(other,6)
  await counts(dinner,6)
 }finally{await h.close()}
}
if(process.argv[1]===import.meta.filename)await waitlistSeatingJourney()
