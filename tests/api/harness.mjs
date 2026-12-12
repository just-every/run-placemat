// Real workerd + D1. The only fakes are network edges: the paid outbound mail service and the BOOK-002 analytics providers (GA4, Meta).
import {Miniflare,convertV4MiniflareOptions} from 'miniflare'
import {unstable_splitSqlQuery} from 'wrangler'
import {build} from 'esbuild'
import {createHmac,randomBytes,randomUUID} from 'node:crypto'
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'

async function migrate(db,migrationHistory){
 const directory='migrations/core'
 const files=(await readdir(directory)).filter(file=>file.endsWith('.sql')).sort()
 const before=migrationHistory?.before
 const end=before===undefined?files.length:files.indexOf(before)
 assert.ok(end>=0,'Unknown migration boundary: '+before)
 if(migrationHistory)await db.prepare('CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY, name TEXT, applied_at TEXT)').run()
 for(const file of files.slice(0,end)){
  const sql=await readFile(join(directory,file),'utf8')
  const statements=unstable_splitSqlQuery(sql).map(statement=>db.prepare(statement))
  if(migrationHistory)statements.push(db.prepare('INSERT INTO d1_migrations (name,applied_at) VALUES (?,CURRENT_TIMESTAMP)').bind(file))
  await db.batch(statements)
 }
}

export async function installation({entry='tests/api/worker.ts',bindings={},stripeEdge,accountingEdge,mailEdge,origin='https://venue.example.test',peers={},clock,brandName,firstRun,migrationHistory}={}){
 const directory=await mkdtemp(join(tmpdir(),'placemat-api-'))
 const plugins=[
  ...(brandName?[{name:'brand-override',setup(b){b.onLoad({filter:/src\/branding\.json$/},()=>({contents:JSON.stringify({name:brandName,primaryColor:'#36746B'}),loader:'json'}))}}]:[]),
  ...(firstRun?[{name:'first-run-override',setup(b){b.onLoad({filter:/src\/first-run\.json$/},()=>({contents:JSON.stringify({content:firstRun}),loader:'json'}))}}]:[]),
 ]
 const bundled=await build({entryPoints:[entry],bundle:true,write:false,format:'esm',platform:'neutral',target:'es2022',external:['node:*','cloudflare:*'],plugins})
 const setup=randomBytes(32).toString('hex'),secret=randomBytes(32).toString('hex'),pepper=randomBytes(32).toString('hex'),messages=[]
 const mail=async request=>{if(mailEdge)return mailEdge(request);assert.equal(new URL(request.url).hostname,'api.resend.com');messages.push(await request.json());return Response.json({id:randomUUID()})}
 // GA4 Measurement Protocol answers 204 without confirming; Meta's Conversions API reports events_received. Tests may swap the answer.
 const analytics=[],answer={provider:async request=>new URL(request.url).hostname==='graph.facebook.com'?Response.json({events_received:1,messages:[],fbtrace_id:'edge-fake'}):new Response(null,{status:204})}
 const outbound=async request=>{
  const url=new URL(request.url)
  // A peer venue is another real installation reached through its own Worker; only the network hop is faked.
  if(peers[url.hostname])return peers[url.hostname]().mf.dispatchFetch(request)
  if(url.hostname==='api.stripe.com'){assert.ok(stripeEdge,'Stripe requests require an explicit network edge fixture');return stripeEdge(request)}
  if(url.hostname==='sandbox-quickbooks.api.intuit.com'){assert.ok(accountingEdge,'Accounting requests require an explicit network edge fixture');return accountingEdge(request)}
  if(!['www.google-analytics.com','graph.facebook.com'].includes(url.hostname))return mail(request)
  analytics.push({url:url.href,method:request.method,headers:Object.fromEntries(request.headers),body:await request.clone().json()})
  return answer.provider(request)
 }
 const setupBinding={SETUP_TOKEN:setup}
 const options=port=>({...convertV4MiniflareOptions({host:'127.0.0.1',upstream:origin,port,modules:true,script:bundled.outputFiles[0].text,compatibilityDate:'2026-09-08',compatibilityFlags:['nodejs_compat'],d1Databases:['DB'],bindings:{AUTH_LOCAL:'false',AUTH_ORIGIN:origin,OWNER_EMAIL:'owner@example.test',SESSION_SECRET:secret,HOST_PIN_PEPPER_V1:pepper,HOST_PIN_PEPPER_VERSION:'v1',...setupBinding,MAIL_PROVIDER:'resend',MAIL_FROM:'auth@example.test',MAIL_API_KEY:'test-network-edge',...bindings},outboundService:outbound}),resourcePersistencePath:directory})
 let mf=new Miniflare(options(0))
 try{
  await mf.ready
  let db=await mf.getD1Database('DB')
  await migrate(db,migrationHistory)
  let cookie=''
  const request=(path,{method='GET',body,as=cookie,headers={}}={})=>mf.dispatchFetch(origin+path,{method,redirect:'manual',headers:{origin,host:new URL(origin).host,'content-type':'application/json',...(clock?{'x-placemat-test-clock':String(clock())}:{}),...(as?{cookie:as}:{}),...headers},...(body!==undefined?{body:JSON.stringify(body)}:{})})
  const boot=await request('/auth/bootstrap',{method:'POST',body:{token:setup,displayName:'Venue owner'}});assert.equal(boot.status,303,boot.status===303?undefined:await boot.text())
  cookie=boot.headers.getSetCookie().map(v=>v.split(';')[0]).join('; ')
  const api=async(path,body,opts={})=>{const r=await request(path,{...(body===undefined?{}:{method:'POST',body}),...opts}),v=await r.json();if(opts.status)assert.equal(r.status,opts.status,JSON.stringify(v));else assert.ok(r.ok,JSON.stringify(v));return v}
  const command=async(command,payload,opts={})=>(await api('/api/commands',{command,payload},opts)).result
  const signIn=async(email,role='member',displayName)=>{
   await api('/auth/invite',{email,displayName:displayName??(role==='admin'?'Floor manager':'Host reader'),role,returnTo:'/app'},{status:202})
   const message=messages.findLast(m=>JSON.stringify(m.to).includes(email)),match=message?.text?.match(/https?:\/\/[^\s<>]+\/auth\/confirm\?token=[^\s<>]+/)?.[0]??message?.html?.match(/href="([^"]*\/auth\/confirm\?token=[^"]+)"/)?.[1]?.replaceAll('&amp;','&')
   assert.ok(match,'Invitation crosses the real mail edge')
   const link=new URL(match),confirmed=await request('/auth/confirm',{method:'POST',as:'',body:{token:link.searchParams.get('token')}});assert.equal(confirmed.status,303)
   return confirmed.headers.getSetCookie().map(v=>v.split(';')[0]).join('; ')
  }
  return {get mf(){return mf},get db(){return db},origin,cookie,request,api,command,signIn,messages,analytics,answerAnalytics(provider){answer.provider=provider},async restart({retireSetup=false}={}){
   await mf.dispose()
   if(retireSetup)delete setupBinding.SETUP_TOKEN
   mf=new Miniflare(options(0))
   await mf.ready
   db=await mf.getD1Database('DB')
  },async close(){await mf.dispose();await rm(directory,{recursive:true,force:true})}}
 }catch(error){await mf.dispose();await rm(directory,{recursive:true,force:true});throw error}
}
export async function service(h,{tables=4,seats=2,covers=8,day}={}){
 await h.command('venue.update',{name:'Cedar & Salt',timezone:'Australia/Brisbane'})
 const floor=[];for(let i=0;i<tables;i++)floor.push(await h.command('table.save',{label:`T${i+1}`,seats,x:20+i*20,y:30}))
 if (!day) {
  const date = new Date()
  date.setUTCDate(date.getUTCDate() + ((5 - date.getUTCDay() + 7) % 7 || 7))
  day = date.toISOString().slice(0,10)
 }
 const draft=await h.command('service.save',{name:'Friday dinner',startAt:day+'T08:00:00Z',endAt:day+'T12:00:00Z',turnMinutes:90,coverLimit:covers})
 const proposal=await h.command('proposal.prepare',{kind:'service.publish',plan:{serviceId:draft.id},reason:'Friday service reviewed by the venue manager'})
 await h.command('proposal.approve',{proposalId:proposal.id})
 return {floor,service:draft,startAt:draft.startAt}
}
export const publicGuest=(service,i,extra={})=>({serviceId:service.id,startAt:service.startAt,name:['Alex Rowan','Sam Patel','Morgan Lee','Jules Rivers','Taylor Quinn'][i]??`Guest ${i}`,email:`guest${i}@example.test`,partySize:2,...extra})

// Real signatures around controlled provider-edge sends; no production key is used.
export function resendDeliveryFixture(clock=Date.now){
 const key=randomBytes(32)
 return {
  bindings:{RER_INSTALLATION_ID:'synthetic-placemat-installation',MAIL_EVENT_NAMESPACE:'synthetic-placemat-mail-events',RESEND_WEBHOOK_SECRET:'whsec_'+key.toString('base64')},
  event(message,recipient,type='email.delivered',at=clock()){
   return {type,created_at:new Date(at).toISOString(),data:{email_id:message,to:Array.isArray(recipient)?recipient:[recipient]}}
  },
  async submit(h,event,eventId='synthetic-placemat-'+randomUUID(),options={}){
   const timestamp=String(Math.floor((options.signedAt??clock())/1000)),body=JSON.stringify(event)
   const signature=createHmac('sha256',key).update(eventId+'.'+timestamp+'.'+body).digest('base64')
   return h.request('/api/booking-mail/events',{method:'POST',as:'',body:options.body??event,headers:{'svix-id':eventId,'svix-timestamp':timestamp,'svix-signature':'v1,'+signature,...options.headers}})
  },
 }
}
