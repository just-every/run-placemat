import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {installation,publicGuest,service} from './harness.mjs'
import {csvRecords} from './business-fixture.mjs'

const draftCopy={title:'Winter tables',message:'Join us for a new winter menu.'}
const reportPath='/api/reports/campaigns'

test('CRM-003: a manager previews and edits a draft, two link bookings convert, and a guest reschedule preserves attribution',async()=>{
 const h=await installation()
 try{
  const {service:dinner}=await service(h)
  const manager=await h.signIn('campaign-manager@example.test','admin')
  const member=await h.signIn('campaign-reader@example.test')
  const managerId=(await h.api('/api/state',undefined,{as:manager})).actor.id
  const key=(await h.api('/api/agent-keys',{name:'Campaign preparer'})).result.key
  const agent={as:'',headers:{authorization:'Bearer '+key}}
  assert.equal((await h.request('/campaigns',{as:''})).headers.get('location'),'/signin?returnTo=%2Fcampaigns')
  await h.api(reportPath,undefined,{as:'',status:401})
  await h.command('campaign.save',draftCopy,{as:'',status:401})
  for(const options of [{as:member},agent]){
   await h.api('/campaigns',undefined,{...options,status:403})
   await h.api(reportPath,undefined,{...options,status:403})
   await h.command('campaign.save',draftCopy,{...options,status:403})
  }
  await h.command('campaign.save',{...draftCopy,title:'  '},{as:manager,status:400})
  const draft=await h.command('campaign.save',draftCopy,{as:manager})
  const editorPath='/campaigns?draft='+draft.id
  assert.equal((await h.request(editorPath,{as:''})).headers.get('location'),'/signin?returnTo='+encodeURIComponent(editorPath))
  const page=await (await h.request(editorPath,{as:manager})).text()
  assert.match(page,/Branded preview/)
  assert.match(page,/Cedar &amp; Salt/)
  assert.ok(page.includes(draftCopy.message))
  const link=new URL(page.match(/id="campaign-link" value="([^"]+)"/)[1])
  assert.equal(link.origin,h.origin)
  assert.equal(link.pathname,'/book')
  assert.equal(link.searchParams.get('campaign'),draft.id)
  assert.equal(Date.parse(draft.attributionEndsAt)-Date.parse(draft.createdAt),30*86400000)
  const updated=await h.command('campaign.save',{...draft,title:'Winter tasting menu'},{as:manager})
  assert.deepEqual(updated,{...draft,title:'Winter tasting menu',version:2})
  await h.command('campaign.save',{...draft,message:'Stale edit'},{as:manager,status:409})
  const events=(await h.api('/api/audit?action=campaign.save&subject='+draft.id)).rows
  assert.equal(events.length,2)
  assert.ok(events.every(event=>event.actor===managerId&&event.source==='person'))
  assert.deepEqual(events[0].changes[0],{kind:'campaigns',id:draft.id,before:draft,after:updated})
  assert.equal((await h.api('/api/state',undefined,{as:member})).state.campaigns,undefined)
  assert.deepEqual((await h.api('/api/audit?action=campaign.save',undefined,{as:member})).rows,[])
  await h.api('/agents/api/policy',{document:{
   schema:'rer-agent-policy/1',catalogue:'rer-agent-classes/1',spend:{none:true},
   rules:[{id:'read-campaign-audit-check',class:'*',do:'autonomous'}],
  }},{method:'PUT'})
  for(const name of ['placemat.workspace.snapshot','placemat.audit.inspect']){
   const reply=await h.api('/mcp',{
    jsonrpc:'2.0',id:randomUUID(),method:'tools/call',
    params:{name,arguments:{},_meta:{'io.modelcontextprotocol/protocolVersion':'2026-07-28'}},
   },{...agent,headers:{...agent.headers,accept:'application/json, text/event-stream',
    'mcp-protocol-version':'2026-07-28','mcp-method':'tools/call','mcp-name':name}})
   assert.equal(reply.result.isError,false)
   const result=reply.result.structuredContent.data
   const audit=result.audit??result.rows
   assert.ok(audit.some(row=>row.action==='venue.update'),'Authorized operational audit is readable')
   assert.ok(audit.every(row=>row.action!=='campaign.save'),'Private campaign edit snapshots are omitted')
  }
  const guestPage=await (await h.request(link.pathname+link.search,{as:''})).text()
  const campaignId=guestPage.match(/data-campaign-id="([^"]+)"/)[1]
  assert.equal(campaignId,draft.id)
  assert.ok(!guestPage.includes(draftCopy.message))

  const booking=publicGuest(dinner,0,{campaignId})
  const checkout={requestId:randomUUID(),token:randomBytes(32).toString('hex')}
  await h.api('/api/public/booking-holds',{...checkout,booking},{as:''})
  const submit=(body)=>h.api('/api/public/book',body,{as:'',status:201}).then(reply=>reply.result)
  const first=await submit({...booking,checkout})
  assert.equal((await submit({...booking,checkout})).id,first.id)
  const second=await submit(publicGuest(dinner,1,{campaignId}))
  const direct=await submit(publicGuest(dinner,2))
  const counts=async(path=reportPath,as=manager)=>(await h.api(path,undefined,{as})).campaigns
  const expected=attendedCovers=>[{campaignId,attributedReservations:2,attendedCovers}]
  assert.deepEqual(await counts(),expected(0))
  assert.equal(h.messages.length,2,'Saving drafts and checkout send no campaign mail')

  // Use the guest's actual booking management door to move the second booking.
  await h.command('booking.management.send',{bookingId:second.id,acknowledged:true},{as:manager})
  const manage=new URL(h.messages.at(-1).text.match(/https:\/\/[^\s]+\/manage-booking#[^\s]+/)[0])
  const token=new URLSearchParams(manage.hash.slice(1)).get('token')
  const startAt=new Date(Date.parse(dinner.startAt)+15*60000).toISOString()
  const preview=await h.api('/api/public/booking-management/preview',{token,action:'change',startAt},{as:''})
  await h.api('/api/public/booking-management/commit',{token,previewId:preview.previewId,acknowledged:true},{as:''})
  const {state}=await h.api('/api/state')
  const changed=state.bookings.find(row=>row.id===second.id)
  assert.equal(changed.startAt,startAt)
  assert.deepEqual(changed.attribution,{door:'campaign',campaignId})
  assert.deepEqual(await counts(),expected(0))

  await h.command('booking.status',{bookingId:first.id,status:'seated'},{as:manager})
  await h.command('booking.status',{bookingId:direct.id,status:'seated'},{as:manager})
  assert.deepEqual(await counts(),expected(first.partySize))
  await h.command('booking.status',{bookingId:second.id,status:'cancelled'},{as:manager})
  assert.deepEqual(await counts(),expected(first.partySize))
  await h.command('booking.status',{bookingId:first.id,status:'completed'},{as:manager})
  assert.deepEqual(await counts(),expected(first.partySize))

  const {publication}=await h.api('/api/reports/performance',{serviceId:dinner.id})
  await h.command('team.reports',{operatorId:managerId,serviceIds:[dinner.id]})
  await h.api(reportPath,undefined,{as:manager,status:403})
  await h.api(reportPath+'?serviceId=other',undefined,{as:manager,status:403})
  assert.deepEqual(await counts(reportPath+'?serviceId='+dinner.id),expected(first.partySize))
  const snapshotQuery='?snapshot='+publication.id
  await h.api('/api/reports/performance'+snapshotQuery,undefined,{as:manager})
  for(const path of [reportPath,'/api/reports/reservations','/api/reports/reservations.csv']){
   await h.api(path+snapshotQuery,undefined,{as:manager,status:403})
  }

  const exportPath=kind=>'/api/business-export/'+kind+'.csv'
  const exported=async(h,kind)=>csvRecords(await (await h.request(exportPath(kind))).text())
  await h.api(exportPath('campaigns'),undefined,{as:manager,status:403})
  assert.ok((await h.api('/api/state')).businessExportKinds.includes('campaigns'))
  const drafts=await exported(h,'campaigns')
  assert.equal(drafts.length,1)
  const {data_json,...columns}=drafts[0]
  assert.deepEqual(columns,{csv_version:'1',...updated,version:String(updated.version)})
  assert.deepEqual(JSON.parse(data_json),updated)
  const booked=await exported(h,'bookings')
  for(const id of [first.id,second.id]){
   assert.deepEqual(JSON.parse(booked.find(row=>row.id===id).attribution_json),{door:'campaign',campaignId})
  }
  const archive=await h.api('/api/backup')
  const restored=await installation()
  try{
   await restored.api('/api/restore',{archive,confirm:'RESTORE'})
   assert.deepEqual((await restored.api(reportPath)).campaigns,expected(first.partySize))
   assert.deepEqual((await restored.api('/api/state')).state.campaigns,[updated])
   assert.deepEqual(await exported(restored,'campaigns'),drafts)
   assert.deepEqual(await exported(restored,'bookings'),booked)
  }finally{await restored.close()}
 }finally{await h.close()}
})

test('CRM-003: expired or foreign links still book without campaign credit',async()=>{
 let now=Date.now()-30*86400000
 const h=await installation({entry:'tests/api/clock-worker.mjs',clock:()=>now})
 try{
  const draft=await h.command('campaign.save',draftCopy)
  const {service:dinner}=await service(h)
  now=Date.parse(draft.attributionEndsAt)
  const foreign=await installation({origin:'https://other-venue.example.test',entry:'tests/api/clock-worker.mjs',clock:()=>now})
  try{
   const foreignDraft=await foreign.command('campaign.save',{...draftCopy,message:'Another venue’s private copy'})
   const foreignPath='/book?campaign='+foreignDraft.id
   assert.match(await (await foreign.request(foreignPath,{as:''})).text(),/data-campaign-id=/)
   const page=await h.request(foreignPath,{as:''})
   assert.equal(page.status,200)
   assert.doesNotMatch(await page.text(),/data-campaign-id=|Another venue’s private copy/)
   await h.api('/api/public/book',publicGuest(dinner,0,{campaignId:foreignDraft.id}),{as:'',status:201})
  }finally{await foreign.close()}
  for(const [index,campaignId] of [draft.id,randomUUID()].entries()){
   const page=await h.request('/book?campaign='+campaignId,{as:''})
   assert.equal(page.status,200)
   assert.match(await page.text(),/Book a table/)
   await h.api('/api/public/book',publicGuest(dinner,index+1,{campaignId}),{as:'',status:201})
  }
  await h.api('/auth/magic-link',{email:'owner@example.test',returnTo:'/campaigns'},{as:'',status:202})
  const login=new URL(h.messages.at(-1).text.match(/https:\/\/[^\s]+\/auth\/confirm\?token=[^\s]+/)[0])
  const session=await h.request('/auth/confirm',{method:'POST',as:'',body:{token:login.searchParams.get('token')}})
  assert.equal(session.status,303)
  const as=session.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ')
  const {state}=await h.api('/api/state',undefined,{as})
  assert.deepEqual(state.bookings.map(row=>row.attribution),Array(3).fill({door:'booking-page'}))
  assert.deepEqual((await h.api(reportPath,undefined,{as})).campaigns,[{campaignId:draft.id,attributedReservations:0,attendedCovers:0}])
 }finally{await h.close()}
})
