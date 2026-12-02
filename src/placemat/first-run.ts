import type { FirstRunContent } from '@runeditrun/rer/modules/first-run'
import type { Bindings } from '../auth.server'
import branding from '../branding.json'
import { validateGuestProfile } from './guest-profile.mjs'
import { id, Problem } from './model'
import { readFloor, save } from './store'

export async function applyFirstRun({ DB }: Bindings, content: FirstRunContent) {
 const { about, hours, offers, address, phone, email, website } = content
 const guestProfile = {
  about, hours, address, phone, email, website,
  offers: Array.isArray(offers) ? offers.map(offer => offer?.name) : offers,
 }
 validateGuestProfile(guestProfile)

 const timezone = typeof content.timeZone === 'string' ? content.timeZone : 'America/New_York'
 new Intl.DateTimeFormat('en-US', { timeZone: timezone })

 for (let attempt = 0; ; attempt++) {
  const { state, version } = await readFloor(DB)
  // Version zero is the empty row materialized by reads. A saved or restored
  // venue keeps its state, even if later setup brings different company answers.
  if (version > 0 || state.venue.guestProfile) return
  state.venue = { name: branding.name, timezone, guestProfile }
  state.audit.push({
   id: id(), at: new Date().toISOString(), actor: 'installer', source: 'system',
   action: 'venue.first-run', subject: 'venue', reason: 'Applied restaurant details from setup answers.',
  })
  try { await save(DB, state, version); return }
  catch (error) {
   if (attempt >= 3 || !(error instanceof Problem) || error.status !== 409) throw error
  }
 }
}
