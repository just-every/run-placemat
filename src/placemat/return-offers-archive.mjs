import { policy as archiveConfig, schemaIdentity } from '../modules/portability/catalogue.mjs'
import { destinationLedger, matchMigrationLedger } from '../modules/portability/ledgers.mjs'
import { PortabilityError } from '../modules/portability/storage.mjs'

const invalid=()=>{throw Object.assign(new Error('Invalid return offer history. Nothing was restored.'),{status:400})}
const text=(value,max=100)=>typeof value==='string'&&value.length<=max&&value.trim().length>0
const instant=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value
const date=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&instant(value+'T00:00:00.000Z')

/** The immediately previous archive schema differed by one empty-on-upgrade table. */
export async function returnOfferMigration(db,policy,migrations){
 const files=new Map(migrations.map(file=>[file.name,file]))
 const ledger=await destinationLedger(db)
 const names=ledger?matchMigrationLedger(ledger,migrations):[]
 if(names.at(-1)!=='0059_return_offers.sql'||names.some((name,index)=>name!==migrations[index].name))
  throw new PortabilityError('schema_mismatch')
 const prior=archiveConfig({...policy,excludeTables:[...policy.excludeTables,'pm_return_offers']})
 const identities=new Map([
  [JSON.stringify(names),await schemaIdentity(db,archiveConfig(policy))],
  [JSON.stringify(names.slice(0,-1)),await schemaIdentity(db,prior)],
 ])
 return {
  names,sha256:name=>files.get(name)?.sha256,statements:name=>[files.get(name).sql],
  async schemaAfter(history){return identities.get(JSON.stringify(history))??''},
  async rowImages(){return new Map()},
 }
}

export async function validateReturnOffers(read,state,guests,merges){
 const offers=await read('pm_return_offers')
 if(!offers.length)return
 const people=new Map(guests.map(row=>[row.id,JSON.parse(row.data)]))
 const bookings=new Map(state.bookings.map(b=>[b.id,b]))
 const cases=new Map((await read('pm_feedback_visits')).map(c=>[c.id,c]))
 function recipient(id){
  const seen=new Set()
  let guest=people.get(id)
  while(guest?.mergedInto){
   if(seen.has(guest.id))invalid()
   seen.add(guest.id)
   guest=people.get(guest.mergedInto)
  }
  if(!guest||guest.erased)invalid()
  return guest.id
 }
 const journals=merges.map(row=>JSON.parse(row.data)).filter(j=>j.snapshots)
 // A reviewed split can move a booking after the offer was issued or used.
 // The dated journal preserves who held the booking at the recorded action.
 function belongsAt(bookingId,guestId,at){
  const booking=bookings.get(bookingId)
  if(!booking)return false
  if(recipient(booking.guestId)===recipient(guestId))return true
  return journals.some(j=>j.snapshots.records.some(record=>record.kind==='bookings'&&record.id===bookingId
   &&[record.before.guestId,record.after.guestId].includes(booking.guestId)
   &&(record.before.guestId===guestId&&at<=j.createdAt
    ||record.after.guestId===guestId&&at>=j.createdAt&&(!j.unmergedAt||at<=j.unmergedAt))))
 }
 for(const o of offers){
  if(!text(o.id)||!text(o.perk,500)||!text(o.issued_by)||!instant(o.issued_at)||!date(o.expires_on)||!text(o.timezone))invalid()
  let local
  try{local=new Intl.DateTimeFormat('en-CA',{timeZone:o.timezone,year:'numeric',month:'2-digit',day:'2-digit'})}catch{invalid()}
  const localDate=at=>local.format(new Date(at))
  recipient(o.guest_id)
  if(localDate(o.issued_at)>o.expires_on)invalid()
  const recovery=o.recovery_id===null?null:cases.get(o.recovery_id)
  if(o.recovery_id!==null&&(!recovery||!['open','closed'].includes(recovery.case_state)||!belongsAt(recovery.booking_id,o.guest_id,o.issued_at)))invalid()
  if(o.booking_id===null){
   if(o.visit_at!==null||o.redeemed_at!==null||o.redeemed_by!==null)invalid()
   continue
  }
  if(!instant(o.visit_at)||!instant(o.redeemed_at)||!text(o.redeemed_by)||!belongsAt(o.booking_id,o.guest_id,o.redeemed_at)
   ||o.visit_at<=o.issued_at||o.redeemed_at<o.issued_at||(recovery&&(o.booking_id===recovery.booking_id||o.visit_at<=bookings.get(recovery.booking_id).startAt))
   ||localDate(o.visit_at)>o.expires_on||localDate(o.redeemed_at)>o.expires_on)invalid()
 }
}
