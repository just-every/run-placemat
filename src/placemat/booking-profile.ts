/** Optional customer-facing booking configuration. The default surface is Placemat. */
export type BookingProfile = {
 name: string
 primaryColor: string
 heading: string
 intro: string
 arrivalInstructions?: string
 areaLabel: string
 bookingNoun: string
 locale: string
 requiresArea: boolean
 singleGuest: boolean
 showDiningOptions: boolean
}

export function parseBookingProfile(value: unknown): BookingProfile {
 if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Booking profile must be a JSON object.')
 const input = value as Record<string, unknown>
 const textKeys: (keyof BookingProfile)[] = ['name', 'primaryColor', 'heading', 'intro', 'areaLabel', 'bookingNoun', 'locale']
 if ('arrivalInstructions' in input) textKeys.push('arrivalInstructions')
 const booleanKeys = ['requiresArea', 'singleGuest', 'showDiningOptions'] as const
 for (const key of textKeys) {
  const text = input[key]
  if (typeof text !== 'string' || !text.trim() || text !== text.trim() || text.length > 240) throw new Error(`Booking profile needs a short text value for ${key}.`)
 }
 for (const key of booleanKeys) {
  if (typeof input[key] !== 'boolean') throw new Error(`Booking profile needs a boolean value for ${key}.`)
 }
 if (!/^#[\da-f]{6}$/i.test(String(input.primaryColor))) throw new Error('Booking profile primaryColor must be #rrggbb.')
 if (!Intl.DateTimeFormat.supportedLocalesOf([String(input.locale)]).length) throw new Error('Booking profile locale must be supported by Intl.DateTimeFormat.')
 return Object.fromEntries([...textKeys, ...booleanKeys].map(key => [key, input[key]])) as BookingProfile
}
