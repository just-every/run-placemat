import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { installation } from '../../tests/api/harness.mjs'
import { browserServer } from '../../tests/browser-server.mjs'
import { csvRecords } from '../../tests/api/business-fixture.mjs'

const source = await installation()
const destination = await installation()
const transport = await browserServer(source)
const browser = await chromium.launch({ headless: true, args: [
  '--use-mock-keychain', '--password-store=basic',
  `--ignore-certificate-errors-spki-list=${transport.certificateSpki}`,
] })
try {
  await source.command('venue.update', { name: 'Juniper Legal', timezone: 'America/Toronto' })
  await source.command('table.save', { label: 'Intake line 1', seats: 2, x: 30, y: 30 })
  const online = {
    minParty: 1, maxParty: 2, horizonDays: 30, leadMinutes: 1440,
    sameDayCutoff: '', slotMinutes: 30, inquiryAbove: 2, blockedStarts: [],
  }
  async function publish(startAt) {
    const result = await source.command('service.save', {
      name: 'Employment intake', startAt, endAt: new Date(Date.parse(startAt) + 3 * 3600000).toISOString(),
      turnMinutes: 30, coverLimit: 8, bookingRules: { online },
    })
    const proposal = await source.command('proposal.prepare', {
      kind: 'service.publish', plan: { serviceId: result.id }, reason: 'Review intake hours and minimum notice',
    })
    await source.command('proposal.approve', { proposalId: proposal.id })
    return result
  }
  const soon = await publish(new Date(Math.ceil(Date.now() / 1800000) * 1800000 + 3600000).toISOString())
  const day = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10)
  const shift = await publish(day + 'T15:00:00Z')
  const dateInToronto = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit',
  })
  const nearDate = dateInToronto.format(new Date(soon.startAt))
  const nearby = await source.api('/api/public/search?' + new URLSearchParams({
    date: nearDate, partySize: '1',
  }), undefined, { as: '' })
  assert.ok(!nearby.results.some(row => row.serviceId === soon.id), 'The 24-hour rule hides near-term starts')
  const tooSoon = await source.request('/api/public/book', {
    method: 'POST', as: '', body: {
      serviceId: soon.id, startAt: soon.startAt, name: 'Synthetic caller',
      email: 'soon@example.test', partySize: 1,
    },
  })
  assert.equal(tooSoon.status, 409, 'The server also applies the 24-hour minimum')
  assert.match((await tooSoon.json()).error, /1440 minutes of lead time/)

  const page = await browser.newPage({ ignoreHTTPSErrors: true })
  await page.goto(transport.origin + '/book')
  await page.getByRole('heading', { name: 'Book an employment-law consultation' }).waitFor()
  assert.equal(await page.locator('[data-rer-name]').textContent(), 'Juniper Legal')
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--pm-ink').trim()), '#344477')
  await page.getByLabel('Appointment date').fill(day)
  await page.getByRole('button', { name: 'Find available times' }).click()
  await page.getByRole('heading', { name: 'Available appointment times' }).waitFor()
  assert.match(await page.getByRole('region', { name: 'Booking policy' }).innerText(), /1440 minutes ahead/)
  await page.getByLabel('Choose an available time').selectOption({ index: 1 })
  await page.getByLabel('Your name').fill('Morgan Example')
  await page.getByLabel('Email', { exact: true }).fill('morgan@example.test')
  await page.getByLabel('Consultation type').selectOption('Workplace dismissal')
  await page.getByLabel(/I understand this is an intake appointment/).check()
  await page.getByRole('button', { name: 'Confirm consultation', exact: true }).click()
  await page.getByRole('heading', { name: 'Consultation confirmed' }).waitFor()
  const reference = await page.locator('.booking-confirmation code').textContent()
  assert.equal(await page.getByText('Consultation type: Workplace dismissal').count(), 1)

  // The real owner completes first-run setup before the staff handoff.
  const owner = await browser.newPage({ ignoreHTTPSErrors: true })
  const addSession = async (tab, cookies) => {
    await tab.context().addCookies(cookies.split('; ').map(cookie => {
      const boundary = cookie.indexOf('=')
      return { name: cookie.slice(0, boundary), value: cookie.slice(boundary + 1), url: transport.origin }
    }))
  }
  await addSession(owner, source.cookie)
  await owner.goto(transport.origin + '/setup')
  await owner.getByRole('checkbox').check()
  await owner.getByRole('button', { name: 'Finish setup', exact: true }).click()
  await owner.getByRole('heading', { name: 'Juniper Legal', exact: true }).waitFor()
  const member = await source.signIn('intake@example.test', 'member', 'Intake coordinator')
  const timeline = '/api/timeline?' + new URLSearchParams({ date: day, serviceId: shift.id, search: 'workplace dismissal' })
  const found = await source.api(timeline, undefined, { as: member })
  assert.deepEqual(found.rows.map(row => [row.id, row.requests.occasion]), [[reference, 'Workplace dismissal']])
  assert.equal((await source.api('/api/state', undefined, { as: member })).actor.role, 'member')
  assert.equal((await destination.request(timeline, { as: member })).status, 401)

  const staff = await browser.newPage({ ignoreHTTPSErrors: true })
  await addSession(staff, member)
  await staff.goto(transport.origin + '/app')
  await staff.getByRole('heading', { name: 'Juniper Legal', exact: true }).waitFor()
  const filter = staff.locator('[data-timeline-filter]')
  await filter.getByLabel('Day (venue date)').fill(day)
  await filter.locator('[name=serviceId]').selectOption(shift.id)
  await filter.getByLabel('Search parties or tables').fill('Workplace dismissal')
  await filter.getByRole('button', { name: 'Apply timeline filters' }).click()
  const appointment = staff.locator(`tr[data-booking-id="${reference}"]`)
  await expect(appointment).toContainText('Consultation type: Workplace dismissal')
  await staff.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(staff.locator('#settings-content')).toContainText('Venue settings can be changed by an owner or admin.')
  await expect(staff.locator('#business-exports')).toHaveCount(0)
  await expect(staff.getByRole('link', { name: 'Download venue backup' })).toHaveCount(0)
  for (const path of ['/api/business-export/all.csv', '/api/backup']) {
    assert.equal((await source.request(path, { as: member })).status, 403)
  }
  const archive = await source.api('/api/backup')
  assert.equal((await source.request('/api/restore', { method: 'POST', body: { archive, confirm: 'RESTORE' }, as: member })).status, 403)
  await source.command('venue.update', { name: 'Unauthorized change', timezone: 'America/Toronto' }, { as: member, status: 403 })

  async function records(venue) {
    const response = await venue.request('/api/business-export/all.csv')
    assert.equal(response.status, 200)
    return csvRecords(await response.text())
  }
  const before = await records(source)
  const booking = before.find(row => row.kind === 'bookings' && JSON.parse(row.data_json).id === reference)
  assert.equal(JSON.parse(booking.data_json).requests.occasion, 'Workplace dismissal')
  await destination.api('/api/restore', { archive, confirm: 'RESTORE' })
  const after = await records(destination)
  assert.deepEqual(after, before)
  const restoredService = after.find(row => row.kind === 'services' && JSON.parse(row.data_json).id === shift.id)
  assert.equal(JSON.parse(restoredService.data_json).bookingRules.online.leadMinutes, 1440)
  const people = await destination.api('/auth/operators')
  assert.ok(!people.some(person => person.email === 'intake@example.test'))
  const newMember = await destination.signIn('intake@example.test', 'member', 'Intake coordinator')
  assert.equal((await destination.api(timeline, undefined, { as: newMember })).rows[0].id, reference)
  assert.equal((await destination.request('/api/backup', { as: newMember })).status, 403)
  console.log('Juniper Legal: public intake, rule, staff handoff, export and restore passed.')
} finally {
  await browser.close()
  await transport.close()
  await destination.close()
  await source.close()
}
