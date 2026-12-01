import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {extname,resolve} from 'node:path'
import {chromium,expect} from '@playwright/test'
import {installation,publicGuest} from './api/harness.mjs'

const controlStart='2030-11-06T18:00:00.000Z',trialStart='2030-11-07T18:00:00.000Z'
const after=(start,minutes)=>new Date(Date.parse(start)+minutes*60_000).toISOString()
const browser=await chromium.launch({headless:true})
try{
 for(const width of [1440,390]){
  let now=Date.parse(after(controlStart,-60))
  const h=await installation({entry:'tests/api/clock-worker.mjs',clock:()=>now})
  const context=await browser.newContext({viewport:{width,height:900}})
  try{
   await h.command('venue.update',{name:'Cedar & Salt',timezone:'America/New_York'})
   for(const [i,x] of [20,40,60].entries())await h.command('table.save',{label:`T${i+1}`,seats:4,x,y:30})
   async function publish(name,startAt){
    const service=await h.command('service.save',{name,startAt,endAt:after(startAt,120),turnMinutes:30,coverLimit:20})
    const p=await h.command('proposal.prepare',{kind:'service.publish',plan:{serviceId:service.id},reason:'Publish seating and service hours'})
    await h.command('proposal.approve',{proposalId:p.id})
    return service
   }
   const control=await publish('Control dinner',controlStart),trial=await publish('Trial dinner',trialStart)
   const booking=(await h.api('/api/public/book',publicGuest(trial,0),{as:'',status:201})).result
   now=Date.parse(controlStart)
   const controlBooking=await h.command('booking.walkin',publicGuest(control,1))
   now=Date.parse(after(controlStart,40))
   await h.command('booking.stage',{bookingId:controlBooking.id,stage:'completed'})
   await h.command('booking.stage',{bookingId:controlBooking.id,stage:'ready'})
   now=Date.parse(after(controlStart,121))
   await context.addCookies(h.cookie.split('; ').map(value=>{
    const at=value.indexOf('=')
    return {name:value.slice(0,at),value:value.slice(at+1),url:h.origin,secure:true,sameSite:'Lax'}
   }))
   await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url())
    if(url.origin!==h.origin){await route.abort();return}
    const file=resolve('public','.'+url.pathname),ext=extname(file)
    if(file.startsWith(resolve('public')+'/')&&ext){
     const body=await readFile(file).catch(()=>null)
     if(body){await route.fulfill({contentType:{'.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2'}[ext]||'application/octet-stream',body});return}
    }
    const body=req.postDataBuffer()
    const response=await h.mf.dispatchFetch(req.url(),{method:req.method(),headers:{...req.headers(),host:url.host,'x-placemat-test-clock':String(now)},...(body?{body}:{})})
    await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())})
   })
   const page=await context.newPage(),errors=[]
   page.on('pageerror',error=>errors.push(error.message))
   await page.goto(h.origin+'/setup')
   await page.getByRole('checkbox').check()
   await page.getByRole('button',{name:'Finish setup',exact:true}).click()
   await page.getByRole('heading',{name:'Cedar & Salt',exact:true}).waitFor()
   await page.getByRole('link',{name:'Services & tables',exact:true}).click()
   const region=page.getByRole('region',{name:'Pacing trials',exact:true})
   await region.getByText('Prepare a pacing trial',{exact:true}).click()
   await region.getByLabel('Trial services',{exact:true}).selectOption(trial.id)
   await region.getByLabel('Control services',{exact:true}).selectOption(control.id)
   await region.getByLabel('Temporary arrival covers per interval',{exact:true}).fill('2')
   await region.getByLabel('Reason for trial',{exact:true}).fill('Measure the effect of smaller arrival groups')
   await region.getByRole('button',{name:'Prepare for approval',exact:true}).click()
   const proposal=page.locator('#approvals-content article').filter({has:page.getByRole('heading',{name:'Approve a pacing trial',exact:true})})
   await expect(proposal).toContainText('500 → 2 covers per 30 minutes')
   await expect(proposal).toContainText('Control dinner')
   await proposal.getByRole('button',{name:'Approve plan',exact:true}).click()
   await expect(page.getByRole('status').filter({hasText:'Plan approved and applied'})).toBeVisible()
   await h.api('/api/public/book',publicGuest(trial,2),{as:'',status:409})
   now=Date.parse(trialStart)
   await h.command('booking.stage',{bookingId:booking.id,stage:'seated'})
   now=Date.parse(after(trialStart,20))
   await page.getByRole('link',{name:'Services & tables',exact:true}).click()
   await region.getByRole('button',{name:'Stop pacing trial',exact:true}).click()
   await expect(page.getByRole('status').filter({hasText:'Pacing trial stopped'})).toBeVisible()
   const comparison=region.getByRole('region',{name:'Pacing trial comparison'})
   await expect(comparison.getByRole('row').filter({hasText:'Attended covers'}).getByRole('cell')).toHaveText(['2 across 1 party','2 across 1 party'])
   await expect(comparison).toContainText('Recorded kitchen-cap exceptions')
   await expect(region).toContainText('Differences are observational')
   assert.equal(await region.getByRole('button',{name:'Stop pacing trial',exact:true}).count(),0)
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Pacing trial fits the viewport')
   const next=await publish('Next trial dinner',after(trialStart,1440))
   await page.getByRole('link',{name:'Approvals & reminders',exact:true}).click()
   const reason='Review a pacing proposal prepared in another session'
   await h.command('proposal.prepare',{kind:'pacing.trial',plan:{serviceIds:[next.id],controlServiceIds:[control.id],arrivalCovers:3},reason})
   await expect(page.locator('#approvals-content article').filter({hasText:reason}).getByRole('button',{name:'Approve plan',exact:true})).toBeVisible({timeout:12000})
   assert.deepEqual(errors,[])
   console.log(`AGENT-008 manager preparation, approval, comparison and stop passed at ${width}px`)
  }finally{await context.unrouteAll({behavior:'wait'});await context.close();await h.close()}
 }
}finally{await browser.close()}
