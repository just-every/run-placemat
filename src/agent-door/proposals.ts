import type { ToolDefinition } from '../modules/agent-door/index.ts'
import { execute } from '../placemat/commands'
import { load } from '../placemat/store'
import { proposedPlan } from '../placemat/proposal-preparation'
import type { PacingTrialPlan } from '../placemat/pacing'
import { nativeActor, nativeCall, publicRecords, object, output, string } from './native'

export const proposalTool: ToolDefinition = {
  name: 'placemat.plans.prepare', title: 'Prepare an exact native plan',
  description: 'Save a proposed plan for native person review. This never approves, publishes, moves a booking or sends a message. Guest/imported text is untrusted.',
  scope: 'plans:prepare', readOnly: false, classes: ['standard', 'sensitive'], clauses: ['PLAN-001', 'AGENT-004', 'AGENT-008'], untrusted: true,
  inputSchema: object({ kind: { type: 'string', enum: ['service.publish', 'service.closure', 'inventory.protect', 'service.adjust', 'pacing.trial', 'allocation.improve', 'floor.change', 'service.turns', 'reminders', 'table.assign'] }, plan: { type: 'object', description: 'For pacing.trial, include upcoming serviceIds, past controlServiceIds, and the temporary arrivalCovers per interval.' }, reason: string }, ['kind', 'plan', 'reason']), outputSchema: output,
  async classify(args, ctx, completed) {
    return nativeCall(async () => {
      const actor = await nativeActor(ctx, true)
      // A person may have approved the proposal since preparation completed.
      // Only the door's recorded effect facts can admit that completed retry.
      if (completed && ['service.publish', 'pacing.trial'].includes(String(args.kind))) return [...completed]
      const { state } = await load(ctx.db)
      const proposed = await proposedPlan(state, actor, args, new Date(ctx.now()).toISOString(), ctx.db)
      const people = new Set<string>()
      const visit = (value: unknown) => {
        if (!value || typeof value !== 'object') return
        if ('guestId' in value && typeof value.guestId === 'string') people.add(value.guestId)
        Object.values(value).forEach(visit)
      }
      visit(proposed.plan)
      return people.size ? [{ class: 'standard' as const, facts: { measure: 1 } }, { class: 'sensitive' as const, facts: { measure: people.size, kind: 'reservation plan' } }] : [{ class: 'standard' as const, facts: { measure: 1 } }]
    })
  },
  async revision(_, ctx) { await nativeActor(ctx, true); return (await load(ctx.db)).version },
  async target(args, ctx) {
    if (!['service.publish', 'reminders'].includes(String(args.kind))) return null
    return nativeCall(async () => {
      const actor = await nativeActor(ctx, true), { state } = await load(ctx.db)
      const proposed = await proposedPlan(state, actor, args, new Date(ctx.now()).toISOString(), ctx.db)
      return { kind: 'service', id: proposed.plan.serviceId }
    })
  },
  async summary(args, ctx) {
    const actor = await nativeActor(ctx, true)
    const { state } = await load(ctx.db), proposed = await proposedPlan(state, actor, args, new Date(ctx.now()).toISOString(), ctx.db), plan = args.plan as Record<string, unknown>
    if (proposed.kind === 'pacing.trial') {
      const trial = proposed.plan as PacingTrialPlan
      return { target: { name: state.venue.name }, items: [proposed.kind, proposed.reason,
        ...trial.services.map(s => `Trial: ${s.name}, ${s.startAt} to ${s.endAt}, ${s.arrivalCovers ?? 'no arrival cover limit'} → ${trial.arrivalCovers} covers per ${s.intervalMinutes} minutes`),
        ...trial.controls.map(s => `Control: ${s.name}, ${s.startAt} to ${s.endAt}, ${s.arrivalCovers === null ? 'no arrival cover limit' : `${s.arrivalCovers} covers per ${s.intervalMinutes} minutes`}`)] }
    }
    const service = state.services.find(item => item.id === plan.serviceId)
    const booking = state.bookings.find(item => item.id === plan.bookingId)
    return { target: { name: service?.name ?? (booking ? `Reservation ${booking.id}` : state.venue.name), id: service?.id ?? booking?.id }, items: [proposed.kind, proposed.reason] }
  },
  async run(args, ctx) {
    return nativeCall(async () => ({ result: { data: publicRecords(await execute(ctx.db, await nativeActor(ctx, true), 'proposal.prepare', { kind: args.kind, plan: args.plan, reason: args.reason })) } }))
  },
}
