import type { AgentEvent, EventActor, ResourceDefinition } from '../modules/agent-door/index.ts'
import type { Actor, Proposal } from '../placemat/model'

const proposalUri = 'placemat://proposals/'

// Use the native proposal's current manager visibility for retained events.
export const proposalEventResource: ResourceDefinition = {
  uriTemplate: proposalUri + '{id}',
  name: 'Native proposal',
  scope: 'events:read',
  classes: ['standard'],
  classify: () => [{ class: 'standard', facts: { measure: 1 } }],
  async read(uri, { db, person }) {
    if (!person.active || !['owner', 'admin'].includes(person.role)) return null
    const row = await db.prepare("SELECT 1 FROM pm_state s, json_each(s.data, '$.proposals') p WHERE s.id=1 AND json_extract(p.value, '$.id')=? LIMIT 1")
      .bind(uri.slice(proposalUri.length)).first()
    return row ? { json: {} } : null
  },
}

// Commit alongside the native record so a rejected or conflicting write leaves no event.
export function proposalEvent(db: D1Database, proposal: Proposal, actor: Actor): D1PreparedStatement[] {
  const decided = proposal.approvedAt !== undefined
  const attributed: EventActor = !decided && proposal.preparation
    ? { kind: 'agent', ...proposal.preparation }
    : { kind: 'person', person: { id: actor.id, name: actor.name } }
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
