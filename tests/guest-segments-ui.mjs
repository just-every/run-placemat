import {openSection} from './staff-controls.mjs'
import assert from 'node:assert/strict'
import {expect} from '@playwright/test'
import {installation} from './api/harness.mjs'
import {guestSegmentsFixture} from './api/guest-segments-fixture.mjs'
import {browserServer} from './browser-server.mjs'
import {runBrowserJourneys} from './browser-journeys.mjs'

export async function guestSegmentsJourney(browser) {
 for(const width of [1440,390]){
  const h=await installation(),transport=await browserServer(h)

  const context=await browser.newContext({viewport:{width,height:1000},ignoreHTTPSErrors:true})
  try{
   const {booking,toErase}=await guestSegmentsFixture(h),member=await h.signIn('segment-reader@example.test')
   const cookies=cookie=>cookie.split('; ').map(pair=>{
    const at=pair.indexOf('=')
    return {name:pair.slice(0,at),value:pair.slice(at+1),url:transport.origin,secure:true,sameSite:'Lax'}
   })
   await context.addCookies(cookies(h.cookie))
   const page=await context.newPage(),errors=[]
   page.on('pageerror',error=>errors.push(error.message))
   await page.goto(transport.origin+'/setup')
   await page.getByRole('checkbox').check()
   await page.getByRole('button',{name:'Finish setup',exact:true}).click()
   await page.locator('.app-main[aria-busy=false]').waitFor()
   await openSection(page,'Guests')
   await page.getByText('Saved guest segments',{exact:true}).click()
   const panel=page.locator('#guest-segments'),results=panel.locator('[data-segment-results]')
   await panel.getByLabel('Segment name').fill('Patio regulars')
   await panel.getByLabel('Minimum days since last visit').fill('45')
   await panel.getByLabel('Maximum days since last visit').fill('70')
   await panel.getByLabel('Minimum completed visits').fill('2')
   await panel.getByLabel('VIP level').selectOption('regular')
   await panel.getByLabel('Guest tag').fill('Patio')
   await panel.getByRole('button',{name:'Preview matches'}).click()
   await expect(results).toContainText('2 matches · 1 excluded')
   await expect(results).toContainText('Returning Diner')
   await expect(results).toContainText('Marketing consent unknown · POS spend unknown')
   await expect(results).toContainText('Profile has the tag “Patio”.')
   await results.getByText('Why guests were excluded').click()
   await expect(results.getByText('This filter requires at least 2.',{exact:false})).toBeVisible()
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Saved guest segments fit the viewport')
   await panel.getByRole('button',{name:'Save new segment'}).click()
   await expect(panel.getByRole('status')).toContainText('Saved “Patio regulars”')
   await page.reload()
   await page.locator('.app-main[aria-busy=false]').waitFor()
   await page.getByText('Saved guest segments',{exact:true}).click()
   await panel.getByRole('combobox',{name:/^Saved segment/}).selectOption({label:'Patio regulars'})
   await panel.getByRole('button',{name:'Run saved segment'}).click()
   await expect(results).toContainText('2 matches · 1 excluded')
   await expect(panel.getByLabel('Guest tag')).toHaveValue('Patio')

   const previewPath='**/api/guests/segments/preview?id=*',heldPreview=Promise.withResolvers()
   await page.route(previewPath,route=>heldPreview.resolve(route),{times:1})
   const oldSearch=await page.locator('#guest-search').elementHandle()
   await Promise.all([
    page.waitForRequest(previewPath),
    panel.getByRole('button',{name:'Run saved segment'}).click(),
   ])
   // Refresh the floor while the preview is in flight, then let it read the new snapshot.
   await h.command('booking.status',{bookingId:booking.id,status:'seated'})
   await h.command('booking.status',{bookingId:booking.id,status:'completed'})
   await h.command('guest.erase',{guestId:toErase.id,confirm:'ERASE'})
   await page.getByRole('button',{name:'Refresh',exact:true}).click()
   await page.waitForFunction(input=>!input.isConnected,oldSearch)
   const preview=await heldPreview.promise
   const [response]=await Promise.all([page.waitForResponse(previewPath),preview.continue()])
   assert.equal(response.status(),200)
   await expect(results).toContainText('0 matches · 2 excluded')
   await results.getByText('Why guests were excluded').click()
   await expect(results).toContainText('Last completed visit was 0 days ago')
   await expect(results).not.toContainText(toErase.name)

   await context.clearCookies()
   await context.addCookies(cookies(member))
   await page.goto(transport.origin+'/app#guests')
   await page.locator('.app-main[aria-busy=false]').waitFor()
   await expect(panel.getByText('Saved guest segments',{exact:true})).toHaveCount(0)
   assert.deepEqual(errors,[])
   console.log(`CRM-001 saved guest segments, live membership and staff access passed at ${width}px`)
  }finally{await context.close();await transport.close();await h.close()}
 }
}

if(import.meta.main)await runBrowserJourneys(guestSegmentsJourney)
