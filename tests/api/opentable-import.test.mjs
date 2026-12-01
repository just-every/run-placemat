import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { installation } from './harness.mjs'

const csv = await readFile('fixtures/opentable-guest-export.csv', 'utf8')
const preview = async (venue, source = csv) => (await venue.api('/api/import/dry-run', { csv: source })).result
const apply = async (venue, plan, source = csv) => (await venue.api('/api/import/apply', {
  csv: source, confirm: plan.fingerprint,
})).result.job
const journal = async venue => (await venue.api('/api/import/journal')).result.jobs
const guestbook = async venue => (await venue.api('/api/state')).guests

test('OpenTable Guest Export maps private guest profiles and replays within the owning company', async t => {
  const venue = await installation()
  t.after(() => venue.close())
  const other = await installation({ origin: 'https://other-venue.example.test' })
  t.after(() => other.close())

  const plan = await preview(venue)
  assert.equal(plan.canApply, true)
  assert.equal(plan.counts.effects, 13)
  assert.deepEqual(await guestbook(venue), [])
  assert.deepEqual(await journal(venue), [])
  for (const code of ['DUPLICATE_GUEST', 'DUPLICATE_CONTACT', 'NO_CONTACT', 'NO_SOURCE_ID', 'CONSENT_NOT_IMPORTED']) {
    assert.ok(plan.diagnostics.some(diagnostic => diagnostic.code === code), code)
  }
  const invalidDate = plan.diagnostics.find(diagnostic => diagnostic.code === 'INVALID_VISIT_DATE')
  assert.deepEqual(invalidDate.location, { artifact: 'opentable-guest-export.csv', row: 10 })

  const otherPlan = await preview(other)
  assert.notEqual(otherPlan.fingerprint, plan.fingerprint)
  await other.api('/api/import/apply', { csv, confirm: plan.fingerprint }, { status: 409 })
  await other.api('/api/import/dry-run', { csv }, { as: venue.cookie, status: 401 })

  const job = await apply(venue, plan)
  assert.equal(job.state, 'completed')
  assert.equal(job.namespace, 'opentable-guest-export')
  const guests = await guestbook(venue)
  assert.equal(guests.length, 13)
  const elodie = guests.find(guest => guest.name === 'Élodie Martin')
  assert.equal(elodie.email, 'elodie@example.test')
  assert.equal(elodie.phone, '+1 (415) 555-0101')
  assert.equal(elodie.notes, [
    'Prefers the window, asks for "the usual".', '', 'OpenTable visit summary',
    'First visit: 2024-03-14', 'Most recent visit: 2026-10-24', 'Completed visits: 9',
    'Canceled visits: 0', 'No-shows: 1',
  ].join('\n'))
  assert.deepEqual(elodie.profile.tags, ['Regular', 'Window seat'])
  assert.equal(elodie.profile.provenance.tags.source, 'imported')
  assert.deepEqual(elodie.history, [])
  assert.ok(!JSON.stringify(guests).includes('Maison Martin'))
  assert.ok(!JSON.stringify(guests).toLowerCase().includes('consent'))
  assert.ok(guests.find(guest => guest.name === 'Saoirse O’Neill').notes.includes('booth.\nAsk before'))
  assert.ok(guests.find(guest => guest.name === 'Malik Johnson').notes.includes('Most recent visit: 2026-09-25'))
  assert.ok(!guests.find(guest => guest.name === 'Malik Johnson').notes.includes('First visit:'))
  assert.equal(guests.filter(guest => guest.email === 'shared@example.test').length, 2)
  assert.equal((await venue.api('/api/state')).state.bookings.length, 0)
  assert.equal(venue.messages.length, 0)

  assert.equal((await preview(venue)).fingerprint, plan.fingerprint)
  assert.equal((await apply(venue, plan)).id, job.id)
  assert.deepEqual(await guestbook(venue), guests)
  assert.deepEqual((await journal(venue)).map(entry => entry.id), [job.id])
  assert.deepEqual((await venue.api('/api/import/journal/' + job.id)).result.job, (await journal(venue))[0])

  assert.deepEqual(await guestbook(other), [])
  assert.deepEqual(await journal(other), [])
  await other.api('/api/import/journal/' + job.id, undefined, { status: 404 })
  await other.api('/api/import/undo', { jobId: job.id, confirm: 'UNDO', fingerprint: job.fingerprint }, { status: 404 })

  await venue.command('guest.erase', { guestId: elodie.id, confirm: 'ERASE' })
  const erased = await preview(venue)
  assert.equal(erased.canApply, false)
  assert.ok(erased.diagnostics.some(diagnostic => diagnostic.code === 'ERASED_IDENTITY'))
  const archive = JSON.stringify(await venue.api('/api/backup'))
  assert.ok(!archive.includes('elodie@example.test'))
  assert.ok(!archive.includes('Élodie Martin'))
  assert.ok(!archive.includes(Buffer.from(csv).toString('base64')), 'The exact original is withdrawn on erasure')
})

test('OpenTable applies only valid reviewed data and shares journal and undo with Tablein', async t => {
  const venue = await installation()
  t.after(() => venue.close())
  const member = await venue.signIn('host@example.test')

  const bad = 'Guest ID,First Name,Last Name,Email Address,Guest Notes\r\n' +
    '123,Jaime,Park,jaime@example.test,"Window, please"\r\n' +
    '123,Jaime,Park,jaime@example.test,"Corner, please"\r\n' +
    '124,,,"bad-address",\r\n'
  const refused = await preview(venue, bad)
  assert.equal(refused.canApply, false)
  assert.deepEqual(refused.diagnostics.filter(diagnostic => diagnostic.severity === 'error')
    .map(diagnostic => [diagnostic.code, diagnostic.location.row]), [['CONFLICTING_GUEST', 3], ['INVALID_GUEST', 4]])
  await venue.api('/api/import/apply', { csv: bad, confirm: refused.fingerprint }, { status: 422 })
  await venue.api('/api/import/dry-run', { csv }, { as: member, status: 403 })
  await venue.api('/api/import/dry-run', { csv }, { headers: { origin: 'https://other-venue.example.test' }, status: 403 })
  await venue.api('/api/import/dry-run', { csv: 'First Name,Last Name,Phone Number,Reservation Status\nA,B,123,Booked\n' }, { status: 400 })
  assert.deepEqual(await guestbook(venue), [])
  assert.deepEqual(await journal(venue), [])

  const source = '\uFEFF' + bad.split('\r\n').slice(0, 2).join('\r\n') + '\r\n'
  const openTablePlan = await preview(venue, source)
  assert.equal(openTablePlan.canApply, true)
  assert.equal(openTablePlan.preview[0].notes, 'Window, please')
  const openTableJob = await apply(venue, openTablePlan, source)
  assert.equal(openTableJob.state, 'completed')

  const tablein = await readFile('fixtures/tablein-guests.csv', 'utf8')
  const tableinPlan = await preview(venue, tablein)
  assert.equal(tableinPlan.canApply, true)
  const tableinJob = await apply(venue, tableinPlan, tablein)
  assert.deepEqual((await journal(venue)).map(job => job.id), [tableinJob.id, openTableJob.id])

  const undone = (await venue.api('/api/import/undo', {
    jobId: openTableJob.id, confirm: 'UNDO', fingerprint: openTableJob.fingerprint,
  })).result.job
  assert.equal(undone.state, 'undone')
  assert.equal((await guestbook(venue)).length, 2)
  assert.ok((await guestbook(venue)).every(guest => guest.id.startsWith('tablein_')))
})

test('OpenTable resumes the same reviewed import across batches', async t => {
  const venue = await installation()
  t.after(() => venue.close())

  const rows = Array.from({ length: 100 }, (_, index) =>
    `ot-${index},Guest,${index},guest-${index % 99}@example.test`)
  const source = ['Guest ID,First Name,Last Name,Email', ...rows].join('\n')
  const plan = await preview(venue, source)
  assert.equal(plan.canApply, true)
  assert.equal(plan.counts.effects, 100)

  let job = await apply(venue, plan, source)
  assert.equal(job.state, 'applying')
  const jobId = job.id
  for (let attempt = 0; job.state === 'applying' && attempt < 10; attempt++) {
    assert.equal((await preview(venue, source)).fingerprint, plan.fingerprint)
    const next = await apply(venue, plan, source)
    assert.equal(next.id, jobId)
    assert.ok(next.checkpoint > job.checkpoint)
    job = next
  }
  assert.equal(job.state, 'completed')
  assert.equal(job.checkpoint, 100)
  assert.equal((await guestbook(venue)).length, 100)
  assert.equal((await journal(venue)).length, 1)
})
