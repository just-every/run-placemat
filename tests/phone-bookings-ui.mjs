import {localTime} from '../public/placemat-local-time.js'
// BOOK-005 first slice: a granted host identifies a returning concierge guest and books a future visit.
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium,expect} from '@playwright/test'
import {installation,service,publicGuest} from './api/harness.mjs'
import {browserServer} from './browser-server.mjs'
const shots=process.env.PLACEMAT_SCREENSHOTS
if(shots)await mkdir(shots,{recursive:true})
for(const width of [1440,390]){
 const h=await installation(),transport=await browserServer(h),browser=await chromium.launch({headless:true,args:['--use-mock-keychain','--password-store=basic',`--ignore-certificate-errors-spki-list=${transport.certificateSpki}`]}),context=await browser.newContext({viewport:{width,height:1000},ignoreHTTPSErrors:true})
 try{
  const f=await service(h,{tables:3,seats:4,covers:40});await h.api('/api/public/book',publicGuest(f.service,0,{name:'Elena Torres',phone:'+14155550101'}),{as:'',status:201})
  const guest=(await h.api('/api/guests?search=Elena')).guests[0],cookie=await h.signIn('synthetic-placemat-host@example.test','member','Priya Shah'),operator=(await h.api('/auth/operators')).find(p=>p.email==='synthetic-placemat-host@example.test')
  await h.command('team.host',{operatorId:operator.id,enabled:true});await context.addCookies(cookie.split('; ').map(v=>{const i=v.indexOf('=');return {name:v.slice(0,i),value:v.slice(i+1),url:transport.origin,secure:true,sameSite:'Lax'}}))
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(transport.origin+'/app');await page.locator('.app-main[aria-busy=false]').waitFor();await page.getByText('Add a staff reservation',{exact:true}).click()
  const form=page.locator('[data-command="booking.phone"]');await form.locator('[name=guestId]').selectOption(guest.id);assert.equal(await form.locator('[name=name]').isDisabled(),true);await form.locator('[name=staffSource]').selectOption('concierge');await form.locator('[name=contactPreference]').selectOption('sms');await form.locator('[name=confirmationConsent]').check();await form.locator('[name=startAt]').fill(localTime(new Date(Date.parse(f.service.startAt)+90*60000).toISOString(),'Australia/Brisbane'));await form.locator('[name=requestsAcknowledged]').check()
  const shot=async(name,locator)=>{assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));if(shots)await locator.screenshot({path:resolve(shots,`BOOK-005-${name}-${width}.png`)})};await shot('returning-concierge-review',form)
  const before=h.messages.length;await form.getByRole('button',{name:'Create reservation',exact:true}).click();await page.getByRole('status').filter({hasText:'Saved successfully'}).waitFor()
  const view=await h.api('/api/state'),booking=view.state.bookings.find(b=>b.staffIntake?.source==='concierge');assert.ok(booking);assert.equal(booking.guestId,guest.id);assert.equal(booking.staffIntake.contactPreference,'sms');assert.equal(h.messages.length,before,'Intake records the preference without pretending a confirmation was sent')
  assert.match(await page.locator('#bookings-list').innerText(),/concierge.*sms contact preference/);await shot('same-live-floor-schedule',page.locator('#bookings-list'));assert.deepEqual(errors,[])
  console.log(`BOOK-005 host returning-guest concierge intake and floor schedule passed at ${width}`)
 }finally{await context.close();await browser.close();await transport.close();await h.close()}
}

// DIST-004: the reservation book reconciles original sources with its active covers.
for(const width of [1440,390]){
 const h=await installation(),transport=await browserServer(h),browser=await chromium.launch({headless:true,args:['--use-mock-keychain','--password-store=basic',`--ignore-certificate-errors-spki-list=${transport.certificateSpki}`]}),context=await browser.newContext({viewport:{width,height:1000},ignoreHTTPSErrors:true})
 try{
  const {service:s}=await service(h,{tables:4,seats:4,covers:40})
  const website=(await h.api('/api/public/book',publicGuest(s,0),{as:'',status:201})).result
  const nextDay=value=>new Date(Date.parse(value)+24*60*60000).toISOString()
  const other=await h.command('service.save',{name:'Saturday dinner',startAt:nextDay(s.startAt),endAt:nextDay(s.endAt),turnMinutes:90,coverLimit:12})
  const publication=await h.command('proposal.prepare',{kind:'service.publish',plan:{serviceId:other.id},reason:'Review Saturday dinner'})
  await h.command('proposal.approve',{proposalId:publication.id})
  await h.api('/api/public/book',publicGuest(other,4,{partySize:4}),{as:'',status:201})
  const cookie=await h.signIn('channel-host@example.test','member','Channel host')
  const operator=(await h.api('/auth/operators')).find(p=>p.email==='channel-host@example.test')
  await h.command('team.host',{operatorId:operator.id,enabled:true})
  await context.addCookies(cookie.split('; ').map(v=>{const i=v.indexOf('=');return {name:v.slice(0,i),value:v.slice(i+1),url:transport.origin,secure:true,sameSite:'Lax'}}))
  const page=await context.newPage(),errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(transport.origin+'/app')
  await page.locator('.app-main[aria-busy=false]').waitFor()
  const book=page.locator('#bookings-list'),form=book.locator('form[data-command="booking.phone"]')
  const row=name=>book.locator('.bookings-table').getByRole('row').filter({hasText:name})
  const referrals=[['phone','Phone caller',1],['google','Google referral',3],['instagram','Instagram referral',4]]
  const staff=[]
  for(const [index,[source,label,size]] of referrals.entries()){
   const guest=publicGuest(s,index+1)
   await book.getByText('Add a staff reservation',{exact:true}).click()
   await form.getByLabel('Guest name',{exact:true}).fill(guest.name)
   await form.getByLabel('Email (optional)',{exact:true}).fill(guest.email)
   await form.getByLabel('Party size',{exact:true}).fill(String(size))
   await form.locator('[name=staffSource]').selectOption({label})
   await form.locator('[name=requestsAcknowledged]').check()
   await form.getByRole('button',{name:'Create reservation',exact:true}).click()
   await expect(row(guest.name)).toBeVisible()
   const booking=(await h.api('/api/state')).state.bookings.find(b=>b.staffIntake?.source===source)
   assert.ok(booking)
   staff.push(booking)
  }
  const names=[['Alex Rowan','Website · booking page'],['Sam Patel','Phone · none contact preference'],['Morgan Lee','Google · none contact preference'],['Jules Rivers','Instagram · none contact preference']]
  const checkSources=async()=>{
   for(const [name,source] of names)await expect(row(name).getByText(source,{exact:true})).toBeVisible()
  }
  const totals=book.locator('p').filter({hasText:/^Covers by source/})
  await checkSources()
  await expect(totals).toHaveText('Covers by source · Google 3 · Instagram 4 · Phone 1 · Website 2')
  await expect(book.getByText('10 / 40 covers',{exact:true})).toBeVisible()

  const startAt=new Date(Date.parse(s.startAt)+15*60000).toISOString()
  const [phone,google,instagram]=staff
  for(const booking of [website,google,instagram]){
   await h.command('booking.management.send',{bookingId:booking.id,acknowledged:true})
   const link=new URL(h.messages.at(-1).text.match(/https:\/\/[^\s]+\/manage-booking#[^\s]+/)[0])
   const token=new URLSearchParams(link.hash.slice(1)).get('token')
   const preview=await h.api('/api/public/booking-management/preview',{token,action:'change',startAt},{as:''})
   await h.api('/api/public/booking-management/commit',{token,previewId:preview.previewId,acknowledged:true},{as:''})
  }
  const {version}=await h.api('/api/state')
  await h.command('booking.phone.change',{bookingId:phone.id,startAt,partySize:phone.partySize,version},{as:cookie})
  const {state}=await h.api('/api/state')
  const shifted=state.bookings.filter(b=>b.serviceId===s.id)
  assert.equal(shifted.length,4)
  assert.ok(shifted.every(b=>b.startAt===startAt),'All four bookings moved to the new arrival')
  await page.reload()
  await checkSources()
  await expect(totals).toHaveText('Covers by source · Google 3 · Instagram 4 · Phone 1 · Website 2')

  const recordStatus=async(name,stage)=>{
   await row(name).getByRole('button',{name:'Update service',exact:true}).click()
   const statusForm=book.locator('#service-status-editor form[data-command="booking.stage"]')
   await statusForm.locator('[name=stage]').selectOption(stage)
   await statusForm.getByRole('button',{name:'Record service step',exact:true}).click()
   await expect(row(name).getByText(stage.replace('-', ' '),{exact:true})).toBeVisible()
  }
  await recordStatus('Jules Rivers','cancelled')
  await checkSources()
  await expect(row('Jules Rivers').getByText('cancelled',{exact:true})).toBeVisible()
  for(const [name,size] of [['Alex Rowan',2],['Sam Patel',1],['Morgan Lee',3]]){
   await expect(row(name)).toContainText(`${size} guests`)
  }
  await expect(totals).toHaveText('Covers by source · Google 3 · Instagram 0 · Phone 1 · Website 2')
  await expect(book.getByText('6 / 40 covers',{exact:true})).toBeVisible()
  await recordStatus('Morgan Lee','no-show')
  await checkSources()
  await expect(totals).toHaveText('Covers by source · Google 0 · Instagram 0 · Phone 1 · Website 2')
  await expect(book.getByText('3 / 40 covers',{exact:true})).toBeVisible()

  const servicePicker=page.locator('select[name=floor-service]')
  await servicePicker.selectOption(other.id)
  await expect(row('Taylor Quinn')).toBeVisible()
  await expect(row('Alex Rowan')).toHaveCount(0)
  await expect(totals).toHaveText('Covers by source · Website 4')
  await expect(book.getByText('4 / 12 covers',{exact:true})).toBeVisible()
  await servicePicker.selectOption(s.id)
  await expect(row('Taylor Quinn')).toHaveCount(0)
  await expect(totals).toHaveText('Covers by source · Google 0 · Instagram 0 · Phone 1 · Website 2')
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  assert.deepEqual(errors,[])
  console.log(`DIST-004 sources and covers after rescheduling, cancellation, no-show and service switching passed at ${width}`)
 }finally{await context.close();await browser.close();await transport.close();await h.close()}
}

// Shared host stands use the same future-booking door and retain explicit guest identity.
for(const width of [1440,390]){
 const {sharedDeviceFixture}=await import('./api/shared-device-fixture.mjs')
 const h=await installation(),transport=await browserServer(h),browser=await chromium.launch({headless:true,args:['--use-mock-keychain','--password-store=basic',`--ignore-certificate-errors-spki-list=${transport.certificateSpki}`]}),context=await browser.newContext({viewport:{width,height:1000},ignoreHTTPSErrors:true})
 try{
  const f=await sharedDeviceFixture(h),cookie=f.deviceCookie;await context.addCookies(cookie.split('; ').map(v=>{const i=v.indexOf('=');return {name:v.slice(0,i),value:v.slice(i+1),url:transport.origin,secure:true,sameSite:'Lax'}}))
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(transport.origin+'/hoststand');await page.locator(`[data-host-operator="${f.staff[0].id}"]`).click();await page.getByLabel('Personal PIN',{exact:true}).fill(f.staff[0].pin);await page.getByRole('button',{name:'Unlock host stand',exact:true}).click();await page.getByRole('status').filter({hasText:'Host stand unlocked'}).waitFor()
  await page.getByText('Staff reservation',{exact:true}).click();const form=page.locator('[data-host-action="booking.phone"]');await form.locator('[name=guestId]').selectOption(f.guest.id);assert.equal(await form.locator('[name=name]').isDisabled(),true);await form.locator('[name=staffSource]').selectOption('concierge');await form.locator('[name=contactPreference]').selectOption('email');await form.locator('[name=confirmationConsent]').check();await form.locator('[name=startAt]').fill(localTime(new Date(Date.parse(f.service.startAt)+90*60000).toISOString(),'Australia/Brisbane'));await form.locator('[name=requestsAcknowledged]').check()
  const shot=async(name,locator)=>{assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));if(shots)await locator.screenshot({path:resolve(shots,`BOOK-005-shared-${name}-${width}.png`)})};await shot('returning-concierge-review',form)
  const before=h.messages.length;await form.getByRole('button',{name:'Create reservation',exact:true}).click();await page.getByRole('status').filter({hasText:'Operation recorded'}).waitFor();const view=await h.api('/api/state'),booking=view.state.bookings.find(b=>b.staffIntake?.source==='concierge');assert.ok(booking);assert.equal(booking.guestId,f.guest.id);assert.equal(h.messages.length,before)
  const party=page.locator(`[data-device-booking="${booking.id}"]`);assert.match(await party.innerText(),/concierge.*email contact preference/);await shot('saved-floor-party',party)
  console.log(`BOOK-005 shared stand returning concierge intake and saved floor party passed at ${width}`)

  const [source,label]=width===1440?['google','Google']:['instagram','Instagram']
  const at=minutes=>new Date(Date.parse(f.service.startAt)+minutes*60000).toISOString()
  await page.getByText('Staff reservation',{exact:true}).click()
  await form.locator('[name=name]').fill('Referral guest')
  await form.locator('[name=staffSource]').selectOption(source)
  await form.locator('[name=startAt]').fill(localTime(at(105),'Australia/Brisbane'))
  await form.locator('[name=requestsAcknowledged]').check()
  await form.getByRole('button',{name:'Create reservation',exact:true}).click()
  const referral=page.locator('[data-device-booking]').filter({has:page.getByRole('heading',{name:'Referral guest',exact:true})})
  await expect(referral).toContainText(`${label} · none contact preference`)
  await referral.getByText('Change staff reservation',{exact:true}).click()
  const change=referral.locator('[data-host-action="booking.phone.change"]')
  await change.locator('[name=startAt]').fill(localTime(at(120),'Australia/Brisbane'))
  await change.getByRole('button',{name:'Change booking',exact:true}).click()
  await expect(change).toHaveCount(1)
  await expect(change.locator('[name=startAt]')).not.toBeVisible()
  const moved=(await h.api('/api/state')).state.bookings.find(b=>b.staffIntake?.source===source)
  assert.equal(moved.startAt,at(120))
  await expect(referral).toContainText(`${label} · none contact preference`)
  assert.deepEqual(errors,[])
  console.log(`DIST-004 ${label} referral intake and rescheduling on the shared stand passed at ${width}`)
 }finally{await context.close();await browser.close();await transport.close();await h.close()}
}
