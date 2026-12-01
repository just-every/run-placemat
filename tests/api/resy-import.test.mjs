import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { installation, publicGuest, service } from './harness.mjs'

const csv = await readFile(new URL('../../fixtures/resy-guestbook.csv', import.meta.url), 'utf8')
const preview = async (venue, source = csv) => (await venue.api('/api/import/dry-run', {csv: source})).result
const apply = async (venue, plan, source = csv) => (await venue.api('/api/import/apply', {csv: source, confirm: plan.fingerprint})).result.job
const journal = async venue => (await venue.api('/api/import/journal')).result.jobs
const guests = async venue => (await venue.api('/api/state')).guests
const undo = job => ({jobId: job.id, confirm: 'UNDO', fingerprint: job.fingerprint})

test("MIG-003 Resy Guestbook review, exact mapping, venue isolation and protected undo", async (t) => {
 // Resy Guestbook CSV maps native guests, replays exactly and stays inside its installation
 {
   const venue = await installation()
   t.after(() => venue.close())
   const other = await installation({origin: 'https://other-venue.example.test', bindings: {OWNER_EMAIL: 'other-owner@example.test'}})
   t.after(() => other.close())

   const plan = await preview(venue)
   assert.equal(plan.canApply, true)
   assert.equal(plan.counts.effects, 13)
   assert.deepEqual(await guests(venue), [])
   assert.deepEqual(await journal(venue), [])
   for (const code of ['DUPLICATE_GUEST', 'DUPLICATE_CONTACT', 'NO_CONTACT', 'INVALID_VISIT_DATE']) {
     assert.ok(plan.diagnostics.some(diagnostic => diagnostic.code === code), code)
   }
   assert.ok(plan.diagnostics.some(diagnostic => diagnostic.code === 'DUPLICATE_CONTACT' && diagnostic.location.row === 13), 'Line numbers include newlines in quoted fields')
   await other.api('/api/import/apply', {csv, confirm: plan.fingerprint}, {status: 409})
   await other.api('/api/import/dry-run', {csv}, {as: venue.cookie, status: 401})

   const job = await apply(venue, plan)
   assert.equal(job.state, 'completed')
   assert.equal(job.namespace, 'resy-guestbook')
   assert.equal(job.checkpoint, 13)
   const imported = await guests(venue)
   assert.deepEqual(imported.toSorted((a, b) => a.id.localeCompare(b.id)), plan.preview.toSorted((a, b) => a.id.localeCompare(b.id)))
   const amelie = imported.find(guest => guest.email === 'amelie@example.test')
   assert.equal(amelie.name, 'Amélie D’Arcy')
   assert.equal(amelie.phone, '14155550101')
   assert.equal(amelie.profile.vipLevel, 'vip')
   assert.equal(amelie.profile.provenance.vipLevel.source, 'imported')
   assert.equal(amelie.notes, 'Resy visit summary\nLast visit: 2025-11-18\nVisits this period: 3\nAll-time visits: 18')
   assert.deepEqual(amelie.history, [])
   assert.equal(imported.find(guest => guest.email === 'teo@example.test').name, 'Mateo "Teo", Jr. Ruiz')
   assert.match(imported.find(guest => guest.email === 'teo@example.test').notes, /First-time guest/)
   assert.match(imported.find(guest => guest.email === 'jules@example.test').notes, /All-time visits: 1204/)
   assert.match(imported.find(guest => guest.email === 'luz@example.test').notes, /2024-02-29/)
   assert.doesNotMatch(imported.find(guest => guest.email === 'leila@example.test').notes, /Last visit/)
   assert.equal(imported.filter(guest => guest.email === 'family@example.test').length, 2)
   assert.equal((await venue.api('/api/state')).state.bookings.length, 0)
   assert.equal(venue.messages.length, 0)

   await venue.restart()
   assert.equal((await preview(venue)).fingerprint, plan.fingerprint)
   assert.equal((await apply(venue, plan)).id, job.id)
   assert.deepEqual(await guests(venue), imported)
   assert.deepEqual((await journal(venue)).map(entry => entry.id), [job.id])
   assert.deepEqual((await venue.api('/api/import/journal/' + job.id)).result.job, (await journal(venue))[0])

   assert.deepEqual(await guests(other), [])
   assert.deepEqual(await journal(other), [])
   await other.api('/api/import/journal/' + job.id, undefined, {status: 404})
   await other.api('/api/import/undo', undo(job), {status: 404})
   assert.equal((await guests(venue)).length, 13)

   await venue.command('guest.erase', {guestId: amelie.id, confirm: 'ERASE'})
   const erased = await preview(venue)
   assert.equal(erased.canApply, false)
   assert.ok(erased.diagnostics.some(diagnostic => diagnostic.code === 'ERASED_IDENTITY'))
   const archive = JSON.stringify(await venue.api('/api/backup'))
   assert.ok(!archive.includes(amelie.email))
   assert.ok(!archive.includes(Buffer.from(csv).toString('base64')), 'Erasure withdraws the original CSV')
 }

 // Resy preview reports invalid rows and enforces owner review, then shares journal and undo with Tablein
 {
   const venue = await installation()
   t.after(() => venue.close())
   const member = await venue.signIn('staff@example.test')
   const source = '\uFEFFResy Guest ID,First Name,Last Name,Email,Guest Notes,Tags,Opted-in to Restaurant Marketing,Lifetime Spend,First Time Guest,VIP\r\n' +
     'r-41,Élodie,Shah,elodie@example.test,"Patio, please","Regular, Wine club",Yes,150.00,Unclear,No\r\n'
   const invalid = source +
     'r-41,Élodie,Shah,elodie@example.test,Changed notes,Regular,Yes,,,\r\n' +
     'r-42,Sam,Ray,bad-address,,,No,,,\r\n' +
     'r-43,Missing,Fields\r\n'
   const refused = await preview(venue, invalid)
   assert.equal(refused.canApply, false)
   assert.deepEqual(refused.diagnostics.filter(diagnostic => diagnostic.severity === 'error')
     .map(diagnostic => [diagnostic.code, diagnostic.location.row]),
   [['CONFLICTING_GUEST', 3], ['INVALID_EMAIL', 4], ['COLUMN_COUNT', 5]])
   await venue.api('/api/import/apply', {csv: invalid, confirm: refused.fingerprint}, {status: 422})
   await venue.api('/api/import/dry-run', {csv}, {as: member, status: 403})
   await venue.api('/api/import/dry-run', {csv}, {headers: {origin: 'https://other-venue.example.test'}, status: 403})
   const reservation = await venue.api('/api/import/dry-run', {csv: 'Guest,Email,Visit Count,VIP,Reservation Status\nA,a@example.test,1,,Booked\n'}, {status: 400})
   assert.match(reservation.error, /Guests → Guestbook/)
   const aliases = await venue.api('/api/import/dry-run', {csv: 'Resy Guest ID,Guest,Email,Email Address\n1,A,a@example.test,b@example.test\n'}, {status: 400})
   assert.match(aliases.error, /multiple columns for email/)
   assert.deepEqual(await guests(venue), [])
   assert.deepEqual(await journal(venue), [])

   const plan = await preview(venue, source)
   assert.equal(plan.canApply, true)
   assert.ok(plan.diagnostics.some(diagnostic => diagnostic.code === 'CONSENT_NOT_IMPORTED'))
   assert.match(plan.diagnostics.find(diagnostic => diagnostic.code === 'UNMAPPED_COLUMNS').message, /Lifetime Spend/)
   assert.ok(plan.diagnostics.some(diagnostic => diagnostic.code === 'UNKNOWN_FIRST_TIME_GUEST' && diagnostic.location.row === 2))
   assert.equal(plan.preview[0].notes, 'Patio, please')
   assert.deepEqual(plan.preview[0].profile.tags, ['Regular', 'Wine club'])
   assert.equal(plan.preview[0].profile.vipLevel, 'none')
   assert.equal(plan.preview[0].profile.provenance.vipLevel.source, 'imported')
   await venue.api('/api/import/apply', {csv: source, confirm: 'wrong'}, {status: 409})
   const resyJob = await apply(venue, plan, source)
   assert.equal(resyJob.state, 'completed')
   assert.equal((await venue.api('/api/guests?review=' + plan.preview[0].id)).review.selected.marketingPermission, 'Not recorded')

   const tablein = await readFile(new URL('../../fixtures/tablein-guests.csv', import.meta.url), 'utf8')
   const tableinJob = await apply(venue, await preview(venue, tablein), tablein)
   assert.deepEqual((await journal(venue)).map(job => job.id), [tableinJob.id, resyJob.id])
   assert.equal((await venue.api('/api/import/undo', undo(resyJob))).result.job.state, 'undone')
   assert.equal((await guests(venue)).length, 2)
   assert.ok((await guests(venue)).every(guest => guest.id.startsWith('tablein_')))
 }
})

test("MIG-003 Resy resumes a reviewed bulk import and accepts the full CSV byte allowance", async (t) => {
 const venue = await installation()
 t.after(() => venue.close())
 // Resy resumes the same confirmed import across application batches
 {
   const rows = Array.from({length: 100}, (_, index) =>
     `Guest ${index},,,guest-${index % 99}@example.test,1,1,2025-10-20,X`)
   const source = [csv.split('\n')[0], ...rows].join('\n')
   const plan = await preview(venue, source)
   assert.equal(plan.counts.effects, 100)
   await venue.api('/api/import/dry-run', {csv: source + '\nAnother,,,another@example.test,1,1,2025-10-20,X'}, {status: 413})
   let job = await apply(venue, plan, source)
   assert.equal(job.state, 'applying')
   const jobId = job.id
   for (let attempt = 0; job.state === 'applying' && attempt < 12; attempt++) {
     assert.equal((await preview(venue, source)).fingerprint, plan.fingerprint)
     const next = await apply(venue, plan, source)
     assert.equal(next.id, jobId)
     assert.ok(next.checkpoint > job.checkpoint)
     job = next
   }
   assert.equal(job.state, 'completed')
   assert.equal(job.checkpoint, 100)
   assert.equal((await guests(venue)).length, 100)
   assert.deepEqual((await journal(venue)).map(entry => entry.id), [jobId])

   const first = (await guests(venue)).find(guest => guest.email === 'guest-1@example.test')
   assert.ok(first)
   const {service: dinner} = await service(venue)
   const booking = (await venue.api('/api/public/book', publicGuest(dinner, 1, {
     name: first.name, email: first.email,
   }), {as: '', status: 201})).result
   assert.equal((await venue.api('/api/state')).state.bookings.find(row => row.id === booking.id).guestId, first.id)
   const before = await guests(venue)
   const refused = await venue.api('/api/import/undo', undo(job), {status: 409})
   assert.match(refused.error, /Guest 1.*linked to a booking/)
   assert.deepEqual(await guests(venue), before, 'A conflict in a later undo batch preserves the entire import')
   assert.equal((await journal(venue))[0].state, 'completed')
 }

 // Resy accepts the full CSV byte allowance even when JSON expands quotes
 {
   const header = 'Resy Guest ID,Guest,Email,Other\n'
   const prefix = '1,A,a@example.test,"'
   const suffix = '"\n'
   const spaceForQuotes = 64 * 1024 - Buffer.byteLength(header + prefix + suffix)
   const source = header + prefix + '"'.repeat(spaceForQuotes - spaceForQuotes % 2) + ' '.repeat(spaceForQuotes % 2) + suffix
   assert.equal(Buffer.byteLength(source), 64 * 1024)
   assert.ok(Buffer.byteLength(JSON.stringify({csv: source})) > 100 * 1024)
   const plan = await preview(venue, source)
   assert.equal(plan.canApply, true)
   assert.equal((await apply(venue, plan, source)).state, 'completed')
   await venue.api('/api/import/dry-run', {csv: source.replace(',A,', ',ÉÉ,')}, {status: 413})
 }
})
