const invalid=()=>{throw Object.assign(new Error('Invalid return offer history. Nothing was restored.'),{status:400})}
const text=(value,max=100)=>typeof value==='string'&&value.length<=max&&value.trim().length>0
const instant=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value
const date=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&instant(value+'T00:00:00.000Z')

export async function validateReturnOffers(read,state,guests){
 const offers=await read('pm_return_offers')
 if(!offers.length)return
 if(!state.length)invalid()
 const people=new Map(guests.map(row=>[row.id,JSON.parse(row.data)]))
 const bookings=new Map(JSON.parse(state[0].data).bookings.map(b=>[b.id,b]))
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
 for(const o of offers){
  if(!text(o.id)||!text(o.perk,500)||!text(o.issued_by)||!instant(o.issued_at)||!date(o.expires_on)||!text(o.timezone))invalid()
  let local
  try{local=new Intl.DateTimeFormat('en-CA',{timeZone:o.timezone,year:'numeric',month:'2-digit',day:'2-digit'})}catch{invalid()}
  const localDate=at=>local.format(new Date(at))
  const guestId=recipient(o.guest_id)
  if(localDate(o.issued_at)>o.expires_on)invalid()
  const recovery=o.recovery_id===null?null:cases.get(o.recovery_id)
  if(o.recovery_id!==null&&(!recovery||!['open','closed'].includes(recovery.case_state)||recipient(recovery.guest_id)!==guestId))invalid()
  if(o.booking_id===null){
   if(o.visit_at!==null||o.redeemed_at!==null||o.redeemed_by!==null)invalid()
   continue
  }
  const booking=bookings.get(o.booking_id)
  if(!booking||recipient(booking.guestId)!==guestId||!instant(o.visit_at)||!instant(o.redeemed_at)||!text(o.redeemed_by)
   ||o.visit_at<o.issued_at||o.redeemed_at<o.issued_at||(recovery&&(o.booking_id===recovery.booking_id||o.visit_at<=bookings.get(recovery.booking_id).startAt))
   ||localDate(o.visit_at)>o.expires_on||localDate(o.redeemed_at)>o.expires_on)invalid()
 }
}
