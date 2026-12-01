import {installation,publicGuest} from './harness.mjs'
import {publishReportService} from './report-schedule-fixture.mjs'

const prep='2031-10-30T12:00:00Z'
export const benchmarkTime=Date.parse('2031-11-02T14:05:32Z')
export const benchmarkPath='/api/group/benchmark'

export async function benchmarkGroup(size=5,memberReply){
 let now=Date.parse(prep)
 const venues=[],closed=[],origins=Array.from({length:size},(_,i)=>`benchmark-${i}.example.test`)
 const peers=Object.fromEntries(origins.map((host,i)=>[host,()=>({mf:{
  async dispatchFetch(request){
   const headers=new Headers(request.headers)
   headers.set('x-placemat-test-clock',String(now))
   const response=await venues[i].mf.dispatchFetch(request.url,{method:request.method,headers,body:request.body?await request.text():undefined})
   if(memberReply&&i===0&&new URL(request.url).pathname===benchmarkPath+'/member'&&response.ok)return memberReply(response)
   return response
  },
 }})]))
 const close=()=>Promise.all(venues.map(h=>h.close()))
 try{
  for(const host of origins)venues.push(await installation({entry:'tests/api/clock-worker.mjs',clock:()=>now,origin:'https://'+host,peers}))
  for(const [i,h] of venues.entries()){
   now=Date.parse(prep)
   await h.command('venue.update',{name:'Synthetic Benchmark Venue '+i,timezone:i===0?'America/Los_Angeles':'UTC'})
   const startAt=i===0?'2031-11-01T01:00:00Z':'2031-10-31T08:00:00Z'
   const parties=[[2,2],[2,1],[4,1],[4,2],[4,4,4,4,4]][i]
   for(const index of parties.keys())await h.command('table.save',{label:'Private table '+index,seats:4,x:10+15*index,y:25})
   const service=await publishReportService(h,'Private benchmark dinner',startAt)
   const bookings=[]
   for(const [index,partySize] of parties.entries()){
    bookings.push((await h.api('/api/public/book',publicGuest(service,index,{partySize}),{as:'',status:201})).result)
   }
   now=Date.parse(startAt)
   if(i<4){
    const bookingId=bookings[0].id
    await h.command('booking.stage',{bookingId,stage:'seated'})
    const turn=[47,52,61,74][i]
    now+=10*60000
    const early=await h.command('booking.stage',{bookingId,stage:'completed'})
    await h.command('booking.stage',{bookingId,correctsEventId:early.event.id,reason:'The party was still seated.'})
    now+= (turn-10)*60000
    await h.command('booking.stage',{bookingId,stage:'completed'})
    await h.command('booking.stage',{bookingId:bookings[1].id,stage:'no-show'})
   }else{
    for(const [index,booking] of bookings.entries())await h.command('booking.stage',{bookingId:booking.id,stage:index<2?'no-show':'cancelled'})
   }
   closed.push({service,bookings})
  }
  now=benchmarkTime
  const [home,...members]=venues,links=[]
  for(const member of members){
   const invitation=(await home.api('/api/group/invite',{label:'Synthetic peer'},{status:201})).result
   await member.api('/api/group/join',{homeOrigin:home.origin,code:invitation.code,ceiling:[]})
   links.push((await home.api('/api/group')).links.find(link=>link.origin===member.origin))
  }
  return {home,members,venues,links,closed,close,setClock:value=>{now=value}}
 }catch(error){await close();throw error}
}
