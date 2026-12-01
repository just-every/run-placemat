import { Problem } from '../model'
import { parseCsv } from './csv'

export const guestbookFile='Guestbook CSV'
export const reservationFile='Reservations CSV'
export type ImportRow={file:string;line:number}
export type Report=(row:ImportRow,severity:'error'|'warning',code:string,message:string)=>void

const columns={
 guestId:['Guest ID','Guestbook ID','Guest Profile ID'],
 bookingId:['Reservation ID','Confirmation Number','Confirmation #'],
 firstName:['First Name','Guest First Name'],
 lastName:['Last Name','Guest Last Name'],
 name:['Name','Guest Name'],
 email:['Email','Email Address','Guest Email'],
 phone:['Phone','Phone Number','Guest Phone','Mobile Phone'],
 guestNotes:['Notes','Guest Notes'],
 reservationNotes:['Notes','Reservation Notes'],
 tags:['Tags','Guest Tags'],
 consent:['Email Opt-In','Marketing Opt-In','Email Marketing Opt-In','Email Opt In Status'],
 visits:['Visit Count','Visits','Total Visits'],
 date:['Date','Reservation Date'],
 time:['Time','Reservation Time'],
 offset:['UTC Offset'],
 service:['Service','Shift','Service Name'],
 table:['Table','Table Number','Table Numbers','Table Name','Tables'],
 covers:['Covers','Party Size'],
 status:['Status','Reservation Status'],
 venue:['Restaurant','Restaurant Name','Venue','Venue Name'],
 venueId:['Restaurant ID','Venue ID','Restaurant Number'],
}
type Column=keyof typeof columns
const requiredGuest:Column[]=['guestId']
const requiredBooking:Column[]=['bookingId','guestId','date','time','service','table','covers','status']
const guestFields:Column[]=[...requiredGuest,'firstName','lastName','name','email','phone','guestNotes','tags','consent','visits','venue','venueId']
const bookingFields:Column[]=[...requiredBooking,'offset','reservationNotes','venue','venueId']
const headerKey=(name:string)=>name.toLowerCase().replace(/[^a-z0-9]/g,'')

function readRows(csv:string,file:string,fields:Column[],required:Column[],report:Report){
 let records:ReturnType<typeof parseCsv>
 try{records=parseCsv(csv,80)}
 catch(error){if(error instanceof Problem)throw new Problem(error.status,`${file}. ${error.message}`);throw error}
 const [header,...rows]=records
 if(!header)throw new Problem(400,`${file} needs a header row.`)
 const keys=header.cells.map(headerKey),indexes=new Map<Column,number>()
 for(const field of fields){
  const aliases=columns[field],known=aliases.map(headerKey),matches=keys.flatMap((key,index)=>known.includes(key)?[index]:[])
  if(matches.length>1)throw new Problem(400,`${file} has more than one column for ${aliases[0]}.`)
  if(matches.length)indexes.set(field,matches[0])
 }
 const missing=required.filter(field=>!indexes.has(field)).map(field=>columns[field][0])
 if(file===guestbookFile&&!indexes.has('name')&&!(indexes.has('firstName')&&indexes.has('lastName')))missing.push('Name or First Name and Last Name')
 if(missing.length)throw new Problem(400,`${file} is missing ${missing.join(', ')}. See the formats in Move in.`)
 const supported=new Set(indexes.values())
 const ignored=header.cells.flatMap((label,index)=>supported.has(index)?[]:[{index,label:label.trim().slice(0,100)||`column ${index+1}` }])
 const parsed=rows.flatMap(({cells,line})=>{
  const row={file,line}
  if(cells.length!==keys.length){report(row,'error','COLUMN_COUNT',`Expected ${keys.length} fields, found ${cells.length}. Check delimiters and quotes.`);return []}
  const populated=ignored.filter(({index})=>cells[index].trim()).map(({label})=>label)
  if(populated.length)report(row,'warning','UNSUPPORTED_COLUMNS',`This row has unsupported columns (${populated.join(', ')}). Reconcile them using the original export.`)
  return [{row,get:(field:Column)=>cells[indexes.get(field)??-1]?.trim()??''}]
 })
 return {rows:parsed,total:rows.length}
}

const validId=(value:string)=>/^[\w.-]{1,100}$/.test(value)
const parts=(value:string)=>value.split(/[;|]/).map(part=>part.trim()).filter(Boolean)
const integer=(value:string)=>/^\d+$/.test(value)?Number(value):NaN
const date=(value:string)=>{
 const us=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value)
 return us?`${us[3]}-${us[1].padStart(2,'0')}-${us[2].padStart(2,'0')}`:value
}
const time=(value:string)=>{
 const clock=/^(\d{1,2}):(\d{2})(?::00)?\s*([AP]M)?$/i.exec(value)
 if(!clock)return value
 const hour=Number(clock[1])
 if(clock[3]&&(hour<1||hour>12))return value
 return String(clock[3]?hour%12+(clock[3].toUpperCase()==='PM'?12:0):hour).padStart(2,'0')+':'+clock[2]
}
const consentValues=new Map<string,'opted-in'|'opted-out'>([
 ...['yes','true','1','opted in','opt-in','opted-in','subscribed'].map(value=>[value,'opted-in'] as const),
 ...['no','false','0','opted out','opt-out','opted-out','unsubscribed'].map(value=>[value,'opted-out'] as const),
])
const active=new Set(['booked','confirmed','accepted','reserved'])
const inactive=new Set(['cancelled','canceled','no-show','no show','completed','seated','finished','deleted'])

export function readOpenTableCsv(guestbook:string,reservations:string,report:Report){
 const venueNames=new Map<string,ImportRow[]>(),venueIds=new Map<string,ImportRow[]>()
 const recordVenue=(venues:Map<string,ImportRow[]>,value:string,row:ImportRow)=>{
  if(!value)return
  const key=value.toLowerCase(),rows=venues.get(key)??[]
  rows.push(row)
  venues.set(key,rows)
 }
 const guestRows=readRows(guestbook,guestbookFile,guestFields,requiredGuest,report)
 const bookingRows=readRows(reservations,reservationFile,bookingFields,requiredBooking,report)
 if(!guestRows.total)report({file:guestbookFile,line:1},'error','EMPTY_CSV','Choose a Guestbook with guest rows.')
 const guests=guestRows.rows.map(({row,get})=>{
  recordVenue(venueNames,get('venue'),row)
  recordVenue(venueIds,get('venueId'),row)
  const splitName=[get('firstName'),get('lastName')].filter(Boolean).join(' ')
  const sourceId=get('guestId'),name=get('name')||splitName
  if(get('name')&&splitName&&name!==splitName)report(row,'warning','NAME_COLUMNS_DIFFER','Name differs from the combined First Name and Last Name. The preview uses Name.')
  const email=get('email').toLowerCase(),phone=get('phone'),notes=get('guestNotes'),tags=parts(get('tags'))
  const uniqueTags=new Set(tags.map(tag=>tag.toLowerCase())).size
  if(uniqueTags<tags.length)report(row,'warning','DUPLICATE_TAGS','Repeated tags on this row are counted once on the guest profile.')
  const consentRaw=get('consent').toLowerCase(),consentStatus=consentValues.get(consentRaw)
  const visits=get('visits'),visitCount=visits?integer(visits):undefined
  if(consentRaw&&!consentStatus&&!['unknown','not recorded','n/a'].includes(consentRaw))report(row,'warning','UNKNOWN_CONSENT','Email opt-in value is unrecognized and will stay unknown.')
  const valid=validId(sourceId)&&Boolean(name)&&name.length<=200&&email.length<=254&&(!email||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))&&phone.length<=40&&(!phone||/^[+()\d\s.-]+$/.test(phone)&&/\d/.test(phone))&&notes.length<=4000&&tags.length<=20&&tags.every(tag=>tag.length<=40)&&(visitCount===undefined||Number.isSafeInteger(visitCount))
  if(!valid)report(row,'error','INVALID_GUEST','Check the guest ID, name, contact details, notes, tags and visit count against the supported format.')
  return {row,valid,sourceId,name,email,phone,notes,tags,uniqueTags,consentStatus,visitCount}
 })
 const bookings=bookingRows.rows.map(({row,get})=>{
  recordVenue(venueNames,get('venue'),row)
  recordVenue(venueIds,get('venueId'),row)
  const sourceId=get('bookingId'),guestId=get('guestId'),localDate=date(get('date')),localTime=time(get('time')),offset=get('offset'),covers=integer(get('covers')),service=get('service'),tables=parts(get('table')),notes=get('reservationNotes')
  const sourceStatus=get('status'),status=sourceStatus.toLowerCase(),bookable=active.has(status)
  const valid=validId(sourceId)&&validId(guestId)&&Number.isInteger(covers)&&covers>0&&covers<=500&&(bookable||inactive.has(status))&&service.length<=120&&tables.length<=8&&tables.every(table=>table.length<=120)&&notes.length<=1000
  if(!valid)report(row,'error','INVALID_RESERVATION','Check the reservation ID, guest ID, covers, status, service, tables and notes against the supported format.')
  return {row,valid,sourceId,guestId,localDate,localTime,offset,covers,service,tables,bookable,sourceStatus,notes}
 })
 const mixedVenueRows=new Set([venueNames,venueIds].filter(venues=>venues.size>1).flatMap(venues=>[...venues.values()].flat()))
 for(const row of mixedVenueRows)report(row,'error','MULTIPLE_VENUES','These files identify more than one restaurant. Export or filter both CSVs for one restaurant.')
 return {guests,bookings,guestRows:guestRows.total}
}

export type SourceGuest=ReturnType<typeof readOpenTableCsv>['guests'][number]
export type SourceBooking=ReturnType<typeof readOpenTableCsv>['bookings'][number]
