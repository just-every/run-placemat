// MOBILE-001: launch from the browser-processed manifest on touch viewports.
import assert from 'node:assert/strict'
import {chromium,devices,expect} from '@playwright/test'
import {installation} from './api/harness.mjs'
import {sharedDeviceFixture} from './api/shared-device-fixture.mjs'
import {browserServer} from './browser-server.mjs'

const h=await installation(),transport=await browserServer(h)
const browser=await chromium.launch({headless:true,args:[`--ignore-certificate-errors-spki-list=${transport.certificateSpki}`]})
try {
 const f=await sharedDeviceFixture(h,{enroll:false}),staff=f.staff[0]
 await h.command('team.pacing',{operatorId:staff.id,enabled:true})
 const privateDetail='Synthetic private callback about the reservation'
 await h.command('booking.handover',{bookingId:f.booking.id,kind:'callback',text:privateDetail,ownerId:staff.id,dueAt:new Date(Date.now()+3600000).toISOString()})
 const tables=[...f.tables,await h.command('table.save',{label:'T4',seats:4,x:80,y:30})]
 for(const [index,deviceName] of ['iPad Pro 11 landscape','iPhone 14','Pixel 7'].entries()){
  const context=await browser.newContext(devices[deviceName]),errors=[]
  try {
   const registration=await h.api('/api/hoststand/devices',{label:deviceName},{status:201})
   const partyName=`Mobile test party ${index+1}`,table=tables[index+1]
   const waiting=await h.command('waitlist.add',{serviceId:f.service.id,name:partyName,partySize:2})
   const entry=await context.newPage()
   await entry.goto(transport.origin+'/hoststand')
   const cdp=await context.newCDPSession(entry)
   const {manifest,errors:manifestErrors}=await cdp.send('Page.getAppManifest')
   assert.deepEqual(manifestErrors,[])
   assert.equal(manifest.startUrl,transport.origin+'/hoststand')
   assert.equal(manifest.scope,manifest.startUrl)
   assert.equal(manifest.display,'kStandalone')
   assert.deepEqual((await cdp.send('Page.getInstallabilityErrors')).installabilityErrors,[])
   await entry.waitForFunction(()=>!!navigator.serviceWorker.controller)
   await entry.close()

   const page=await context.newPage()
   page.on('pageerror',error=>errors.push(error.message))
   await page.goto(manifest.startUrl)
   await page.getByLabel('Owner-issued code').fill(registration.claimCode)
   await page.getByRole('button',{name:'Register host stand',exact:true}).tap()
   const unlock=async(target=page,person=staff)=>{
    await target.getByRole('button',{name:person.displayName,exact:true}).tap()
    await target.getByLabel('Personal PIN').fill(person.pin)
    await target.getByRole('button',{name:'Unlock host stand',exact:true}).tap()
   }
   await unlock()
   const floor=page.getByRole('region',{name:'Host stand floor'}),waitlist=page.getByRole('region',{name:'Host stand waitlist'})
   await expect(floor).toBeVisible()
   await expect(waitlist).toBeVisible()
   await expect(page.getByText(privateDetail,{exact:true})).toBeVisible()
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Stand fits the touch viewport')
   const party=waitlist.locator(`[data-device-waitlist="${waiting.id}"]`)
   await party.locator('summary').filter({hasText:'Seat waiting party'}).tap()
   await party.locator('[name=tableIds]').selectOption(table.id)
   await party.getByRole('button',{name:'Seat waiting party',exact:true}).tap()
   const assignment=floor.locator(`[data-host-table="${table.id}"]`)
   await expect(assignment.getByRole('link',{name:partyName})).toBeVisible()
   await expect(assignment.getByText('seated',{exact:true})).toBeVisible()
   await expect(party).toContainText('seated')
   const {state}=await h.api('/api/state')
   const seated=state.waitlist.find(row=>row.id===waiting.id)
   assert.equal(seated.status,'seated')
   assert.deepEqual(state.bookings.find(booking=>booking.id===seated.bookingId).tableIds,[table.id])
   assert.ok(state.audit.some(event=>event.action==='waitlist.seat'&&event.subject===seated.bookingId&&event.actor===staff.id))

   await context.setOffline(true)
   await expect(page.getByRole('alert')).toHaveText('Connection lost. The host stand is locked.',{timeout:3000})
   const assertPrivateDetailsRemoved=async(target=page)=>{
    await expect(target.getByRole('region',{name:'Host stand floor'})).toHaveCount(0)
    await expect(target.getByRole('region',{name:'Host stand waitlist'})).toHaveCount(0)
    const html=await target.content()
    for(const detail of [privateDetail,partyName,'Jordan Ellis'])assert.ok(!html.includes(detail))
   }
   await assertPrivateDetailsRemoved()
   assert.equal(await page.evaluate(()=>fetch('/api/hoststand/floor').then(()=>true,()=>false)),false)
   await page.close()
   const offlinePage=await context.newPage()
   offlinePage.on('pageerror',error=>errors.push(error.message))
   const offlineLaunch=await offlinePage.goto(manifest.startUrl)
   assert.ok(offlineLaunch?.fromServiceWorker())
   await expect(offlinePage.getByRole('heading',{name:'Host stand offline'})).toBeVisible()
   await assertPrivateDetailsRemoved(offlinePage)

   await context.setOffline(false)
   await offlinePage.getByRole('link',{name:'Reconnect'}).tap()
   await expect(offlinePage.getByRole('heading',{name:'Host stand locked'})).toBeVisible()
   await assertPrivateDetailsRemoved(offlinePage)
   assert.equal(await offlinePage.evaluate(async()=>(await fetch('/api/hoststand/floor')).status),423)
   await unlock(offlinePage)
   await expect(offlinePage.getByRole('region',{name:'Host stand floor'}).getByRole('link',{name:partyName})).toBeVisible()
   await expect(offlinePage.getByText(privateDetail,{exact:true})).toBeVisible()

   // Close before dropping the network. No live stand page sees the offline event.
   assert.equal(await offlinePage.evaluate(async()=>(await fetch('/api/hoststand/floor')).status),200)
   await offlinePage.close()
   await context.setOffline(true)
   const coldLaunch=await context.newPage()
   coldLaunch.on('pageerror',error=>errors.push(error.message))
   assert.ok((await coldLaunch.goto(manifest.startUrl))?.fromServiceWorker())
   await expect(coldLaunch.getByRole('heading',{name:'Host stand offline'})).toBeVisible()
   await assertPrivateDetailsRemoved(coldLaunch)
   await context.setOffline(false)
   await coldLaunch.getByRole('link',{name:'Reconnect'}).tap()
   await expect(coldLaunch.getByRole('heading',{name:'Host stand locked'})).toBeVisible()
   await assertPrivateDetailsRemoved(coldLaunch)
   assert.equal(await coldLaunch.evaluate(async()=>(await fetch('/api/hoststand/floor')).status),423)
   await unlock(coldLaunch)
   await expect(coldLaunch.getByText(privateDetail,{exact:true})).toBeVisible()

   if(index===0){
    const secondPage=await context.newPage()
    await secondPage.goto(manifest.startUrl)
    await unlock(secondPage,f.staff[1])
    await expect(secondPage.getByRole('region',{name:'Host stand floor'})).toBeVisible()
    await expect(secondPage.getByText(privateDetail,{exact:true})).toHaveCount(0)
    await expect(coldLaunch.getByRole('heading',{name:'Host stand locked'})).toBeVisible({timeout:12000})
    await assertPrivateDetailsRemoved(coldLaunch)
    await secondPage.close()
    await unlock(coldLaunch)
    await expect(coldLaunch.getByText(privateDetail,{exact:true})).toBeVisible()
   }

   await context.setOffline(true)
   await expect(coldLaunch.getByRole('alert')).toContainText('Connection lost')
   await h.api('/api/hoststand/revoke',{deviceId:registration.id})
   await context.setOffline(false)
   await coldLaunch.getByRole('link',{name:'Reconnect'}).tap()
   await expect(coldLaunch.getByRole('alert')).toContainText('revoked or expired')
   await assertPrivateDetailsRemoved(coldLaunch)
   assert.deepEqual(errors,[])
   console.log(`MOBILE-001 launch, seating, offline privacy, PIN recovery and revocation passed on ${deviceName}`)
  }finally{await context.close()}
 }
}finally{await browser.close();await transport.close();await h.close()}
