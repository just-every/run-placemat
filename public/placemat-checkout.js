import {cartSummary} from './placemat-experience-options.js'
/* Recovery keeps only this tab's random checkout capability, never contact or request text. */
export function createCheckout({api,root,esc,notice,profile,formatTime,onConfirmed,onReleased,recoveryOnly}){
 const noun=profile?.bookingNoun??'reservation',heldName=profile?.bookingNoun??'table'
 const {socialLinkId}=document.body.dataset
 const key=socialLinkId?`placemat-checkout:${socialLinkId}`:'placemat-checkout'
 const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('')
 let capability,payload,expiryTimer
 // Embedded browsers may refuse web storage. The frame's own history still
 // retains its random capability across reloads, without contact or request text.
 const read=()=>{try{const value=sessionStorage.getItem(key);if(value)return JSON.parse(value)}catch{};try{return history.state?.[key]??null}catch{return null}}
 const retain=value=>{try{sessionStorage.setItem(key,JSON.stringify(value))}catch{history.replaceState({...history.state,[key]:value},'')};capability=value}
 const clear=()=>{clearInterval(expiryTimer);capability=undefined;payload=undefined;try{sessionStorage.removeItem(key)}catch{};try{if(history.state?.[key]){const state={...history.state};delete state[key];history.replaceState(state,'')}}catch{}}
 function held(view){
  clearInterval(expiryTimer)
  const location=profile&&view.hold.requiredArea?`<p>${esc(profile.areaLabel)}: ${esc(view.hold.requiredArea)}</p>`:''
  root.innerHTML=`<article class="card" aria-label="Checkout hold"><h2>${esc(heldName[0].toUpperCase()+heldName.slice(1))} held for you</h2><p>Your ${esc(heldName)} is reserved until <time>${esc(formatTime(view.hold.expiresAt))}</time>.</p><p data-hold-countdown role="status"></p><p>${profile?.singleGuest?'':esc(view.hold.partySize)+' guests · '}${esc(formatTime(view.hold.startAt))}, until ${esc(formatTime(view.hold.endAt))}.</p>${location}${cartSummary(view.hold.experienceCart,esc,true)}<p class="help">A hold is not a confirmed booking. No payment is requested before your ${esc(noun)} is saved.${payload?' Review the details, then finish the booking.':' This tab has recovered the hold. Release it to re-enter your contact and visit details.'}</p>${payload?`<button type="button" data-checkout="finish">Finish ${esc(noun)}</button> `:''}<button type="button" class="secondary" data-checkout="release">Release hold</button></article>`
  const update=()=>{const node=root.querySelector('[data-hold-countdown]');if(!node){clearInterval(expiryTimer);return}const remaining=Math.max(0,Math.ceil((Date.parse(view.hold.expiresAt)-Date.now())/1000));node.textContent=remaining?`${Math.floor(remaining/60)} min ${remaining%60} sec remaining`:'Hold expired. Release it and select a new time.';if(!remaining){root.querySelector('[data-checkout="finish"]')?.setAttribute('disabled','');clearInterval(expiryTimer)}}
  update();expiryTimer=setInterval(update,1000)
 }
 async function reserve(booking){
  if(!capability)retain({requestId:crypto.randomUUID(),token:random()})
  payload=socialLinkId?{...booking,socialLinkId}:booking
  const view=await api('/api/public/booking-holds',{...capability,booking:payload,ttlSeconds:300})
  if(view.status==='completed'){clearInterval(expiryTimer);onConfirmed(view.result);return view}
  if(view.status!=='active')throw new Error('This hold expired or was released. Release it and choose a new time.')
  return view
 }
 async function finish(booking=payload){
  if(!booking)throw new Error('Recover this hold or release it before starting a new reservation.')
  const view=await reserve(booking)
  if(view.status==='completed')return view.result
  const result=(await api('/api/public/book',{...payload,checkout:capability})).result
  clearInterval(expiryTimer);return result
 }
 async function recover(){
  capability=read();if(!capability)return false
  let view
  try{view=await api('/api/public/booking-holds/status',capability)}catch(error){if([400,404].includes(error.status)){clear();if(!recoveryOnly)notice('Previous checkout recovery is no longer available. Choose a new visit.');return false}throw error}
  if(view.status==='completed'){onConfirmed(view.result);return true}
  if(recoveryOnly){clear();return false}
  if(view.status==='active'){held(view);notice(`Your ${heldName} hold was recovered. Review its expiry before continuing.`);return true}
  clear();notice('Your previous hold expired or was released. Choose an available time.');return false
 }
 root.addEventListener('click',async event=>{
  const button=event.target.closest('[data-checkout]');if(!button||button.disabled)return
  const controls=[...root.querySelectorAll('button')];controls.forEach(b=>b.disabled=true)
  try{
   if(button.dataset.checkout==='release'){await api('/api/public/booking-holds/abandon',capability);clear();await onReleased();notice('Hold released. Choose an available time.')}
   else onConfirmed(await finish())
  }catch(error){if(socialLinkId&&error.status===410)location.reload();else notice(error.message,'error')}
  finally{controls.forEach(b=>{if(b.isConnected)b.disabled=false})}
 })
 return {finish,async review(booking){const view=await reserve(booking);if(view.status==='active'){held(view);notice(`${heldName[0].toUpperCase()+heldName.slice(1)} held. Review the details and expiry, then finish your ${noun}.`)}},recover,clear,async release(){if(!capability)return;let view;try{view=await api('/api/public/booking-holds/abandon',capability)}catch(error){if(error.status!==404)throw error;clear();return}if(view.status==='completed')return view.result;clear()}}
}
