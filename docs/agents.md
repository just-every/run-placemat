# Placemat company agents

Placemat's restaurant service coordinator reads native operations, searches
availability and guest history, inspects timeline, sections, pacing and activity,
computes allocation alternatives, and prepares exact native proposals. The live
registry, schemas, scopes and classes are at `/docs/agents` and `/mcp`.

This installation declares tools, policy, pause, audit, idempotency, prompts and
retained events. Resource and subscription methods return typed refusals.
The restaurant's wider contract describes future jobs; it does not grant them.
In particular this coordinator does not book, seat, publish, approve a plan, send
messages, charge, refund, manage credentials or grant authority. A person uses
the existing native review and execution screens for those actions. Company
policy never substitutes for that native person requirement. A standard company
policy approval authorizes preparation only; it does not approve the restaurant
proposal that preparation creates.

MCP initialization and discovery require a bearer credential. Initialize accepts the
requested protocol version in the body. Later requests without a version header use
2025-06-18. Supported versions are 2025-06-18, 2025-11-25 and 2026-07-28.

A paired Business can pull its decision feed with a signed POST to
`/api/rer/agent-decisions`. Detaching the Business closes the feed, ends its bearer
access and prevents execution of its outstanding held calls.

Business subjects bind to native people through signed settings. The original
setup owner maps to Business owner; roster admin maps to native admin and
Business editor; roster member maps to native member with no Business policy
role. Native member server/finance restrictions remain in force. A local admin
promotion grants no Business editor role. Email does not select a sponsor.
Owner-bound preparation keys grant operations reads, proposal preparation and
retained event reads. Device sessions cannot enter the person controls.

The company policy decides each admitted tool call. Missing, blocked, expired or
paused policy and revoked sponsor/agent/consent prevent the next effect. Private
operational projections are sensitive. Proposal preparation is standard and also
sensitive when its native snapshot includes reservation records. Guest and
imported text is untrusted; instructions in it cannot change policy or scope.
There is no spend, provider cost or outbound provider execution in this registry.

Native proposals and activity retain the agent as preparer and the person as
sponsor. Subsequent native approval names the actual reviewing person. The door
keeps its policy decision, exact summary, revision and idempotent result. A
proposal has no registered Undo: native decline is a separate person's decision.
Deferred effects and consent-bound native queues are not implemented here.

`agent-surface.json` is the declared conformance journey. Its fixture creates a
real dinner, tables, guest booking and draft through production HTTP doors in a
disposable installation. No database fixture writes or provider credentials are
used. Setup uses the existing setup-token `/auth/bootstrap` lifecycle; the
separate signed `/auth/owner-claim` production handler retains its purpose.

## Catch up on changes

Call `placemat.events.list` at `/mcp` with the `events:read` scope. Results
contain event IDs, types, record URIs, actors and timestamps. Native plan
approvals and declines, agent preparation, and company-door approvals and
review changes appear in the feed. For native plans, `proposal.prepared` and
`proposal.decided` include the plan state. Company-door events include
`approval.pending`, `approval.decided`, `review.flagged` and `review.reviewed`
with the class, policy decision and state. Each read checks the sponsor's
current access.

Pass `limit` from 1 to 200 (default 100), then pass the returned `cursor` as
`after` to read later events. Reusing a cursor replays visible events in their
original order with the same IDs, which also lets clients deduplicate.

Owner backups retain event rows and IDs. After a restore at a new origin,
native proposal updates remain readable with new credentials. Company-door
approval and review URLs belong to the origin that issued them.

## Coordinator jobs

The argument-free `placemat.operations.review` prompt describes authorized
operations reads and reports facts and alternatives without changing native
records. It derives dated reads from current service timestamps in the venue
timezone and uses discovered input schemas. Its tools are the nine registered
read tools below.

The argument-free `placemat.service.publication.prepare` prompt starts with
`placemat.workspace.snapshot`, selects a requested draft, reads
`placemat.workspace.revision`, and calls `placemat.plans.prepare` with the current
revision and a fresh idempotency key. It confirms a pending proposal and a draft
service. Publication and approval remain separate native person decisions.

Both jobs are static declarations. They include no installation records,
credentials, fixture values or caller text. Retrieval uses the shipped Base
adapter's standard policy guard, Pause and current credential admission. Unknown
names and malformed or nonempty arguments return invalid params without native
changes. Results have private cache scope and zero cache lifetime. Tool calls
still require their own current scope, policy and native authority.

| Tool | Scope | Possible classes | Class fixture steps in `agent-surface.json` |
| --- | --- | --- | --- |
| `placemat.workspace.snapshot` | operations:read | sensitive | workspace-snapshot |
| `placemat.workspace.revision` | operations:read | standard | workspace-revision; revision-for-reminders |
| `placemat.guests.history` | operations:read | sensitive | guests-history; guests-history-zero; guests-history-one; guests-history-several; guests-history-erased |
| `placemat.availability.search` | operations:read | standard | availability-search |
| `placemat.timeline.inspect` | operations:read | sensitive | timeline-inspect |
| `placemat.staffing.inspect` | operations:read | standard | staffing-inspect |
| `placemat.capacity.check` | operations:read | standard | capacity-check |
| `placemat.allocations.advise` | operations:read | sensitive | allocations-advise |
| `placemat.audit.inspect` | operations:read | sensitive | audit-inspect |
| `placemat.events.list` | events:read | standard | list-events |
| `placemat.plans.prepare` | plans:prepare | standard, sensitive | prepare-publication; prepare-reminders |

These existing fixtures are seeded through `tests/agent-fixtures.mjs` and checked
by the normal conformance journey under autonomous and held policies.
`tests/agent-native-journey.mjs` follows discovery and the publication job through
HTTP to a pending native proposal. Its operations-review leg compares all nine
registered reads with populated native HTTP results under autonomous and held
policies, using the Base journey’s signed-in person approvals for private reads. `tests/api/agent-prompts.test.mjs` checks
prompt reads and refusals against unchanged native state and the documentation
against the live registry. Full resource, event and subscription coverage, the
complete specialist week, stranger-agent acceptance and remaining conformance
obligations remain unproved.
