import assert from 'node:assert/strict'
import {chromium,expect} from '@playwright/test'
import {installation,publicGuest,service} from './api/harness.mjs'
import {browserServer} from './browser-server.mjs'

for (const width of [1440,390]) {
 const h=await installation(),transport=await browserServer(h)
 const browser=await chromium.launch({headless:true,args:['--use-mock-keychain','--password-store=basic',`--ignore-certificate-errors-spki-list=${transport.certificateSpki}`]})
 const context=await browser.newContext({viewport:{width,height:1000},ignoreHTTPSErrors:true})
 try {
  const {service:s}=await service(h)
  const {result:booking}=await h.api('/api/public/book',publicGuest(s,0),{as:'',status:201})
  await h.command('booking.status',{bookingId:booking.id,status:'seated'})
  await context.addCookies(h.cookie.split('; ').map(pair=>{
   const at=pair.indexOf('=')
   return {name:pair.slice(0,at),value:pair.slice(at+1),url:transport.origin,secure:true,sameSite:'Lax'}
  }))
  const page=await context.newPage(),errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto(transport.origin+'/setup')
  await page.getByRole('checkbox').check()
  await page.getByRole('button',{name:'Finish setup',exact:true}).click()
  await page.getByRole('link',{name:'Guests',exact:true}).click()
  await page.locator('.app-main[aria-busy=false]').waitFor()
  await page.getByRole('searchbox',{name:'Find a guest'}).fill('Alex Rowan')
  const card=page.locator('#guest-results > details'),history=card.locator('[data-check-history]')
  await card.locator(':scope > summary').click()
  await card.getByRole('button',{name:'Check history',exact:true}).click()
  await expect(history).toContainText('Lifetime net spend not recorded')
  const visit=history.locator(':scope > details')
  await visit.locator(':scope > summary').click()
  const create=visit.locator('form[data-command="check.split"]')
  async function addSplit(ref,payer) {
   await visit.getByText('Add a check split',{exact:true}).click()
   await create.getByLabel('Receipt reference').fill('Receipt 184')
   await create.getByLabel('Split reference').fill(ref)
   if(payer)await create.getByLabel('Payer').selectOption({label:'Alex Rowan'})
   await create.getByRole('button',{name:'Add check split',exact:true}).click()
   const split=visit.locator('[data-check-detail]').filter({has:page.locator('summary').filter({hasText:`Split ${ref}`})})
   await split.locator(':scope > summary').click()
   return split
  }
  async function addLine(split,kind,name,amount,category='') {
   const fields=split.locator('form[data-command="check.entry"]').filter({has:page.getByLabel('Line type')})
   await fields.getByLabel('Line type').selectOption(kind)
   await fields.getByLabel('Line description').fill(name)
   await fields.getByLabel('Category (items only)').fill(category)
   await fields.getByLabel('Line amount (USD)').fill(amount)
   await fields.getByRole('button',{name:'Add line',exact:true}).click()
   await expect(split.getByRole('listitem').filter({hasText:name})).toHaveCount(1)
  }
  const paid=await addSplit('A',true)
  await addLine(paid,'item','Halibut','40.00','Main')
  await addLine(paid,'discount','Dinner discount','5.00')
  await addLine(paid,'tip','Gratuity','8.00')
  await expect(visit).toContainText('Net visit spend $43.00')
  const other=await addSplit('B',false)
  await addLine(other,'item','Pasta','29.00','Main')
  await expect(other.locator('summary')).toContainText('Unmatched')
  await expect(visit).toContainText('Net visit spend $43.00')
  const refund=paid.locator('form[data-command="check.entry"]').filter({has:page.getByLabel('Refunded item')})
  await refund.getByLabel('Refunded item').selectOption({label:'Halibut · $35.00 remaining'})
  await expect(refund.getByLabel('Refund amount (USD)')).toHaveAttribute('max','35.00')
  await refund.getByLabel('Refund reference').fill('Refund 184-A')
  await refund.getByLabel('Refund amount (USD)').fill('12.00')
  await refund.getByRole('button',{name:'Record item refund',exact:true}).click()
  await expect(visit).toContainText('Net visit spend $31.00')
  await expect(history).toContainText('Lifetime net spend $31.00')
  await expect(paid.getByRole('listitem').filter({hasText:'Refund · Halibut · Refund 184-A'})).toHaveCount(1)
  await expect(refund.getByRole('option',{name:'Halibut · $23.00 remaining'})).toHaveCount(1)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Check history fits the viewport')
  assert.deepEqual(errors,[])
  console.log(`GUEST-005 split receipt, discount, tip, partial refund and net visit spend passed at ${width}px`)
 }finally{
  await context.close()
  await browser.close()
  await transport.close()
  await h.close()
 }
}
