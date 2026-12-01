import {randomBytes,randomUUID} from 'node:crypto'
import {publicGuest,service} from './harness.mjs'
export async function experienceFixture(h){
 const f=await service(h,{tables:3,covers:40})
 await h.command('table.save',{...f.floor[2],area:'Patio'})
 await h.command('table.save',{...f.floor[0],accessTags:['wheelchair']})
 const at=minutes=>new Date(Date.parse(f.service.startAt)+minutes*60000).toISOString()
 const draft=(name,areas,turnMinutes,cleanupMinutes,limit=8)=>({name,kind:'free',amountCents:0,currency:'USD',menu:'Seasonal vegetables, handmade pasta and orchard fruit',image:'',serviceIds:[f.service.id],areas,ticketClasses:[{name:'Dinner seating',quantityLimit:limit}],cancellationRules:'Cancel with the venue before the service. No payment is collected.',turnMinutes,cleanupMinutes,lastSeatingAt:{[f.service.id]:at(240-turnMinutes-cleanupMinutes)}})
 const create=async payload=>{const saved=await h.command('experience.save',payload);await h.command('experience.publish',{id:saved.id,version:saved.version,confirm:true});return (await h.api('/api/state')).state.experiences.find(e=>e.id===saved.id)}
 return {...f,at,draft,create}
}

export async function experienceCancellationFixture(h){
 const f=await experienceFixture(h),nextDay=at=>new Date(Date.parse(at)+86400000).toISOString()
 const later=await h.command('service.save',{name:'Saturday dinner',startAt:nextDay(f.service.startAt),endAt:nextDay(f.service.endAt),turnMinutes:90,coverLimit:40})
 const proposal=await h.command('proposal.prepare',{kind:'service.publish',plan:{serviceId:later.id},reason:'Review the second seating'})
 await h.command('proposal.approve',{proposalId:proposal.id})
 const entry=await f.create({...f.draft('Orchard tasting',['Dining room'],60,15),serviceIds:[f.service.id,later.id],lastSeatingAt:{[f.service.id]:f.at(165),[later.id]:nextDay(f.at(165))}})
 const patio=await f.create(f.draft('Patio evening',['Patio'],60,15))
 const input=(service,index,experience,extra)=>publicGuest(service,index,{...experience?{experienceId:experience.id,experienceVersion:experience.version,ticketClassId:experience.ticketClasses[0].id,acknowledgedExperienceTerms:true}:{},...extra})
 const book=async booking=>(await h.api('/api/public/book',booking,{as:'',status:201})).result
 const hold=async booking=>{
  const checkout={requestId:randomUUID(),token:randomBytes(32).toString('hex')}
  await h.api('/api/public/booking-holds',{...checkout,booking,ttlSeconds:300},{as:''})
  return {...booking,checkout}
 }
 const affectedCheckout=await hold(input(f.service,1,entry,{tableIds:[f.floor[0].id]}))
 const affected=await book(affectedCheckout)
 const ordinary=await book(input(f.service,2,undefined,{tableIds:[f.floor[1].id]}))
 const otherExperience=await book(input(f.service,3,patio,{tableIds:[f.floor[2].id]}))
 const otherDate=await book(input(later,4,entry,{tableIds:[f.floor[1].id]}))
 const stale=await hold(input(f.service,5,entry,{startAt:f.at(90),tableIds:[f.floor[0].id]}))
 const valid=await hold(input(later,6,entry,{tableIds:[f.floor[0].id]}))
 await h.command('booking.management.send',{bookingId:affected.id,acknowledged:true})
 const link=new URL(h.messages.at(-1).text.match(/https:\/\/[^\s]+\/manage-booking#[^\s]+/)[0])
 return {...f,later,entry,patio,affected,affectedCheckout,ordinary,otherExperience,otherDate,stale,valid,link,input,book}
}
