import {normalizedGuestPhone} from './guests'
import {fail} from './model'
import {hash} from './store'

const purposes=['reservation','marketing'] as const
type Purpose=typeof purposes[number]
type Permission={purpose:Purpose;withdrawn_at:string|null;historical:number}
type Status='granted'|'withdrawn'|'unrecorded'
type ReviewRow=[profileId:string,guestId:string,phone:string,purpose:Purpose,withdrawnAt:string|null,historical:number]
const scopedGuests=`SELECT id FROM pm_guests
 WHERE COALESCE(json_extract(data,'$.mergedInto'),id)=(SELECT id FROM sms_subject)
 AND COALESCE(json_extract(data,'$.erased'),0)=0`

const linkToken=(bookingId:string,checkoutToken?:string)=>checkoutToken
 ? hash('placemat-sms-preferences:'+bookingId+':'+checkoutToken)
 : Promise.resolve(Array.from(crypto.getRandomValues(new Uint8Array(32)),byte=>byte.toString(16).padStart(2,'0')).join(''))
const linkPath=(token:string)=>'/sms-preferences#'+new URLSearchParams({token})

export async function bookingSmsChoices(db:D1Database,p:Record<string,unknown>,booking:{id:string;guestId:string;createdAt:string},contactGuestId:string,checkoutToken?:string){
 for(const field of ['reservationSmsConsent','marketingSmsConsent']){
  if(p[field]!==undefined&&typeof p[field]!=='boolean')fail(400,'SMS choices must be true or false.')
 }
 const selected=purposes.filter(purpose=>p[purpose==='reservation'?'reservationSmsConsent':'marketingSmsConsent']===true)
 if(!selected.length)return {statements:[]}
 const raw=typeof p.phone==='string'?p.phone.trim():''
 const phone=/^\+?[\d(). -]+$/.test(raw)?normalizedGuestPhone(raw):''
 if(!/^\+1[2-9][0-9]{2}[2-9][0-9]{6}$/.test(phone)||(raw.startsWith('+')&&raw.replace(/\D/g,'').length!==11))fail(400,'Enter a valid US phone number to receive texts.')
 const token=await linkToken(booking.id,checkoutToken)
 const statements=selected.map(purpose=>db.prepare(`INSERT INTO pm_guest_sms_permissions(guest_id,phone,purpose,booking_id,granted_at,policy)
 VALUES(?,?,?,?,?,'booking-sms-v1')
 ON CONFLICT(guest_id,phone,purpose) DO UPDATE SET booking_id=excluded.booking_id,granted_at=excluded.granted_at,historical=0
 WHERE pm_guest_sms_permissions.historical=1 AND pm_guest_sms_permissions.withdrawn_at IS NULL`)
 .bind(contactGuestId,phone,purpose,booking.id,booking.createdAt))
 statements.push(
  preserveSmsWithdrawals(db,booking.guestId,booking.createdAt),
  db.prepare('INSERT INTO pm_guest_sms_links(token_hash,booking_id,guest_id,phone) VALUES(?,?,?,?)')
   .bind(await hash(token),booking.id,contactGuestId,phone),
 )
 return {statements,url:linkPath(token)}
}

/** A checkout can reconstruct its separate preferences capability from the existing checkout secret. */
export async function recoveredSmsLink(db:D1Database,bookingId:string,checkoutToken:string){
 const token=await linkToken(bookingId,checkoutToken)
 const legacyToken=await hash('placemat-sms-preferences:'+checkoutToken)
 const [current,legacy]=await Promise.all([hash(token),hash(legacyToken)])
 const row=await db.prepare('SELECT token_hash FROM pm_guest_sms_links WHERE booking_id=? AND token_hash IN (?,?)')
  .bind(bookingId,current,legacy).first<{token_hash:string}>()
 return row?linkPath(row.token_hash===current?token:legacyToken):undefined
}

/** Run after a merge's guest writes, or after a new grant. A shared exact number keeps any existing withdrawal. */
export function preserveSmsWithdrawals(db:D1Database,survivorId:string,at:string){
 return db.prepare(`WITH sms_subject(id) AS (VALUES (?)), scope AS (${scopedGuests})
 UPDATE pm_guest_sms_permissions AS permission SET withdrawn_at=?,withdrawal_source='guest-merge'
 WHERE permission.guest_id IN (SELECT id FROM scope) AND permission.withdrawn_at IS NULL
 AND EXISTS(SELECT 1 FROM pm_guest_sms_permissions AS prior
  WHERE prior.guest_id IN (SELECT id FROM scope) AND prior.phone=permission.phone
  AND prior.purpose=permission.purpose AND prior.withdrawn_at IS NOT NULL)`).bind(survivorId,at)
}

const permissionStatus=(row:Permission|undefined):Status=>row?.withdrawn_at?'withdrawn':row&&row.historical===0?'granted':'unrecorded'
const linkError=()=>fail(404,'This text preferences link is unavailable.')
export async function smsPreferences(db:D1Database,p:Record<string,unknown>,withdraw:boolean){
 if(typeof p.token!=='string'||!/^[a-f0-9]{64}$/.test(p.token))return linkError()
 const digest=await hash(p.token)
 if(withdraw){
  if(!purposes.includes(p.purpose as Purpose))fail(400,'Choose which texts to stop.')
  // Resolve link custody and current aliases inside the write to fence erasure and merges.
  await db.prepare(`WITH link AS (
   SELECT l.phone,COALESCE(json_extract(g.data,'$.mergedInto'),g.id) AS survivor
   FROM pm_guest_sms_links l JOIN pm_guests g ON g.id=l.guest_id
   JOIN pm_guest_sms_permissions p ON p.guest_id=l.guest_id AND p.phone=l.phone
   WHERE l.token_hash=? AND p.purpose=? AND COALESCE(json_extract(g.data,'$.erased'),0)=0
  ), sms_subject(id) AS (SELECT survivor FROM link)
  UPDATE pm_guest_sms_permissions SET withdrawn_at=?,withdrawal_source='guest-preferences'
  WHERE guest_id IN (${scopedGuests})
  AND phone=(SELECT phone FROM link) AND purpose=? AND withdrawn_at IS NULL`)
   .bind(digest,String(p.purpose),new Date().toISOString(),String(p.purpose)).run()
 }
 const rows=(await db.prepare(`SELECT link.phone,p.purpose,p.withdrawn_at,p.historical
 FROM pm_guest_sms_links link JOIN pm_guest_sms_permissions p ON p.guest_id=link.guest_id AND p.phone=link.phone
 JOIN pm_guests guest ON guest.id=link.guest_id
 WHERE link.token_hash=? AND COALESCE(json_extract(guest.data,'$.erased'),0)=0`).bind(digest).all<Permission&{phone:string}>()).results
 if(!rows.length)return linkError()
 const status=(purpose:Purpose)=>permissionStatus(rows.find(row=>row.purpose===purpose))
 return {phoneEnding:rows[0].phone.slice(-4),reservation:status('reservation'),marketing:status('marketing')}
}

export async function guestSmsEvidence(db:D1Database,guestId:string){
 return (await db.prepare(`SELECT phone,purpose,booking_id,granted_at,policy,withdrawn_at,withdrawal_source,historical
 FROM pm_guest_sms_permissions WHERE guest_id=? ORDER BY phone,purpose`).bind(guestId).all()).results
}

const profilesSql=`SELECT COALESCE(json_extract(g.data,'$.mergedInto'),g.id) AS profile_id,
 g.id AS guest_id, p.phone, p.purpose, p.withdrawn_at, p.historical
 FROM pm_guest_sms_permissions p JOIN pm_guests g ON g.id=p.guest_id
 WHERE COALESCE(json_extract(g.data,'$.mergedInto'),g.id) IN`

export async function guestSmsSummaries(db:D1Database,guestIds:string[]){
 const summaries=new Map<string,{phone:string;purpose:Purpose;status:Status;mergedContact:boolean}[]>()
 if(!guestIds.length)return summaries
 const rows=(await db.prepare(`${profilesSql} (SELECT value FROM json_each(?))
 ORDER BY profile_id,p.phone,g.id,p.purpose`).bind(JSON.stringify(guestIds)).all<Permission&{profile_id:string;guest_id:string;phone:string}>()).results
 for(const row of rows){
  const entries=summaries.get(row.profile_id)??[]
  entries.push({phone:row.phone,purpose:row.purpose,status:permissionStatus(row),mergedContact:row.guest_id!==row.profile_id})
  summaries.set(row.profile_id,entries)
 }
 return summaries
}

// Compare the ordered consent facts again inside the same write batch as the merge.
const mergeSnapshot=`SELECT json_group_array(json_array(profile_id,guest_id,phone,purpose,withdrawn_at,historical)) AS snapshot
 FROM (${profilesSql} (?,?) ORDER BY profile_id,guest_id,phone,purpose)`

export async function smsMergeReview(db:D1Database,guestId:string,duplicateId:string){
 const snapshot=(await db.prepare(mergeSnapshot).bind(guestId,duplicateId).first<string>('snapshot'))!
 const rows:ReviewRow[]=JSON.parse(snapshot)
 const withdrawals=new Set(rows.filter(row=>row[4]!==null).map(row=>row[2]+':'+row[3]))
 const permissions=rows.map(([profileId,,phone,purpose,withdrawn_at,historical])=>{
  const status=permissionStatus({purpose,withdrawn_at,historical})
  return {profileId,phone,purpose,status,afterStatus:withdrawals.has(phone+':'+purpose)?'withdrawn':status}
 })
 return {snapshot,permissions}
}

export function guardSmsMerge(db:D1Database,guestId:string,duplicateId:string,snapshot:string){
 return db.prepare(`INSERT INTO pm_assertions(ok) SELECT CASE WHEN (${mergeSnapshot})=? THEN 1 ELSE 0 END`).bind(guestId,duplicateId,snapshot)
}
