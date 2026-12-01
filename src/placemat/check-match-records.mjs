export const maxEntryCents = 100_000_000
export const maxSplitEntries = 200
export const isCheckVisit = status => status === 'seated' || status === 'completed'
const label = (value, max) => typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= max
const invalid = message => { throw Object.assign(new Error(message+'. Nothing was restored.'),{status:400}) }
const onlyKeys = (record, keys) => Object.keys(record).every(key => keys.includes(key))

export function checkTotals(entries) {
 const totals = {subtotalCents:0,discountCents:0,tipCents:0,refundCents:0,netCents:0}
 for (const entry of entries) {
  if (entry.kind === 'item') totals.subtotalCents += entry.amountCents
  else if (entry.kind === 'discount') totals.discountCents += entry.amountCents
  else if (entry.kind === 'tip') totals.tipCents += entry.amountCents
  else if (entry.kind === 'refund') totals.refundCents += entry.amountCents
 }
 totals.netCents = totals.subtotalCents - totals.discountCents - totals.refundCents + totals.tipCents
 return totals
}

export function remainingItemCents(entries, itemId) {
 const item = entries.find(entry => entry.kind === 'item' && entry.id === itemId)
 return item ? item.amountCents - entries.filter(entry => entry.kind === 'refund' && entry.itemId === itemId).reduce((sum, entry) => sum + entry.amountCents, 0) : 0
}

export function validateCheckSplit(split, bookings) {
 if (!split || !label(split.id, 100) || !isCheckVisit(bookings.get(split.bookingId)?.status) || !(split.guestId === null || label(split.guestId, 200)) ||
     !label(split.checkReference, 120) || !label(split.splitReference, 120) || !label(split.createdBy, 200) ||
     typeof split.createdAt !== 'string' || !Number.isFinite(Date.parse(split.createdAt)) ||
     !Array.isArray(split.entries) || split.entries.length > maxSplitEntries ||
     !onlyKeys(split,['id','bookingId','guestId','checkReference','splitReference','createdBy','createdAt','entries'])) invalid('Invalid check split')
 const entries = []
 for (const entry of split.entries) {
  if (!entry || !label(entry.id, 120) || entries.some(row => row.id === entry.id) || !Number.isInteger(entry.amountCents) ||
      entry.amountCents < 1 || entry.amountCents > maxEntryCents || !label(entry.recordedBy, 200) ||
      typeof entry.recordedAt !== 'string' || !Number.isFinite(Date.parse(entry.recordedAt)) ||
      !onlyKeys(entry,['id','kind','amountCents','recordedBy','recordedAt',...(entry.kind==='refund'?['itemId']:['name','category'])])) invalid('Invalid check entry')
  if (entry.kind === 'refund') {
   if (entry.amountCents > remainingItemCents(entries, entry.itemId)) invalid('Invalid item refund')
  } else if (!['item','discount','tip'].includes(entry.kind) || !label(entry.name, 120) ||
      (entry.category !== undefined && (entry.kind !== 'item' || !label(entry.category, 80)))) invalid('Invalid check line')
  if (entry.kind !== 'item' && !entries.some(row => row.kind === 'item')) invalid('Check adjustment needs an item')
  entries.push(entry)
  const {subtotalCents,discountCents,refundCents} = checkTotals(entries)
  if (discountCents + refundCents > subtotalCents) invalid('Check adjustments exceed item spend')
 }
}

export function validateCheckSplits(state, guests) {
 if (state.checkSplits === undefined) return
 if (!Array.isArray(state.checkSplits)) invalid('Invalid check splits')
 const active = new Set(guests.map(row => JSON.parse(row.data)).filter(guest => !guest.erased && !guest.mergedInto).map(guest => guest.id))
 const bookings = new Map(state.bookings.map(booking => [booking.id,booking]))
 const ids = new Set(), references = new Map()
 for (const split of state.checkSplits) {
  validateCheckSplit(split, bookings)
  const booking = bookings.get(split.bookingId)
  if (!active.has(booking.guestId) || (split.guestId !== null && !active.has(split.guestId))) invalid('Check split has an unavailable guest')
  if (ids.has(split.id)) invalid('Duplicate check split')
  ids.add(split.id)
  const receipt = references.get(split.checkReference) ?? {bookingId:split.bookingId,splits:new Set(),refunds:new Set()}
  if (receipt.bookingId !== split.bookingId || receipt.splits.has(split.splitReference)) invalid('Duplicate check reference')
  receipt.splits.add(split.splitReference)
  for (const entry of split.entries.filter(entry => entry.kind === 'refund')) {
   if (receipt.refunds.has(entry.id)) invalid('Duplicate check refund reference')
   receipt.refunds.add(entry.id)
  }
  references.set(split.checkReference, receipt)
 }
}
