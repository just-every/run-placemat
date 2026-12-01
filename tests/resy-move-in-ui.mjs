import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { installation } from './api/harness.mjs'
import { browserServer } from './browser-server.mjs'

const venue = await installation()
let transport, browser
try {
  transport = await browserServer(venue)
  browser = await chromium.launch({
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? {executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH} : {}),
    args: [`--ignore-certificate-errors-spki-list=${transport.certificateSpki}`],
  })
  const context = await browser.newContext({viewport: {width: 390, height: 900}, ignoreHTTPSErrors: true})
  await context.addCookies(venue.cookie.split('; ').map(cookie => {
    const separator = cookie.indexOf('=')
    return {name: cookie.slice(0, separator), value: cookie.slice(separator + 1), url: transport.origin, secure: true}
  }))
  const page = await context.newPage()
  await page.goto(transport.origin + '/setup')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', {name: 'Finish setup', exact: true}).click()
  await page.getByRole('link', {name: 'Move in', exact: true}).click()

  const moveIn = page.locator('#move-in-content')
  const file = moveIn.getByLabel('CSV file')
  const preview = moveIn.getByRole('button', {name: 'Preview import'})
  const confirm = moveIn.getByRole('checkbox')
  const apply = moveIn.getByRole('button', {name: 'Apply reviewed import'})
  await file.setInputFiles('fixtures/resy-guestbook.csv')
  await preview.click()
  await expect(moveIn).toContainText('14 data rows. Import plan: 13 guest profiles.')
  await moveIn.getByText('Guest preview', {exact: true}).click()
  await expect(moveIn.getByText('Amélie D’Arcy', {exact: false})).toBeVisible()
  assert.equal((await venue.api('/api/state')).guests.length, 0)

  const rows = Array.from({length: 31}, (_, i) => `r-${i},Guest ${i},guest-${i}@example.test,125.00`)
  const csv = ['Resy Guest ID,Guest,Email,Lifetime Spend', ...rows].join('\n')
  await file.setInputFiles({name: 'resy.csv', mimeType: 'text/csv', buffer: Buffer.from(csv)})
  await expect(apply).toHaveCount(0)
  await preview.click()
  await expect(moveIn).toContainText('31 data rows. Import plan: 31 guest profiles.')
  await expect(moveIn).toContainText('4 (Lifetime Spend)')
  await confirm.check()
  await apply.click()
  await expect(moveIn).toContainText('State: applying')
  await expect(confirm).not.toBeChecked()
  await confirm.check()
  await apply.click()
  await expect(moveIn).toContainText('State: completed')
  assert.equal((await venue.api('/api/state')).guests.length, 31)

  for (const label of ['Review undo', 'Resume undo']) {
    await moveIn.getByRole('button', {name: label, exact: true}).click()
    await moveIn.getByLabel('Type UNDO to remove this import’s records').fill('UNDO')
    await moveIn.getByRole('button', {name: 'Undo import', exact: true}).click()
  }
  await expect(moveIn).toContainText('State: undone')
  assert.equal((await venue.api('/api/state')).guests.length, 0)
} finally {
  await browser?.close()
  await transport?.close()
  await venue.close()
}
console.log('Resy Move in preview, file change, resume and undo passed in Chromium.')
