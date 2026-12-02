import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {mkdtemp, rm, writeFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {promisify} from 'node:util'
import {installation} from './harness.mjs'

const route='/api/import/sevenrooms/'
const preview=async(h,input)=>(await h.api(route+'dry-run',input)).result
const apply=async(h,input,confirm)=>(await h.api(route+'apply',{...input,confirm})).result
const clientHead='Client ID,Name,Email,Venue,Client Status'
const reservationHead='Confirmation #,Client ID,Name,Email,Date,Covers,Status,Venue,Res. notes'
const sourceVenue='East'

async function scopeAndIdentity(east,west){
 const input={sourceVenue,
  clients:[clientHead,'1,East One,east@example.test,East,Active','1,West One,west@example.test,West,Active',
   '2,East Two,two@example.test,East,Active','3,No Venue,none@example.test,,Active',
   '4,Archived,two@example.test,East,Archived','5,East Two,,East,Active',
   '1,,,,', // An invalid, unscoped row cannot invalidate the valid East or West ID.
   '6,East Six,six@example.test,East,Active',
   '7,Other Household Member,east@example.test,East,Active,extra cell',
   'x'.repeat(161)+',Other Client,six@example.test,East,Active'
  ].join('\n'),
  reservations:[reservationHead,
   'same,1,East One,east@example.test,2026-11-01,2,Complete,East,East only',
   'same,1,West One,west@example.test,2026-11-01,3,Complete,West,West only',
   'blank,2,East Two,two@example.test,2026-11-01,1,Complete,,Unknown venue',
   'wrong-id,2,East One,east@example.test,2026-11-01,2,Complete,East,Other guest',
   'ambiguous,,,two@example.test,2026-11-01,1,Complete,East,Shared contact',
   'identified,,East Two,two@example.test,2026-11-01,1,Complete,East,Identified contact',
   'elsewhere,5,East Two,two@example.test,2026-11-01,1,Complete,East,Other profile contact',
   'bad-width,,,east@example.test,2026-11-01,2,Complete,East,Shared with malformed row',
   'long-id,,,six@example.test,2026-11-01,2,Complete,East,Shared with oversized ID'].join('\n')}
 for(const [venue,h] of [['East',east],['West',west]]){
  const files={...input,sourceVenue:venue}
  const plan=await preview(h,files)
  if(venue==='East'){
   assert.deepEqual(plan.uncarried.filter(r=>['bad-width','long-id'].includes(r.id)).map(r=>[r.id,r.code]),
    [['bad-width','UNRESOLVED_CLIENT'],['long-id','UNRESOLVED_CLIENT']])
  }
  assert.deepEqual({clients:plan.rows.clients.map(r=>r.row),reservations:plan.rows.reservations.map(r=>r.row)},
   venue==='East'?{clients:[2,4,7,9],reservations:[2,7]}:{clients:[3],reservations:[3]})
  assert.equal(plan.uncarried.length,plan.counts.clients.notCarried+plan.counts.reservations.notCarried)
  await apply(h,files,plan.fingerprint)
 }
 for(const [venue,h] of [['East',east],['West',west]]){
  const {guests}=await h.api('/api/state')
  const histories=Object.fromEntries(guests.map(g=>[g.sevenRooms.sourceId,g.history.map(v=>v.sevenRooms.notes)]))
  assert.deepEqual(histories,venue==='East'?{'1':['East only'],'2':['Identified contact'],'5':[],'6':[]}:{'1':['West only']})
 }
}

async function seatedOccupancy(h,advance){
 await h.command('venue.update',{name:'East',timezone:'UTC'})
 const table=await h.command('table.save',{label:'Breakfast one',seats:4,x:60,y:60})
 // Publish while the service is still upcoming; advance the local test clock to mid-service.
 const service=await h.command('service.save',{name:'Breakfast',startAt:'2026-12-03T07:00:00Z',endAt:'2026-12-03T12:00:00Z',turnMinutes:60,coverLimit:20})
 const proposal=await h.command('proposal.prepare',{kind:'service.publish',plan:{serviceId:service.id},reason:'Breakfast rehearsal'})
 await h.command('proposal.approve',{proposalId:proposal.id})
 advance('2026-12-03T10:30:00Z')
 const input={sourceVenue,clients:[clientHead,'A,Late Party,a@example.test,East,Active','B,Current Party,b@example.test,East,Active'].join('\n'),
  reservations:['Confirmation #,Client ID,Date,Time,Covers,Status,Table(s)',
   'current,B,2026-12-03,10:00,2,Seated,Breakfast one','late,A,2026-12-03,07:00,2,Seated,Breakfast one'].join('\n')}
 const plan=await preview(h,input)
 assert.deepEqual(plan.rows.reservations.map(r=>r.id),['current'])
 assert.deepEqual(plan.uncarried.map(r=>[r.id,r.code]),[['late','ALLOCATION_CONFLICT']])
 await apply(h,input,plan.fingerprint)
 const active=(await h.api('/api/state')).state.bookings.filter(b=>b.tableIds.includes(table.id))
 assert.deepEqual(active.map(b=>[b.sevenRooms.sourceId,b.status,b.needsBussing]),[['current','seated',true]])
}

async function replayAfterErasure(h){
 const input={sourceVenue,clients:clientHead+'\nretry,Retry Guest,retry@example.test,East,Active',reservations:reservationHead}
 const plan=await preview(h,input)
 await apply(h,input,plan.fingerprint)
 assert.equal((await apply(h,input,plan.fingerprint)).replayed,true)
 const id=plan.rows.clients[0].destinationId
 await h.command('guest.erase',{guestId:id,confirm:'ERASE'})
 const {status}=await h.request(route+'apply',{method:'POST',body:{...input,confirm:plan.fingerprint}})
 assert.equal(status,409)
 const reviewed=await preview(h,input)
 assert.deepEqual(reviewed.counts.clients,{exported:1,carried:0,notCarried:1})
 assert.equal((await apply(h,input,reviewed.fingerprint)).replayed,true)
}

async function cliEncoding(){
 const dir=await mkdtemp(join(tmpdir(),'sevenrooms-csv-'))
 const clients=join(dir,'clients.csv'),reservations=join(dir,'reservations.csv'),session=join(dir,'session.txt')
 const received=[]
 const server=createServer(async(req,res)=>{
  const chunks=[];for await(const chunk of req)chunks.push(chunk)
  received.push(JSON.parse(Buffer.concat(chunks)))
  res.end(JSON.stringify({result:{}}))
 })
 try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const args=['scripts/move-in-sevenrooms.mjs','--origin','http://127.0.0.1:'+server.address().port,
   '--session-file',session,'--venue','East','--clients',clients,'--reservations',reservations]
  const cli=()=>promisify(execFile)(process.execPath,args)
  await writeFile(reservations,reservationHead)
  await writeFile(session,'')
  const csv=clientHead+'\n1,Renée,,East,Active'
  await writeFile(clients,csv)
  await cli()
  assert.equal(received[0].clients,csv)
  await writeFile(clients,Buffer.from(csv,'latin1'))
  await assert.rejects(cli(),error=>error.code===1&&/UTF-8/i.test(error.stderr))
  await writeFile(clients,csv)
  await writeFile(session,'first line\nsecond line')
  await assert.rejects(cli(),error=>error.code===1&&!error.stderr.includes('first line')&&!error.stderr.includes('second line'))
  assert.equal(received.length,1)
 }finally{await new Promise(resolve=>server.close(resolve));await rm(dir,{recursive:true,force:true})}
}

async function changedContact(h){
 const input={sourceVenue,clients:'Name,Email,Phone\nTaylor Rowan,old@example.test,212-555-0100',reservations:reservationHead}
 const first=await preview(h,input)
 await apply(h,input,first.fingerprint)
 const modified={...input,clients:input.clients.replace('old@example.test','new@example.test')}
 const next=await preview(h,modified)
 assert.deepEqual(next.uncarried.map(row=>row.code),['EXISTING_CONTACT'])
 await apply(h,modified,next.fingerprint)
 const {guests}=await h.api('/api/state')
 assert.deepEqual(guests.filter(g=>g.name==='Taylor Rowan').map(g=>g.email),['old@example.test'])
}

async function visitDay(h){
 await h.command('venue.update',{name:'East',timezone:'America/New_York'})
 const input={sourceVenue,clients:clientHead+'\ntimed,Evening Guest,evening@example.test,East,Active',
  reservations:'Confirmation #,Client ID,Date,Time,Covers,Status\nlate-dinner,timed,2026-12-01,23:30,2,Complete'}
 const plan=await preview(h,input)
 await apply(h,input,plan.fingerprint)
 const recent=await h.api('/api/guests/segments/preview',{criteria:{minDaysSinceVisit:1,maxDaysSinceVisit:1}})
 const guest=recent.matches.find(row=>row.guestId===plan.rows.clients[0].destinationId)
 assert.deepEqual(guest&&[guest.lastVisitDate,guest.completedVisits],['2026-12-01',1])
}

export async function sevenRoomsReconciliation(){
 let now=Date.parse('2026-12-02T13:00:00Z')
 const h=await installation({entry:'tests/api/clock-worker.mjs',clock:()=>now})
 try{
  const other=await installation({origin:'https://west.example.test'})
  try{await scopeAndIdentity(h,other)}finally{await other.close()}
  await changedContact(h)
  await visitDay(h)
  await replayAfterErasure(h)
  await seatedOccupancy(h,date=>{now=Date.parse(date)})
  await cliEncoding()
 }finally{await h.close()}
}
