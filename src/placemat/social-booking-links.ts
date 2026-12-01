import {fail,id,text,type Actor,type State} from './model'

export type SocialChannel = 'instagram'|'facebook'
export type SocialBookingLink = {id:string;channel:SocialChannel;campaign:string;createdAt:string;revokedAt?:string}
export type SocialBookingAttribution = {door:'social-link';linkId:string;channel:SocialChannel;campaign:string}

export function activeSocialBookingLink(state:State,linkId:unknown){
 return state.socialBookingLinks?.find(link=>link.id===linkId&&!link.revokedAt)
}

export function socialBookingAttribution(state:State,linkId:unknown,embedOrigin:unknown):SocialBookingAttribution|undefined{
 if(linkId===undefined)return
 if(embedOrigin)fail(400,'Open the social booking link in its own tab to continue.')
 const link=activeSocialBookingLink(state,linkId)
 if(!link)return fail(409,'This social booking link is no longer available. Open the venue’s direct booking page at /book.')
 return {door:'social-link',linkId:link.id,channel:link.channel,campaign:link.campaign}
}

export function changeSocialBookingLink(state:State,actor:Actor,command:'social-link.create'|'social-link.revoke',payload:{channel?:unknown;campaign?:unknown;id?:unknown},now:string){
 if(actor.role!=='owner'||actor.agent||actor.deviceId)fail(403,'The venue owner manages social booking links.')
 if(command==='social-link.revoke'){
  const link=state.socialBookingLinks?.find(link=>link.id===payload.id)
  if(!link)return fail(404,'Social booking link not found.')
  if(link.revokedAt)fail(409,'This social booking link is already revoked.')
  link.revokedAt=now
  return link
 }
 const {channel}=payload
 if(channel!=='instagram'&&channel!=='facebook')return fail(400,'Choose Instagram or Facebook.')
 const link:SocialBookingLink={id:id(),channel,campaign:text(payload.campaign,'Campaign',80),createdAt:now}
 state.socialBookingLinks??=[]
 state.socialBookingLinks.push(link)
 return link
}
