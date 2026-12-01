const editor=document.querySelector('#campaign-editor')
const notice=document.querySelector('#notice')
const {campaignId,version}=editor.dataset

async function api(path,body){
 const response=await fetch(path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})
 const result=await response.json()
 if(!response.ok)throw new Error(result.error||'The request failed. Try again.')
 return result
}

editor.addEventListener('input',()=>{
 document.querySelector('#campaign-preview-title').textContent=editor.elements.title.value.trim()||'Campaign title'
 document.querySelector('#campaign-preview-message').textContent=editor.elements.message.value.trim()||'Your campaign message'
})

editor.addEventListener('submit',async event=>{
 event.preventDefault()
 const button=event.submitter
 button.disabled=true
 notice.textContent='Saving draft…'
 try{
  const copy=Object.fromEntries(new FormData(editor))
  const payload=campaignId?{...copy,id:campaignId,version:Number(version)}:copy
  const {result}=await api('/api/commands',{command:'campaign.save',payload})
  location.assign('/campaigns?draft='+encodeURIComponent(result.id))
 }catch(error){
  notice.textContent=error.message
  button.disabled=false
 }
})

document.querySelector('#copy-campaign-link')?.addEventListener('click',async()=>{
 const field=document.querySelector('#campaign-link')
 try{
  await navigator.clipboard.writeText(field.value)
  notice.textContent='Booking link copied.'
 }catch{
  field.focus()
  field.select()
 }
})

const report=document.querySelector('#campaign-report')
async function refreshConversions(){
 const service=report.elements.serviceId
 const submit=report.querySelector('button')
 const status=document.querySelector('#campaign-report-status')
 const reservations=document.querySelector('#attributed-reservations')
 const covers=document.querySelector('#attended-covers')
 const query=new URLSearchParams(service.value?{serviceId:service.value}:{})
 submit.disabled=service.disabled=true
 reservations.textContent=covers.textContent='—'
 status.textContent='Loading conversions…'
 try{
  const {campaigns}=await api('/api/reports/campaigns?'+query)
  const conversion=campaigns.find(row=>row.campaignId===campaignId)
  if(!conversion)throw new Error('This draft is unavailable. Reopen the campaign editor.')
  reservations.textContent=conversion.attributedReservations
  covers.textContent=conversion.attendedCovers
  status.textContent=''
 }catch(error){
  status.textContent=error.message
 }finally{
  submit.disabled=service.disabled=false
 }
}

if(report){
 report.addEventListener('submit',event=>{event.preventDefault();void refreshConversions()})
 void refreshConversions()
}
