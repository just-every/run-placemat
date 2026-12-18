import {moreFilters} from './staff-controls.mjs'
import assert from 'node:assert/strict'
import {installation} from './api/harness.mjs'
import {browserServer} from './browser-server.mjs'
import {addClinicInventory,profile,publishClinicSession,timezone} from '../examples/brightpath-physio/fixture.mjs'
import {runBrowserJourneys} from './browser-journeys.mjs'

export async function bookingProfileJourney(browser) {
 const h=await installation({bindings:{PLACEMAT_BOOKING_PROFILE:profile}})
 try {
  await addClinicInventory(h.command)
  const start=Math.ceil(Date.now()/86400000)*86400000+2*86400000+9*3600000
  const service=await publishClinicSession(h.command,'Physiotherapy appointments',new Date(start).toISOString(),new Date(start+2*3600000).toISOString())
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,dateStyle:'short'}).format(new Date(service.startAt))
  const transport=await browserServer(h)
  try {
   const context=await browser.newContext({ignoreHTTPSErrors:true})
   try {
    const page=await context.newPage(),errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    await page.goto(transport.origin+'/book')
    await page.getByRole('heading',{name:profile.heading}).waitFor()
    await page.getByText(profile.intro,{exact:false}).waitFor()
    await page.locator('#public-content[aria-busy]').waitFor({state:'detached'})
    const clinic=page.locator('select[name=area]'),findTimes=page.getByRole('button',{name:'Find available times'})
    await clinic.locator('option').filter({hasText:'Headingley'}).waitFor({state:'attached'})
    assert.equal(await clinic.evaluate(select=>select.labels[0].firstChild.textContent),'Clinic')
    assert.equal(await clinic.evaluate(select=>select.required),true)
    assert.equal(await findTimes.evaluate(button=>getComputedStyle(button).backgroundColor),'rgb(40, 84, 122)')
    assert.equal(await page.getByLabel('Party size').count(),0)
    assert.equal(await page.getByLabel('Dining experience').count(),0)
    await page.getByLabel('Date',{exact:true}).fill(day)
    await clinic.selectOption('Headingley')
    await findTimes.click()
    const policy=page.getByRole('region',{name:'Booking policy'})
    await policy.getByText('Book at least 24 hours ahead.',{exact:false}).waitFor()
    assert.match(await policy.innerText(),/Bookings are for 1 person; contact us for groups over 1; bookings open 30 days ahead; no same-day cutoff; starts every 30 minutes/)
    await page.locator('[name=public-result]').selectOption({index:1})
    await page.getByRole('heading',{name:'Your selected appointment'}).waitFor()
    await page.getByLabel('Your name',{exact:true}).fill('Alex Rowan')
    await page.getByLabel('Email',{exact:true}).fill('patient@example.test')
    assert.equal(await page.getByText('Occasion and special requests').count(),0)
    await page.getByRole('button',{name:'Hold and review'}).click()
    await page.getByRole('heading',{name:'Appointment held for you'}).waitFor()
    await page.getByRole('article',{name:'Checkout hold'}).getByText('Clinic: Headingley',{exact:true}).waitFor()
    await page.getByRole('button',{name:'Finish appointment'}).click()
    await page.getByRole('heading',{name:'Booking confirmed'}).waitFor()
    assert.match(await page.locator('.booking-confirmation').innerText(),/Clinic: Headingley/)
    assert.deepEqual(errors,[])

    const cookies=h.cookie.split('; ').map(value=>{
     const separator=value.indexOf('=')
     return {name:value.slice(0,separator),value:value.slice(separator+1),url:transport.origin,secure:true,sameSite:'Lax'}
    })
    await context.addCookies(cookies)
    await page.goto(transport.origin+'/setup')
    await page.getByRole('checkbox').check()
    await page.getByRole('button',{name:'Finish setup'}).click()
    await page.locator('form[data-timeline-filter]').waitFor()
    const filters=page.locator('form[data-timeline-filter]')
    await filters.getByLabel('Day (venue date)').fill(day)
    const clinicFilter=filters.locator('select[name=area]')
    assert.equal(await clinicFilter.evaluate(select=>select.labels[0].firstChild.textContent),'Clinic')
    await moreFilters(filters)
    await clinicFilter.selectOption('Headingley')
    await filters.getByRole('button',{name:'Apply timeline filters'}).click()
    await page.locator('.timeline-table').getByText('Clinic: Headingley',{exact:true}).waitFor()
    assert.deepEqual(errors,[])
    console.log('Brightpath booking, clinic selection, notice, branded hold and staff timeline passed')
   } finally {
    await context.close()
   }
  } finally {
   await transport.close()
  }
 } finally {
  await h.close()
 }
}

if(import.meta.main)await runBrowserJourneys(bookingProfileJourney)
