import {openSection} from './staff-controls.mjs'
import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { installation } from './api/harness.mjs'
import { browserServer } from './browser-server.mjs'
import {runBrowserJourneys} from './browser-journeys.mjs'

export async function openTableGuestExportJourney(browser) {
 const venue = await installation()
 let transport
 try {
   transport = await browserServer(venue)

   const context = await browser.newContext({ viewport: { width: 390, height: 900 }, ignoreHTTPSErrors: true })
   await context.addCookies(venue.cookie.split('; ').map(cookie => {
     const separator = cookie.indexOf('=')
     return { name: cookie.slice(0, separator), value: cookie.slice(separator + 1), url: transport.origin, secure: true }
   }))
   const page = await context.newPage()
   await page.goto(transport.origin + '/setup')
   await page.getByRole('checkbox').check()
   await page.getByRole('button', { name: 'Finish setup', exact: true }).click()
   await openSection(page, 'Move in')

   const moveIn = page.locator('#move-in-content')
   const file = moveIn.getByLabel('CSV file')
   const preview = moveIn.getByRole('button', { name: 'Preview import' })
   const confirm = moveIn.getByRole('checkbox', { name: 'I reviewed this plan and want to import these records.' })
   const apply = moveIn.getByRole('button', { name: 'Apply reviewed import' })
   await file.setInputFiles('fixtures/opentable-guest-export.csv')
   await preview.click()
   await expect(moveIn).toContainText('14 data rows')
   await expect(moveIn).toContainText('13 guest profiles')
   await expect(moveIn).toContainText('Column 13 (Company) · 2 rows')
   assert.equal((await venue.api('/api/state')).guests.length, 0)

   const csv = ['Guest ID,Guest Name,Email,Company', ...Array.from({ length: 31 }, (_, index) =>
     `web-${index},Guest ${index},guest-${index}@example.test,Company`)].join('\n')
   await file.setInputFiles({ name: 'guest-export.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
   await expect(apply).toHaveCount(0)
   await preview.click()
   await expect(moveIn).toContainText('31 guest profiles')
   await confirm.check()
   await apply.click()
   await expect(page.getByText('Imported 30 of 31 records.', { exact: false })).toBeVisible()
   await expect(confirm).not.toBeChecked()
   await confirm.check()
   await apply.click()
   await expect(moveIn).toContainText('State: completed')
   assert.equal((await venue.api('/api/state')).guests.length, 31)

   await moveIn.getByRole('button', { name: 'Review undo' }).click()
   await moveIn.getByLabel('Type UNDO to remove this import’s records').fill('UNDO')
   await moveIn.getByRole('button', { name: 'Undo import', exact: true }).click()
   await expect(moveIn).toContainText('State: undoing')
   await moveIn.getByRole('button', { name: 'Resume undo' }).click()
   await moveIn.getByLabel('Type UNDO to remove this import’s records').fill('UNDO')
   await moveIn.getByRole('button', { name: 'Undo import', exact: true }).click()
   await expect(moveIn).toContainText('State: undone')
   assert.equal((await venue.api('/api/state')).guests.length, 0)
 } finally {

   await transport?.close()
   await venue.close()
 }
 console.log('Move in preview, file change, resumed apply and undo passed.')
}

if(import.meta.main)await runBrowserJourneys(openTableGuestExportJourney)
