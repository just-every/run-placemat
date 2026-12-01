import { ToolRefusal, type JsonSchema, type ToolContext } from '../modules/agent-door/index.ts'
import { Problem, type Actor } from '../placemat/model'
import { load } from '../placemat/store'

/** Company credentials retain the native person's grants and agent restrictions. */
export async function nativeActor(ctx: ToolContext, write = false): Promise<Actor> {
  const { state } = await load(ctx.db)
  const role = ctx.person.role
  if (!['owner', 'admin', 'member'].includes(role) || role === 'member' &&
      (write || state.serverIds?.includes(ctx.person.id) || state.financeIds?.includes(ctx.person.id))) {
    throw new ToolRefusal('native_authority_required')
  }
  return { id: ctx.person.id, name: ctx.actor.label, role: 'agent', agent: true, companyAgent: !!ctx.consent, preparation: ctx.actor }
}

export async function nativeCall<T>(action: () => Promise<T>): Promise<T> {
  try { return await action() }
  catch (error) {
    if (error instanceof Problem) throw new ToolRefusal(error.code, error.message)
    throw error
  }
}

/** Native projections can retain hashes and provider handles; these are not agent data. */
export function publicRecords(value: unknown): any {
  if (Array.isArray(value)) return value.map(publicRecords)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).filter(([key]) =>
    !/token|secret|credential|digest|privatekey|apikey/i.test(key)).map(([key, item]) => [
    key,
    // Kitchen caps are numbers keyed by dining-area names chosen by the venue.
    key === 'kitchenAreaCaps' && item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).filter(([, cap]) => Number.isInteger(cap)))
      : publicRecords(item),
  ]))
}

export function guestCount(value: unknown): number {
  const guests = new Set<string>()
  const visit = (item: unknown) => {
    if (!item || typeof item !== 'object') return
    if ('guestId' in item && typeof item.guestId === 'string') guests.add(item.guestId)
    Object.values(item).forEach(visit)
  }
  visit(value)
  return guests.size
}

export const object = (properties: Record<string, JsonSchema> = {}, required: string[] = []) => ({ type: 'object' as const, properties, required, additionalProperties: false })
export const string = { type: 'string', minLength: 1 }
export const output = { type: 'object', properties: { data: { type: 'object' } }, required: ['data'], additionalProperties: false }
