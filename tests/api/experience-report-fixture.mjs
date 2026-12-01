import {createHmac,randomBytes,randomUUID} from 'node:crypto'
import {experienceFixture} from './experience-fixture.mjs'
import {installation,publicGuest} from './harness.mjs'

export async function experienceReportInstallation(){
 let now=Date.now()
 const secret=randomBytes(32).toString('hex')
 const h=await installation({entry:'tests/api/clock-worker.mjs',clock:()=>now,bindings:{STRIPE_WEBHOOK_SECRET:secret}})
 const post=(id,type,object)=>{
  const body={id,type,data:{object}},timestamp=Math.floor(now/1000)
  const signature=createHmac('sha256',secret).update(timestamp+'.'+JSON.stringify(body)).digest('hex')
  return h.api('/api/payments/ledger-events',body,{as:'',headers:{'stripe-signature':`t=${timestamp},v1=${signature}`}})
 }
 return {h,now:()=>now,advanceTo:time=>{now=Date.parse(time)},post}
}

export async function tastingSettlement(h){
 const f=await experienceFixture(h)
 const tasting=await f.create({...f.draft('Chef tasting dinner',['Dining room'],90,15),
  addOns:[{name:'Seasonal pairing',unitAmountCents:0,quantityLimit:8}],
  dietaryChoices:[{name:'Private dietary choice'}]})
 const pairing=tasting.addOns[0].id
 const guest=(i,minute,table,quantity)=>publicGuest(f.service,i,{
  startAt:f.at(minute),tableIds:[table.id],experienceId:tasting.id,experienceVersion:tasting.version,
  ticketClassId:tasting.ticketClasses[0].id,acknowledgedExperienceTerms:true,
  experienceCart:{items:[{id:pairing,quantity}],dietaryChoices:[{guestNumber:1,choiceId:tasting.dietaryChoices[0].id}]}
 })
 const book=async input=>(await h.api('/api/public/book',input,{as:'',status:201})).result
 const booking=await book(guest(0,0,f.floor[0],2))
 const later=await book(guest(1,120,f.floor[0],1))
 const ordinary=await book(publicGuest(f.service,2,{tableIds:[f.floor[2].id]}))
 const hold={requestId:randomUUID(),token:randomBytes(32).toString('hex'),ttlSeconds:5,booking:guest(3,30,f.floor[1],3)}
 const {hold:{expiresAt}}=await h.api('/api/public/booking-holds',hold,{as:''})
 const chargeFor=(id,bookingId,amount)=>({object:'charge',id,currency:'usd',paid:true,captured:true,amount_captured:amount,
  metadata:{placemat_booking_id:bookingId}})
 const charge=chargeFor('ch_tasting',booking.id,12000)
 const refund={object:'refund',id:'re_tasting',charge:charge.id,currency:'usd',status:'succeeded',amount:2500}
 return {...f,tasting,booking,later,ordinary,hold,expiresAt,charge,refund,chargeFor}
}

export async function seatAndCloseTasting(f,{h,advanceTo}){
 advanceTo(f.at(0))
 const arrival=await h.command('booking.stage',{bookingId:f.booking.id,stage:'arrived',reason:'Private attendance note'})
 const seated=await h.command('booking.stage',{bookingId:f.booking.id,stage:'seated'})
 advanceTo(f.at(105))
 await h.command('booking.stage',{bookingId:f.booking.id,stage:'completed'})
 advanceTo(f.at(240))
 await h.command('service.close',{serviceId:f.service.id,reason:'Tasting service complete'})
 return {arrival:arrival.event,seated:seated.event}
}
