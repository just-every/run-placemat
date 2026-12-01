import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {makePart,ContentVerifier,ArchiveVerifier} from '../../src/modules/portability/format.mjs'
import {installation,publicGuest} from './harness.mjs'
import {csvRecords} from './business-fixture.mjs'

const example=JSON.parse(await readFile(new URL('../../examples/kettle-and-crumb/scenario.json',import.meta.url),'utf8'))
const day=86400000
const items=archive=>archive.filter(record=>record.kind==='part').flatMap(part=>part.items)

async function withInvalidLeadTime(archive){
 const invalid=structuredClone(archive)
 const stateRow=items(invalid).find(item=>item.table==='pm_state').row
 const state=JSON.parse(stateRow.data)
 state.schedules[0].onlineLeadMinutes=-1
 stateRow.data=JSON.stringify(state)
 const content=new ContentVerifier(invalid[0]),integrity=new ArchiveVerifier(invalid[0])
 for(let i=1;i<invalid.length-1;i++){
  const part=invalid[i]=await makePart(invalid[i].index,invalid[i].items)
  integrity.add(part)
  for(const item of part.items)content.add(item)
 }
 invalid.at(-1).contentHash=content.digest()
 invalid.at(-1).archiveHash=integrity.digest()
 return invalid
}

test('Kettle & Crumb: a searchable café category and reviewed schedule policy survive export and restore',async()=>{
 const source=await installation(),target=await installation({origin:'https://another-venue.example.test'})
 try{
  await source.command('venue.update',example.venue)
  const room=await source.command('room.save',{name:'Tasting room',kind:'indoor'})
  await source.command('table.save',{label:'Tasting bench 1',area:room.name,seats:2,x:25,y:40})
  await source.command('table.save',{label:'Tasting bench 2',area:room.name,seats:2,x:65,y:40})
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:example.venue.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
  const date=offset=>new Date(Date.parse(today)+offset*day).toISOString().slice(0,10)
  const later=date(8)
  const createTemplate={...example.schedule,seasonStart:date(1),seasonEnd:later,
   exceptions:[date(1),date(4),later].map(date=>({date,closed:false,startTime:example.schedule.startTime,endTime:example.schedule.endTime}))}
  await source.command('schedule.save',{...createTemplate,onlineLeadMinutes:-1},{status:400})
  const template=await source.command('schedule.save',createTemplate)
  const next=(h,fromDate,toDate=fromDate)=>h.command('schedule.preview',{fromDate,toDate,scheduleIds:[template.id],reason:'Review bakery capacity and advance notice'})
  const plan=await next(source,date(1),date(4))
  const serviceOn=date=>plan.plan.candidates.find(c=>c.localDate===date).service
  for(const {service} of plan.plan.candidates){
   assert.equal(service.bookingRules.online.leadMinutes,example.schedule.onlineLeadMinutes)
   assert.equal(service.bookingRules['walk-in'].leadMinutes,0)
  }
  await source.command('proposal.approve',{proposalId:plan.id})
  const near=serviceOn(date(1)),far=serviceOn(date(4))
  const available=(await source.api('/api/public/services',undefined,{as:''})).services
  assert.equal(available.find(s=>s.id===near.id).slots.length,0)
  assert.ok(available.find(s=>s.id===far.id).slots.length>0)
  const refused=await source.api('/api/public/book',publicGuest(near,0),{as:'',status:409})
  assert.match(refused.error,/requires 2880 minutes of lead time/)
  await source.api('/api/public/book',publicGuest(far,0,{name:'Morgan Reed, Fernline Café',email:'morgan@fernline.example.test'}),{as:'',status:201})
  await source.api('/api/public/book',publicGuest(far,1),{as:'',status:201})
  const guest=(await source.api('/api/guests?search=fernline')).guests[0]
  const other=(await source.api('/api/guests?search=patel')).guests[0]
  const tagQuery='/api/guests?tag='+encodeURIComponent('  WHOLESALE CAFÉ ')
  const ids=async(h,path)=> (await h.api(path)).guests.map(g=>g.id)
  assert.deepEqual(await ids(source,tagQuery),[])
  await source.command('guest.profile',{guestId:guest.id,tags:[example.category]})
  await source.command('guest.profile',{guestId:other.id,tags:[example.category+' enquiry']})
  assert.deepEqual(await ids(source,tagQuery),[guest.id])
  assert.deepEqual(await ids(source,tagQuery+'&search=patel'),[])
  assert.deepEqual(await ids(source,'/api/guests?tag=wholesale'),[])
  await source.api(tagQuery,undefined,{as:'',status:401})
  await source.api(tagQuery,undefined,{as:target.cookie,status:401})
  assert.deepEqual(await ids(target,tagQuery),[])
  const csv=async(h,kind)=>
   csvRecords(await (await h.request('/api/business-export/'+kind+'.csv')).text())
  const snapshot=async h=>{
   const guests=await csv(h,'guests'),schedules=await csv(h,'schedules'),services=await csv(h,'services')
   const guestRow=guests.find(row=>row.id===guest.id)
   assert.deepEqual(JSON.parse(guestRow.profile_json).tags,[example.category])
   assert.equal(schedules.find(row=>row.id===template.id).onlineLeadMinutes,String(example.schedule.onlineLeadMinutes))
   assert.equal(JSON.parse(services.find(row=>row.id===far.id).bookingRules_json).online.leadMinutes,example.schedule.onlineLeadMinutes)
   return {guests,schedules,services}
  }
  const before=await snapshot(source)
  const archive=await source.api('/api/backup')
  const refusal=await target.api('/api/restore',{archive:await withInvalidLeadTime(archive),confirm:'RESTORE'},{status:400})
  assert.match(refusal.error,/invalid online lead time.*download a fresh backup/i)
  assert.equal((await target.api('/api/state')).state.schedules?.length??0,0)
  assert.deepEqual(await ids(target,tagQuery),[])
  await target.api('/api/restore',{archive,confirm:'RESTORE'})
  assert.deepEqual(await ids(target,tagQuery),[guest.id])
  assert.deepEqual(await snapshot(target),before)
  assert.deepEqual(items(await target.api('/api/backup')),items(archive))
  const restoredPlan=await next(target,later)
  assert.equal(restoredPlan.plan.candidates[0].service.bookingRules.online.leadMinutes,example.schedule.onlineLeadMinutes)

  const {onlineLeadMinutes,...withoutOverride}=template
  const retained=await target.command('schedule.save',withoutOverride)
  assert.equal(retained.onlineLeadMinutes,onlineLeadMinutes)
  let changed=await target.command('schedule.save',{...retained,onlineLeadMinutes:0})
  assert.equal((await next(target,later)).plan.candidates[0].service.bookingRules.online.leadMinutes,0)
  changed=await target.command('schedule.save',{...changed,onlineLeadMinutes:null})
  assert.equal(changed.onlineLeadMinutes,undefined)
  assert.equal((await next(target,later)).plan.candidates[0].service.bookingRules,undefined)
  const renewal=await target.command('schedule.preview',{fromDate:date(1),toDate:date(1),scheduleIds:[template.id],renewServiceIds:[near.id],reason:'Review existing service after clearing the template override'})
  await target.command('proposal.approve',{proposalId:renewal.id})
  const retainedService=(await target.api('/api/state')).state.services.find(s=>s.id===near.id)
  assert.equal(retainedService.bookingRules.online.leadMinutes,onlineLeadMinutes)

  await target.command('guest.erase',{guestId:guest.id,confirm:'ERASE'})
  assert.deepEqual(await ids(target,tagQuery),[])
  assert.equal(JSON.parse((await csv(target,'guests')).find(row=>row.id===guest.id).data_json).profile,undefined)
 }finally{await source.close();await target.close()}
})
