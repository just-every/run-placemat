// REPORT-004: manager navigation, live hold expiry, check-ins, transactions and native CSV download.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium} from '@playwright/test'
import {browserServer} from './browser-server.mjs'
import {csvRecords} from './api/business-fixture.mjs'
import {experienceReportInstallation,tastingSettlement,seatAndCloseTasting} from './api/experience-report-fixture.mjs'

const browser=await chromium.launch({headless:true,args:['--use-mock-keychain','--password-store=basic']})
try{
 for(const width of [1440,390]){
  const fixture=await experienceReportInstallation(),{h,now,advanceTo,post}=fixture
  const transport=await browserServer(h,{clock:now}),context=await browser.newContext({viewport:{width,height:1000},ignoreHTTPSErrors:true})
  try{
   const f=await tastingSettlement(h),manager=await h.signIn('report-manager@example.test','admin')
   const operator=(await h.api('/api/state',undefined,{as:manager})).actor.id
   await h.command('team.reports',{operatorId:operator,serviceIds:[f.service.id]})
   async function signIn(cookie){
    await context.clearCookies()
    await context.addCookies(cookie.split('; ').map(value=>{
     const at=value.indexOf('=')
     return {name:value.slice(0,at),value:value.slice(at+1),url:transport.origin,secure:true,sameSite:'Lax'}
    }))
   }
   const page=await context.newPage(),errors=[]
   page.on('pageerror',error=>errors.push(error.message))
   await signIn(h.cookie)
   await page.goto(transport.origin+'/setup')
   await page.getByRole('checkbox').check()
   await page.getByRole('button',{name:'Finish setup',exact:true}).click()
   await page.getByRole('heading',{name:'Cedar & Salt',exact:true}).waitFor()
   await signIn(manager)
   await page.goto(transport.origin+'/app')
   await page.getByRole('link',{name:'Reservation reports',exact:true}).click()
   const report=page.locator('#experience-report-content'),open=report.getByRole('button',{name:'Open experience report'})
   await report.getByLabel('Experience service').selectOption(f.service.id)
   await open.click()
   await report.getByText(/4 booked · 2 held · 0 attended/).waitFor()
   await report.getByText('Seasonal pairing · 3 booked · 3 held',{exact:true}).waitFor()
   await report.getByText('Ticket inventory for the service',{exact:true}).click()
   await report.getByText(/2 unused of 8/).waitFor()
   await report.getByText('Seasonal pairing · 0 booked · 3 held',{exact:true}).waitFor()

   advanceTo(f.expiresAt)
   await open.click()
   await report.getByText(/4 booked · 0 held · 0 attended/).waitFor()
   assert.equal(await report.getByRole('heading',{name:/Seating ·/}).count(),2)

   await seatAndCloseTasting(f,fixture)
   await post('evt_charge','charge.succeeded',f.charge)
   await post('evt_refund','refund.created',f.refund)
   await open.click()
   await report.getByText(/4 booked · 0 held · 2 attended/).waitFor()
   const first=report.locator('section.card').first()
   await first.getByRole('heading',{name:/Seating · .*GMT\+10/}).waitFor()
   await first.getByText(/2 booked · 0 held · 2 attended/).waitFor()
   await first.getByText('Seasonal pairing · 2 booked · 0 held',{exact:true}).waitFor()
   await first.getByText('Net receipts $95.00',{exact:true}).waitFor()
   await first.getByText('Check-ins and reservations (1)',{exact:true}).click()
   await first.getByText('staff-recorded · seated',{exact:false}).waitFor()
   await first.locator('details').first().getByText(f.booking.id,{exact:true}).waitFor()
   await first.getByText('Stripe transactions (2)',{exact:true}).click()
   await first.getByText('re_tasting',{exact:true}).waitFor()
   assert.match(await first.innerText(),/Charge · \$120\.00[\s\S]*Refund · -\$25\.00/)
   assert.ok(!(await first.innerText()).includes('Private attendance note'))
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Report fits the viewport')

   const pending=page.waitForEvent('download')
   await report.getByRole('link',{name:'Download settlement CSV'}).click()
   const download=await pending
   assert.equal(download.suggestedFilename(),'placemat-experience-settlement.csv')
   const [summary,seating]=csvRecords(await readFile(await download.path(),'utf8'))
   assert.equal(summary.generatedAt,f.at(240))
   assert.equal(summary.heldTickets,'0')
   assert.equal(summary.netReceiptCents,'9500')
   assert.deepEqual(JSON.parse(summary.addOnsJson).map(a=>[a.name,a.bookedQuantity,a.heldQuantity]),[['Seasonal pairing',3,0]])
   assert.deepEqual([seating.seatingStartAt,seating.attendedTickets,seating.netReceiptCents],[f.at(0),'2','9500'])
   assert.deepEqual(JSON.parse(seating.transactionsJson).map(t=>[t.id,t.amountCents]),[['ch_tasting',12000],['re_tasting',-2500]])
   assert.deepEqual(errors,[])
   console.log(`REPORT-004 manager dashboard, hold expiry, check-ins, partial refund and settlement CSV passed at ${width}px`)
  }finally{await context.close();await transport.close();await h.close()}
 }
}finally{await browser.close()}
