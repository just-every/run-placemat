export const weekdays = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

const record = value => value && typeof value === 'object' && !Array.isArray(value)
const trimmed = (value, max) => typeof value === 'string' && value.length <= max && value === value.trim()
const hourRange = /^([01]\d|2[0-3]):[0-5]\d-(?:([01]\d|2[0-3]):[0-5]\d|24:00)$/

export function validateGuestProfile(profile) {
 const website = value => {
  if (!trimmed(value, 300)) return false
  try {
   const url = new URL(value)
   return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
  } catch { return false }
 }
 if (record(profile) &&
     (profile.about === undefined || trimmed(profile.about, 500)) &&
     (profile.offers === undefined || Array.isArray(profile.offers) && profile.offers.length <= 50 &&
      profile.offers.every(name => trimmed(name, 160) && name)) &&
     (profile.hours === undefined || record(profile.hours) && Object.entries(profile.hours).every(([day, ranges]) =>
      weekdays.includes(day) && Array.isArray(ranges) &&
      ranges.every(range => typeof range === 'string' && hourRange.test(range) && range.slice(0, 5) < range.slice(6)))) &&
     (profile.address === undefined || trimmed(profile.address, 300)) &&
     (profile.phone === undefined || trimmed(profile.phone, 40)) &&
     (profile.email === undefined || trimmed(profile.email, 254) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email)) &&
     (profile.website === undefined || website(profile.website))) return
 throw Object.assign(new Error('Restaurant details need valid contact information, short descriptions and opening hours such as 17:00-21:00.'), { status: 400 })
}

export function validateGuestVenue(venue) {
 const invalid = () => Object.assign(new Error('Public reservation details need a venue name and a valid IANA timezone.'), { status: 400 })
 if (!record(venue) || !trimmed(venue.name, 120) || !venue.name || !trimmed(venue.timezone, 80) || !venue.timezone) throw invalid()
 try { new Intl.DateTimeFormat('en-US', { timeZone: venue.timezone }) } catch { throw invalid() }
 validateGuestProfile(venue.guestProfile)
}
