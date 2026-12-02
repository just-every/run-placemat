export const weekdays: readonly ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
export type VenueGuestProfile = {
 about?: string
 hours?: Partial<Record<(typeof weekdays)[number], string[]>>
 offers?: string[]
 address?: string
 phone?: string
 email?: string
 website?: string
}
export function validateGuestProfile(profile: unknown): asserts profile is VenueGuestProfile
export function validateGuestVenue(venue: unknown): asserts venue is {name: string; timezone: string; guestProfile: VenueGuestProfile}
