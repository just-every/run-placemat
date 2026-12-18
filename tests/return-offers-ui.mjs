import {openSection} from './staff-controls.mjs'
import assert from 'node:assert/strict'
import {expect} from '@playwright/test'
import {installation,publicGuest} from './api/harness.mjs'
import {feedbackFixture} from './api/feedback-fixture.mjs'
import {browserServer} from './browser-server.mjs'
import {runBrowserJourneys} from './browser-journeys.mjs'

export async function returnOfferJourney(browser) {
 for(const width of [1440,390]){
  const h=await installation(),transport=await browserServer(h)

  try{
   const f=await feedbackFixture(h,{count:1}),original=f.bookings[0]
   await h.api('/api/public/feedback/submit',{token:f.tokens[0],rating:1,comment:'Please follow up'},{as:''})
   const startAt=new Date(Date.parse(original.startAt)+60*60_000).toISOString()
   const booking=(await h.api('/api/public/book',publicGuest(f.service,0,{startAt}),{as:'',status:201})).result
   const expiresOn=new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Brisbane',dateStyle:'short'}).format(new Date(startAt))
   const context=await browser.newContext({viewport:{width,height:1000},ignoreHTTPSErrors:true})
   await context.addCookies(h.cookie.split('; ').map(cookie=>{
    const at=cookie.indexOf('=')
    return {name:cookie.slice(0,at),value:cookie.slice(at+1),url:transport.origin,secure:true,sameSite:'Lax'}
   }))
   const page=await context.newPage(),errors=[]
   page.on('pageerror',error=>errors.push(error.message))
   await page.goto(transport.origin+'/setup')
   await page.getByRole('checkbox').check()
   await page.getByRole('button',{name:'Finish setup',exact:true}).click()
   await page.getByRole('heading',{name:'Cedar & Salt',exact:true}).waitFor()
   const ready=page.locator('.app-main[aria-busy=false]')
   await ready.waitFor()
   await openSection(page,'Guests')
   const card=page.locator('#guest-results > details').filter({hasText:'Alex Rowan'})
   await card.locator(':scope > summary').click()
   const offers=card.getByRole('region',{name:'Return offers'})
   await offers.getByText('Issue a return offer',{exact:true}).click()
   const issue=offers.locator('form[data-command="return-offer.issue"]')
   await issue.getByLabel('Complimentary perk').fill('Dessert for two')
   await issue.getByLabel('Expiry date', {exact:false}).fill(expiresOn)
   await issue.getByLabel('Recovery case').selectOption(f.visits[0].id)
   await issue.getByRole('button',{name:'Issue offer',exact:true}).click()
   await expect(offers.getByText('Dessert for two',{exact:true})).toBeVisible()
   await expect(offers.getByText('No eligible attended return reservations.')).toBeVisible()
   await ready.waitFor()
   await h.command('booking.status',{bookingId:booking.id,status:'seated'})
   await page.getByRole('button',{name:'Refresh',exact:true}).click()
   // The guest list can render while other staff sections are still loading and the form is inert.
   await ready.waitFor()
   const returnVisit=offers.getByRole('combobox',{name:'Attended return reservation'})
   await returnVisit.selectOption(booking.id)
   await expect(returnVisit).toHaveValue(booking.id)
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Guest history fits the viewport')
   const [redemption]=await Promise.all([
    page.waitForResponse(r=>r.url().endsWith('/api/commands')&&r.request().postDataJSON()?.command==='return-offer.redeem'),
    offers.getByRole('button',{name:'Record redemption',exact:true}).click(),
   ])
   assert.ok(redemption.ok(),`Redemption returned HTTP ${redemption.status()}`)
   assert.equal(redemption.request().postDataJSON().payload.bookingId,booking.id)
   await expect(offers.getByText(/Redeemed .*Return visit/)).toBeVisible()
   await expect(returnVisit).toHaveCount(0)
   assert.deepEqual(errors,[])
   console.log(`CRM-006 return offer issue and redemption from Guest History passed at ${width}px`)
  }finally{await transport.close();await h.close()}
 }
}

if(import.meta.main)await runBrowserJourneys(returnOfferJourney)
