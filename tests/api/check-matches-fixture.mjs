import {installation,publicGuest,service} from './harness.mjs'

export async function checkMatchesFixture(){
 let now=Date.now()
 const h=await installation({entry:'tests/api/clock-worker.mjs',clock:()=>now})
 try{
  // Keep the fixture inside the owner's seven-day session on every weekday.
  const day=new Date(now+86400000).toISOString().slice(0,10)
  const {service:shift,floor,startAt}=await service(h,{day})
  const at=minutes=>new Date(Date.parse(startAt)+minutes*60_000).toISOString()
  const walkIn=(i,minute)=>h.command('booking.walkin',publicGuest(shift,i,{startAt:at(minute),tableIds:[floor[0].id]}))
  now=Date.parse(at(0))
  const alex=await walkIn(0,0)
  now=Date.parse(at(15))
  await h.command('booking.move',{bookingId:alex.id,tableIds:[floor[1].id],version:(await h.api('/api/state')).version,reason:'Party moved to the window'})
  now=Date.parse(at(30))
  const sam=await walkIn(1,30)
  now=Date.parse(at(270))
  const checks=[
   {reference:'T1-104',tableId:floor[0].id,checkedAt:at(40),amountsCents:[6250,3750]},
   {reference:'T1-098',tableId:floor[0].id,checkedAt:at(10),amountsCents:[2000]},
  ]
  return {h,alex,sam,checks,now,afterShift:at(250)}
 }catch(error){await h.close();throw error}
}
