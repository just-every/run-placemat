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
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(transport.origin+'/app');await page.locator('.app-main[aria-busy=false]').waitFor();await page.getByText('Future phone or concierge reservation',{exact:true}).click()
  const form=page.locator('[data-command="booking.phone"]');await form.locator('[name=guestId]').selectOption(guest.id);assert.equal(await form.locator('[name=name]').isDisabled(),true);await form.locator('[name=staffSource]').selectOption('concierge');await form.locator('[name=contactPreference]').selectOption('sms');await form.locator('[name=confirmationConsent]').check();await form.locator('[name=startAt]').fill(localTime(new Date(Date.parse(f.service.startAt)+90*60000).toISOString(),'Australia/Brisbane'));await form.locator('[name=requestsAcknowledged]').check()
  const shot=async(name,locator)=>{assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));if(shots)await locator.screenshot({path:resolve(shots,`BOOK-005-${name}-${width}.png`)})};await shot('returning-concierge-review',form)
  const before=h.messages.length;await form.getByRole('button',{name:'Create phone booking',exact:true}).click();await page.getByRole('status').filter({hasText:'Saved successfully'}).waitFor()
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
   await book.getByText('Future phone or concierge reservation',{exact:true}).click()
   await form.getByLabel('Guest name',{exact:true}).fill(guest.name)
   await form.getByLabel('Email (optional)',{exact:true}).fill(guest.email)
   await form.getByLabel('Party size',{exact:true}).fill(String(size))
   await form.locator('[name=staffSource]').selectOption({label})
   await form.locator('[name=requestsAcknowledged]').check()
   await form.getByRole('button',{name:'Create phone booking',exact:true}).click()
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
  await h.command('booking.management.send',{bookingId:website.id,acknowledged:true})
  const link=new URL(h.messages.at(-1).text.match(/https:\/\/[^\s]+\/manage-booking#[^\s]+/)[0])
  const token=new URLSearchParams(link.hash.slice(1)).get('token')
  const preview=await h.api('/api/public/booking-management/preview',{token,action:'change',startAt},{as:''})
  await h.api('/api/public/booking-management/commit',{token,previewId:preview.previewId,acknowledged:true},{as:''})
  for(const booking of staff){
   const {version}=await h.api('/api/state')
   await h.command('booking.phone.change',{bookingId:booking.id,startAt,partySize:booking.partySize,version},{as:cookie})
  }
  const {state}=await h.api('/api/state')
  assert.equal(state.bookings.length,4)
  assert.ok(state.bookings.every(b=>b.startAt===startAt),'All four bookings moved to the new arrival')
  await page.reload()
  await checkSources()
  await expect(totals).toHaveText('Covers by source · Google 3 · Instagram 4 · Phone 1 · Website 2')

  await h.command('booking.stage',{bookingId:staff[2].id,stage:'cancelled'},{as:cookie})
  await page.reload()
  await checkSources()
  await expect(row('Jules Rivers').getByText('cancelled',{exact:true})).toBeVisible()
  for(const [name,size] of [['Alex Rowan',2],['Sam Patel',1],['Morgan Lee',3]]){
   await expect(row(name).getByText('booked',{exact:true})).toBeVisible()
   await expect(row(name)).toContainText(`${size} guests`)
  }
  await expect(totals).toHaveText('Covers by source · Google 3 · Instagram 0 · Phone 1 · Website 2')
  await expect(book.getByText('6 / 40 covers',{exact:true})).toBeVisible()
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  assert.deepEqual(errors,[])
  console.log(`DIST-004 sources and covers after rescheduling and cancellation passed at ${width}`)
 }finally{await context.close();await browser.close();await transport.close();await h.close()}
}

// Shared host stands use the same future-booking door and retain explicit guest identity.
for(const width of [1440,390]){
 const {sharedDeviceFixture}=await import('./api/shared-device-fixture.mjs')
 const h=await installation(),transport=await browserServer(h),browser=await chromium.launch({headless:true,args:['--use-mock-keychain','--password-store=basic',`--ignore-certificate-errors-spki-list=${transport.certificateSpki}`]}),context=await browser.newContext({viewport:{width,height:1000},ignoreHTTPSErrors:true})
 try{
  const f=await sharedDeviceFixture(h),cookie=f.deviceCookie;await context.addCookies(cookie.split('; ').map(v=>{const i=v.indexOf('=');return {name:v.slice(0,i),value:v.slice(i+1),url:transport.origin,secure:true,sameSite:'Lax'}}))
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(transport.origin+'/hoststand');await page.locator(`[data-host-operator="${f.staff[0].id}"]`).click();await page.getByLabel('Personal PIN',{exact:true}).fill(f.staff[0].pin);await page.getByRole('button',{name:'Unlock host stand',exact:true}).click();await page.getByRole('status').filter({hasText:'Host stand unlocked'}).waitFor()
  await page.getByText('Phone booking',{exact:true}).click();const form=page.locator('[data-host-action="booking.phone"]');await form.locator('[name=guestId]').selectOption(f.guest.id);assert.equal(await form.locator('[name=name]').isDisabled(),true);await form.locator('[name=staffSource]').selectOption('concierge');await form.locator('[name=contactPreference]').selectOption('email');await form.locator('[name=confirmationConsent]').check();await form.locator('[name=startAt]').fill(localTime(new Date(Date.parse(f.service.startAt)+90*60000).toISOString(),'Australia/Brisbane'));await form.locator('[name=requestsAcknowledged]').check()
  const shot=async(name,locator)=>{assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));if(shots)await locator.screenshot({path:resolve(shots,`BOOK-005-shared-${name}-${width}.png`)})};await shot('returning-concierge-review',form)
  const before=h.messages.length;await form.getByRole('button',{name:'Create phone booking',exact:true}).click();await page.getByRole('status').filter({hasText:'Operation recorded'}).waitFor();const view=await h.api('/api/state'),booking=view.state.bookings.find(b=>b.staffIntake?.source==='concierge');assert.ok(booking);assert.equal(booking.guestId,f.guest.id);assert.equal(h.messages.length,before)
  const party=page.locator(`[data-device-booking="${booking.id}"]`);assert.match(await party.innerText(),/concierge.*email contact preference/);await shot('saved-floor-party',party);assert.deepEqual(errors,[])
  console.log(`BOOK-005 shared stand returning concierge intake and saved floor party passed at ${width}`)
 }finally{await context.close();await browser.close();await transport.close();await h.close()}
}
