import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {access, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {installation} from './api/harness.mjs'
import {csvRecords} from './api/business-fixture.mjs'
import {browserServer} from './browser-server.mjs'
import {runBrowserJourneys} from './browser-journeys.mjs'

const example = 'examples/saltmarsh-outdoor'
const profile = JSON.parse(await readFile(example + '/booking-profile.json', 'utf8'))
const warehouse = JSON.parse(await readFile(example + '/warehouse.json', 'utf8'))

export async function bookPickup(page, origin, day) {
 await page.goto(origin + '/book')
 await page.getByRole('heading', {name: profile.heading}).waitFor()
 await page.getByLabel('Pickup station').getByRole('option', {name: 'Loading bay'}).waitFor({state: 'attached'})
 await page.locator('#public-content[aria-busy]').waitFor({state: 'detached'})
 const findTimes = page.getByRole('button', {name: 'Find available times'})
 assert.equal(await findTimes.evaluate(button => getComputedStyle(button).backgroundColor), 'rgb(23, 91, 80)')
 await page.getByLabel('Date', {exact: true}).fill(day)
 await page.getByLabel('Pickup station').selectOption('Loading bay')
 await findTimes.click()
 await page.getByText('Book at least 120 minutes ahead.', {exact: false}).waitFor()
 await page.getByLabel('Choose an available time').selectOption({index: 1})
 await page.getByLabel('Your name').fill('Rowan Pike')
 await page.getByLabel('Email', {exact: true}).fill('rowan@example.test')
 await page.getByRole('button', {name: 'Hold and review'}).click()
 await page.getByRole('heading', {name: 'Pickup held for you'}).waitFor()
 await page.getByRole('button', {name: 'Finish pickup'}).click()
 await page.getByText(profile.arrivalInstructions, {exact: true}).waitFor()
 const reference = await page.locator('.booking-confirmation code').innerText()
 await page.reload()
 await page.getByRole('heading', {name: 'On arrival'}).waitFor()
 assert.equal(await page.locator('.booking-confirmation code').innerText(), reference)
 assert.match(await page.locator('.booking-confirmation').innerText(), /Pickup station: Loading bay/)
 return reference
}

export async function saltmarshJourney(browser) {
 const h = await installation({bindings: {PLACEMAT_BOOKING_PROFILE: profile}})
 const directory = await mkdtemp(join(tmpdir(), 'saltmarsh-'))
 try {
  const source = await readFile(example + '/harbor-desk.csv', 'utf8')
  const unreviewable = join(directory, 'open.csv')
  const output = join(directory, 'history.csv')
  await writeFile(unreviewable, source.replace('Collected', 'Ready for pickup'))
  const refused = spawnSync('python3', [example + '/map-history.py', unreviewable, output], {encoding: 'utf8'})
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /reconcile pending pickups/)
  await assert.rejects(access(output), {code: 'ENOENT'})
  execFileSync('python3', [example + '/map-history.py', example + '/harbor-desk.csv', output])
  const csv = await readFile(output, 'utf8')
  const review = (await h.api('/api/import/dry-run', {csv})).result
  assert.equal(review.canApply, true)
  assert.equal(review.sourceRows, 4)
  assert.equal(review.preview.length, 3)
  const job = (await h.api('/api/import/apply', {csv, confirm: review.fingerprint})).result.job
  assert.equal(job.state, 'completed')
  const imported = (await h.api('/api/state')).guests
  assert.deepEqual(imported.flatMap(g => g.history).map(v => v.status).sort(), ['completed', 'completed', 'no-show'])
  assert.equal(imported.find(g => g.name === 'Rowan Pike').notes, 'Use side entrance, ring bell')

  await h.command('venue.onboard', {...warehouse, version: 0, acknowledge: true})
  for (const [i, area] of ['Loading bay', 'Gear counter'].entries()) {
   await h.command('room.save', {name: area, kind: 'indoor'})
   await h.command('table.save', {label: area + ' 1', area, seats: 1, x: 25 + 45 * i, y: 40})
  }
  const manager = await h.signIn('shift@saltmarsh.example.test', 'admin')
  const crew = await h.signIn('crew@saltmarsh.example.test', 'member')
  const day = new Intl.DateTimeFormat('en-CA', {
   timeZone: warehouse.timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(Date.now() + 2 * 86400000))
  const service = await h.command('service.save', {
   name: 'Warehouse pickups', startAt: day + 'T10:00', endAt: day + 'T12:00', turnMinutes: 30, coverLimit: 8,
  }, {as: manager})
  assert.equal(service.bookingRules.online.leadMinutes, 120)
  const proposal = await h.command('proposal.prepare', {
   kind: 'service.publish', plan: {serviceId: service.id}, reason: 'Crew reviewed both stations and staging time.',
  }, {as: manager})
  await h.command('proposal.approve', {proposalId: proposal.id}, {as: crew, status: 403})
  await h.command('proposal.approve', {proposalId: proposal.id}, {as: manager})
  const soon = Math.ceil(Date.now() / 1800000) * 1800000 + 1800000
  const rush = await h.command('service.save', {
   name: 'Staging check', startAt: new Date(soon).toISOString(), endAt: new Date(soon + 3600000).toISOString(),
   turnMinutes: 30, coverLimit: 4,
  })
  const publish = await h.command('proposal.prepare', {kind: 'service.publish', plan: {serviceId: rush.id}, reason: 'Check staging cutoff'})
  await h.command('proposal.approve', {proposalId: publish.id})
  const denied = await h.api('/api/public/book', {serviceId: rush.id, startAt: rush.startAt, area: 'Loading bay',
   partySize: 1, name: 'Rush pickup', email: 'rush@example.test'}, {as: '', status: 409})
  assert.match(denied.error, /120 minutes of lead time/)
  const transport = await browserServer(h)
  try {
   const page = await browser.newPage({ignoreHTTPSErrors: true})
   try {
    const id = await bookPickup(page, transport.origin, day)
    const timeline = area => h.api('/api/timeline?' + new URLSearchParams({date: day, area}), undefined, {as: crew})
    assert.deepEqual((await timeline('Loading bay')).rows.map(row => row.id), [id])
    assert.deepEqual((await timeline('Gear counter')).rows, [])
    assert.equal((await h.request('/api/business-export/bookings.csv', {as: crew})).status, 403)
    const records = csvRecords(await (await h.request('/api/business-export/bookings.csv')).text())
    assert.equal(records.find(row => row.id === id).requiredArea, 'Loading bay')
   } finally { await page.close() }
  } finally { await transport.close() }
 } finally {
  await h.close()
  await rm(directory, {recursive: true, force: true})
 }
 console.log('Saltmarsh move-in, staff roles, pickup checkout, recovery, station search and CSV passed')
}

if (import.meta.main) await runBrowserJourneys(saltmarshJourney)
