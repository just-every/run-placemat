import assert from 'node:assert/strict'
import {expect} from '@playwright/test'
import {installation} from './api/harness.mjs'
import {browserServer} from './browser-server.mjs'
import {runBrowserJourneys} from './browser-journeys.mjs'

// Two independent views of the same fixture. Drop replies only after the
// production command returns from workerd, including any browser transport retry.
export async function waitlistSeatingBrowserJourney(browser){
 const day='2027-05-14',now=Date.parse(day+'T17:45Z')
 const h=await installation({entry:'tests/api/clock-worker.mjs',clock:()=>now})
 let drop,server
 const contexts=[],errors=[],lost=[]
 try{
  server=await browserServer(h,{network:async({path,body,forward})=>{
   const response=await forward()
   if(drop&&path==='/api/commands'&&JSON.parse(body).command===drop&&response.ok){
    await response.arrayBuffer()
    lost.push(drop)
    return
   }
   return response
  }})
  const open=async(width,staff=true)=>{
   const context=await browser.newContext({viewport:{width,height:960},ignoreHTTPSErrors:true,extraHTTPHeaders:{'x-placemat-test-clock':String(now)}})
   contexts.push(context)
   await context.clock.setFixedTime(new Date(now))
   if(staff)await context.addCookies(h.cookie.split('; ').map(value=>{
    const i=value.indexOf('=')
    return {name:value.slice(0,i),value:value.slice(i+1),url:server.origin,secure:true,sameSite:'Lax'}
   }))
   const page=await context.newPage()
   page.on('pageerror',error=>errors.push(error.message))
   return page
  }
  const form=(root,command)=>root.locator(`form[data-command="${command}"]`)
  const idle=page=>page.locator('.app-main[aria-busy=false]').waitFor()
  const submit=async(target,expected=/Saved successfully/)=>{
   const page=target.page()
   await target.locator('button[type=submit]').click()
   await idle(page)
   assert.match(await page.locator('#notice').innerText(),expected)
  }
  const retry=async target=>{
   drop=await target.getAttribute('data-command')
   await submit(target,/No confirmation received/)
   if(drop==='waitlist.seat'){
    // This form has no user edits. Even when a poll sees the committed
    // change, keep the action available until the operator checks the result.
    await expect(target.page().locator('#floor-sync')).toHaveAttribute('data-state','stale',{timeout:8000})
   }
   drop=undefined
   await submit(target,/Already saved/)
  }
  const refresh=async page=>{
   await page.getByRole('button',{name:'Refresh',exact:true}).click()
   await idle(page)
  }
  const page=await open(1360)
  await page.goto(server.origin+'/setup')
  await page.getByRole('checkbox').check()
  await page.getByRole('button',{name:'Finish setup'}).click()
  await idle(page)
  const venue=form(page,'venue.update')
  await venue.locator('[name=name]').fill('Trial room')
  await venue.locator('[name=timezone]').fill('UTC')
  await submit(venue)
  await page.getByText('Add room',{exact:true}).click()
  await form(page,'room.save').locator('[name=name]').fill('Main')
  await submit(form(page,'room.save'))
  for(const seats of [2,4]){
   const table=form(page,'table.save')
   if(!await table.isVisible())await page.getByText('Add table',{exact:true}).click()
   await table.locator('[name=label]').fill('T'+seats)
   await table.locator('[name=seats]').fill(String(seats))
   await table.locator('[name=x]').fill(seats===2?'25':'75')
   await submit(table)
  }
  for(const [name,start,end] of [['Dinner','18:00','21:00'],['Later','19:30','21:00']]){
   const service=form(page,'service.save')
   if(!await service.isVisible())await page.getByText('Create service',{exact:true}).click()
   for(const [key,value] of Object.entries({name,startAt:day+'T'+start,endAt:day+'T'+end,turnMinutes:'90',coverLimit:'6'}))
    await service.locator(`[name="${key}"]`).fill(value)
   // This room takes last-minute bookings. A new venue's default online
   // cutoff (16:00) and 30-minute notice would close this search at 17:45.
   await service.getByText('online booking rules',{exact:true}).click()
   await service.locator('[name="rule.online.sameDayCutoff"]').fill('20:00')
   await service.locator('[name="rule.online.leadMinutes"]').fill('0')
   await submit(service)
   await page.getByRole('button',{name:'Prepare publication',exact:true}).click()
   await idle(page)
   await page.getByRole('button',{name:'Approve plan',exact:true}).click()
   await idle(page)
  }
  const reserve=async(name,size,loseReply=false)=>{
   await page.getByText('Add a staff reservation',{exact:true}).click()
   const booking=form(page,'booking.phone')
   await booking.locator('[name=name]').fill(name)
   await booking.locator('[name=partySize]').fill(String(size))
   await booking.locator('[name=requestsAcknowledged]').check()
   if(loseReply)await retry(booking)
   else await submit(booking)
  }
  const covers=page=>page.locator('#bookings-list > .split-heading .badge')
  const table=page=>page.locator('.floor-table').filter({hasText:'T4'})
  const card=page=>page.locator('#waitlist-content > article').filter({hasText:'Mint'})
  const diner=await open(390,false)
  const available=async (expected,later=true)=>{
   await diner.goto(server.origin+'/book?date='+day+'&partySize=4')
   await diner.locator('#public-search-results .booking-policy').waitFor()
   const choices=await diner.locator('[name=public-result] option').allTextContents()
   assert.equal(choices.some(choice=>choice.includes('6:00 PM · Dinner')),expected,JSON.stringify(choices))
   assert.equal(choices.some(choice=>choice.includes('7:30 PM · Later')),later,JSON.stringify(choices))
  }
  await available(true)
  await reserve('Copper',4,true)
  await reserve('Stone',2)
  await expect(covers(page)).toHaveText('6 / 6 covers')
  await expect(table(page)).toContainText('Copper')
  await available(false)
  await page.getByText('Add a waiting party',{exact:true}).click()
  const intake=form(page,'waitlist.add')
  await intake.locator('[name=name]').fill('Mint')
  await intake.locator('[name=partySize]').fill('3')
  await retry(intake)
  await expect(card(page)).toHaveCount(1)
  const clock=page.locator('[name=floor-time]')
  await card(page).getByText('Seat waiting party',{exact:true}).click()
  const seat=form(card(page),'waitlist.seat'),arrival=seat.locator('[name=startAt]')
  await submit(seat,/occupied during setup/)
  await clock.fill(day+'T18:30')
  await expect(arrival).toHaveValue(day+'T18:30')
  await arrival.fill(day+'T18:45')
  await clock.fill(day+'T18:00')
  await expect(arrival).toHaveValue(day+'T18:45')
  await page.locator('.bookings-table tr').filter({hasText:'Copper'}).getByRole('button',{name:'Update service'}).click()
  const cancel=form(page.locator('#service-status-editor'),'booking.stage').first()
  await cancel.locator('[name=stage]').selectOption('cancelled')
  await retry(cancel)
  await expect(covers(page)).toHaveText('2 / 6 covers')
  await expect(table(page)).toHaveAttribute('data-occupancy','available')
  await expect(card(page)).toContainText('queued')
  await available(true)

  const second=await open(390)
  await second.goto(server.origin+'/app')
  await idle(second)
  await card(second).getByText('Seat waiting party',{exact:true}).click()
  const oldSeat=form(card(second),'waitlist.seat')
  await oldSeat.locator('[name=tableIds]').selectOption({label:'T4 · 4 seats'})
  await card(page).getByText('Record queue update',{exact:true}).click()
  const change=form(card(page),'waitlist.party')
  await change.locator('[name=partySize]').fill('4')
  await submit(change)
  await expect(card(second).locator('h4')).toContainText('3 guests')
  await submit(oldSeat,/Refresh and check the party/)
  await available(true)
  await refresh(second)
  await expect(card(second).locator('h4')).toContainText('4 guests')
  await card(second).getByText('Seat waiting party',{exact:true}).click()
  await retry(form(card(second),'waitlist.seat'))
  await expect(card(second)).toContainText('Assigned to T4')
  await expect(card(second)).not.toContainText('Forecast only')
  await expect(covers(second)).toHaveText('6 / 6 covers')
  await available(false)
  await refresh(page)
  await expect(table(page)).toContainText('Mint')
  await clock.fill(day+'T17:45')
  await expect(table(page)).toContainText('Mint')
  await expect(table(page)).not.toContainText('Setup before arrival')
  await expect(page.locator('.bookings-table tr').filter({hasText:'Copper'})).toContainText('cancelled')
  const services=page.locator('[name=floor-service]')
  await services.selectOption({index:1})
  await reserve('Lime',4)
  await available(false,false)
  await page.goto(server.origin+'/app')
  await idle(page)
  await expect(card(page)).toContainText('Assigned to T4')
  await expect(page.locator('.bookings-table tbody tr')).toHaveCount(3)
  await card(page).getByText('Queue history',{exact:true}).click()
  await expect(card(page).getByText(/Capacity checked and seated/)).toHaveCount(1)
  await page.locator('.bookings-table tr').filter({hasText:'Copper'}).getByRole('button',{name:'Update service'}).click()
  await expect(page.locator('#service-status-editor').getByText(/confirmed \/ reserved → cancelled \/ ready/)).toHaveCount(1)
  await services.selectOption({index:1})
  await expect(table(page)).toContainText('Lime')
  await expect(covers(page)).toHaveText('4 / 6 covers')
  await expect(card(page)).toHaveCount(0)

  // Early bussing makes the table clean without selling the reserved turn twice.
  await services.selectOption({index:0})
  for(const stage of ['completed','ready']){
   await page.locator('.bookings-table tr').filter({hasText:'Mint'}).getByRole('button',{name:'Update service'}).click()
   const update=form(page.locator('#service-status-editor'),'booking.stage').first()
   await update.locator('[name=stage]').selectOption(stage)
   await submit(update)
  }
  await expect(table(page)).toHaveAttribute('data-stage','reserved')
  await expect(covers(page)).toHaveText('6 / 6 covers')
  await clock.fill(day+'T19:30')
  await expect(table(page)).toContainText('Lime')
  assert.deepEqual([...new Set(lost)],['booking.phone','waitlist.add','booking.stage','waitlist.seat'])
  assert.deepEqual(errors,[])
 }finally{
  await Promise.all(contexts.map(c=>c.close()))
  await server?.close()
  await h.close()
 }
}
if(process.argv[1]===import.meta.filename)await runBrowserJourneys(waitlistSeatingBrowserJourney)
