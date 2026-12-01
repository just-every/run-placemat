import assert from 'node:assert/strict'
import {chromium} from '@playwright/test'
import {installation,service} from './api/harness.mjs'
import {browserServer} from './browser-server.mjs'

for(const width of [1440,390]){
 const h=await installation(),transport=await browserServer(h)
 const browser=await chromium.launch({args:[`--ignore-certificate-errors-spki-list=${transport.certificateSpki}`]})
 const context=await browser.newContext({viewport:{width,height:1000},ignoreHTTPSErrors:true})
 const guests=await browser.newContext({viewport:{width,height:1000},ignoreHTTPSErrors:true})
 try{
  const {service:dinner}=await service(h)
  await context.addCookies(h.cookie.split('; ').map(value=>{
   const at=value.indexOf('=')
   return {name:value.slice(0,at),value:value.slice(at+1),url:transport.origin,secure:true,sameSite:'Lax'}
  }))
  const page=await context.newPage(),errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto(transport.origin+'/setup')
  await page.getByRole('checkbox').check()
  await page.getByRole('button',{name:'Finish setup',exact:true}).click()
  await page.getByRole('heading',{name:'Cedar & Salt',exact:true}).waitFor()
  await page.getByRole('link',{name:'Campaigns',exact:true}).click()
  await page.getByLabel('Campaign title').fill('Winter tasting menu')
  const message='Try our new menu.\nA table awaits at Cedar & Salt.'
  await page.getByLabel('Campaign message').fill(message)
  const preview=page.getByRole('article',{name:'Branded preview'})
  await preview.getByRole('heading',{name:'Winter tasting menu'}).waitFor()
  assert.equal(await preview.locator('#campaign-preview-message').textContent(),message)
  await preview.getByText('Cedar & Salt',{exact:true}).waitFor()
  await page.getByRole('button',{name:'Save draft'}).click()
  await page.getByRole('heading',{name:'Edit campaign draft'}).waitFor()
  assert.equal(await page.getByLabel('Campaign message').inputValue(),message)
  const link=new URL(await page.getByRole('textbox',{name:'Booking link'}).inputValue())
  assert.equal(link.origin,h.origin)
  const path=await preview.getByRole('link',{name:'Book a table'}).getAttribute('href')
  assert.equal(path,link.pathname+link.search)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'The campaign editor fits the viewport')

  for(const guest of [{name:'Alex Rowan',email:'alex@example.test'},{name:'Sam Patel',email:'sam@example.test'}]){
   const booking=await guests.newPage()
   booking.on('pageerror',error=>errors.push(error.message))
   await booking.goto(transport.origin+path)
   const search=booking.locator('[data-public-command=search]')
   await search.locator('[name=date]').fill(dinner.startAt.slice(0,10))
   await search.getByRole('button',{name:'Find available times'}).click()
   await booking.getByRole('status').filter({hasText:'Availability updated'}).waitFor()
   await booking.locator('[name=public-result]').selectOption({index:1})
   await booking.locator('[name=name]').fill(guest.name)
   await booking.locator('[name=email]').fill(guest.email)
   await booking.locator('[name=requestsAcknowledged]').check()
   await booking.getByRole('button',{name:'Confirm booking',exact:true}).click()
   await booking.getByRole('heading',{name:'Booking confirmed'}).waitFor()
   await booking.reload()
   await booking.getByRole('heading',{name:'Booking confirmed'}).waitFor()
   await booking.close()
  }
  const {state}=await h.api('/api/state'),campaignId=link.searchParams.get('campaign')
  assert.deepEqual(state.bookings.map(row=>row.attribution),Array(2).fill({door:'campaign',campaignId}))
  await h.command('booking.status',{bookingId:state.bookings[0].id,status:'seated'})
  await page.getByRole('button',{name:'Refresh conversions'}).click()
  await page.locator('#attributed-reservations:text-is("2")').waitFor()
  assert.equal(await page.locator('#attended-covers').textContent(),'2')
  assert.deepEqual(errors,[])
  console.log(`CRM-003 editor, link checkout, and conversion report passed at ${width}px`)
 }finally{
  await browser.close()
  await transport.close()
  await h.close()
 }
}
