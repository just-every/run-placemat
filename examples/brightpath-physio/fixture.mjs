import {readFile} from 'node:fs/promises'

export const profile = JSON.parse(await readFile(new URL('./booking-profile.json', import.meta.url), 'utf8'))
export const timezone = 'Europe/London'
export const clinics = [
 {name: 'Leeds City Centre', code: 'CC', practitioners: 8},
 {name: 'Headingley', code: 'HD', practitioners: 8},
 {name: 'Chapel Allerton', code: 'CA', practitioners: 7},
 {name: 'Roundhay', code: 'RH', practitioners: 7},
]
export const onlineRules = {
 minParty: 1, maxParty: 1, inquiryAbove: 1, horizonDays: 30, leadMinutes: 1440,
 sameDayCutoff: '', slotMinutes: 30, blockedStarts: [],
}

// Call with a native owner command client on a blank installation.
export async function addClinicInventory(command) {
 await command('venue.update', {name: profile.name, timezone})
 for (const clinic of clinics) {
  await command('room.save', {name: clinic.name, kind: 'indoor'})
  for (let index = 0; index < clinic.practitioners; index++) {
   await command('table.save', {
    label: `${clinic.code} Practitioner ${index + 1}`, seats: 1, area: clinic.name,
    x: 12 + (index % 4) * 24, y: index < 4 ? 28 : 72,
   })
  }
 }
}

export async function publishClinicSession(command, name, startAt, endAt) {
 const session = await command('service.save', {
  name, startAt, endAt, turnMinutes: 30, coverLimit: 120, bookingRules: {online: onlineRules},
 })
 const proposal = await command('proposal.prepare', {
  kind: 'service.publish', plan: {serviceId: session.id}, reason: 'Review appointment inventory and online notice',
 })
 await command('proposal.approve', {proposalId: proposal.id})
 return session
}
