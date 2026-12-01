import type { ResourceDefinition } from '../modules/agent-door/index.ts'
import { venueRole } from '../placemat/access'
import { projectAuthority } from '../placemat/delegation'
import { projectHandover, visibleHandoverTasks } from '../placemat/handover'
import type { State } from '../placemat/model'
import { load } from '../placemat/store'
import { publicRecords } from './native'

type RecordKind = 'service' | 'reservation' | 'plan'
const records = {
  service: { name: 'Service', collection: 'services', class: 'standard' },
  reservation: { name: 'Reservation', collection: 'bookings', class: 'sensitive' },
  plan: { name: 'Prepared plan', collection: 'proposals', class: 'sensitive' },
} as const satisfies Record<RecordKind, { name: string; collection: keyof State; class: 'standard' | 'sensitive' }>

const prefix = (kind: RecordKind) => `placemat://${kind}/`
export const planLink = (id: string) => ({ uri: prefix('plan') + encodeURIComponent(id), name: records.plan.name })

function recordResource(kind: RecordKind): ResourceDefinition {
  const { name, collection, class: classification } = records[kind]
  return {
    uriTemplate: prefix(kind) + '{id}', name, mimeType: 'application/json', scope: 'operations:read', classes: [classification],
    classify: () => [{ class: classification, facts: { measure: 1, ...(classification === 'sensitive' ? { kind } : {}) } }],
    async read(uri, { db, person, consent }) {
      const id = decodeURIComponent(uri.slice(prefix(kind).length))
      if (!person.active) return null
      const { state } = await load(db)
      const role = venueRole(state, person.id, person.role)
      if (!['owner', 'admin', 'lead', 'host', 'member'].includes(role)) return null
      const record = state[collection].find(row => row.id === id)
      if (!record) return null
      // A local preparation key retains its narrower native agent view.
      const actor = { id: person.id, name: person.name, role, agent: !consent }
      const taskIds = role === 'host' ? visibleHandoverTasks(state, actor) : undefined
      const visible = projectAuthority(projectHandover(record, actor, taskIds), actor)
      // Guest requests, imported values and free-form operational text are data.
      return { json: publicRecords(visible), untrusted: true }
    },
  }
}

export const coordinatorResources = (Object.keys(records) as RecordKind[]).map(recordResource)
