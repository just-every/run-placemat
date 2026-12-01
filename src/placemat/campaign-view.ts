import {fontHead} from '../base/font-head'
import {themeFrame} from '../base/theme-frame'
import branding from '../branding.json'
import {attributionDays,campaignBookingPath} from './campaigns'
import {fail,type Actor,type State} from './model'
import {publicVenue} from './onboarding'

const esc=(value:unknown)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!))

export async function campaignPage(request:Request,origin:string,state:State,actor:Actor){
 const params=new URL(request.url).searchParams,drafts=state.campaigns??[]
 const selected=params.get('draft')
 const draft=selected===null?undefined:drafts.find(row=>row.id===selected)??fail(404,'Campaign draft not found.')
 const venue=publicVenue(state.venue)
 const frame=await themeFrame({href:'/rer-theme.css',productName:branding.name,accentColor:branding.primaryColor})
 const format=new Intl.DateTimeFormat('en-US',{timeZone:venue.timezone,dateStyle:'medium',timeStyle:'short'})
 const scope=actor.role==='owner'?undefined:state.reportScopes?.[actor.id]
 const services=state.services.filter(service=>!scope||scope.includes(service.id))
 const link=draft?new URL(campaignBookingPath(draft),origin).href:''
 const saved=drafts.length?`<ul>${drafts.slice().reverse().map(row=>`<li><a href="/campaigns?draft=${encodeURIComponent(row.id)}"${row.id===selected?' aria-current="page"':''}>${esc(row.title)}</a></li>`).join('')}</ul>`:'<p>No campaign drafts yet.</p>'
 const share=draft?`<section aria-labelledby="campaign-link-heading">
   <h2 id="campaign-link-heading">Share booking link</h2>
   <label>Booking link<input id="campaign-link" value="${esc(link)}" readonly></label>
   <p><button type="button" class="secondary" id="copy-campaign-link">Copy link</button></p>
   <p class="help">Bookings made through this link count from ${esc(format.format(new Date(draft.createdAt)))} until ${esc(format.format(new Date(draft.attributionEndsAt)))} (${esc(venue.timezone)}). The link still opens booking after that time.</p>
 </section>`:`<p class="help">Save the draft to create a shareable booking link with a ${attributionDays}-day attribution window.</p>`
 const conversions=draft?`<section class="panel" aria-labelledby="campaign-conversions-heading">
   <h2 id="campaign-conversions-heading">Booking conversions</h2>
   <p>Attributed reservations count every completed booking through the link, including later cancellations. Attended covers count guests on seated or completed reservations.</p>
   ${scope&&!services.length?'<p>No service reports are assigned to your account.</p>':`<form id="campaign-report">
     <label>Service<select name="serviceId">${scope?'':'<option value="">All services</option>'}${services.map(service=>`<option value="${esc(service.id)}">${esc(service.name)} · ${esc(format.format(new Date(service.startAt)))}</option>`).join('')}</select></label>
     <button type="submit" class="secondary">Refresh conversions</button>
   </form>
   <div id="campaign-totals" role="status"><dl><dt>Attributed reservations</dt><dd id="attributed-reservations">—</dd><dt>Attended covers</dt><dd id="attended-covers">—</dd></dl><p id="campaign-report-status"></p></div>`}
 </section>`:''
 const content=`<nav aria-label="Operations"><a href="/app">Back to operations</a></nav>
 <h1>Campaigns</h1>
 <section class="panel" aria-labelledby="campaign-list-heading">
  <div class="split-heading"><h2 id="campaign-list-heading">Campaign drafts</h2><a href="/campaigns">New draft</a></div>
  ${saved}
 </section>
 <section class="panel" aria-labelledby="campaign-editor-heading">
  <h2 id="campaign-editor-heading">${draft?'Edit campaign draft':'New campaign draft'}</h2>
  <p id="notice" role="status"></p>
  <form id="campaign-editor" data-campaign-id="${esc(draft?.id)}" data-version="${esc(draft?.version)}">
   <label>Campaign title<input name="title" value="${esc(draft?.title)}" required maxlength="120"></label>
   <label>Campaign message<textarea name="message" required maxlength="2000">
${esc(draft?.message)}</textarea></label>
   <button type="submit">Save draft</button>
  </form>
  <article class="booking-confirmation campaign-preview" aria-labelledby="campaign-preview-heading">
   <h3 id="campaign-preview-heading">Branded preview</h3>
   ${venue.logo?`<img src="${esc(venue.logo)}" alt="" width="80" height="80">`:''}
   <p><strong>${esc(venue.name)}</strong></p>
   <h4 id="campaign-preview-title">${esc(draft?.title??'Campaign title')}</h4>
   <p id="campaign-preview-message">${esc(draft?.message??'Your campaign message')}</p>
   ${draft?`<a href="${esc(campaignBookingPath(draft))}">Book a table</a>`:'<span class="muted">Book a table</span>'}
  </article>
  ${share}
 </section>${conversions}`
 return new Response(request.method==='HEAD'?null:`<!doctype html><html lang="en"${frame.htmlClass}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Campaigns · ${esc(branding.name)}</title>${fontHead}${frame.head}<link rel="stylesheet" href="/placemat.css"><script src="/placemat-campaigns.js" defer></script></head><body data-page="campaigns"><main class="booking-shell">${content}</main></body></html>`,{headers:{
  'content-type':'text/html; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer',
  'content-security-policy':`default-src 'self'; script-src 'self'; ${frame.policy.replace("img-src 'self'","img-src 'self' data:")}; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`,
 }})
}
