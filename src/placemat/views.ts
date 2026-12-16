import { fontHead } from '../base/font-head'
import { themeFrame } from '../base/theme-frame'
import branding from '../branding.json'
import type { Actor } from './model'
import type { BookingProfile } from './booking-profile'
import { bookFrameHeaders, embedOrigin, isWidgetRequest } from './embed'
import type { SocialBookingLink } from './social-booking-links'
import { localDay, type reservationSearch } from './reservation-search'
import { type VenueDiscovery, type VenueListing } from './venue-discovery'
import { venuePhoto } from './venue-discovery-fields.mjs'

const escape = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
const placematFrame = () => themeFrame({ href: '/rer-theme.css', productName: branding.name, accentColor: branding.primaryColor })

/** The service worker keeps this same identity-free document for offline navigation. */
export async function outagePage(request: Request): Promise<Response> {
  const frame = await placematFrame()
  return new Response(request.method === 'HEAD' ? null : `<!doctype html><html lang="en"${frame.htmlClass}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Outage sheet · ${escape(branding.name)}</title>${fontHead}${frame.head}<link rel="stylesheet" href="/placemat.css"><script type="module" src="/placemat-outage.js"></script></head><body data-page="outage"><header class="app-header">${frame.brand}<a class="guest-link" href="/app#floor">Live floor &amp; bookings</a></header><main class="app-main"><section class="panel"><h1>Outage sheet</h1><p>Prepare an anonymous service snapshot while online. Bookmark this page to reopen it during an outage.</p><div id="outage-preparation"><p role="status">Opening outage tools…</p></div><noscript><p>Enable JavaScript to use the encrypted outage sheet.</p></noscript></section></main></body></html>`, { headers: {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin',
    'content-security-policy': `default-src 'self'; script-src 'self'; ${frame.policy}; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`,
    'x-frame-options': 'DENY', 'x-placemat-outage-shell': '1',
  } })
}

async function venuePage(request: Request, title: string, content: string, status = 200) {
  const frame = await themeFrame({ href: '/rer-theme.css', productName: branding.name, accentColor: branding.primaryColor })
  const html = `<!doctype html><html lang="en"${frame.htmlClass}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)} · ${escape(branding.name)}</title>${fontHead}${frame.head}<link rel="stylesheet" href="/plan.css"><link rel="stylesheet" href="/placemat.css"></head><body data-page="public"><main class="booking-shell venue-shell">${frame.brand}${content}</main></body></html>`
  return new Response(request.method === 'HEAD' ? null : html, { status, headers: {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
    'content-security-policy': `default-src 'none'; ${frame.policy.replace("img-src 'self'", "img-src 'self' data: https:")}; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`,
    'x-frame-options': 'DENY',
  } })
}

export function venueDirectoryPage(request: Request, filters: { neighborhood: string; cuisine: string }, venues: VenueListing[]) {
  const results = venues.length
    ? venues.map(venue => `<article class="card"><h2><a href="${escape(venue.href)}">${escape(venue.name)}</a></h2><p>${escape(venue.neighborhood)} · ${escape(venue.cuisine)}</p></article>`).join('')
    : '<p>No venues match your search. Try another neighborhood or cuisine.</p>'
  return venuePage(request, 'Find a venue', `<h1>Find a venue</h1><form class="card" action="/venues" method="get"><div class="form-grid"><label>Neighborhood<input name="neighborhood" maxlength="120" value="${escape(filters.neighborhood)}"></label><label>Cuisine<input name="cuisine" maxlength="120" value="${escape(filters.cuisine)}"></label><button type="submit">Search venues</button></div></form><section aria-label="Matching venues">${results}</section>`)
}

export function venueProfilePage(request: Request, data: { profile: VenueDiscovery; availability: ReturnType<typeof reservationSearch> } | null) {
  const back = '<p><a href="/venues">Find a venue</a></p>'
  if (!data) return venuePage(request, 'Venue not found', `<h1>Venue not found</h1>${back}`, 404)
  const { profile, availability: { venue, experiences, results, query } } = data
  const location = [profile.neighborhood, profile.cuisine, venue.address].filter(Boolean).join(' · ')
  const photos = profile.photos.map(venuePhoto).filter(Boolean)
  const gallery = photos.length ? `<section class="card"><h2>Photos</h2><div class="venue-photos">${photos.map(photo => `<img src="${escape(photo)}" alt="${escape(venue.name)}" loading="lazy">`).join('')}</div></section>` : ''
  const menu = profile.menu ? `<section class="card"><h2>Menu</h2><p class="experience-copy">${escape(profile.menu)}</p></section>` : ''
  const time = new Intl.DateTimeFormat('en-US', { timeZone: venue.timezone, dateStyle: 'medium', timeStyle: 'short' })
  const book = (date: string, experienceId?: string) => '/book?' + escape(new URLSearchParams({ date, partySize: String(query.partySize), ...(experienceId ? { experienceId } : {}) }).toString())
  const now = Date.now()
  const published = experiences.flatMap(entry => {
    const dates = entry.dates.filter(date => Date.parse(date.endAt) > now)
    if (!dates.length) return []
    return [`<article class="card"><h3>${escape(entry.name)}</h3>${entry.image ? `<img src="${escape(entry.image)}" alt="${escape(entry.name)}" width="320" loading="lazy" class="experience-image">` : ''}<p class="experience-copy">${escape(entry.menu)}</p><ul>${dates.map(date => {
      const label = escape(time.format(new Date(date.startAt)))
      return `<li>${entry.bookingAvailable ? `<a href="${book(localDay(date.startAt, venue.timezone), entry.id)}">${label} · Find experience tables</a>` : label}</li>`
    }).join('')}</ul>${entry.bookingAvailable ? '' : `<p>${escape(entry.message)}</p>`}</article>`]
  })
  const slots = results.length
    ? `<ul>${results.slice(0, 3).map(slot => `<li>${escape(time.format(new Date(slot.startAt)))} · ${escape(slot.serviceName)}</li>`).join('')}</ul>`
    : '<p>No available times for 2 guests in the next seven days. Search another date or party size.</p>'
  return venuePage(request, venue.name, `${back}<h1>${escape(venue.name)}</h1><p>${escape(location)}</p><section class="card" aria-label="Live availability"><h2>Live availability</h2><p>For 2 guests · ${escape(venue.timezone)}</p>${slots}<a class="button-link" href="${book(query.date)}">Find a table</a></section>${menu}${gallery}${published.length ? `<section aria-label="Dining experiences"><h2>Dining experiences</h2>${published.join('')}</section>` : ''}`)
}

// 20px ink line icons for the staff navigation, as drawn.
const icon = (paths: string) => `<svg class="nav-icon" viewBox="0 0 20 20" aria-hidden="true">${paths}</svg>`
const nav: [string, string, string][] = [
  ['floor', 'Floor & bookings', '<rect x="2.5" y="4" width="15" height="13.5" rx="2"/><path d="M2.5 8h15M6.5 2v4M13.5 2v4"/>'],
  ['waitlist', 'Waitlist', '<path d="M7 5h10M7 10h10M7 15h10M3 5h.5M3 10h.5M3 15h.5"/>'],
  ['inquiries','Group inquiries','<path d="M3 3h14v11H8l-5 3z"/>'],
  ['guests', 'Guests', '<circle cx="8" cy="7" r="3"/><path d="M2.5 16.5c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6M13 4.2a3 3 0 0 1 0 5.6M15 12.3c1.3.7 2.2 2.1 2.5 4.2"/>'],
  ['approvals', 'Approvals & reminders', '<path d="M5 14V9a5 5 0 0 1 10 0v5l1.5 1.5h-13zM8.5 17.5h3"/>'],
  ['reports', 'Reservation reports', '<path d="M3 3h14v14H3zM6 13V9M10 13V6M14 13v-3"/>'],
  ['services', 'Services & tables', '<path d="M2.5 15h15M4 15a6 6 0 0 1 12 0M10 9V7.5M8.5 7.5h3"/>'],
  ['move-in', 'Move in', '<path d="M2 5h10v9H2zM12 8h3.5l2.5 3v3h-6M5 16.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM14.5 16.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z"/>'],
  ['settings', 'Settings', '<circle cx="10" cy="10" r="2.6"/><path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4"/>'],
]

const navGroups: Record<string, string> = { floor: 'Service', inquiries: 'Guest relations', reports: 'Management' }

/** Authentication and first-run setup are enforced by the caller. */
export async function productPage(request: Request, env: { PLACEMAT_BOOKING_PROFILE?: BookingProfile }, actor?: Actor, embedOrigins: string[] = [], socialLink?: SocialBookingLink|null): Promise<Response> {
  const url = new URL(request.url), publicPage = url.pathname === '/book'
  // BOOK-002: the widget variant renders only for a website on the owner's allowlist; it carries no staff link or data.
  const widget = publicPage && isWidgetRequest(url)
  let host = ''
  try { host = embedOrigin(url.searchParams.get('origin')) } catch {}
  const allowed = widget && embedOrigins.includes(host)
  const unavailable = socialLink === null || !!socialLink?.revokedAt
  // Staff who manage the venue also load the team list; the page says so, so it is fetched beside the state.
  const editor = !!actor && !actor.agent && ['owner', 'admin'].includes(actor.role)
  // The staff screen's first reads and its empty-room drawing start with the document, not after the script runs.
  const staffPreloads = `<link rel="preload" href="/api/state" as="fetch" crossorigin>${editor ? '<link rel="preload" href="/auth/operators" as="fetch" crossorigin>' : ''}<link rel="preload" href="/brand/empty-room.svg" as="image">`
  const profile = env.PLACEMAT_BOOKING_PROFILE
  const brand = profile ?? branding
  const heading = escape(profile?.heading ?? 'Book a table')
  const intro = escape(profile?.intro ?? 'Choose a service and a time for your visit.')
  const dining = profile?.showDiningOptions ?? true
  const frame = await themeFrame({ href: '/rer-theme.css', productName: brand.name, accentColor: brand.primaryColor })
  const outageLink = actor?.role === 'owner' && !actor.agent && !actor.deviceId ? '<a href="/app/outage">Outage sheet</a>' : ''
  const preShift = actor && ['owner','admin','host'].includes(actor.role) ? `<a href="/preshift">${icon('<path d="M4 3h12v15H4zM7 7h6M7 11h6M7 15h4"/>')}<span>Pre-shift sheet</span></a>` : ''
  const section = (id: string, title: string, copy: string, tools = '') => `<section id="${id}" class="panel"><div class="section-heading"><h2>${title}</h2>${id === 'floor' ? outageLink : ''}<p>${copy}</p></div>${tools}<div id="${id}-content"><p>Loading…</p></div></section>`
  const body = widget
    ? allowed
      ? `<main class="booking-shell widget-shell">${frame.brand}<h1>${heading}</h1><p id="venue-line">${intro}</p><div id="notice" role="status" aria-live="polite">Loading available services…</div><div id="public-content"></div>${dining ? '<section class="panel" id="public-reviews" aria-label="Guest reviews"></section><p><a href="/inquiry" target="_blank" rel="noopener">Group and private dining inquiry (opens a new tab)</a></p>' : ''}<p class="help">Booking happens only when you press Confirm booking.</p><noscript><p>Enable JavaScript to check live availability and book your ${escape(profile?.bookingNoun ?? 'table')}.</p></noscript></main>`
      : `<main class="booking-shell widget-shell">${frame.brand}<h1>Booking is not available here</h1><p>This website is not on the venue’s list of sites allowed to show its booking widget. No booking can be made in this frame.</p></main>`
    : unavailable
    ? `<main class="booking-shell">${frame.brand}<h1>Booking link unavailable</h1><p>This social booking link is no longer available. You can still book directly with the venue.</p><p><a href="/book">Open the direct booking page</a></p>${socialLink ? '<div id="notice" role="status" aria-live="polite"></div><div id="public-content"></div>' : ''}</main>`
    : publicPage
    ? `<main class="booking-shell">${frame.brand}<h1>${heading}</h1><p id="venue-line">${intro}</p><div id="notice" role="status" aria-live="polite">Loading available services…</div>${dining ? '<p><a href="/inquiry">Group and private dining inquiry</a> · <a href="/diner">Your diner account</a> · <a href="/venues">Find a venue</a></p>' : ''}<div id="public-content"></div>${dining ? '<section class="panel" id="public-reviews" aria-label="Guest reviews"></section>' : ''}<noscript><p>Enable JavaScript to check live availability and book your ${escape(profile?.bookingNoun ?? 'table')}.</p></noscript><a class="staff-link" href="/app">Staff sign in</a></main>`
    : `<header class="app-header">${frame.brand}<div class="who"><span>${escape(actor?.name ?? 'Staff')}</span><span class="badge">${escape(actor?.role ?? '')}</span></div><a class="guest-link" href="/book">Guest booking page ↗</a></header>`
      + `<div class="app-layout"><button type="button" class="operations-menu secondary" aria-expanded="false" aria-controls="operations-nav">Menu <span></span></button><nav id="operations-nav" class="app-nav" aria-label="Operations">${nav.map(([id, label, paths]) => `${navGroups[id] ? `<span class="nav-group">${navGroups[id]}</span>` : ''}<a href="#${id}">${icon(paths)}<span>${escape(label)}</span></a>${id === 'waitlist' ? preShift : ''}`).join('')}</nav>`
      + `<main class="app-main"><div class="page-heading"><div><p class="eyebrow">Restaurant operations</p><h1 id="venue-name">${escape(brand.name)}</h1><p id="venue-zone">Loading venue…</p></div><button type="button" class="secondary" data-action="refresh">Refresh</button></div><div id="notice" role="status" aria-live="polite">Loading your venue…</div>`
      + `${section('floor', 'Floor & bookings', 'Tables stay reserved through the turn and reset.')}<section id="bookings" class="panel" aria-label="Bookings" hidden><div id="bookings-list"></div></section>${section('services', 'Services & tables', 'Set the room, service hours and capacity. Prepare a publication for a person to approve.')}${section('waitlist', 'Waitlist', 'Keep the queue together and seat a party when capacity becomes available.')}${section('inquiries', 'Group inquiries', 'Review guest requests and exact offers; conversion requires explicit guest acceptance.')}${section('guests', 'Guest history', 'Keep useful notes beside a guest’s previous visits.', '<div id="guest-segments"></div>')}${section('approvals', 'Approvals & reminders', 'Review the exact plan before applying it. Approved reminders are exported for your own sender.')}${section('move-in', 'Move in', 'Preview a CSV import, review its plan, then apply it explicitly.')}${section('reports', 'Reservation reports', 'Filter covers and open the reservations behind each total.')}${section('settings', 'Venue & access', 'Manage the venue, delegated preparation and portable data.')}<noscript><p>Enable JavaScript to use live restaurant operations.</p></noscript></main></div>`
  const frameHeaders = widget ? bookFrameHeaders(embedOrigins) : { 'frame-ancestors': "'none'", 'x-frame-options': 'DENY' }
  return new Response(request.method === 'HEAD' ? null : `<!doctype html><html lang="en"${frame.htmlClass}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${publicPage ? heading : 'Operations'} · ${escape(brand.name)}</title>${fontHead}${frame.head}<link rel="stylesheet" href="/plan.css"><link rel="stylesheet" href="/placemat.css">${(widget && !allowed) || socialLink === null ? '' : '<script type="module" src="/placemat.js"></script>'}${publicPage ? '' : staffPreloads}</head><body data-page="${publicPage ? 'public' : 'staff'}"${profile ? ` data-booking-profile="${escape(JSON.stringify(profile))}"` : ''}${allowed ? ` data-embed-origin="${escape(host)}"` : ''}${socialLink ? ` data-social-link-id="${escape(socialLink.id)}"` : ''}${socialLink?.revokedAt ? ' data-checkout-recovery-only' : ''}${editor ? ' data-editor' : ''}>${body}</body></html>`, { status: unavailable ? 410 : 200, headers: {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin',
    'content-security-policy': `default-src 'self'; img-src 'self' data:; script-src 'self'; ${frame.policy}; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors ${widget ? frameHeaders['frame-ancestors'] : "'none'"}; form-action 'self'`,
    ...(frameHeaders['x-frame-options'] ? { 'x-frame-options': frameHeaders['x-frame-options'] } : {}),
  } })
}
