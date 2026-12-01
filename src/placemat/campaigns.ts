import {fail,id,text,type Actor,type State} from './model'
import {reservationReport} from './reports'

export type Campaign = {
 id:string
 version:number
 title:string
 message:string
 createdAt:string
 attributionEndsAt:string
}

export const attributionDays=30
const campaignIdPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export function canManageCampaigns(actor:Actor){
 return !actor.agent&&!actor.deviceId&&['owner','admin'].includes(actor.role)
}

export function requireCampaignManager(actor:Actor){
 if(!canManageCampaigns(actor))fail(403,'Use a personal venue manager session to manage campaigns.')
}

export function saveCampaign(state:State,actor:Actor,payload:Record<string,unknown>,now:string):Campaign {
 requireCampaignManager(actor)
 const drafts=state.campaigns??=[]
 const previous=payload.id===undefined?undefined:drafts.find(draft=>draft.id===payload.id)??fail(404,'Campaign draft not found.')
 if(previous&&payload.version!==previous.version)fail(409,'This draft changed. Reopen it before saving your edits.')
 const draft:Campaign={
  id:previous?.id??id(),version:(previous?.version??0)+1,
  title:text(payload.title,'Campaign title',120),message:text(payload.message,'Campaign message',2000),
  createdAt:previous?.createdAt??now,
  attributionEndsAt:previous?.attributionEndsAt??new Date(Date.parse(now)+attributionDays*86400000).toISOString(),
 }
 state.campaigns=previous?drafts.map(row=>row.id===draft.id?draft:row):[...drafts,draft]
 return draft
}

export const campaignBookingPath=(draft:Campaign)=>'/book?campaign='+encodeURIComponent(draft.id)

export function campaignForLink(state:State,value:unknown):Campaign|undefined {
 if(typeof value!=='string'||!campaignIdPattern.test(value))return
 return state.campaigns?.find(draft=>draft.id===value)
}

/** A shared link is a referral for a local campaign, evaluated when checkout completes. */
export function activeCampaignId(state:State,value:unknown,now:string):string|undefined {
 const draft=campaignForLink(state,value)
 if(draft&&draft.createdAt<=now&&now<draft.attributionEndsAt)return draft.id
}

/** Reuse the reservation report's filtered population and attendance definition. */
export function campaignReport(state:State,search:URLSearchParams){
 const {summary,generatedAt}=reservationReport(state,search)
 const attributed=new Set(summary.booked.bookingIds)
 const attended=new Set(summary.attended.bookingIds)
 const conversions=new Map((state.campaigns??[]).map(draft=>[draft.id,{
  campaignId:draft.id,attributedReservations:0,attendedCovers:0,
 }]))
 for(const booking of state.bookings){
  if(booking.attribution?.door!=='campaign'||!attributed.has(booking.id))continue
  const conversion=conversions.get(booking.attribution.campaignId)
  if(!conversion)continue
  conversion.attributedReservations++
  if(attended.has(booking.id))conversion.attendedCovers+=booking.partySize
 }
 return {generatedAt,campaigns:[...conversions.values()]}
}

/** Draft copy and its audit snapshots are private to personal managers. */
export function campaignProjection(state:State,actor:Actor):State {
 if(canManageCampaigns(actor))return state
 const {campaigns,audit,...visible}=state
 return {...visible,audit:audit.filter(event=>event.action!=='campaign.save')}
}
