import {fail,text,type Actor,type State} from './model'
import {publicVenue} from './onboarding'

export type VenueDiscovery={enabled:boolean;neighborhood:string;cuisine:string;menu:string;photos:string[]}
export type VenueListing={name:string;neighborhood:string;cuisine:string;href:string}
export const venueProfilePath='/venues/profile'
export const venueListingPath='/api/public/venue-listing'

export function venuePhoto(value:string):string{
 try{
  if(/^\/(?:brand|site)\/[\w./-]+\.(?:avif|jpe?g|png|webp)$/i.test(value)&&!value.split('/').includes('..'))return value
  const url=new URL(value)
  if(url.protocol==='https:'&&!url.username&&!url.password)return url.href
 }catch{}
 return ''
}

export function saveVenueDiscovery(state:State,actor:Actor,p:Record<string,unknown>){
 if(actor.role!=='owner'||actor.agent||actor.deviceId)fail(403,'The venue owner must manage its public listing.')
 if(typeof p.enabled!=='boolean')return fail(400,'Choose whether to list this venue.')
 if(!p.enabled)return state.discovery={neighborhood:'',cuisine:'',menu:'',photos:[],...state.discovery,enabled:false}
 const menu=p.menu===undefined||typeof p.menu==='string'&&!p.menu.trim()?'':text(p.menu,'Menu',5000)
 if(p.photos!==undefined&&typeof p.photos!=='string')fail(400,'Enter one photo URL per line.')
 const photos=typeof p.photos==='string'?p.photos.split(/\r?\n/).map(line=>line.trim()).filter(Boolean):[]
 if(photos.length>6||photos.some(photo=>photo.length>2048||!venuePhoto(photo)))fail(400,'Enter up to six HTTPS photo URLs without credentials.')
 return state.discovery={enabled:true,neighborhood:text(p.neighborhood,'Neighborhood',120),cuisine:text(p.cuisine,'Cuisine',120),menu,photos:photos.map(venuePhoto)}
}

function listing(state:State){
 const profile=state.discovery
 if(!profile?.enabled)return null
 return {name:publicVenue(state.venue).name,neighborhood:profile.neighborhood,cuisine:profile.cuisine}
}

/** Verify the member still belongs to this group. Only listing fields leave its Worker. */
export async function memberVenueListing(db:D1Database,state:State,params:URLSearchParams){
 const home=params.get('home'),link=params.get('link')
 if(!home||!link)return null
 const member=await db.prepare('SELECT 1 FROM pm_group_home WHERE home_origin=? AND link_id=?').bind(home,link).first()
 return member?listing(state):null
}

export async function discoverVenues(db:D1Database,state:State,origin:string,filters:{neighborhood:string;cuisine:string}):Promise<VenueListing[]>{
 const links=(await db.prepare('SELECT id,origin FROM pm_group_links WHERE revoked_at IS NULL ORDER BY id').all<{id:string;origin:string}>()).results
 const local=listing(state)
 const peers=await Promise.all(links.map(async link=>{
  try{
   // Only group connections supply addresses. No guest query or credentials go to peer installations.
   const params=new URLSearchParams({home:origin,link:link.id})
   const response=await fetch(link.origin+venueListingPath+'?'+params,{redirect:'manual',signal:AbortSignal.timeout(3000)})
   if(!response.ok){await response.body?.cancel();return null}
   const {name,neighborhood,cuisine}=await response.json<Record<string,unknown>>()
   if(typeof name!=='string'||typeof neighborhood!=='string'||typeof cuisine!=='string'||![name,neighborhood,cuisine].every(value=>value.length>0&&value.length<=120))return null
   return {name,neighborhood,cuisine,href:link.origin+venueProfilePath}
  }catch{return null}
 }))
 const matches=(value:string,filter:string)=>value.toLowerCase().includes(filter.toLowerCase())
 return [local&&{...local,href:venueProfilePath},...peers]
  .filter((venue):venue is VenueListing=>!!venue&&matches(venue.neighborhood,filters.neighborhood)&&matches(venue.cuisine,filters.cuisine))
  .sort((a,b)=>a.name.localeCompare(b.name))
}
