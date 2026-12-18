// MIG-002 uses the shipped Move in and floor screens against native sessions and D1.
import {openSection,openMenu} from './staff-controls.mjs'
import assert from 'node:assert/strict'
import {expect} from '@playwright/test'
import {installation,service} from './api/harness.mjs'
import {openTableFiles} from './api/opentable-fixture.mjs'
import {browserServer} from './browser-server.mjs'
import {runBrowserJourneys} from './browser-journeys.mjs'

export async function openTableReservationMigrationJourney(browser) {
 const h=await installation(),transport=await browserServer(h)
 try{
  const {service:s,floor:tables}=await service(h)
  const files=openTableFiles(s,tables)

  const context=await browser.newContext({viewport:{width:390,height:900},ignoreHTTPSErrors:true})
  await context.addCookies(h.cookie.split('; ').map(value=>{
   const at=value.indexOf('=')
   return {name:value.slice(0,at),value:value.slice(at+1),url:transport.origin,secure:true,sameSite:'Lax'}
  }))
  const page=await context.newPage(),errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto(transport.origin+'/setup')
  await page.getByRole('checkbox').check()
  await page.getByRole('button',{name:'Finish setup',exact:true}).click()
  await openSection(page,'Move in')
  const panel=page.locator('#move-in-content'),notice=page.locator('#notice')
  const reservations=files.reservations.split('\n').map((row,index)=>row+','+['Experience','Tasting menu','',''][index]).join('\n')
  const submit=panel.getByRole('button',{name:'Preview OpenTable import',exact:true})
  await panel.getByLabel('OpenTable Guestbook CSV').setInputFiles({name:'guestbook.csv',mimeType:'text/csv',buffer:Buffer.from(files.guestbook)})
  await panel.getByLabel('OpenTable reservations CSV').setInputFiles({name:'reservations.csv',mimeType:'text/csv',buffer:Buffer.from(reservations)})
  await submit.click()
  await expect(panel.getByText('Reservations CSV row 2 · error').first()).toBeVisible()
  const apply=panel.getByRole('button',{name:'Apply reviewed OpenTable import',exact:true})
  await expect(apply).toHaveCount(0)
  const serviceMap=panel.getByLabel('Service · '+files.date+' · OT Dinner')
  const tableA=panel.getByLabel('Table · Window A'),tableB=panel.getByLabel('Table · Window B')
  await serviceMap.selectOption(s.id)
  await tableA.selectOption(tables[0].id)
  await tableB.selectOption(tables[1].id)
  await panel.getByRole('button',{name:'Preview updated mapping',exact:true}).click()
  await expect(notice).toContainText('OpenTable preview ready for approval')
  await expect(panel.getByText(/unsupported columns \(Experience\)/)).toBeVisible()
  await expect(panel.getByRole('table',{name:'OpenTable reconciliation'}).getByRole('row',{name:'Future covers 4 4'})).toBeVisible()
  await panel.getByText('Reservation preview',{exact:true}).click()
  await expect(panel.getByRole('table',{name:'Reconciled reservations'}).getByRole('row',{name:/r-1.*Ada Reed.*18:00.*T1.*Anniversary/})).toBeVisible()
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Move in fits a narrow viewport')
  await panel.getByLabel('OpenTable reservations CSV').setInputFiles({name:'revised.csv',mimeType:'text/csv',buffer:Buffer.from(files.reservations)})
  await expect(apply).toHaveCount(0)
  await submit.click()
  await serviceMap.selectOption(s.id)
  await tableA.selectOption(tables[0].id)
  await tableB.selectOption(tables[1].id)
  await panel.getByRole('button',{name:'Preview updated mapping',exact:true}).click()
  await expect(notice).toContainText('OpenTable preview ready for approval')
  await apply.click()
  await expect(notice).toContainText('Confirm that you reviewed')
  assert.equal((await h.api('/api/state')).state.bookings.length,0)
  const approval=panel.getByRole('checkbox',{name:/I reviewed the OpenTable plan/})
  await approval.check()
  await tableA.selectOption(tables[2].id)
  await expect(apply).toBeDisabled()
  await expect(approval).not.toBeChecked()
  await tableA.selectOption(tables[0].id)
  await panel.getByRole('button',{name:'Preview updated mapping',exact:true}).click()
  await approval.check()
  await apply.click()
  await expect(notice).toContainText('OpenTable import applied')
  await openMenu(page);await page.getByRole('link',{name:'Floor',exact:false}).first().click()
  await expect(page.locator('.floor-table[data-occupancy="booked"]').filter({hasText:'Ada Reed'})).toHaveCount(1)
  await expect(page.locator('.floor-table[data-occupancy="booked"]').filter({hasText:'Morgan Lin'})).toHaveCount(1)
  await expect(page.locator('.bookings-table').getByRole('row',{name:/Ada Reed.*OpenTable.*Anniversary/})).toHaveCount(1)
  assert.deepEqual(errors,[])
 }finally{

  await transport.close()
  await h.close()
 }
 console.log('MIG-002 OpenTable browser journey passed')
}

if(import.meta.main)await runBrowserJourneys(openTableReservationMigrationJourney)
