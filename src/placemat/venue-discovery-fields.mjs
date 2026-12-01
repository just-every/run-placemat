export const maxVenuePhotos=6
export const maxVenuePhotoInput=2048

export function venuePhoto(value){
 if(typeof value!=='string')return ''
 if(/^\/(?:brand|site)\/[\w./-]+\.(?:avif|jpe?g|png|webp)$/i.test(value)&&!value.split('/').includes('..'))return value
 try{
  const url=new URL(value)
  if(url.protocol==='https:'&&!url.username&&!url.password)return url.href
 }catch{}
 return ''
}

export function validateVenueDiscovery(profile){
 if(profile===undefined)return
 const text=(value,max)=>typeof value==='string'&&value.trim()===value&&value.length<=max
 // URL serialization can percent-encode the owner's input. Validate the stored URL as written.
 if(!profile||typeof profile.enabled!=='boolean'||
  !text(profile.neighborhood,120)||!text(profile.cuisine,120)||!text(profile.menu,5000)||
  (profile.enabled&&(!profile.neighborhood||!profile.cuisine))||
  !Array.isArray(profile.photos)||profile.photos.length>maxVenuePhotos||
  profile.photos.some(photo=>!photo||venuePhoto(photo)!==photo)){
  throw Object.assign(new Error('Invalid public venue listing. Correct the source listing and download a fresh backup.'),{status:400})
 }
}
