import {test} from 'node:test'
import {createHmac} from 'node:crypto'
import assert from 'node:assert/strict'
import {installation,service,publicGuest} from './harness.mjs'

test('Direct transport roles, CSRF, agent preparation and exact-draft person approval',async()=>{
 const h=await installation();try{
  for(const path of ['/api/state','/api/backup','/api/import/journal','/api/calendar/missing'])await h.api(path,undefined,{as:'',status:401})
  await h.api('/api/commands',{command:'table.save',payload:{}},{as:'',status:401})
  const member=await h.signIn('host@example.test'),manager=await h.signIn('manager@example.test','admin')
  await h.api('/api/state',undefined,{as:member})
  const first=await h.command('table.save',{label:'T1',seats:4,x:20,y:20},{as:manager})
  const second=await h.command('table.save',{label:'T2',seats:4,x:60,y:20})
  await h.command('table.save',{label:'T2',seats:4,x:60,y:20},{as:member,status:403})
  await h.api('/api/commands',{command:'venue.update',payload:{name:'Forged',timezone:'UTC'}},{headers:{origin:'https://wrong.example'},status:403})
  await h.api('/api/agent-keys',{name:'Unauthorized'},{as:manager,status:403})
  const key=(await h.api('/api/agent-keys',{name:'Service assistant'})).result,agent={as:'',headers:{authorization:'Bearer '+key.key}}
  const startAt=new Date(Date.now()+7*86400000).toISOString(),endAt=new Date(Date.parse(startAt)+3*3600000).toISOString()
  const draft=await h.command('service.save',{name:'Dinner',startAt,endAt,turnMinutes:60,coverLimit:20})
  const p=await h.command('proposal.prepare',{kind:'service.publish',plan:{serviceId:draft.id},reason:'Prepare venue service'},agent)
  await h.command('proposal.approve',{proposalId:p.id},{...agent,status:403})
  await h.command('service.save',{...draft,name:'Revised dinner'})
  await h.command('proposal.approve',{proposalId:p.id},{status:409})
  const latest=await h.command('proposal.prepare',{kind:'service.publish',plan:{serviceId:draft.id},reason:'Updated exact draft'},agent)
  for(const command of ['proposal.prepare','proposal.approve'])await h.command(command,command==='proposal.prepare'?{kind:'service.publish',plan:{serviceId:draft.id},reason:'Member cannot prepare publication'}:{proposalId:latest.id},{as:member,status:403})
  const publication=await h.command('proposal.approve',{proposalId:latest.id},{as:manager})
  const published=await h.api('/api/state',undefined,{as:manager}),state=published.state
  assert.equal(state.services[0].status,'published');assert.equal(state.proposals.at(-1).preparedBy,key.id);assert.ok(state.proposals.at(-1).approvedBy!==key.id)
  assert.equal(published.names[publication.preparedBy],'Service assistant (preparation key)');assert.equal(published.names[publication.approvedBy],'Floor manager')
  assert.equal(publication.reason,'Updated exact draft');assert.deepEqual(publication.plan,latest.plan)
  assert.ok(Number.isFinite(Date.parse(publication.preparedAt)));assert.ok(Date.parse(publication.approvedAt)>=Date.parse(publication.preparedAt))
  for(const opts of [{as:''},{as:member},agent]){
   const offered=(await h.api('/api/public/services?partySize=2',undefined,opts)).services
   assert.ok(offered.some(v=>v.id===draft.id&&v.slots.some(slot=>slot.startAt===draft.startAt)))
  }
  const booked=(await h.api('/api/public/book',publicGuest(draft,0),{as:'',status:201})).result
  for(const opts of [{as:member},agent]){
   const current=await h.api('/api/state',undefined,opts),guest=(await h.api('/api/guests?search=guest0',undefined,opts)).guests[0]
   assert.equal(guest.email,'guest0@example.test');assert.equal(current.state.bookings.find(b=>b.id===booked.id).guestId,guest.id)
  }
  await h.api('/api/guests',undefined,{as:'',status:401})
  await h.command('booking.status',{bookingId:booked.id,status:'cancelled'},{...agent,status:403})
  const move=await h.command('proposal.prepare',{kind:'table.assign',plan:{bookingId:booked.id,tableIds:[second.id]},reason:'Place the guest by the window'},agent)
  assert.deepEqual((await h.api('/api/state')).state.bookings.find(b=>b.id===booked.id).tableIds,[first.id],'Preparation leaves the current assignment unchanged')
  await h.command('proposal.approve',{proposalId:move.id},{...agent,status:403})
  const moved=await h.command('proposal.approve',{proposalId:move.id},{as:manager})
  const afterMove=await h.api('/api/state',undefined,{as:manager})
  assert.deepEqual(afterMove.state.bookings.find(b=>b.id===booked.id).tableIds,[second.id],'Person approval commits the reviewed destination')
  assert.equal(moved.reason,'Place the guest by the window');assert.deepEqual(moved.plan,move.plan)
  assert.equal(afterMove.names[moved.preparedBy],'Service assistant (preparation key)');assert.equal(afterMove.names[moved.approvedBy],'Floor manager')
  const clash=await h.command('proposal.prepare',{kind:'table.assign',plan:{bookingId:booked.id,tableIds:[first.id]},reason:'Review a currently free destination'},agent)
  await h.api('/api/public/book',publicGuest(draft,1),{as:member,status:201})
  const occupied=(await h.api('/api/state')).state
  await h.command('proposal.approve',{proposalId:clash.id},{as:manager,status:409})
  assert.deepEqual((await h.api('/api/state')).state,occupied,'A competing public booking prevents the prepared move without changing either reservation')
  await h.api('/api/agent-keys/'+key.id,undefined,{method:'DELETE'})
  await h.api('/api/state',undefined,{...agent,status:401})
  await h.api('/api/guests',undefined,{...agent,status:401})
  await h.command('proposal.prepare',{kind:'reminders',plan:{serviceId:draft.id},reason:'Revoked key cannot prepare'},{...agent,status:401})
  const later=new Date(Date.parse(draft.startAt)+60*60000).toISOString()
  assert.ok((await h.api('/api/public/services?partySize=2',undefined,agent)).services.find(v=>v.id===draft.id).slots.some(v=>v.startAt===later),'Revoking a private credential does not close public availability')
  const publicBooking=(await h.api('/api/public/book',publicGuest(draft,2,{startAt:later}),{...agent,status:201})).result
  assert.equal(publicBooking.startAt,later);assert.equal(publicBooking.partySize,2)
  await h.api('/api/backup',undefined,{as:member,status:403})
 }finally{await h.close()}
})

test('ACCESS-001: native roles and preparation keys enforce downloads, move-in, erasure and backup custody on every direct door',async()=>{
 const h=await installation(),empty=await installation();try{
  const {service:s}=await service(h),booking=(await h.api('/api/public/book',publicGuest(s,0),{as:'',status:201})).result
  const manager=await h.signIn('custody-manager@example.test','admin'),member=await h.signIn('custody-reader@example.test')
  const key=(await h.api('/api/agent-keys',{name:'Custody preparation'})).result,agent={as:'',headers:{authorization:'Bearer '+key.key}}
  const proposal=await h.command('proposal.prepare',{kind:'reminders',plan:{serviceId:s.id},reason:'Reviewed reminders for authorized download'},agent)
  await h.command('proposal.approve',{proposalId:proposal.id},{as:manager})
  const csv='guest_id,name,email,phone,notes,visit_date,party_size,visit_status\ncustody-1,Custody Import,custody@example.test,+1 415 555 0123,Window,2026-08-10,2,completed\n'
  const dry=(await h.api('/api/import/dry-run',{csv})).result
  const job=(await h.api('/api/import/apply',{csv,confirm:dry.fingerprint})).result.job
  assert.equal((await h.request('/api/reminders.csv')).status,200) // Establish the legitimate exported state before testing refusals.
  const archive=await h.api('/api/backup'),guest=(await h.api('/api/guests?search=guest0')).guests[0]
  const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Brisbane',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(s.startAt))
  const ownerDownloads=['/api/backup','/api/business-export/guests.csv','/api/audit.csv','/api/import/journal','/api/import/journal/'+job.id]
  const managerDownloads=['/api/reminders.csv','/api/calendar/'+booking.id,'/api/reports/reservations.csv','/api/preshift?date='+date,'/api/preshift.pdf?date='+date,'/preshift?date='+date]
  const writes=[
   ['/api/import/dry-run',{csv}],['/api/import/apply',{csv,confirm:dry.fingerprint}],
   ['/api/import/undo',{jobId:job.id,confirm:'UNDO',fingerprint:dry.fingerprint}],
   // The restore denial is tested before archive validation. The full upload
   // below separately proves that a signed-in owner can restore the archive.
   ['/api/restore',{archive:[],confirm:'RESTORE'}],['/api/agent-keys',{name:'Must be refused'}],
   ['/api/agent-keys/'+key.id,{},'DELETE'],
   ['/api/commands',{command:'guest.erase',payload:{guestId:guest.id,confirm:'ERASE'}}]
  ]
  // A denial can arrive before workerd consumes an archive upload. Use a fresh
  // connection for these requests so the next assertion never reuses that socket.
  const refusalWrite=(path,opts)=>h.request(path,{...opts,headers:{...opts.headers,connection:'close'}})
  const before=(await h.api('/api/state')).state
  for(const [label,opts,owner,operate] of [['signed out',{as:''},false,false],['owner',{},true,true],['admin',{as:manager},false,true],['member',{as:member},false,false],['preparation',agent,false,false]]){
   const denied=label==='signed out'?401:403
   for(const path of ownerDownloads.concat(managerDownloads)){
    const allowed=ownerDownloads.includes(path)?owner:operate,r=await h.request(path,opts)
    assert.equal(r.status,allowed?200:denied,label+' '+path)
    const body=await r.text()
    if(!allowed)assert.ok(!body.includes('guest0@example.test')&&!body.includes('custody@example.test'),'Denied download exposes no guest values')
    else if(path==='/api/reminders.csv')assert.ok(body.includes('guest0@example.test'),'Permitted manager reminder download contains the approved guest')
    else if(path==='/api/calendar/'+booking.id)assert.match(body,/BEGIN:VEVENT/)
   }
   if(!owner)for(const [path,body,method='POST'] of writes){const r=await refusalWrite(path,{...opts,method,body});await r.text();assert.equal(r.status,denied,label+' '+method+' '+path)}
  }
  // The owner's otherwise-valid mutations must all fail before changing data when the browser origin is wrong or absent.
  for(const origin of ['https://outside.example',''])for(const [path,body,method='POST'] of writes){
   const r=await refusalWrite(path,{method,body,headers:{origin}});await r.text();assert.equal(r.status,403,'Cross-origin '+method+' '+path)
  }
  assert.deepEqual((await h.api('/api/state')).state,before,'Refused custody requests change neither records nor audit history')
  assert.equal((await h.api('/api/import/journal/'+job.id)).result.job.state,'completed')
  await h.api('/api/import/undo',{jobId:job.id,confirm:'UNDO',fingerprint:dry.fingerprint})
  assert.equal((await h.api('/api/import/journal/'+job.id)).result.job.state,'undone')
  await empty.api('/api/restore',{archive,confirm:'RESTORE'})
  assert.equal((await empty.api('/api/state')).guests.find(g=>g.id===guest.id).email,'guest0@example.test','Owner restore really imports authorized guest data')
  await h.command('guest.erase',{guestId:guest.id,confirm:'ERASE'})
  assert.equal((await h.api('/api/guests?search=guest0')).guests.length,0,'Owner erasure succeeds after unauthorized attempts were refused')
  await h.api('/api/agent-keys/'+key.id,undefined,{method:'DELETE'})
  for(const path of ['/api/state','/api/guests',...ownerDownloads,...managerDownloads]){const r=await h.request(path,agent);await r.text();assert.equal(r.status,401,'Revoked key '+path)}
  for(const [path,body,method='POST'] of writes){
   const r=await refusalWrite(path,{...agent,method,body}).catch(error=>{throw new Error('Revoked key '+method+' '+path+' transport: '+error.cause?.message,{cause:error})});await r.text();assert.equal(r.status,401,'Revoked key '+method+' '+path)
  }
 }finally{await h.close();await empty.close()}
})

test('Shared host stand: owner enrollment, personal PIN switch, attributed seating/moves, throttles, live suspension/revocation and restricted-door refusal',async()=>{
 const {sharedDeviceFixture}=await import('./shared-device-fixture.mjs'),h=await installation();try{
  const f=await sharedDeviceFixture(h),as=f.deviceCookie;
  await h.api('/api/hoststand/devices',{label:'No member enrollment'},{as:f.staff[0].cookie,status:403});
  await h.api('/api/hoststand/claim',{claimCode:f.registration.claimCode},{as:'',status:409});
  await h.api('/api/hoststand/floor',undefined,{as,status:423});
  await f.unlock(0);let view=await f.floor(),firstGeneration=view.generation;assert.equal(view.actor.id,f.staff[0].id);assert.equal(view.actor.name,'Avery Host');
  for(const value of [f.guest.email,'synthetic-placemat-private-note','synthetic-placemat-private-tag','synthetic-placemat-private-allergy',f.staff[0].pin,f.registration.claimCode])assert.ok(!JSON.stringify(view).includes(value));
  const action=async(command,payload,status=200,generation=view.generation)=>{const response=await h.api('/api/hoststand/commands',{generation,command,payload},{as,status});for(const value of ['synthetic-placemat-private-note','synthetic-placemat-private-allergy',f.guest.email])assert.ok(!JSON.stringify(response).includes(value));return response};
  await action('booking.stage',{bookingId:f.booking.id,stage:'seated'});
  const laterPersonal=await h.signIn('synthetic-placemat-later-personal@example.test','admin'),mixed=as+'; '+laterPersonal;
  await h.api('/auth/operators',undefined,{as:laterPersonal});for(const path of ['/auth/operators','/auth/request','/signin','/setup'])assert.equal((await h.request(path,{as:mixed})).status,403,path);
  await h.api('/api/hoststand/unlock',{operatorId:f.staff[1].id,pin:f.staff[1].pin},{as:mixed});await h.api('/auth/operators',undefined,{as:laterPersonal,status:401});
  const lockPersonal=await h.signIn('synthetic-placemat-lock-personal@example.test','admin');await h.api('/api/hoststand/lock',{}, {as:as+'; '+lockPersonal});await h.api('/auth/operators',undefined,{as:lockPersonal,status:401});await f.unlock(1);view=await f.floor();assert.equal(view.actor.id,f.staff[1].id);
  await action('booking.move',{bookingId:f.booking.id,tableIds:[f.tables[1].id],version:view.version},409,firstGeneration);
  await action('booking.move',{bookingId:f.booking.id,tableIds:[f.tables[1].id],version:view.version});
  const state=(await h.api('/api/state')).state,events=state.audit.filter(e=>e.subject===f.booking.id&&['booking.stage','booking.move'].includes(e.action));assert.deepEqual(events.map(e=>e.actor),f.staff.map(s=>s.id));assert.ok(events.every(e=>e.deviceId===f.registration.id));assert.deepEqual(state.bookings.find(b=>b.id===f.booking.id).tableIds,[f.tables[1].id]);
  for(const path of ['/api/state','/api/guests','/api/backup','/api/reminders.csv','/api/reports/reservations.csv','/api/agent-keys','/api/audit','/auth/operators'])assert.equal((await h.request(path,{as})).status,path.startsWith('/auth/')?403:401,path);
  for(const command of ['guest.erase','venue.update','proposal.approve','service.pacing','payment.request','payment.waive','payment.settings','payment.refund','analytics.settings','team.manager-limit'])await action(command,{bookingId:f.booking.id},403);
  await action('payment.refund',{bookingId:f.booking.id,amountCents:1},403);
  await h.api('/api/hoststand/commands',{generation:view.generation,command:'booking.stage',payload:{bookingId:f.booking.id,stage:'ordering'}},{as,headers:{origin:'https://other.example.test'},status:403});
  for(let i=0;i<10;i++)await h.api('/api/hoststand/unlock',{operatorId:f.staff[0].id,pin:'999999999999'},{as,status:i===9?429:401});await f.unlock(0,429);assert.equal((await h.api('/api/hoststand/status',undefined,{as})).locked,true);
  await f.unlock(1);await h.api('/auth/operator/status',{operatorId:f.staff[1].id,status:'inactive'});await h.api('/api/hoststand/floor',undefined,{as,status:423});await f.unlock(1,401);
  await h.api('/auth/operator/status',{operatorId:f.staff[1].id,status:'active'});await f.unlock(1,401);
  const renewed=await h.signIn('synthetic-placemat-renewed@example.test','member','Renewed Host'),operator=(await h.api('/auth/operators')).find(p=>p.email==='synthetic-placemat-renewed@example.test');await h.command('team.host',{operatorId:operator.id,enabled:true});await h.api('/api/hoststand/pin',{pin:'161803398874'},{as:renewed});
  await h.api('/api/hoststand/unlock',{operatorId:operator.id,pin:'161803398874'},{as});await h.command('team.host',{operatorId:operator.id,enabled:false});await h.command('team.host',{operatorId:operator.id,enabled:true});await h.api('/api/hoststand/unlock',{operatorId:operator.id,pin:'161803398874'},{as,status:401});
  const registration=await h.api('/api/hoststand/devices',{label:'Second stand'},{status:201}),oldManager=await h.signIn('synthetic-placemat-device-manager@example.test','admin');
  const claimed=await h.request('/api/hoststand/claim',{method:'POST',body:{claimCode:registration.claimCode},as:oldManager});assert.equal(claimed.status,200);await h.api('/auth/operators',undefined,{as:oldManager,status:401});
  const other=claimed.headers.getSetCookie().map(v=>v.split(';')[0]).find(v=>v.startsWith('__Host-pm-device='));
  for(let i=0;i<10;i++)await h.api('/api/hoststand/unlock',{operatorId:`synthetic-placemat-unknown-${i}`,pin:'999999999999'},{as:other,status:i===9?429:401});
  await h.api('/api/hoststand/pin',{pin:f.staff[0].pin},{as:f.staff[0].cookie});await h.api('/api/hoststand/unlock',{operatorId:f.staff[0].id,pin:f.staff[0].pin},{as:other,status:429});
  const archive=await h.api('/api/backup'),archiveText=JSON.stringify(archive);for(const table of ['pm_host_devices','pm_host_pins','pm_host_security_events'])assert.ok(archive[0].excludedTables.includes(table));for(const secret of [f.registration.claimCode,f.deviceCookie.split('=')[1],...f.staff.map(s=>s.pin)])assert.ok(!archiveText.includes(secret));
  await h.api('/api/hoststand/revoke',{deviceId:f.registration.id});await h.api('/api/hoststand/status',undefined,{as,status:403});await h.api('/api/hoststand/floor',undefined,{as,status:403});
  // A fresh stand keeps this separate from the existing per-minute work limit.
  const windowRegistration=await h.api('/api/hoststand/devices',{label:'Next shift stand'},{status:201}),windowClaim=await h.request('/api/hoststand/claim',{method:'POST',body:{claimCode:windowRegistration.claimCode},as:''}),windowAs=windowClaim.headers.getSetCookie().map(v=>v.split(';')[0]).find(v=>v.startsWith('__Host-pm-device='));assert.equal(windowClaim.status,200);
  // Consecutive failures survive elapsed device windows and require a full-session reset.
  for(let i=0;i<4;i++)await h.api('/api/hoststand/unlock',{operatorId:f.staff[0].id,pin:'999999999999'},{as:windowAs,status:401});
  await h.db.prepare('UPDATE pm_host_devices SET failure_window_at=? WHERE id=?').bind(Date.now()-16*60000,windowRegistration.id).run();
  for(let i=0;i<6;i++)await h.api('/api/hoststand/unlock',{operatorId:f.staff[0].id,pin:'999999999999'},{as:windowAs,status:i===5?429:401});
  await h.api('/api/hoststand/unlock',{operatorId:f.staff[0].id,pin:f.staff[0].pin},{as:windowAs,status:429});
  const manager=await h.signIn('synthetic-placemat-security-manager@example.test','admin');assert.ok((await h.api('/api/hoststand/security-events',undefined,{as:manager})).events.some(e=>e.action==='pin-disabled-ten-failures'&&e.operator_id===f.staff[0].id));
  await h.api('/api/hoststand/pin',{pin:f.staff[0].pin},{as:f.staff[0].cookie});await h.api('/api/hoststand/unlock',{operatorId:f.staff[0].id,pin:f.staff[0].pin},{as:windowAs});
  const previousPin=f.staff[0].pin;f.staff[0].pin='314159265358';await h.api('/api/hoststand/pin',{pin:f.staff[0].pin},{as:f.staff[0].cookie});await h.api('/api/hoststand/floor',undefined,{as:windowAs,status:423});await h.api('/api/hoststand/unlock',{operatorId:f.staff[0].id,pin:previousPin},{as:windowAs,status:401});await h.api('/api/hoststand/unlock',{operatorId:f.staff[0].id,pin:f.staff[0].pin},{as:windowAs});

 }finally{await h.close()}
})

test('Shared host stand idle lock is enforced by the server despite background status reads',async()=>{
 const unlockedAt=Date.now();let now=unlockedAt
 const {sharedDeviceFixture}=await import('./shared-device-fixture.mjs'),h=await installation({entry:'tests/api/clock-worker.mjs',clock:()=>now});try{
  const f=await sharedDeviceFixture(h);await f.unlock();const before=await f.floor();
  for(const elapsed of [31000,62000,93000,119999,120000]){
   now=unlockedAt+elapsed
   const status=await h.api('/api/hoststand/status',undefined,{as:f.deviceCookie})
   assert.equal(status.locked,elapsed===120000,'Background status reads do not extend the two-minute lease')
   if(!status.locked)assert.equal(status.lockAt,unlockedAt+120000)
  }
  await h.api('/api/hoststand/floor',undefined,{as:f.deviceCookie,status:423});await h.api('/api/hoststand/commands',{generation:before.generation,command:'booking.stage',payload:{bookingId:f.booking.id,stage:'seated'}},{as:f.deviceCookie,status:423});assert.equal((await h.api('/api/state')).state.bookings.find(b=>b.id===f.booking.id).status,'booked');
 }finally{await h.close()}
})

test('Manager and shift lead: owner-scoped seating exceptions, report and snapshot boundaries, recorded refund authority and immediate revocation',async()=>{
 const {delegationFixture}=await import('./delegation-fixture.mjs'),h=await installation();let restored;try{
  const f=await delegationFixture(h);assert.equal((await h.api('/api/state',undefined,{as:f.leadCookie})).actor.role,'lead');
  const manager=await h.api('/api/state',undefined,{as:f.managerCookie});assert.equal(manager.state.managerRefundLimits[f.manager.id],10000);
  const lead=await h.api('/api/state',undefined,{as:f.leadCookie});assert.equal(lead.state.managerRefundLimits,undefined);assert.deepEqual(lead.state.reportScopes,{[f.lead.id]:[f.first.id]});assert.ok(!JSON.stringify(lead.state.audit).includes('refundLimitCents'));
  await h.command('team.manager-limit',{operatorId:f.manager.id,refundLimitCents:20000},{as:f.managerCookie,status:403});await h.command('analytics.settings',{}, {as:f.managerCookie,status:403});await h.command('team.host',{operatorId:f.lead.id,enabled:true},{status:409});
  const payload={serviceId:f.first.id,startAt:f.first.startAt,partySize:2,name:'synthetic-placemat-lead-walkin',email:'synthetic-placemat-lead-walkin@example.test',tableIds:[f.tables[1].id]};
  const preview=await h.api('/api/pacing/preview',{command:'booking.walkin',payload},{as:f.leadCookie});assert.ok(preview.violations.some(v=>v.kind==='arrival-covers'));
  await h.command('booking.walkin',payload,{as:f.leadCookie,status:409});
  const seated=await h.command('booking.walkin',{...payload,pacingReview:preview.review,pacingConfirm:'yes',pacingReason:'Lead explicitly reviews seating capacity and current staffing'},{as:f.leadCookie});assert.equal(seated.pacingOverride.actor,f.lead.id);
  const state=(await h.api('/api/state')).state;assert.ok(state.audit.some(e=>e.action==='booking.pacing-override'&&e.actor===f.lead.id&&e.source==='person'));assert.ok(state.audit.some(e=>e.action==='team.manager-limit'&&e.changes.some(c=>c.kind==='managerRefundLimits')));
  await h.api('/api/pacing/preview',{command:'booking.walkin',payload:{...payload,email:'synthetic-placemat-clash@example.test',tableIds:[f.tables[0].id]}},{as:f.leadCookie,status:409});
  for(const command of ['venue.update','analytics.settings','proposal.approve','team.host','service.save','guest.update','payment.refund'])await h.command(command,{refundLimitCents:10001},{as:f.leadCookie,status:403});
  for(const path of ['/api/backup','/api/business-export/guests.csv','/api/reminders.csv','/api/reports/reservations.csv?serviceId='+f.first.id])await h.request(path,{as:f.leadCookie}).then(r=>assert.equal(r.status,403,path));
  const snapshots=[];for(const service of [f.first,f.second])snapshots.push(await h.api('/api/reports/performance',{serviceId:service.id}));
  for(const as of [f.leadCookie,f.managerCookie]){
   for(const path of ['/api/reports/reservations','/api/reports/performance','/api/reports/no-show'])await h.api(path+'?serviceId='+f.second.id,undefined,{as,status:403});
   await h.api('/api/reports/reservations',undefined,{as,status:403});await h.api('/api/reports/reservations?serviceId='+f.first.id,undefined,{as});
   await h.api('/api/reports/performance?snapshot='+snapshots[1].publication.id+'&serviceId='+f.first.id,undefined,{as,status:403});await h.api('/api/reports/performance?snapshot='+snapshots[0].publication.id,undefined,{as});
  }
  await h.api('/api/reports/performance',{serviceId:f.first.id},{as:f.leadCookie,status:403});await h.api('/api/reports/performance',{serviceId:f.first.id},{as:f.managerCookie});assert.equal((await h.request('/api/reports/reservations.csv?serviceId='+f.first.id,{as:f.managerCookie})).status,200);for(const path of ['/api/reports/reservations.csv','/api/reports/closed.csv','/api/reports/closed.pdf'])assert.equal((await h.request(path+'?serviceId='+f.second.id,{as:f.managerCookie})).status,403);
  const archive=await h.api('/api/backup');restored=await installation();await restored.api('/api/restore',{archive,confirm:'RESTORE'});assert.deepEqual((await restored.api('/api/state')).state.reportScopes,(await h.api('/api/state')).state.reportScopes);
  await h.command('team.reports',{operatorId:f.lead.id,serviceIds:[]});await h.api('/api/reports/reservations?serviceId='+f.first.id,undefined,{as:f.leadCookie,status:403});
  await h.command('team.lead',{operatorId:f.lead.id,enabled:false});await h.api('/api/pacing/preview',{command:'booking.walkin',payload},{as:f.leadCookie,status:403});await h.command('booking.stage',{bookingId:seated.id,stage:'ordering'},{as:f.leadCookie,status:403});
 }finally{if(restored)await restored.close();await h.close()}
})

test('Host PIN pepper resists an unpeppered digest and upgrades its stored key version and work factor on unlock',async()=>{
 const {pbkdf2Sync,createHmac}=await import('node:crypto'),{sharedDeviceFixture}=await import('./shared-device-fixture.mjs'),pepper='synthetic-placemat-1',h=await installation({bindings:{HOST_PIN_PEPPERS:JSON.stringify({v1:pepper,v2:'synthetic-placemat-2'}),HOST_PIN_PEPPER_VERSION:'v2'}});try{
  const f=await sharedDeviceFixture(h);for(const pin of ['123456','111111','482482'])await h.api('/api/hoststand/pin',{pin},{as:f.staff[0].cookie,status:400});
  const original=await h.db.prepare('SELECT * FROM pm_host_pins WHERE operator_id=?').bind(f.staff[0].id).first();
  const withoutPepper=pbkdf2Sync(f.staff[0].pin,Buffer.from(original.salt,'hex'),original.iterations,32,'sha256').toString('hex');assert.notEqual(withoutPepper,original.digest);
  await h.db.prepare('UPDATE pm_host_pins SET digest=? WHERE operator_id=?').bind(withoutPepper,f.staff[0].id).run();await f.unlock(0,401);
  const older=pbkdf2Sync(createHmac('sha256',pepper).update(f.staff[0].pin).digest(),Buffer.from(original.salt,'hex'),10000,32,'sha256').toString('hex');
  await h.db.prepare("UPDATE pm_host_pins SET digest=?,pepper_version='v1',iterations=10000 WHERE operator_id=?").bind(older,f.staff[0].id).run();await f.unlock();const upgraded=await h.db.prepare('SELECT * FROM pm_host_pins WHERE operator_id=?').bind(f.staff[0].id).first();assert.equal(upgraded.pepper_version,'v2');assert.ok(upgraded.iterations>10000,'Successful unlock replaces the weaker stored work factor');assert.notEqual(upgraded.salt,original.salt);await f.floor();
 }finally{await h.close()}
})

test('Host stand live grants permit phone booking, walk-in and queue intake, while owner renewal extends an aged lease',async()=>{
 const {sharedDeviceFixture}=await import('./shared-device-fixture.mjs'),h=await installation();try{
  const f=await sharedDeviceFixture(h);await f.unlock();let view=await f.floor();const action=(command,payload,status=200)=>h.api('/api/hoststand/commands',{generation:view.generation,command,payload},{as:f.deviceCookie,status});
  const phone=await action('booking.phone',{serviceId:f.service.id,startAt:new Date(Date.parse(f.service.startAt)+90*60000).toISOString(),name:'Phone Guest',phone:'4155550177',partySize:2});assert.equal(phone.result.source,'phone');
  view=await f.floor();await action('booking.phone.change',{bookingId:phone.result.id,startAt:new Date(Date.parse(f.service.startAt)+105*60000).toISOString(),partySize:3,version:view.version});
  view=await f.floor();const phoneTables=view.bookings.find(b=>b.id===phone.result.id).tableIds;await action('booking.lock',{bookingId:phone.result.id,locked:true,version:view.version});view=await f.floor();await action('booking.phone.change',{bookingId:phone.result.id,startAt:new Date(Date.parse(f.service.startAt)+105*60000).toISOString(),partySize:3,tableIds:[view.tables.find(t=>!phoneTables.includes(t.id)).id],version:view.version},409);assert.deepEqual((await f.floor()).bookings.find(b=>b.id===phone.result.id).tableIds,phoneTables);
  await action('booking.walkin',{serviceId:f.service.id,startAt:f.service.startAt,name:'Walk-in Guest',partySize:2},403);await h.command('team.pacing',{operatorId:f.staff[0].id,enabled:true});await action('booking.walkin',{serviceId:f.service.id,startAt:f.service.startAt,name:'Walk-in Guest',partySize:2});
  await h.command('team.pacing',{operatorId:f.staff[0].id,enabled:false});await action('booking.walkin',{serviceId:f.service.id,startAt:f.service.startAt,name:'Revoked pacing guest',partySize:2},403);
  const queue=await action('waitlist.add',{serviceId:f.service.id,name:'Queued Guest',partySize:2,contactConsent:false});await action('waitlist.party',{waitlistId:queue.result.id,partySize:3});
  await h.db.prepare('UPDATE pm_host_devices SET created_at=?,expires_at=? WHERE id=?').bind(Date.now()-23*86400000,Date.now()+7*86400000,f.registration.id).run();assert.equal((await h.api('/api/hoststand/status',undefined,{as:f.deviceCookie})).renewalWarning,true);
  await h.api('/api/hoststand/renew',{deviceId:f.registration.id,days:31},{status:400});await h.api('/api/hoststand/renew',{deviceId:f.registration.id,days:30},{as:f.staff[0].cookie,status:403});
  await h.db.prepare('UPDATE pm_host_devices SET created_at=?,expires_at=? WHERE id=?').bind(Date.now()-31*86400000,Date.now()-86400000,f.registration.id).run();await f.floor().then(()=>assert.fail('Expired stand must refuse'),()=>{});
  await h.api('/api/hoststand/renew',{deviceId:f.registration.id,days:30});await f.unlock();assert.equal((await f.floor()).actor.id,f.staff[0].id);assert.equal((await h.api('/api/hoststand/status',undefined,{as:f.deviceCookie})).renewalWarning,false);
 }finally{await h.close()}
})
