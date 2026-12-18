import {openSection} from './staff-controls.mjs'
import assert from 'node:assert/strict'
import {expect} from '@playwright/test'
import {checkMatchesFixture} from './api/check-matches-fixture.mjs'
import {browserServer} from './browser-server.mjs'
import {runBrowserJourneys} from './browser-journeys.mjs'

export async function checkMatchesJourney(browser){
const {h,alex,sam,checks,now}=await checkMatchesFixture()
let transport,context
try{
 transport=await browserServer(h)
 context=await browser.newContext({viewport:{width:390,height:900},ignoreHTTPSErrors:true,extraHTTPHeaders:{'x-placemat-test-clock':String(now)}})
 await context.addCookies(h.cookie.split('; ').map(cookie=>{
  const at=cookie.indexOf('=')
  return {name:cookie.slice(0,at),value:cookie.slice(at+1),url:transport.origin,secure:true,sameSite:'Lax'}
 }))
 const page=await context.newPage(),errors=[]
 page.on('pageerror',error=>errors.push(error.message))
 await page.goto(transport.origin+'/setup')
 await page.getByRole('checkbox').check()
 await page.getByRole('button',{name:'Finish setup',exact:true}).click()
 await openSection(page,'Guests')
 await page.getByText('Match checks to guests',{exact:true}).click()
 await page.getByText('Record check references and splits',{exact:true}).click()
 const form=page.locator('form[data-command="check.record"]')
 await form.getByRole('button',{name:'Add another check'}).click()
 const localTime=iso=>new Date(Date.parse(iso)+10*60*60*1000).toISOString().slice(0,16)
 for(const [i,check] of checks.entries()){
  const row=form.locator('[data-pos-check]').nth(i)
  await row.getByLabel('Check reference').fill(check.reference)
  await row.getByLabel('Check table').selectOption(check.tableId)
  await row.getByLabel('Check time (Australia/Brisbane)').fill(localTime(check.checkedAt))
  await row.getByLabel('Amount or split amounts (USD)').fill(check.amountsCents.map(cents=>(cents/100).toFixed(2)).join(', '))
 }
 await form.getByRole('button',{name:'Record checks',exact:true}).click()
 const group=page.locator('[data-check-group]')
 await expect(group.locator(':scope > summary')).toHaveText('Combined checks T1-104 + T1-098')
 const first=group.locator('[data-check]').first(),split=first.locator('[data-check-split="1"]')
 await expect(first).toContainText('Party used this table earlier in the visit')
 await expect(first).toContainText('Sam Patel · Strong')
 await expect(first).toContainText('Alex Rowan · Possible')
 await expect(split.getByLabel('Guest for this split')).toHaveValue('')
 async function match(card,guest){
  await card.getByLabel('Guest for this split').selectOption(`${guest.guestId}/${guest.id}`)
  await card.getByRole('button',{name:'Confirm match'}).click()
  await expect(card.getByRole('button',{name:'Reverse match'})).toBeVisible()
 }
 await match(split,sam)
 await match(first.locator('[data-check-split="2"]'),sam)
 await match(group.locator('[data-check]').last().locator('[data-check-split="1"]'),alex)

 const alexProfile=page.locator('#guest-results > details').filter({hasText:'Alex Rowan'})
 const samProfile=page.locator('#guest-results > details').filter({hasText:'Sam Patel'})
 for(const profile of [alexProfile,samProfile])await profile.locator(':scope > summary').click()
 await expect(alexProfile.locator('[data-check-spend]')).toHaveText('Attributed check spend $20.00')
 await expect(samProfile.locator('[data-check-spend]')).toHaveText('Attributed check spend $100.00')
 await split.getByLabel('Reversal reason').fill('Checked the split receipt')
 await split.getByRole('button',{name:'Reverse match'}).click()
 await expect(samProfile.locator('[data-check-spend]')).toHaveText('Attributed check spend $37.50')
 await match(split,alex)
 await expect(alexProfile.locator('[data-check-spend]')).toHaveText('Attributed check spend $82.50')
 await expect(samProfile.locator('[data-check-spend]')).toHaveText('Attributed check spend $37.50')
 await split.getByText('Match history',{exact:true}).click()
 await expect(split.getByText(/Checked the split receipt/)).toBeVisible()
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390)
 await page.route('**/api/check-matches',route=>route.fulfill({status:503,json:{error:'Unavailable'}}))
 await page.reload()
 await expect(page.getByText('Check matches are unavailable. Refresh the venue to try again.')).toBeVisible()
 await expect(alexProfile).toBeVisible()
 await page.unroute('**/api/check-matches')
 await page.reload()
 await alexProfile.locator(':scope > summary').click()
 await expect(alexProfile.locator('[data-check-spend]')).toHaveText('Attributed check spend $82.50')
 assert.deepEqual(errors,[])
 console.log('POS-006 browser: grouped check entry, ambiguous split review, reversal and corrected guest spend')
}finally{
 if(context)await context.close()
 if(transport)await transport.close()
 await h.close()
}
}

if(import.meta.main)await runBrowserJourneys(checkMatchesJourney)
