// DIST-003: two local Workers with separate D1 ledgers, using the public directory and booking page.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {extname,resolve} from 'node:path'
import {expect} from '@playwright/test'
import {installation} from './api/harness.mjs'
import {runBrowserJourneys} from './browser-journeys.mjs'

export async function venueDiscoveryJourney(browser) {
 const home=await installation({origin:'https://home.example.test',peers:{'member.example.test':()=>member}})
 let member
 try{
  member=await installation({origin:'https://member.example.test',peers:{'home.example.test':()=>home}})

  const context=await browser.newContext({viewport:{width:390,height:900}}),page=await context.newPage(),errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  const venues=new Map([[home.origin,home],[member.origin,member]]),publicDir=resolve('public')
  const throughWorker=async route=>{
   const request=route.request(),url=new URL(request.url()),venue=venues.get(url.origin)
   if(!venue)return route.abort()
   const file=resolve(publicDir,'.'+url.pathname),type={'.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.webp':'image/webp'}[extname(file)]
   if(type&&file.startsWith(publicDir+'/')){
    try{return await route.fulfill({status:200,contentType:type,body:await readFile(file)})}catch{}
   }
   const body=request.postDataBuffer()
   const response=await venue.mf.dispatchFetch(request.url(),{method:request.method(),headers:{...request.headers(),host:url.host},...(body?{body}:{})})
   await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())})
  }
  await context.route('**/*',throughWorker)

  await home.command('venue.update',{name:'Harbor Noodles',timezone:'UTC'})
  await home.command('venue.discovery',{enabled:true,neighborhood:'Waterfront',cuisine:'Japanese'})
  await member.command('venue.update',{name:'Juniper Kitchen',timezone:'UTC'})
  const publish={enabled:true,neighborhood:'Old Town',cuisine:'Italian',menu:'Ricotta gnocchi\nLemon sorbet',photos:'/site/closing-768.webp'}
  await member.command('venue.discovery',publish,{as:'',status:401})
  const manager=await member.signIn('manager@example.test','admin')
  await member.command('venue.discovery',publish,{as:manager,status:403})
  await member.command('venue.discovery',publish,{headers:{origin:home.origin},status:403})
  await member.command('venue.discovery',{...publish,photos:'javascript:alert(1)'},{status:400})
  assert.equal((await member.request('/venues/profile',{as:''})).status,404)
  const {result:invite}=await home.api('/api/group/invite',{label:'Juniper Kitchen'},{status:201})
  await member.api('/api/group/join',{homeOrigin:home.origin,code:invite.code,ceiling:[]})
  const [{id:linkId}]=(await home.api('/api/group')).links
  const peerSearch='/api/public/venue-listing?'+new URLSearchParams({home:home.origin,link:linkId})
  assert.equal((await member.request(peerSearch,{as:''})).status,404)
  await page.goto(home.origin+'/book')
  await page.getByRole('link',{name:'Find a venue',exact:true}).click()
  await expect(page.getByRole('link',{name:'Harbor Noodles'})).toBeVisible()
  await expect(page.getByRole('link',{name:'Juniper Kitchen'})).toHaveCount(0)

  const owner=await browser.newContext({viewport:{width:1280,height:900}})
  await owner.addCookies(member.cookie.split('; ').map(value=>{
   const at=value.indexOf('=')
   return {name:value.slice(0,at),value:value.slice(at+1),url:member.origin,secure:true,sameSite:'Lax'}
  }))
  const ownerPage=await owner.newPage()
  await owner.route('**/*',throughWorker)
  await ownerPage.goto(member.origin+'/setup')
  await ownerPage.getByRole('checkbox').check()
  await ownerPage.getByRole('button',{name:'Finish setup',exact:true}).click()
  await ownerPage.locator('.app-main[aria-busy=false]').waitFor()
  await ownerPage.getByText('Public venue listing',{exact:true}).click()
  const settings=ownerPage.locator('[data-command="venue.discovery"]')
  await settings.getByLabel('List this venue publicly').check()
  await settings.getByLabel('Neighborhood').fill(publish.neighborhood)
  await settings.getByLabel('Cuisine').fill(publish.cuisine)
  await settings.getByLabel('Menu').fill(publish.menu)
  await settings.getByLabel('Photo URLs').fill(publish.photos)
  await settings.getByRole('button',{name:'Save public listing'}).click()
  await expect(ownerPage.getByRole('status').filter({hasText:'Saved successfully'})).toBeVisible()
  const table=await member.command('table.save',{label:'Window two',seats:2,x:20,y:20})
  const date=new Date(Date.now()+3*86400000).toISOString().slice(0,10)
  const service=await member.command('service.save',{name:'Single dinner seating',startAt:date+'T18:00:00Z',endAt:date+'T19:30:00Z',turnMinutes:90,coverLimit:8})
  const proposal=await member.command('proposal.prepare',{kind:'service.publish',plan:{serviceId:service.id},reason:'Review dinner service'})
  await member.command('proposal.approve',{proposalId:proposal.id})
  const experience={name:'Pasta tasting',menu:'Three handmade pastas',image:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ioAAAAASUVORK5CYII=',kind:'free',serviceIds:[service.id],areas:['Dining room'],ticketClasses:[{name:'Tasting menu',quantityLimit:8}],cancellationRules:'Contact the venue to cancel.',turnMinutes:90,cleanupMinutes:0,lastSeatingAt:{[service.id]:service.startAt}}
  const draft=await member.command('experience.save',experience)
  await member.command('experience.publish',{id:draft.id,version:draft.version,confirm:true})
  const unpublished=await member.command('experience.save',{...experience,name:'Unpublished tasting'})

  assert.deepEqual(await member.api(peerSearch,undefined,{as:''}),{name:'Juniper Kitchen',neighborhood:'Old Town',cuisine:'Italian'})
  const unrelatedSearch='/api/public/venue-listing?'+new URLSearchParams({home:'https://unrelated.example.test',link:linkId})
  assert.equal((await member.request(unrelatedSearch,{as:''})).status,404)
  await page.reload()
  const results=page.getByRole('region',{name:'Matching venues'})
  await expect(results.getByRole('link')).toHaveCount(2)
  await page.getByLabel('Neighborhood').fill('old town')
  await page.getByLabel('Cuisine').fill('Japanese')
  await page.getByRole('button',{name:'Search venues'}).click()
  await expect(results.getByText('No venues match your search.',{exact:false})).toBeVisible()
  await page.getByLabel('Cuisine').fill('ITALIAN')
  await page.getByRole('button',{name:'Search venues'}).click()
  await expect(results.getByRole('link')).toHaveCount(1)
  await results.getByRole('link',{name:'Juniper Kitchen'}).click()
  await expect(page.getByRole('heading',{name:'Juniper Kitchen'})).toBeVisible()
  assert.equal(new URL(page.url()).origin,member.origin)
  await expect(page.getByText('Ricotta gnocchi',{exact:false})).toBeVisible()
  await expect(page.getByRole('img',{name:'Juniper Kitchen'})).toBeVisible()
  await expect.poll(()=>page.getByRole('img',{name:'Juniper Kitchen'}).evaluate(img=>img.naturalWidth)).toBeGreaterThan(0)
  await expect(page.getByRole('heading',{name:'Pasta tasting'})).toBeVisible()
  await expect(page.getByRole('img',{name:'Pasta tasting'})).toBeVisible()
  await expect(page.getByText('Unpublished tasting')).toHaveCount(0)
  await expect(page.getByRole('region',{name:'Live availability'}).getByText('Single dinner seating',{exact:false})).toBeVisible()
  await page.setViewportSize({width:320,height:900})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  await page.setViewportSize({width:390,height:900})

  const staleLink=await context.newPage()
  await staleLink.goto(member.origin+'/book?'+new URLSearchParams({date,experienceId:unpublished.id}))
  await expect(staleLink.getByRole('alert').filter({hasText:'This experience is unavailable for online booking.'})).toBeVisible()
  await expect(staleLink.locator('[name="public-result"]')).toHaveCount(0)
  await staleLink.getByRole('button',{name:'Find available times'}).click()
  await expect(staleLink.locator('[name="public-result"] option')).toHaveCount(2)
  await staleLink.close()

  await page.getByRole('link',{name:'Find experience tables',exact:false}).click()
  await expect(page.locator('[name="date"]')).toHaveValue(date)
  await expect(page.locator('[name="experienceId"]')).toHaveValue(draft.id)
  const arrivals=page.locator('[name="public-result"]')
  await expect(arrivals.locator('option')).toHaveCount(2)
  await arrivals.selectOption({index:1})
  await page.getByLabel('Your name',{exact:true}).fill('Maya Chen')
  await page.getByLabel('Email',{exact:true}).fill('maya@example.test')
  await page.locator('[name=requestsAcknowledged]').check()
  await page.locator('[name=acknowledgedExperienceTerms]').check()
  await page.getByRole('button',{name:'Confirm booking',exact:true}).click()
  await expect(page.getByRole('heading',{name:'Booking confirmed'})).toBeVisible()
  const [booking]=(await member.api('/api/state')).state.bookings
  assert.deepEqual(booking.tableIds,[table.id])
  assert.equal(booking.experience.id,draft.id)
  assert.equal((await home.api('/api/state')).state.bookings.length,0)
  await page.getByRole('button',{name:'Make another booking'}).click()
  await page.getByRole('button',{name:'Find available times'}).click()
  await expect(page.getByText('No matching times on this date or the next seven days.',{exact:false})).toBeVisible()
  await expect(arrivals).toHaveCount(0)

  await page.goto(member.origin+'/venues/profile')
  await expect(page.getByRole('region',{name:'Live availability'}).getByText('No available times',{exact:false})).toBeVisible()
  assert.doesNotMatch(await page.locator('main').innerText(),/Maya Chen|maya@example\.test/)
  await ownerPage.reload()
  await ownerPage.locator('.app-main[aria-busy=false]').waitFor()
  await ownerPage.getByText('Public venue listing',{exact:true}).click()
  await settings.getByLabel('List this venue publicly').uncheck()
  await settings.getByRole('button',{name:'Save public listing'}).click()
  await expect(ownerPage.getByRole('status').filter({hasText:'Saved successfully'})).toBeVisible()
  assert.equal((await member.api('/api/state')).state.discovery.menu,publish.menu)
  await owner.close()
  assert.equal((await page.reload()).status(),404)
  await page.goto(home.origin+'/venues')
  await expect(results.getByRole('link')).toHaveCount(1)
  await member.command('venue.discovery',publish)
  await member.api('/api/group/leave',{})
  await page.reload()
  await expect(results.getByRole('link')).toHaveCount(1)
  const summary=await member.request(peerSearch,{as:''})
  assert.equal(summary.status,404)
  assert.deepEqual(errors,[])
  console.log('DIST-003 opt-in, venue filters, public profiles, experience booking and live inventory passed')
 }finally{

  await member?.close()
  await home.close()
 }
}

if(import.meta.main)await runBrowserJourneys(venueDiscoveryJourney)
