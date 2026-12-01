import type { AgentEvent, EventActor, ResourceDefinition } from '../modules/agent-door/index.ts'
import type { Actor, Proposal } from '../placemat/model'
import { load } from '../placemat/store'

const proposalUri = 'placemat://proposals/'
const standard = () => [{ class: 'standard' as const, facts: { measure: 1 } }]

// Use the native proposal's current manager visibility for retained events.
export const proposalEventResource: ResourceDefinition = {
  uriTemplate: proposalUri + '{id}',
  name: 'Native proposal',
  scope: 'events:read',
  classes: ['standard'],
  classify: standard,
  async read(uri, { db, person }) {
    if (!person.active || !['owner', 'admin'].includes(person.role)) return null
    const { state } = await load(db)
    return state.proposals.some(proposal => proposal.id === uri.slice(proposalUri.length)) ? { json: {} } : null
  },
}

// Commit alongside the native record so a rejected or conflicting write leaves no event.
export function proposalEvent(db: D1Database, proposal: Proposal, actor: Actor): D1PreparedStatement[] {
  if (!proposal.preparation) return []
  const decided = proposal.approvedAt !== undefined
  const attributed: EventActor = decided
    ? { kind: 'person', person: { id: actor.id, name: actor.name } }
    : { kind: 'agent', ...proposal.preparation }
  const event: AgentEvent = {
    id: crypto.randomUUID(),
    type: decided ? 'proposal.decided' : 'proposal.prepared',
    uri: proposalUri + proposal.id,
    actor: attributed,
    at: proposal.approvedAt ?? proposal.preparedAt,
    state: proposal.status,
  }
  return [db.prepare('INSERT INTO agent_door_events(id,uri,event) VALUES(?,?,?)')
    .bind(event.id, event.uri, JSON.stringify(event))]
}
