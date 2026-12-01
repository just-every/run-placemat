import { Problem, type Guest, type GuestFieldProvenance } from '../model'
import type { CsvRow } from './csv'
import { canonicalJson, sha256, type Diagnostic } from './kit'

const fields = {
  id: ['guest id', 'guest profile id', 'profile id'],
  firstName: ['first name', 'guest first name', 'first'],
  lastName: ['last name', 'guest last name', 'last'],
  name: ['guest name', 'full name', 'name'],
  email: ['email', 'email address', 'guest email', 'guest email address', 'e-mail', 'e-mail address'],
  phone: ['mobile phone', 'mobile number', 'phone', 'phone number', 'guest phone', 'guest phone number', 'mobile phone number'],
  notes: ['guestbook notes', 'guest notes', 'guest book notes'],
  tags: ['guest tags', 'tags', 'guestbook tags'],
  firstVisit: ['first visit date', 'first visit'],
  lastVisit: ['most recent visit', 'most recent visit date', 'last visit date', 'last visit'],
  completed: ['completed visits', 'completed visit count'],
  cancelled: ['canceled count', 'cancelled count', 'canceled visits', 'cancelled visits'],
  noShows: ['no-show count', 'no-shows', 'no show count'],
} as const
type Field = keyof typeof fields
type Columns = Record<Field, number[]>
type Report = (severity: Diagnostic['severity'], code: string, message: string, row?: number) => void
const profileFields: Field[] = ['id', 'notes', 'firstVisit', 'lastVisit', 'completed', 'cancelled', 'noShows']
const reservationHeaders = new Set(['party size', 'reservation id', 'confirmation number', 'reservation status'])

export function openTableColumns(header: string[]): Columns {
  const names = header.map(label => label.trim().toLowerCase().replace(/\s+/g, ' '))
  const populated = names.filter(Boolean)
  if (new Set(populated).size !== populated.length) throw new Problem(400, 'OpenTable CSV contains duplicate column names.')
  const columns = Object.fromEntries(Object.entries(fields).map(([field, aliases]) =>
    [field, aliases.map(alias => names.indexOf(alias)).filter(index => index >= 0)],
  )) as Columns
  if (names.some(name => reservationHeaders.has(name)) && !profileFields.some(field => columns[field].length)) {
    throw new Problem(400, 'Use the OpenTable Guest Export CSV from Reporting → Guest Export.')
  }
  if ((!columns.name.length && (!columns.firstName.length || !columns.lastName.length)) ||
      (!columns.email.length && !columns.phone.length)) {
    throw new Problem(400, 'OpenTable Guest Export needs guest name columns and an email or phone column.')
  }
  return columns
}

function fieldReader(cells: string[], columns: Columns, used?: Set<number>) {
  return (field: Field) => {
    for (const column of columns[field]) {
      const value = cells[column]?.trim()
      if (value) {
        used?.add(column)
        return value
      }
    }
    return ''
  }
}

const phoneDigits = (phone: string) => phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')

export function openTableContacts(cells: string[], columns: Columns) {
  return {
    emails: columns.email.map(column => cells[column]?.trim().toLowerCase()).filter(Boolean),
    phones: columns.phone.map(column => cells[column]?.trim()).filter(Boolean),
  }
}

export function openTableIdentity(cells: string[], columns: Columns, get = fieldReader(cells, columns)) {
  const name = [get('firstName'), get('lastName')].filter(Boolean).join(' ') || get('name')
  const email = get('email').toLowerCase()
  const phone = get('phone')
  const digits = phoneDigits(phone)
  // Guest Export may omit profile IDs. Keep guests with different names or
  // contacts separate. For contactless profiles include the row to avoid
  // folding two people together merely because they have the same name.
  const sourceId = get('id') || sha256(canonicalJson(
    email || digits ? [name.normalize('NFC').toLowerCase(), email, digits] : cells.map(cell => cell.trim()),
  ))
  return { sourceId, id: 'opentable_' + sha256(sourceId).slice(0, 32), name, email, phone }
}

function dateOnly(value: string): string | undefined {
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value)
  const iso = us ? [us[3], us[1].padStart(2, '0'), us[2].padStart(2, '0')].join('-') : value
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return
  const date = new Date(iso + 'T00:00:00Z')
  if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso) return iso
}

export function readOpenTableGuests(header: string[], rows: CsvRow[], artifactHash: string, report: Report) {
  const columns = openTableColumns(header)
  if (!columns.id.length) report('warning', 'NO_SOURCE_ID', 'This export has no guest IDs. Placemat matches rows using the available guest details.')
  if (header.some(label => label.trim().toLowerCase() === 'marketing opt-in')) {
    report('warning', 'CONSENT_NOT_IMPORTED', 'OpenTable marketing opt-in status is recorded in the source file only.')
  }
  const guests = new Map<string, { guest: Guest; row: number }>()
  const sourceOnly = header.map(() => 0)
  let rowsWithNotes = 0
  let rowsWithTags = 0
  for (const {cells, line: row} of rows) {
    if (cells.length !== header.length) {
      report('error', 'COLUMN_COUNT', 'The row has a different number of fields from the header.', row)
      continue
    }
    const used = new Set<number>()
    const get = fieldReader(cells, columns, used)
    const { sourceId, id, name, email, phone } = openTableIdentity(cells, columns, get)
    const guestbookNotes = get('notes')
    const sourceTags = get('tags')
    if (guestbookNotes) rowsWithNotes++
    if (sourceTags) rowsWithTags++
    if (!name || name.length > 200 || sourceId.length > 100 || email.length > 254 || phone.length > 80) {
      report('error', 'INVALID_GUEST', 'Guest name is missing or a guest field exceeds its limit.', row)
      continue
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      report('error', 'INVALID_EMAIL', 'Email has an invalid shape.', row)
      continue
    }
    if (phone && (!/^[+()\d\s.-]+$/.test(phone) || !/\d/.test(phone))) {
      report('error', 'INVALID_PHONE', 'Phone must contain a dialable number.', row)
      continue
    }
    const { emails, phones } = openTableContacts(cells, columns)
    if (emails.some(value => value !== email) || phones.some(value => phoneDigits(value) !== phoneDigits(phone))) {
      report('error', 'MULTIPLE_CONTACTS', 'This row has different values in multiple email or phone columns. Keep one of each before importing.', row)
      continue
    }

    const summary: string[] = []
    for (const [field, label] of [['firstVisit', 'First visit'], ['lastVisit', 'Most recent visit']] as const) {
      const value = get(field)
      if (!value) continue
      const date = dateOnly(value)
      if (date) summary.push(label + ': ' + date)
      else report('warning', 'INVALID_VISIT_DATE', label + ' was omitted. Use a valid US date such as 3/14/2025.', row)
    }
    for (const [field, label] of [['completed', 'Completed visits'], ['cancelled', 'Canceled visits'], ['noShows', 'No-shows']] as const) {
      const value = get(field)
      if (!value) continue
      if (/^\d+$/.test(value) && Number.isSafeInteger(Number(value))) summary.push(label + ': ' + Number(value))
      else report('warning', 'INVALID_VISIT_COUNT', label + ' was omitted because it is not a whole number.', row)
    }
    const notes = [guestbookNotes, summary.length ? 'OpenTable visit summary\n' + summary.join('\n') : ''].filter(Boolean).join('\n\n')
    const tags = new Map<string, string>()
    for (const rawTag of sourceTags.split(/[,;\n]/)) {
      const tag = rawTag.trim()
      if (tag && !tags.has(tag.toLowerCase())) tags.set(tag.toLowerCase(), tag)
    }
    if (notes.length > 4000 || tags.size > 20 || [...tags.values()].some(tag => tag.length > 40)) {
      report('error', 'PROFILE_LIMIT', 'Use up to 4,000 characters of notes and up to 20 tags of 40 characters each.', row)
      continue
    }

    const provenance: GuestFieldProvenance = { source: 'imported', actor: null, at: null, reference: artifactHash + ':' + sourceId }
    const guest: Guest = {
      id, name, email, phone, notes, history: [],
      provenance: { name: provenance, ...email && { email: provenance }, ...phone && { phone: provenance }, ...notes && { notes: provenance } },
    }
    if (tags.size) guest.profile = { tags: [...tags.values()], vipLevel: 'none', seatingPreference: '', provenance: { tags: provenance } }
    cells.forEach((value, column) => {
      if (value.trim() && !used.has(column)) sourceOnly[column]++
    })
    const prior = guests.get(sourceId)
    if (prior) {
      if (canonicalJson(prior.guest) === canonicalJson(guest)) {
        report('warning', 'DUPLICATE_GUEST', 'An identical guest profile was consolidated.', row)
      } else {
        report('error', 'CONFLICTING_GUEST', 'This guest matches an earlier row with different details. Review the export before applying.', row)
      }
      continue
    }
    if (columns.id.length && !get('id')) report('warning', 'NO_SOURCE_ID', 'No OpenTable profile ID is present. Placemat matched this row using the available guest details.', row)
    if (!email && !phone) report('warning', 'NO_CONTACT', 'Guest has no email or phone.', row)
    guests.set(sourceId, { guest, row })
  }
  return {
    guests,
    sourceSummary: {
      rows: rows.length,
      rowsWithNotes,
      rowsWithTags,
      guests: guests.size,
      guestsWithNotes: [...guests.values()].filter(({ guest }) => guest.notes).length,
      guestsWithTags: [...guests.values()].filter(({ guest }) => guest.profile?.tags.length).length,
      sourceOnly: sourceOnly.flatMap((rows, index) => rows
        ? [{ column: index + 1, heading: header[index].trim(), rows }]
        : []),
    },
  }
}
