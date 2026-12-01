import {service,publicGuest} from './harness.mjs'

export const lapsedRegulars = {
 name:'Lapsed regulars',
 criteria:{minDaysSinceVisit:45,maxDaysSinceVisit:70,minVisits:2,vipLevel:'regular',tag:'Patio'}
}

export async function guestSegmentsFixture(h){
 const {service:s}=await service(h)
 const daysAgo=n=>new Date(Date.now()-n*86_400_000).toISOString().slice(0,10)
 const rows = [
  ['diner-return','Returning Diner','returning@example.test',80,60],
  ['diner-erased','Diner to Erase','erase-me@example.test',75,55],
  ['diner-one','Occasional Diner','occasional@example.test',65],
 ]
 const csv='guest_id,name,email,phone,notes,visit_date,party_size,visit_status\n'+rows.flatMap(
  ([id,name,email,...visits])=>[
   ...visits.map(days=>[id,name,email,'','Private fixture note',daysAgo(days),2,'completed'].join(',')),
   [id,name,email,'','Private fixture note',daysAgo(3),2,'no-show'].join(','),
  ]).join('\n')+'\n'
 const reviewed=(await h.api('/api/import/dry-run',{csv})).result
 await h.api('/api/import/apply',{csv,confirm:reviewed.fingerprint})
 const {guests}=await h.api('/api/guests')
 const [returning,toErase,occasional]=rows.map(([,name])=>guests.find(g=>g.name===name))
 for(const guest of guests)await h.command('guest.profile',{guestId:guest.id,vipLevel:'regular',tags:['patio']})
 const booking=(await h.api('/api/public/book',publicGuest(s,0,{name:returning.name,email:returning.email}),{as:'',status:201})).result
 return {returning,toErase,occasional,booking}
}
