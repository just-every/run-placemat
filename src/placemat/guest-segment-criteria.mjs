export const segmentSources = Object.freeze({online:'Online',phone:'Phone / staff intake','walk-in':'Walk-in',waitlist:'Waitlist'})
export const segmentVipLevels = Object.freeze(['none','regular','vip'])

const validDayCount = value => Number.isSafeInteger(value) && value >= 0
const validMinimum = value => validDayCount(value) && value > 0
const validTag = value => typeof value === 'string' && value.length <= 40 && !!value.trim() && value === value.trim()
const checks = {
 minDaysSinceVisit:validDayCount,
 maxDaysSinceVisit:validDayCount,
 minVisits:validMinimum,
 source:value=>typeof value === 'string' && Object.hasOwn(segmentSources,value),
 vipLevel:value=>segmentVipLevels.includes(value),
 tag:validTag,
}

export function validSegmentCriteria(criteria) {
 if (!criteria || typeof criteria !== 'object' || Array.isArray(criteria)) return false
 const entries = Object.entries(criteria)
 return entries.length > 0 && entries.every(([key,value])=>Object.hasOwn(checks,key) && checks[key](value))
  && (criteria.minDaysSinceVisit ?? 0) <= (criteria.maxDaysSinceVisit ?? Infinity)
}
