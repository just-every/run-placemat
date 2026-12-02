import {fail,id,text,emptyState,type Booking,type Guest,type State} from './model'
import {segmentSources,segmentVipLevels,validSegmentCriteria,type SegmentCriteria} from './guest-segment-criteria.mjs'
import {observedTimes} from './timeline'
import type {ServiceEvent} from './service-status'

export type GuestSegment = {id:string;name:string;criteria:SegmentCriteria;createdAt:string}
const dayMs = 86_400_000

function parseCriteria(value:unknown):SegmentCriteria {
 if (value && typeof value === 'object' && !Array.isArray(value) && 'tag' in value && typeof value.tag === 'string') {
  value = {...value,tag:value.tag.trim()}
 }
 if (validSegmentCriteria(value)) return value
 return fail(400,'Choose at least one valid segment filter. Use whole numbers of days or visits, and put the minimum days before the maximum.')
}

export async function listGuestSegments(db:D1Database) {
 const floor = await db.prepare('SELECT data FROM pm_state WHERE id=1').first<{data:string}>()
 const state:State = floor ? JSON.parse(floor.data) : emptyState()
 const segments = (state.guestSegments ?? []).sort((a,b)=>a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
 return {segments,sources:segmentSources,vipLevels:segmentVipLevels}
}

export function saveGuestSegment(state:State,input:{name?:unknown;criteria?:unknown},createdAt:string):GuestSegment {
 const name = text(input.name,'Segment name',80),criteria = parseCriteria(input.criteria)
 const segment = {id:id(),name,criteria,createdAt}
 ;(state.guestSegments ??= []).push(segment)
 return segment
}

type Visits = {count:number;latestDay:number|null;sources:Set<Booking['source']>}

function evaluate(state:State,guests:Guest[],criteria:SegmentCriteria,now:Date) {
 const date = new Intl.DateTimeFormat('en-CA',{timeZone:state.venue.timezone,year:'numeric',month:'2-digit',day:'2-digit'})
 const today = Date.parse(date.format(now))
 const eventsByBooking = new Map<string,ServiceEvent[]>()
 for (const event of state.serviceEvents ?? []) {
  const events = eventsByBooking.get(event.bookingId) ?? []
  events.push(event)
  eventsByBooking.set(event.bookingId,events)
 }
 const visitsByGuest = new Map(guests.map(g=>[g.id,{count:0,latestDay:null,sources:new Set()} as Visits]))
 function record(visits:Visits,day:number,source?:Booking['source']) {
  if (!Number.isFinite(day) || day > today) return
  visits.count++
  visits.latestDay = visits.latestDay === null ? day : Math.max(day,visits.latestDay)
  if (source && Object.hasOwn(segmentSources,source)) visits.sources.add(source)
 }
 for (const booking of state.bookings) {
  const visits = visitsByGuest.get(booking.guestId)
  if (!visits || booking.status !== 'completed') continue
  const {actualDepartureAt} = observedTimes(booking,eventsByBooking.get(booking.id) ?? [])
  const at = Date.parse(actualDepartureAt ?? booking.startAt)
  if (Number.isFinite(at) && at <= now.getTime()) record(visits,Date.parse(date.format(at)),booking.source)
 }

 const matches = [],excluded = []
 for (const guest of guests) {
  const visits = visitsByGuest.get(guest.id)!
  for (const visit of guest.history ?? []) {
   if (visit.status === 'completed') record(visits,Date.parse(visit.sevenRooms?.localDate??visit.date))
  }
  const days = visits.latestDay === null ? null : (today - visits.latestDay) / dayMs
  const reasons:string[] = [],misses:string[] = []
  const check = (passes:boolean,yes:string,no:string) => (passes ? reasons : misses).push(passes ? yes : no)
  if (criteria.minDaysSinceVisit !== undefined || criteria.maxDaysSinceVisit !== undefined) {
   const range = criteria.minDaysSinceVisit === undefined ? `at most ${criteria.maxDaysSinceVisit}`
    : criteria.maxDaysSinceVisit === undefined ? `at least ${criteria.minDaysSinceVisit}`
    : `between ${criteria.minDaysSinceVisit} and ${criteria.maxDaysSinceVisit}`
   check(days !== null && days >= (criteria.minDaysSinceVisit ?? 0) && days <= (criteria.maxDaysSinceVisit ?? Infinity),
    `Last completed visit was ${days} days ago (${range} required).`,
    days === null ? 'No dated completed visit is recorded.' : `Last completed visit was ${days} days ago. This filter requires ${range} days.`)
  }
  if (criteria.minVisits !== undefined) {
   check(visits.count >= criteria.minVisits,`${visits.count} completed visits recorded (minimum ${criteria.minVisits}).`,
    `${visits.count} completed visits recorded. This filter requires at least ${criteria.minVisits}.`)
  }
  if (criteria.source) {
   const label = segmentSources[criteria.source]
   check(visits.sources.has(criteria.source),`Completed a visit booked through ${label}.`,
    visits.sources.size ? `No completed visit booked through ${label}.` : 'No booking source is recorded for completed visits.')
  }
  if (criteria.vipLevel) {
   check(guest.profile?.vipLevel === criteria.vipLevel,`Recorded VIP level matches ${criteria.vipLevel}.`,
    guest.profile ? `Recorded VIP level is ${guest.profile.vipLevel}.` : 'VIP level is unknown.')
  }
  if (criteria.tag) {
   const tag = criteria.tag.toLowerCase()
   check(!!guest.profile?.tags.some(value=>value.toLowerCase() === tag),`Profile has the tag “${criteria.tag}”.`,
    `Profile has no tag matching “${criteria.tag}”.`)
  }
  const row = {guestId:guest.id,name:guest.name,completedVisits:visits.count,
   lastVisitDate:visits.latestDay === null ? null : new Date(visits.latestDay).toISOString().slice(0,10),
   marketingConsent:null,spend:null}
  if (misses.length) excluded.push({...row,reasons:misses})
  else matches.push({...row,reasons})
 }
 return {matches,excluded,counts:{matched:matches.length,excluded:excluded.length,unknownConsent:matches.length,unknownSpend:matches.length}}
}

export async function previewGuestSegment(db:D1Database,input:{criteria?:unknown}|{id:string}) {
 // Read the definition, live booking history and profiles in a single snapshot.
 const saved = 'id' in input
 const draft = saved ? null : parseCriteria(input.criteria)
 const [floor,people] = await db.batch<{data:string;version:number}>([
  db.prepare('SELECT data,version FROM pm_state WHERE id=1'),
  db.prepare(`SELECT data FROM pm_guests
   WHERE COALESCE(json_extract(data,'$.erased'),0)=0 AND json_extract(data,'$.mergedInto') IS NULL ORDER BY id`),
 ])
 const row = floor.results[0]
 const state:State = row ? JSON.parse(row.data) : emptyState()
 const definition = saved ? (state.guestSegments?.find(segment=>segment.id === input.id) ?? fail(404,'Saved segment not found.')) : null
 const criteria = definition?.criteria ?? draft!
 const guests:Guest[] = people.results.map(row=>JSON.parse(row.data))
 return {segment:definition,criteria,version:row?.version ?? 0,...evaluate(state,guests,criteria,new Date())}
}
