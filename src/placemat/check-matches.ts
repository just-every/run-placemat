import {canonicalJson} from './import/kit'
import {checkTotals,maxEntryCents,maxSplitEntries,remainingItemCents} from './check-match-records.mjs'
import {fail,id,text,type Actor,type Booking,type State} from './model'

type CheckLine =
 | {kind:'item';name:string;category?:string}
 | {kind:'discount'|'tip';name:string}
 | {kind:'refund';itemId:string}
type CheckInput = CheckLine & {id:string;amountCents:number}
export type CheckEntry = CheckInput & {recordedAt:string;recordedBy:string}
export type CheckSplit = {
 id:string;bookingId:string;guestId:string|null;checkReference:string;splitReference:string;
 createdAt:string;createdBy:string;entries:CheckEntry[];
}

export const mayReadChecks = (actor:Actor) => !actor.agent && !actor.companyAgent && !actor.deviceId && ['owner','admin'].includes(actor.role)
const attended = (booking:Booking) => booking.status === 'seated' || booking.status === 'completed'
const splitView = (split:CheckSplit) => ({...split,...checkTotals(split.entries)})

export function checkHistory(state:State,guestId:string) {
 const matches = new Map<string, CheckSplit[]>()
 for (const split of state.checkSplits ?? []) {
  const rows = matches.get(split.bookingId) ?? []
  rows.push(split)
  matches.set(split.bookingId, rows)
 }
 const visits = state.bookings.filter(booking => attended(booking) && (
  booking.guestId === guestId || matches.get(booking.id)?.some(split => split.guestId === guestId)
 )).map(booking => {
  const splits = (matches.get(booking.id) ?? []).filter(split => split.guestId === guestId ||
   (split.guestId === null && booking.guestId === guestId)).map(splitView)
  const counted = splits.filter(split => split.guestId === guestId && split.entries.length)
  return {
   bookingId:booking.id,startAt:booking.startAt,partySize:booking.partySize,bookingGuestId:booking.guestId,
   serviceName:state.services.find(service => service.id === booking.serviceId)?.name,
   splits,netCents:counted.length ? counted.reduce((sum, split) => sum + split.netCents, 0) : null
  }
 }).sort((a,b) => b.startAt.localeCompare(a.startAt))
 const counted = visits.flatMap(visit => visit.netCents === null ? [] : [visit.netCents])
 const lifetimeNetCents = counted.length ? counted.reduce((sum, cents) => sum + cents, 0) : null
 return {currency:'USD',visits,lifetimeNetCents,averageVisitNetCents:lifetimeNetCents === null ? null : Math.round(lifetimeNetCents / counted.length)}
}

function selectedPayer(value:unknown, booking:Booking) {
 if (value === null || value === '') return null
 if (value === booking.guestId) return booking.guestId
 return fail(409,'Choose the current reservation guest as payer or leave the split unmatched.')
}

function readEntry(p:Record<string,unknown>):CheckInput {
 const amountCents = p.amountCents
 if (typeof amountCents !== 'number' || !Number.isInteger(amountCents) || amountCents < 1 || amountCents > maxEntryCents)
  return fail(400,'Enter an amount greater than zero, up to USD 1,000,000.')
 if (p.kind === 'refund') return {id:text(p.entryId,'Refund reference',120),kind:p.kind,amountCents,itemId:text(p.itemId,'Refunded item',120)}
 if (p.kind !== 'item' && p.kind !== 'discount' && p.kind !== 'tip') return fail(400,'Choose an item, discount, tip or refund.')
 const name = text(p.name,'Line description',120)
 const base = {id:text(p.entryId,'Line reference',120),amountCents,name}
 return p.kind === 'item'
  ? {...base,kind:p.kind,...p.category ? {category:text(p.category,'Item category',80)} : {}}
  : {...base,kind:p.kind}
}

export function recordCheck(state:State,actor:Actor,command:string,p:Record<string,unknown>,now:string) {
 if (!mayReadChecks(actor)) fail(403,'A venue manager must record check history.')
 const splits = state.checkSplits ??= []
 const split = command === 'check.split' ? undefined : splits.find(row => row.id === p.splitId) ?? fail(404,'Check split not found.')
 const booking = state.bookings.find(row => row.id === (split?.bookingId ?? p.bookingId)) ?? fail(404,'Visit not found.')
 if (!attended(booking)) fail(409,'Record checks for seated or completed visits.')
 if (!split) {
  const checkReference = text(p.checkReference,'Receipt reference',120), splitReference = text(p.splitReference,'Split reference',120)
  const guestId = selectedPayer(p.guestId, booking)
  const receipt = splits.filter(row => row.checkReference === checkReference)
  if (receipt.some(row => row.bookingId !== booking.id)) fail(409,'This receipt is already linked to a different visit.')
  const existing = receipt.find(row => row.splitReference === splitReference)
  if (existing) {
   if (existing.guestId !== guestId) fail(409,'This split already exists. Review its payer before changing the match.')
   return {booking,result:splitView(existing),changed:false}
  }
  const added:CheckSplit = {id:id(),bookingId:booking.id,guestId,checkReference,splitReference,createdAt:now,createdBy:actor.id,entries:[]}
  splits.push(added)
  return {booking,result:splitView(added),changed:true}
 }
 if (command === 'check.match') {
  if (p.guestId === split.guestId || (p.guestId === '' && split.guestId === null)) return {booking,result:splitView(split),changed:false}
  const guestId = selectedPayer(p.guestId, booking)
  if ((p.expectedGuestId === '' ? null : p.expectedGuestId) !== split.guestId) fail(409,'The payer changed. Reload and review the split.')
  split.guestId = guestId
  return {booking,result:splitView(split),changed:true}
 }
 const entry = readEntry(p)
 const existing = split.entries.find(row => row.id === entry.id)
 if (existing) {
  const {recordedAt,recordedBy,...stored} = existing
  if (canonicalJson(stored) !== canonicalJson(entry)) fail(409,'This entry reference already has different details.')
  return {booking,result:splitView(split),changed:false}
 }
 if (split.entries.length >= maxSplitEntries) fail(409,'This split has reached its entry limit.')
 const totals = checkTotals(split.entries)
 if (entry.kind === 'refund') {
  if (splits.some(row => row.checkReference === split.checkReference && row.entries.some(line => line.kind === 'refund' && line.id === entry.id)))
   fail(409,'This refund reference is already recorded on the receipt.')
  if (entry.amountCents > remainingItemCents(split.entries, entry.itemId)) fail(409,'The refund exceeds the remaining amount on that item.')
 }
 if (entry.kind !== 'item' && !totals.subtotalCents) fail(409,'Add an item before recording an adjustment.')
 if ((entry.kind === 'discount' || entry.kind === 'refund') && entry.amountCents > totals.subtotalCents - totals.discountCents - totals.refundCents)
  fail(409,'Discounts and refunds cannot exceed the item subtotal.')
 split.entries.push({...entry,recordedAt:now,recordedBy:actor.id})
 return {booking,result:splitView(split),changed:true}
}

/** Keep receipt and payer data out of shared floor and audit responses. */
export function filterCheckHistory(state:State,actor:Actor):State {
 delete state.checkSplits
 if (!mayReadChecks(actor)) {
  state.audit = state.audit.filter(event => !event.action.startsWith('check.')).map(event =>
   event.changes?.some(change => change.kind === 'checkSplits')
    ? {...event,changes:event.changes.filter(change => change.kind !== 'checkSplits')}
    : event)
 }
 return state
}
