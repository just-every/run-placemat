import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {test} from 'node:test'
import {installation,publicGuest} from './harness.mjs'
import {csvRecords} from './business-fixture.mjs'
import {addClinicInventory,clinics,profile,publishClinicSession,timezone} from '../../examples/brightpath-physio/fixture.mjs'

test('Brightpath profile requires a clinic on checkout and retains it in staff search and export',async()=>{
 const h=await installation({bindings:{PLACEMAT_BOOKING_PROFILE:profile}})
 let restored
 try {
  await addClinicInventory(h.command)
  const clinic=clinics[1].name
  const start=Math.ceil(Date.now()/1800000)*1800000
  const iso=hours=>new Date(start+hours*3600000).toISOString()
  const soon=await publishClinicSession(h.command,'Same-day sessions',iso(2),iso(3))
  const later=await publishClinicSession(h.command,'Physiotherapy appointments',iso(49),iso(51))
  const day=instant=>new Intl.DateTimeFormat('en-CA',{timeZone:timezone,dateStyle:'short'}).format(new Date(instant))
  const guest={as:''}
  const html=await (await h.request('/book',guest)).text()
  assert.match(html,/<h1>Book a physiotherapy appointment<\/h1>/)
  assert.match(html,/Brightpath Physio/)
  assert.match(html,/--rer-brand-accent:#28547A/)
  assert.doesNotMatch(html,/href="\/inquiry"|href="\/diner"/)
  const origin='https://brightpath.example.test'
  await h.command('embed.origins',{origins:[origin]})
  const widget=await h.request('/book?embed=1&origin='+encodeURIComponent(origin),guest)
  assert.match(widget.headers.get('content-security-policy'),/frame-ancestors https:\/\/brightpath\.example\.test/)
  const widgetHtml=await widget.text()
  assert.match(widgetHtml,/<h1>Book a physiotherapy appointment<\/h1>/)
  assert.doesNotMatch(widgetHtml,/href="\/inquiry"|href="\/diner"|Staff sign in/)

  const lookup=(date,area='')=>h.api('/api/public/search?'+new URLSearchParams({date,area,partySize:'1'}),undefined,guest)
  const noClinic=await lookup(day(later.startAt))
  assert.deepEqual(noClinic.areas,clinics.map(row=>row.name).sort())
  assert.deepEqual(noClinic.results,[])
  const slots=async area=>(await h.api('/api/public/services?'+new URLSearchParams({area,partySize:'1'}),undefined,guest)).services.find(row=>row.id===later.id).slots
  assert.deepEqual(await slots(''),[])
  assert.deepEqual(await slots('Unknown clinic'),[])
  assert.equal((await slots(clinic)).length,4)
  const availability=await lookup(day(soon.startAt),clinic)
  assert.ok(availability.results.some(slot=>slot.serviceId===later.id))
  assert.ok(!availability.results.some(slot=>slot.serviceId===soon.id))
  assert.equal(availability.policies.find(row=>row.serviceId===soon.id).leadMinutes,1440)

  const booking=publicGuest(later,0,{partySize:1,area:clinic})
  const checkout={requestId:randomUUID(),token:randomBytes(32).toString('hex')}
  const missing=await h.api('/api/public/booking-holds',{...checkout,booking:{...booking,area:''}},{...guest,status:400})
  assert.match(missing.error,/Clinic is required/)
  await h.api('/api/public/book',{...booking,area:''},{...guest,status:400})
  const early=await h.api('/api/public/book',publicGuest(soon,0,{partySize:1,area:clinic}),{...guest,status:409})
  assert.match(early.error,/1440 minutes of lead time/)
  await h.api('/api/public/book',{...booking,partySize:2},{...guest,status:409})
  const {hold}=await h.api('/api/public/booking-holds',{...checkout,booking},guest)
  assert.equal(hold.requiredArea,clinic)
  const {result}=await h.api('/api/public/book',{...booking,checkout},{...guest,status:201})
  assert.equal(result.area,clinic)
  assert.match(result.confirmation,/Your appointment at Brightpath Physio is booked/)
  const state=(await h.api('/api/state')).state
  assert.deepEqual(state.rooms.map(row=>row.name).sort(),noClinic.areas)
  assert.equal(state.tables.length,30)
  assert.equal(state.bookings[0].requiredArea,clinic)
  assert.ok(state.bookings[0].tableIds.every(id=>state.tables.find(table=>table.id===id).area===clinic))

  const timeline=area=>h.api('/api/timeline?'+new URLSearchParams({date:day(later.startAt),area}))
  assert.equal((await timeline(clinic)).rows[0].id,result.id)
  assert.deepEqual((await timeline(clinics[0].name)).rows,[])
  const output=await h.request('/api/business-export/bookings.csv')
  assert.equal(output.status,200)
  const records=csvRecords(await output.text())
  assert.equal(records.find(row=>row.id===result.id).requiredArea,clinic)

  restored=await installation({origin:'https://restored.example.test'})
  const otherPage=await (await restored.request('/book',guest)).text()
  assert.match(otherPage,/<h1>Book a table<\/h1>/)
  assert.doesNotMatch(otherPage,/Brightpath Physio|data-booking-profile/)
  assert.deepEqual((await restored.api('/api/state')).state.bookings,[])
  const archive=await h.api('/api/backup')
  await restored.api('/api/restore',{archive,confirm:'RESTORE'})
  const restoredBookings=(await restored.api('/api/state')).state.bookings
  assert.deepEqual(restoredBookings,state.bookings)
  assert.deepEqual(csvRecords(await (await restored.request('/api/business-export/bookings.csv')).text()),records)
  const restoredPage=await (await restored.request('/book',guest)).text()
  assert.match(restoredPage,/<h1>Book a table<\/h1>/)
  assert.doesNotMatch(restoredPage,/data-booking-profile/)
 } finally {
  await restored?.close()
  await h.close()
 }
})
