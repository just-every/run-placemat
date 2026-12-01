import assert from 'node:assert/strict'
import {devices,expect} from '@playwright/test'
import {localTime} from '../public/placemat-local-time.js'
import {installation,publicGuest,service} from './api/harness.mjs'
import {browserServer} from './browser-server.mjs'
import {runBrowserJourneys} from './browser-journeys.mjs'

export async function socialBookingLinksJourney(browser) {
 const h=await installation(),transport=await browserServer(h)

 try{
  const {service:dinner}=await service(h,{tables:1,seats:4,covers:40})
  const ownerContext=await browser.newContext({ignoreHTTPSErrors:true})
  const guestContext=await browser.newContext({...devices['iPhone 13'],ignoreHTTPSErrors:true})
  const [owner,guest]=await Promise.all([ownerContext.newPage(),guestContext.newPage()])
  const errors=[]
  for(const page of [owner,guest])page.on('pageerror',error=>errors.push(error.message))
  const cookies=h.cookie.split('; ').map(value=>{
   const at=value.indexOf('=')
   return {name:value.slice(0,at),value:value.slice(at+1),url:transport.origin,secure:true,sameSite:'Lax'}
  })
  await ownerContext.addCookies(cookies)
  await owner.goto(transport.origin+'/setup')
  await owner.getByRole('checkbox').check()
  await owner.getByRole('button',{name:'Finish setup',exact:true}).click()
  await owner.locator('.app-main[aria-busy=false]').waitFor()
  const settings=owner.locator('#social-booking-settings')
  await settings.getByText('Instagram and Facebook booking links',{exact:true}).click()
  await settings.getByLabel('Social channel').selectOption('instagram')
  await settings.getByLabel('Campaign').fill('Summer evenings')
  await settings.getByRole('button',{name:'Create booking link'}).click()
  const linkCard=settings.locator('article').filter({hasText:'Instagram · Summer evenings'})
  const bookingLink=linkCard.getByLabel('Booking link')
  await bookingLink.waitFor()
  const url=new URL(await bookingLink.inputValue())
  assert.equal(url.pathname,'/book')
  assert.ok(url.searchParams.get('social'))

  await guest.goto(url.href,{referer:'https://www.instagram.com/'})
  await guest.locator('[data-public-command=search] [name=date]').fill(dinner.startAt.slice(0,10))
  await guest.locator('[name=partySize]').fill('4')
  await guest.getByRole('button',{name:'Find available times'}).click()
  await guest.getByRole('status').filter({hasText:'Availability updated'}).waitFor()
  await guest.locator('[name=public-result]').selectOption({index:1})
  await guest.getByLabel('Your name',{exact:true}).fill('Ari Rivera')
  await guest.getByLabel('Email',{exact:true}).fill('ari@example.test')
  await guest.locator('[name=requestsAcknowledged]').check()
  await guest.getByRole('button',{name:'Hold and review'}).click()
  await guest.getByRole('heading',{name:'Table held for you'}).waitFor()
  const direct=publicGuest(dinner,1,{partySize:4,startAt:new Date(dinner.startAt).toISOString()})
  await h.api('/api/public/book',direct,{as:'',status:409})
  assert.equal((await h.api('/api/state')).state.bookings.length,0)
  await guest.getByRole('button',{name:'Finish reservation'}).click()
  await guest.getByRole('heading',{name:'Booking confirmed'}).waitFor()
  assert.ok(await guest.evaluate(()=>innerWidth===390&&document.documentElement.scrollWidth<=innerWidth+1))
  await h.api('/api/public/book',direct,{as:'',status:409})

  const [reservation]=(await h.api('/api/state')).state.bookings
  const attribution={door:'social-link',linkId:url.searchParams.get('social'),channel:'instagram',campaign:'Summer evenings'}
  assert.deepEqual(reservation.attribution,attribution)
  await guest.goto(transport.origin+'/book')
  await guest.locator('[name=date]').waitFor()
  await expect(guest.getByRole('heading',{name:'Booking confirmed'})).toHaveCount(0)
  await guest.goto(url.href)
  await guest.getByRole('heading',{name:'Booking confirmed'}).waitFor()
  assert.equal((await h.api('/api/state')).state.bookings.length,1)

  await owner.getByRole('button',{name:'Refresh',exact:true}).click()
  const bookRow=owner.locator('.bookings-table > tbody > tr').filter({hasText:'Ari Rivera'})
  await expect(bookRow).toContainText('Instagram · Summer evenings')

  const stale=await guestContext.newPage()
  stale.on('pageerror',error=>errors.push(error.message))
  await stale.goto(url.href)
  await stale.locator('[data-public-command=search] [name=date]').fill(dinner.startAt.slice(0,10))
  await stale.getByRole('button',{name:'Find available times'}).click()
  await stale.getByRole('status').filter({hasText:'Availability updated'}).waitFor()
  await stale.locator('[name=public-result]').selectOption({index:1})
  await stale.getByLabel('Your name',{exact:true}).fill('Sam Rivera')
  await stale.getByLabel('Email',{exact:true}).fill('sam@example.test')
  await stale.locator('[name=requestsAcknowledged]').check()
  await stale.getByRole('button',{name:'Hold and review'}).click()
  await stale.getByRole('heading',{name:'Table held for you'}).waitFor()

  await linkCard.getByRole('button',{name:'Revoke link'}).click()
  await expect(linkCard).toContainText('Revoked')
  await stale.getByRole('button',{name:'Finish reservation'}).click()
  await stale.getByRole('link',{name:'Open the direct booking page'}).waitFor()
  await expect(stale.getByRole('heading',{name:'Booking confirmed'})).toHaveCount(0)
  const unavailable=await guest.goto(url.href)
  assert.equal(unavailable.status(),410)
  await guest.getByRole('heading',{name:'Booking confirmed'}).waitFor()
  await expect(guest.locator('.booking-confirmation code')).toHaveText(reservation.id)
  await expect(guest.getByRole('button',{name:'Make another booking'})).toHaveCount(0)
  await guest.getByRole('link',{name:'Open the direct booking page'}).click()
  await guest.locator('[name=date]').waitFor()

  await h.command('booking.management.send',{bookingId:reservation.id,acknowledged:true})
  const management=new URL(h.messages.at(-1).text.match(/https:\/\/[^\s]+\/manage-booking#[^\s]+/)[0])
  await guest.goto(transport.origin+management.pathname+management.hash)
  const movedTo=new Date(Date.parse(reservation.startAt)+15*60000).toISOString()
  await guest.getByLabel('Arrival time').fill(localTime(movedTo,'Australia/Brisbane'))
  await guest.getByRole('button',{name:'Review changes'}).click()
  await guest.getByRole('heading',{name:'Review reservation changes'}).waitFor()
  await guest.locator('[data-management=commit] [name=acknowledged]').check()
  await guest.getByRole('button',{name:'Confirm changes'}).click()
  await guest.getByRole('status').filter({hasText:'Your reservation has been updated'}).waitFor()
  const [moved]=(await h.api('/api/state')).state.bookings
  assert.deepEqual([moved.id,moved.startAt,moved.attribution],[reservation.id,movedTo,attribution])
  await owner.getByRole('button',{name:'Refresh',exact:true}).click()
  await expect(bookRow).toContainText('Instagram · Summer evenings')
  assert.deepEqual(errors,[])
  console.log('DIST-002 mobile profile-link checkout, shared last table, revocation and guest rescheduling passed at 390px')
 }finally{

  await transport.close()
  await h.close()
 }
}

if(import.meta.main)await runBrowserJourneys(socialBookingLinksJourney)
