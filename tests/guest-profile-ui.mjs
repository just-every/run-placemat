import assert from 'node:assert/strict'
import {chromium,expect} from '@playwright/test'
import {installation,publicGuest} from './api/harness.mjs'
import {sharedDeviceFixture} from './api/shared-device-fixture.mjs'
import {browserServer} from './browser-server.mjs'

async function findGuest(page){
 await expect(page.locator('.app-main')).toHaveAttribute('aria-busy','false')
 await page.getByRole('searchbox',{name:'Find a guest'}).fill('(415) 555-0123')
 const cards=page.locator('#guest-results > details')
 await expect(cards).toHaveCount(1)
 await expect(cards.locator('.guest-name')).toHaveText('Jordan Ellis')
 await cards.locator(':scope > summary').click()
 return cards
}

for(const width of [1440,390]){
 const h=await installation(),transport=await browserServer(h)
 const browser=await chromium.launch({headless:true,args:[`--ignore-certificate-errors-spki-list=${transport.certificateSpki}`]})
 const context=await browser.newContext({viewport:{width,height:1000},ignoreHTTPSErrors:true})
 try{
  const f=await sharedDeviceFixture(h,{enroll:false,pins:false,phone:'+1 415 555 0123'}),host=f.staff[0]
  await h.command('booking.status',{bookingId:f.booking.id,status:'seated'})
  await h.command('booking.status',{bookingId:f.booking.id,status:'completed'})
  await h.command('booking.stage',{bookingId:f.booking.id,stage:'ready'})
  await context.addCookies(host.cookie.split('; ').map(value=>{
   const at=value.indexOf('=')
   return {name:value.slice(0,at),value:value.slice(at+1),url:transport.origin,secure:true,sameSite:'Lax'}
  }))
  const page=await context.newPage(),errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto(transport.origin+'/app#guests')
  const card=await findGuest(page),save=card.getByRole('button',{name:'Save profile',exact:true})
  await expect(card).toContainText('1 recorded visits')
  await expect(card.getByRole('textbox',{name:'Guest notes'})).toHaveCount(0)
  await card.getByLabel('Tags (comma separated)').fill('Anniversary, Returning guest')
  await card.getByLabel('VIP level').selectOption('vip')
  await card.getByLabel('Seating preference').fill('Quiet window table')
  await save.click()
  await expect(page.getByRole('status').filter({hasText:'Saved successfully.'})).toBeVisible()
  await expect(card).toContainText('Staff observed · Avery Host')
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Guest profile fits viewport')

  const booking=(await h.api('/api/public/book',publicGuest(f.service,0,{name:f.guest.name,email:f.guest.email,
   startAt:new Date(Date.parse(f.booking.startAt)+90*60000).toISOString()}),{as:'',status:201})).result
  await page.goto(transport.origin+'/app#floor')
  const row=page.locator('#bookings-list tbody tr').filter({has:page.locator(`[data-action="service-status"][data-id="${booking.id}"]`)})
  await row.getByRole('button',{name:'Update service',exact:true}).click()
  const status=page.locator('#service-status-editor')
  await status.getByLabel('Next service step').selectOption('arrived')
  await status.getByRole('button',{name:'Record service step',exact:true}).click()
  await expect(row.locator('[data-status=arrived]')).toBeVisible()
  const guest=row.getByRole('cell').first()
  for(const value of ['VIP','Tags: Anniversary, Returning guest','Seating preference: Quiet window table']){
   await expect(guest.locator('p').filter({hasText:value})).toContainText('Staff observed · Avery Host')
  }

  await h.command('team.host',{operatorId:host.id,enabled:false})
  await page.reload()
  await page.getByRole('link',{name:'Guests',exact:true}).click()
  const readOnlyCard=await findGuest(page)
  await expect(readOnlyCard).toContainText('Quiet window table')
  await expect(readOnlyCard.getByRole('button',{name:'Save profile'})).toHaveCount(0)
  assert.deepEqual(errors,[])
  console.log(`GUEST-002 phone lookup, host profile edit, returning arrival attribution and read-only view passed at ${width}`)
 }finally{await context.close();await browser.close();await transport.close();await h.close()}
}
