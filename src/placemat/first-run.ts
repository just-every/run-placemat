// Placemat's first-run hook: the restaurant an installing agent described to `rer setup`
// (src/first-run.json "content", written from the answers file's "company") becomes
// the venue's first floor and bookable services: venue name and time zone, dining room
// and tables, and published services from its opening hours so /book opens to guests at
// once. @runeditrun/rer/modules/first-run runs it once per content before the Worker
// serves, never in a demo. It writes only while the floor is untouched (pm_state absent
// or version 0), so the owner's later edits always win.
import type { Bindings } from '../auth.server'
import branding from '../branding.json'
import { localResolver } from './local-time'
import { emptyState, type Room, type Service, type State, type Table } from './model'

type Ranges = string | string[] | null
type DayKey = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat'
interface TableInput { label?: string; name?: string; seats?: number; area?: string; x?: number; y?: number }
interface OfferInput { name: string; minutes?: number }
interface Content {
  name?: string; timeZone?: string
  hours?: Partial<Record<DayKey, Ranges>>
  tables?: TableInput[]
  offers?: OfferInput[]
}

const dayKeys: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const
const dayMs = 86400000

function zoneOf(value?: string) {
  if (!value) return 'America/New_York'
  try { return new Intl.DateTimeFormat('en-US', { timeZone: value }).resolvedOptions().timeZone } catch { return 'America/New_York' }
}

const nextDate = (value: string) => new Date(Date.parse(value + 'T00:00:00Z') + dayMs).toISOString().slice(0, 10)

function resolveSafe(resolve: ReturnType<typeof localResolver>, localDate: string, time: string) {
  const targetDate = time === '24:00' ? nextDate(localDate) : localDate
  const targetTime = time === '24:00' ? '00:00' : time
  try { return resolve(targetDate, targetTime).at }
  catch (error) {
    const message = String(error)
    const offset = message.match(/explicit offset:\s*([+-]\d\d:\d\d)/)?.[1]
    if (offset) return resolve(targetDate, targetTime, offset).at
    const next = message.match(/next valid local time is (\d{4}-\d{2}-\d{2}) (\d\d:\d\d)/)
    if (next) return resolve(next[1], next[2]).at
    return null
  }
}

function shiftLabel(weekday: number, startTime: string, offers: OfferInput[], rangeIndex: number) {
  const offer = offers[rangeIndex]?.name?.trim()
  if (offer) return `${dayNames[weekday]} ${offer}`
  const hour = Number(startTime.slice(0, 2))
  const meal = hour < 11 ? (weekday === 0 || weekday === 6 ? 'brunch' : 'breakfast') : hour < 15 ? 'lunch' : 'dinner'
  return `${dayNames[weekday]} ${meal}`
}

export function firstFloor(given: Content, now = new Date()): State {
  const state = emptyState()
  const timezone = zoneOf(given.timeZone)
  state.venue = { name: (given.name?.trim() || branding.name).slice(0, 120), timezone }

  const rawTables = Array.isArray(given.tables) && given.tables.length
    ? given.tables
    : [{ label: 'T1', seats: 2 }, { label: 'T2', seats: 2 }, { label: 'T3', seats: 4 }, { label: 'T4', seats: 4 }, { label: 'T5', seats: 4 }, { label: 'T6', seats: 6 }]
  const roomMap = new Map<string, Room>()
  const cols = Math.min(4, Math.max(2, Math.ceil(Math.sqrt(rawTables.length))))
  const rows = Math.max(1, Math.ceil(rawTables.length / cols))
  const tables: Table[] = rawTables.slice(0, 50).map((entry, index) => {
    const area = (typeof entry?.area === 'string' && entry.area.trim() ? entry.area.trim() : 'Dining room').slice(0, 80)
    if (!roomMap.has(area.toLowerCase())) roomMap.set(area.toLowerCase(), { id: `first-run-room-${roomMap.size + 1}`, name: area, kind: 'indoor' })
    const room = roomMap.get(area.toLowerCase())!
    const rawLabel = typeof entry?.label === 'string' && entry.label.trim() ? entry.label.trim()
      : typeof entry?.name === 'string' && entry.name.trim() ? entry.name.trim() : `T${index + 1}`
    const seats = Number.isInteger(entry?.seats) ? Math.max(1, Math.min(20, Number(entry.seats))) : 4
    const col = index % cols, row = Math.floor(index / cols)
    const x = typeof entry?.x === 'number' && entry.x >= 5 && entry.x <= 95 ? Math.round(entry.x) : Math.round(15 + (cols === 1 ? 35 : (col * 70) / (cols - 1)))
    const y = typeof entry?.y === 'number' && entry.y >= 5 && entry.y <= 95 ? Math.round(entry.y) : Math.round(rows === 1 ? 45 : 28 + (row * 44) / (rows - 1))
    return { id: `first-run-table-${index + 1}`, label: rawLabel.slice(0, 40), seats, area: room.name, x, y }
  })
  state.rooms = [...roomMap.values()]
  state.tables = tables

  const totalSeats = tables.reduce((sum, table) => sum + table.seats, 0)
  const offers = (given.offers ?? []).filter(offer => typeof offer?.name === 'string' && offer.name.trim())
  const resolve = localResolver(timezone)
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  const nowIso = now.toISOString()
  const services: Service[] = []

  let localDate = today
  for (let offset = 0; offset < 14; offset++, localDate = nextDate(localDate)) {
    const weekday = new Date(localDate + 'T00:00:00Z').getUTCDay()
    const raw = given.hours?.[dayKeys[weekday]]
    const list = raw === undefined || raw === null || raw === 'closed' ? [] : Array.isArray(raw) ? raw : [raw]
    list.forEach((range, rangeIndex) => {
      const match = /^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]|24):([0-5]\d)$/.exec(String(range).replace(/\s/g, ''))
      if (!match) return
      const startTime = `${match[1]}:${match[2]}`, endTime = `${match[3]}:${match[4]}`
      const startAt = resolveSafe(resolve, localDate, startTime)
      const endDate = endTime <= startTime && endTime !== '24:00' ? nextDate(localDate) : localDate
      const endAt = resolveSafe(resolve, endDate, endTime)
      if (!startAt || !endAt || endAt <= nowIso) return
      const duration = Math.floor((Date.parse(endAt) - Date.parse(startAt)) / 60000)
      if (duration < 15 || duration > 1440) return
      const wantedTurn = offers[rangeIndex]?.minutes ?? offers[0]?.minutes ?? 90
      const turnMinutes = Math.max(15, Math.min(360, Math.min(duration, Math.round(wantedTurn))))
      const coverLimit = Math.min(500, Math.max(totalSeats, Math.round(totalSeats * Math.max(1, duration / turnMinutes))))
      services.push({
        id: `first-run-service-${localDate}-${rangeIndex + 1}`,
        name: shiftLabel(weekday, startTime, offers, rangeIndex).slice(0, 120),
        startAt, endAt, turnMinutes, coverLimit, status: 'published', version: 1,
      })
    })
  }
  state.services = services
  state.audit.push({
    id: 'first-run-applied',
    at: nowIso,
    actor: 'installer',
    source: 'system',
    action: 'first_run.applied',
    subject: 'venue',
    reason: `from the installer's company details: ${state.venue.name}, ${timezone}, ${tables.length} tables (${totalSeats} seats), ${services.length} published services`,
  })
  return state
}

export async function applyFirstRun(env: Bindings, given: Record<string, unknown>) {
  const state = firstFloor(given as Content)
  // Write only while the installation is untouched (pm_state absent or empty version 0).
  await env.DB.prepare(
    'INSERT INTO pm_state(id,version,data) VALUES(1,1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,version=1 WHERE pm_state.version=0',
  ).bind(JSON.stringify(state)).run()
}
