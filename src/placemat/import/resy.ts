import { Problem, type Guest, type GuestFieldProvenance } from '../model'
import type { CsvRow } from './csv'
import { canonicalJson, sha256, type Diagnostic } from './kit'

export const RESY = {
  namespace: 'resy-guestbook',
  mappingVersion: 'resy-guestbook-v1',
  artifact: 'resy-guestbook.csv',
} as const

const fields = {
  id: ['resy guest id', 'guest id'],
  name: ['guest', 'guest name', 'name', 'full name'],
  firstName: ['first name', 'guest first name'],
  lastName: ['last name', 'guest last name'],
  email: ['email', 'email address', 'guest email'],
  phone: ['phone', 'phone number', 'mobile number', 'mobile phone', 'guest phone'],
  vip: ['vip'],
  notes: ['guest notes', 'notes'],
  tags: ['guest tags', 'tags'],
  visitsThisPeriod: ['visits this period'],
  allTimeVisits: ['all time visits', 'visit count'],
  lastVisit: ['last visit', 'last visit date'],
  firstTimeGuest: ['1st time guest', 'first time guest'],
  marketing: ['opted in to restaurant marketing', 'is marketable', 'marketing preference'],
} as const

type Field = keyof typeof fields
type Columns = Record<Field, number>
type Report = (severity: Diagnostic['severity'], code: string, message: string, row?: number) => void

const headerName = (label: string) => label.trim().toLowerCase().replace(/[_-]/g, ' ').replace(/\s+/g, ' ')
const value = (cells: string[], columns: Columns, field: Field) => cells[columns[field]]?.trim() ?? ''
const yes = /^(x|yes|true|1)$/i
const no = /^(no|false|0)$/i

export function isResyGuestbook(header: string[]) {
  const labels = new Set(header.map(headerName))
  return fields.visitsThisPeriod.some(label => labels.has(label))
    || fields.firstTimeGuest.some(label => labels.has(label))
    || labels.has('all time visits')
    || labels.has('resy guest id')
    || labels.has('opted in to restaurant marketing')
    || (labels.has('visit count') && (labels.has('is marketable') || (labels.has('guest') && labels.has('vip'))))
}

export function resyColumns(header: string[]): Columns {
  const names = header.map(headerName)
  const populated = names.filter(Boolean)
  if (new Set(populated).size !== populated.length) {
    throw new Problem(400, 'Resy Guestbook CSV contains duplicate column names.')
  }
  if (names.some(name => ['party size', 'reservation id', 'reservation status', 'confirmation number'].includes(name))) {
    throw new Problem(400, 'Choose the Resy Guestbook CSV from Guests → Guestbook.')
  }
  const columns = Object.fromEntries(Object.entries(fields).map(([field, aliases]) => {
    const matches = aliases.map(alias => names.indexOf(alias)).filter(index => index >= 0)
    if (matches.length > 1) {
      throw new Problem(400, `Resy Guestbook CSV contains multiple columns for ${aliases[0]}. Keep one and preview again.`)
    }
    return [field, matches[0] ?? -1]
  })) as Columns
  if ((columns.name < 0 && columns.firstName < 0 && columns.lastName < 0) ||
      (columns.email < 0 && columns.phone < 0)) {
    throw new Problem(400, 'Resy Guestbook CSV needs a guest name column and an email or phone column.')
  }
  return columns
}

export function resyIdentity(cells: string[], columns: Columns) {
  const name = (value(cells, columns, 'name') ||
    [value(cells, columns, 'firstName'), value(cells, columns, 'lastName')].filter(Boolean).join(' ')).normalize('NFC')
  const email = value(cells, columns, 'email').toLowerCase()
  const phone = value(cells, columns, 'phone')
  const digits = phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
  const exportedId = value(cells, columns, 'id')
  // Use the source ID when available. A shared phone or email on its own
  // cannot establish that two rows describe the same person.
  const identity = exportedId ? ['id', exportedId] : email || digits
    ? ['contact', name.toLowerCase(), email, digits]
    : ['row', cells.map(cell => cell.trim())]
  const sourceId = sha256(canonicalJson(identity))
  return { sourceId, id: 'resy_' + sourceId.slice(0, 32), name, email, phone }
}

function visitSummary(cells: string[], columns: Columns, report: Report, row: number) {
  const summary: string[] = []
  const lastVisit = value(cells, columns, 'lastVisit')
  if (lastVisit) {
    const date = new Date(lastVisit + 'T00:00:00Z')
    if (/^\d{4}-\d{2}-\d{2}$/.test(lastVisit) && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === lastVisit) {
      summary.push('Last visit: ' + lastVisit)
    } else {
      report('warning', 'INVALID_VISIT_DATE', 'Last visit was omitted because it is not a valid YYYY-MM-DD date.', row)
    }
  }
  for (const [field, label] of [['visitsThisPeriod', 'Visits this period'], ['allTimeVisits', 'All-time visits']] as const) {
    const count = value(cells, columns, field)
    if (!count) continue
    const digits = count.replaceAll(',', '')
    if (/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(count) && Number.isSafeInteger(Number(digits))) {
      summary.push(label + ': ' + Number(digits))
    } else {
      report('warning', 'INVALID_VISIT_COUNT', label + ' was omitted because it is not a whole count.', row)
    }
  }
  const firstTime = value(cells, columns, 'firstTimeGuest')
  if (yes.test(firstTime)) summary.push('First-time guest')
  else if (no.test(firstTime)) summary.push('First-time guest: No')
  else if (firstTime) report('warning', 'UNKNOWN_FIRST_TIME_GUEST', 'The first-time guest value was not recognized and was omitted.', row)
  return summary.length ? 'Resy visit summary\n' + summary.join('\n') : ''
}

export function readResyGuests(header: string[], rows: CsvRow[], artifactHash: string, report: Report) {
  const columns = resyColumns(header)
  if (columns.marketing >= 0) {
    report('warning', 'CONSENT_NOT_IMPORTED', 'Marketing preferences from the CSV stay in the retained source file. Marketing permission in Placemat remains unrecorded.')
  }
  const mappedColumns = new Set(Object.values(columns))
  const unmapped = header.flatMap((label, index) => mappedColumns.has(index) ? [] : [`${index + 1} (${label.trim().slice(0, 60) || 'no header'})`])
  if (unmapped.length) {
    report('warning', 'UNMAPPED_COLUMNS', `These columns stay in the retained source file only: ${unmapped.join(', ')}.`)
  }
  const guests = new Map<string, { guest: Guest; row: number }>()
  for (const {cells, line: row} of rows) {
    if (cells.length !== header.length) {
      report('error', 'COLUMN_COUNT', 'The row has a different number of fields from the header.', row)
      continue
    }
    const {sourceId, id, name, email, phone} = resyIdentity(cells, columns)
    const fullName = value(cells, columns, 'name')
    const splitName = [value(cells, columns, 'firstName'), value(cells, columns, 'lastName')].filter(Boolean).join(' ')
    if (fullName && splitName && fullName.normalize('NFC') !== splitName.normalize('NFC')) {
      report('warning', 'ALTERNATE_NAME', 'The full name was imported. The different first and last name values stay in the retained source file.', row)
    }
    if (!name || /^null$/i.test(name) || name.length > 200) {
      report('error', 'INVALID_GUEST', 'Guest name is required and must be 200 characters or fewer.', row)
      continue
    }
    if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      report('error', 'INVALID_EMAIL', 'Email has an invalid shape or exceeds 254 characters.', row)
      continue
    }
    if (phone && (phone.length > 80 || !/^[+()\d\s.-]+$/.test(phone) || !/\d/.test(phone))) {
      report('error', 'INVALID_PHONE', 'Phone must contain a dialable number and be 80 characters or fewer.', row)
      continue
    }

    const notes = [value(cells, columns, 'notes'), visitSummary(cells, columns, report, row)].filter(Boolean).join('\n\n')
    const tags: string[] = []
    const seen = new Set<string>()
    for (const raw of value(cells, columns, 'tags').split(/[,;\n]/)) {
      const tag = raw.trim()
      if (!tag || seen.has(tag.toLowerCase())) continue
      seen.add(tag.toLowerCase())
      tags.push(tag)
    }
    if (notes.length > 4000 || tags.length > 20 || tags.some(tag => tag.length > 40)) {
      report('error', 'PROFILE_LIMIT', 'Use up to 4,000 characters of notes and up to 20 tags of 40 characters each.', row)
      continue
    }
    const vipValue = value(cells, columns, 'vip').toLowerCase()
    const vip = vipValue === 'vip' || yes.test(vipValue)
    const vipRecorded = vip || no.test(vipValue)
    if (vipValue && !vipRecorded) {
      report('warning', 'UNKNOWN_VIP', 'The VIP value was not recognized and was omitted.', row)
    }

    const provenance: GuestFieldProvenance = {source: 'imported', actor: null, at: null, reference: artifactHash + ':' + sourceId}
    const guest: Guest = {
      id, name, email, phone, notes, history: [],
      provenance: {name: provenance, ...email && {email: provenance}, ...phone && {phone: provenance}, ...notes && {notes: provenance}},
    }
    if (tags.length || vipRecorded) {
      guest.profile = {
        tags, vipLevel: vip ? 'vip' : 'none', seatingPreference: '',
        provenance: {...tags.length && {tags: provenance}, ...vipRecorded && {vipLevel: provenance}},
      }
    }

    const prior = guests.get(sourceId)
    if (prior) {
      if (canonicalJson(prior.guest) === canonicalJson(guest)) {
        report('warning', 'DUPLICATE_GUEST', 'An identical guest profile was consolidated.', row)
      } else {
        report('error', 'CONFLICTING_GUEST', 'This guest matches an earlier row with different details. Review the export before applying.', row)
      }
      continue
    }
    if (!email && !phone) report('warning', 'NO_CONTACT', 'This guest has no email or phone in the export.', row)
    guests.set(sourceId, {guest, row})
  }
  return guests
}
