import type {CheckEntry} from './check-matches'

export const maxEntryCents:number
export const maxSplitEntries:number
export function checkTotals(entries:CheckEntry[]):{
 subtotalCents:number;discountCents:number;tipCents:number;refundCents:number;netCents:number
}
export function remainingItemCents(entries:CheckEntry[],itemId:unknown):number
