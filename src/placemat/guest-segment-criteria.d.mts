import type {Booking,GuestProfile} from './model'

export type SegmentCriteria = {
 minDaysSinceVisit?:number
 maxDaysSinceVisit?:number
 minVisits?:number
 source?:Booking['source']
 vipLevel?:GuestProfile['vipLevel']
 tag?:string
}
export const segmentSources:Readonly<Record<Booking['source'],string>>
export const segmentVipLevels:readonly GuestProfile['vipLevel'][]
export function validSegmentCriteria(criteria:unknown):criteria is SegmentCriteria
