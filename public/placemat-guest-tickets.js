const root=document.querySelector('#guest-experience-tickets'),notice=document.querySelector('#notice')
const token=location.hash.slice(1)
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]))

function message(text,error=false){
 notice.textContent=text
 notice.setAttribute('role',error?'alert':'status')
}

async function request(action,details={}){
 const response=await fetch('/api/public/experience-tickets/'+action,{
  method:'POST',credentials:'omit',headers:{'content-type':'application/json'},
  body:JSON.stringify({token,...details}),
 })
 const result=await response.json()
 if(!response.ok)throw Error(result.error)
 return result
}

function render(view){
 const arrival=new Intl.DateTimeFormat('en-US',{timeZone:view.timezone,dateStyle:'long',timeStyle:'short'}).format(new Date(view.startAt))
 root.innerHTML=`<article class="card"><h2>${esc(view.experience)}</h2><p>${esc(arrival)}</p>
  <p>Booking reference <code>${esc(view.bookingId)}</code></p>
  <p>Keep this page’s link private. Share the booking reference and the individual ticket reference with each attendee for check-in.</p>
  ${view.canTransfer?'':'<p>Transfers close when the party starts arriving or at the scheduled arrival time.</p>'}</article>
  ${view.tickets.map(ticket=>`<article class="card"><h3>Ticket ${ticket.number} · ${esc(ticket.attendeeName||(ticket.number===1?'Purchaser':`Guest ${ticket.number}`))}</h3>
  ${ticket.checkedInAt?'<p>Checked in</p>':`<label>Ticket ${ticket.number} reference<input type="text" readonly value="${esc(ticket.reference)}"></label>
  ${view.canTransfer?`<details><summary>Transfer ticket ${ticket.number}</summary>
    <form data-ticket-transfer="${esc(ticket.reference)}"><label>New attendee name<input name="attendeeName" required maxlength="120"></label>
    <p>The recipient needs the new reference. The previous reference stops working when you transfer this ticket.</p>
    <button type="submit">Confirm transfer</button></form></details>`:''}`}</article>`).join('')}`
}

root.addEventListener('submit',async event=>{
 const form=event.target.closest('[data-ticket-transfer]')
 if(!form)return
 event.preventDefault()
 if(root.inert)return
 root.inert=true
 try{
  const view=await request('transfer',{reference:form.dataset.ticketTransfer,attendeeName:new FormData(form).get('attendeeName')})
  render(view)
  message('Ticket transferred. Share its new reference with the attendee.')
 }catch(error){message(error.message,true)}
 finally{root.inert=false}
})

request('status').then(view=>{render(view);message('')}).catch(error=>message(error.message,true))
