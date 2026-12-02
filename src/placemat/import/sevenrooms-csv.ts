import { Problem, type Booking } from '../model'
import { localResolver } from '../local-time'
import { parseCsv } from './csv'

export const sevenRoomsLimits={bytes:256*1024,rows:2500,keepEmptyRecords:true}
export const sevenRoomsBodyLimit=12*sevenRoomsLimits.bytes+32*1024

const clientFields={
 id:['Client ID','Guest ID','Profile ID'],
 name:['Name','Client Name','Guest Name','Full Name'],
 first:['First Name','Guest First Name'],
 last:['Last Name','Guest Last Name'],
 email:['Email','Email Address','Guest Email'],
 phone:['Phone','Phone Number','Mobile Phone','Mobile Number'],
 notes:['Profile Notes','Client Notes','Guest Notes'],
 tags:['Client Tags','Guest Tags','Tags'],
 marketing:['Marketing Opt In','Email Subscription Status','Marketing Email Status'],
 visits:['Visits','Total Visits'],
 vip:['VIP'],
 status:['Client Status','Profile Status'],
 venue:['Venue','Venue Name'],
}
const reservationFields={
 id:['Confirmation #','Confirmation Number','Reservation ID'],
 client:['Client ID','Guest ID','Profile ID'],
 name:['Name','Client Name','Guest Name','Full Name'],
 first:['First Name','Guest First Name'],
 last:['Last Name','Guest Last Name'],
 email:['Email','Email Address','Guest Email'],
 phone:['Phone','Phone Number','Mobile Phone','Mobile Number'],
 date:['Date','Local Date','Reservation Date'],
 time:['Time','Local Time','Reservation Time','Arrival Time'],
 offset:['UTC Offset','Offset'],
 timezone:['Time Zone','Timezone'],
 service:['Shift','Service','Shift Name'],
 bookedBy:['Booked by','Booked By Name'],
 tables:['Table(s)','Tables','Table Names'],
 covers:['Covers','Party Size','Guests'],
 status:['Status (4-tier)','Status','Reservation Status'],
 notes:['Res. notes','Reservation Notes','Notes'],
 tags:['Reservation Tags'],
 venue:['Venue','Venue Name'],
}

export type SevenRoomsEntity='clients'|'reservations'
export type SevenRoomsStatus=Booking['status']
export type SevenRoomsIssue={entity:SevenRoomsEntity;row:number;id?:string;code:string;reason:string;column?:string}
export type Report=(issue:SevenRoomsIssue)=>void
export type SevenRoomsRow={entity:SevenRoomsEntity;row:number;id:string}
export type SevenRoomsClient=SevenRoomsRow&{
 name:string;email:string;phone:string;notes:string;tags:string[];marketing?:string;visits?:number;vip:boolean
}
export type ClientIdentity=Pick<SevenRoomsClient,'id'|'name'|'email'|'phone'>
export type SevenRoomsReservation=SevenRoomsRow&{
 client:string;name:string;email:string;phone:string;date:string;at?:string;offset?:string;service:string;
 tables:string[];covers:number;status:SevenRoomsStatus;sourceStatus:string;notes:string;tags:string[];bookedBy:string
}

export const canonicalHeader=(value:string)=>value.trim().toLowerCase().replace(/[_\s-]+/g,' ')
const tagList=(value:string)=>value.split(/[,;\n]/).map(tag=>tag.trim()).filter(Boolean)
export const sourceContact=(value:string)=>value.trim().toLowerCase()
export const sourceName=(value:string)=>sourceContact(value).normalize('NFC').replace(/\s+/g,' ')
const integer=(value:string,min=0,max=Number.MAX_SAFE_INTEGER)=>/^\d+$/.test(value)&&Number(value)>=min&&Number(value)<=max?Number(value):undefined
const detail=(row:SevenRoomsRow,code:string,reason:string,column?:string):SevenRoomsIssue=>
 ({entity:row.entity,row:row.row,...row.id&&row.id.length<=160&&{id:row.id},code,reason,...column&&{column}})

export class UncarriedRow extends Error {
 constructor(readonly code:string,reason:string){super(reason)}
}
export function skip(code:string,reason:string):never{throw new UncarriedRow(code,reason)}
export function rowIssue(row:SevenRoomsRow,error:UncarriedRow){return detail(row,error.code,error.message)}

function validContact(email:string,phone:string){
 if(email&&(email.length>254||!(/^[^\s@]+@[^\s@]+\.[^\s@]+$/).test(email)))skip('INVALID_EMAIL','The email is malformed or too long.')
 if(phone&&(phone.length>80||!(/^[+()\d\s.-]+$/).test(phone)||!(/\d/).test(phone)))skip('INVALID_PHONE','The phone number is malformed or too long.')
}
function readRows<F extends string,T extends SevenRoomsRow>(
 csv:string, entity:SevenRoomsEntity, fields:Record<F,string[]>, required:F[][], mapping:unknown, venue:string,
 report:Report, convert:(get:(field:F)=>string,row:SevenRoomsRow,issue:(code:string,reason:string,field?:F)=>void)=>T,
 inspect?:(get:(field:F)=>string,row:SevenRoomsRow)=>void,
){
 const [header,...rows]=parseCsv(csv,128,sevenRoomsLimits)
 if(!header)throw new Problem(400,`Choose a SevenRooms ${entity} CSV with a header.`)
 const headings=header.cells.map(canonicalHeader)
 if(new Set(headings.filter(Boolean)).size!==headings.filter(Boolean).length)throw new Problem(400,`SevenRooms ${entity} CSV has duplicate headings.`)
 if(mapping!==undefined&&(!mapping||typeof mapping!=='object'||Array.isArray(mapping)||Object.entries(mapping).some(([key,label])=>!Object.hasOwn(fields,key)||typeof label!=='string'||!label||!headings.includes(canonicalHeader(label)))))throw new Problem(400,`Map SevenRooms ${entity} fields to headings in that CSV.`)
 const selected=mapping as Partial<Record<F,string>>|undefined
 const columns=new Map<F,number>()
 const mapped=new Set<number>()
 for(const field of Object.keys(fields) as F[]){
  const wanted=selected?.[field]
  const aliases=wanted?[canonicalHeader(wanted)]:fields[field].map(canonicalHeader)
  const matches=headings.flatMap((label,index)=>aliases.includes(label)?[index]:[])
  if(matches.length>1)throw new Problem(400,`Map ${entity}.${field} explicitly. More than one heading matches.`)
  if(matches.length===0)continue
  const [index]=matches
  if(mapped.has(index))throw new Problem(400,`The same ${entity} heading cannot map to two fields.`)
  mapped.add(index);columns.set(field,index)
 }
 for(const alternatives of required)if(!alternatives.some(field=>columns.has(field)))throw new Problem(400,`Map the SevenRooms ${entity} CSV heading for ${alternatives.join(' or ')}.`)
 const accepted:T[]=[],rejected:SevenRoomsIssue[]=[]
 for(const {cells,line} of rows){
  const value=(field:F)=>cells[columns.get(field)??-1]??''
  const get=(field:F)=>value(field).trim()
  const row={entity,row:line,id:get('id' as F)}
  const issue=(code:string,reason:string,field?:F)=>report(detail(row,code,reason,field===undefined?undefined:header.cells[columns.get(field)??-1]))
  try{
   const rowVenue=get('venue' as F)
   if(rowVenue&&sourceName(rowVenue)!==sourceName(venue))skip('OTHER_VENUE','This row belongs to a different source venue.')
   // Preserve the invalid-record diagnostic for a wholly empty CSV record.
   if(columns.has('venue' as F)&&!rowVenue&&cells.some(cell=>cell.trim()))skip('MISSING_VENUE','The venue column is blank. Confirm the source venue for this row.')
   if(cells.length!==headings.length)skip('COLUMN_COUNT','The row has a different number of fields from the header.')
   if(row.id.length>160)skip('SOURCE_ID_LIMIT','The source ID exceeds 160 characters.')
   inspect?.(get,row)
   accepted.push(convert(field=>field==='notes'?value(field):get(field),row,issue))
   cells.forEach((cell,index)=>{
    if(cell.trim()&&!mapped.has(index))report(detail(row,'UNMAPPED_FIELD','The populated source field has no mapping and was omitted.',header.cells[index]||`Column ${index+1}`))
   })
  }catch(error){
   if(!(error instanceof UncarriedRow))throw error
   rejected.push(rowIssue(row,error))
  }
 }
 return {exported:rows.length,accepted,rejected}
}

export function readSevenRoomsClients(csv:string,mapping:unknown,venue:string,report:Report){
 const identities:ClientIdentity[]=[]
 const rows=readRows<keyof typeof clientFields,SevenRoomsClient>(csv,'clients',clientFields,[['name','first','last']],mapping,venue,report,(get,row,issue):SevenRoomsClient=>{
  const status=get('status').toLowerCase()
  if(['deleted','archived','erased','inactive'].includes(status))skip('INACTIVE_CLIENT','A deleted, archived, erased or inactive guest profile stays inactive.')
  if(status&&!['active','current'].includes(status))skip('UNKNOWN_CLIENT_STATUS','This client status has no confirmed mapping.')
  const splitName=[get('first'),get('last')].filter(Boolean).join(' ')
  const name=get('name')||splitName,email=get('email'),phone=get('phone'),notes=get('notes'),tags=tagList(get('tags'))
  if(!name||name.length>200)skip('INVALID_NAME','The client name is blank or exceeds 200 characters.')
  if(splitName&&get('name')&&sourceName(splitName)!==sourceName(name))issue('SECONDARY_NAME','The full name was carried. The first and last name fields differed.','name')
  if(notes.length>4000||tags.length>20||tags.some(tag=>tag.length>40))skip('PROFILE_LIMIT','Placemat can store 4,000 characters of guest notes and 20 tags of 40 characters each.')
  validContact(email,phone)
  if(!row.id&&!email&&!phone)skip('NO_CLIENT_IDENTITY','Without a client ID, email or phone, identity cannot be reconciled safely.')
  const visits=integer(get('visits'))
  if(get('visits')&&visits===undefined)issue('INVALID_VISIT_COUNT','The source visit count is not a nonnegative whole number.','visits')
  const vipStatus=get('vip').toLowerCase(),vip=['vip','yes','y','true','1'].includes(vipStatus)
  if(vipStatus&&!vip&&!['no','n','false','0'].includes(vipStatus))issue('UNMAPPED_VIP','The source VIP value is not recognized.','vip')
  const marketing=get('marketing')
  if(marketing)issue('EMAIL_STATUS_ONLY','The source marketing status is preserved on the profile. This export does not activate email sending permission.','marketing')
  return {...row,name,email,phone,notes,tags,...marketing&&{marketing},...visits!==undefined&&{visits},vip}
 },(get,row)=>{
  // Omitted profiles still count when deciding whether a reservation contact identifies one person.
  identities.push({id:row.id,name:get('name')||[get('first'),get('last')].filter(Boolean).join(' '),email:get('email'),phone:get('phone')})
 })
 return {...rows,identities}
}

const statuses:Record<string,SevenRoomsStatus>={
 booked:'booked',confirmed:'booked',reserved:'booked',seated:'seated',complete:'completed',completed:'completed',
 canceled:'cancelled',cancelled:'cancelled','canceled and notify':'cancelled','cancelled and notify':'cancelled','no show':'no-show','no-show':'no-show',noshow:'no-show',
}
function reservationDate(value:string){
 const us=/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(value)
 const iso=us?`${us[3].length===2?'20':''}${us[3]}-${us[1].padStart(2,'0')}-${us[2].padStart(2,'0')}`:value
 const parsed=new Date(iso+'T00:00:00Z')
 if(!/^\d{4}-\d{2}-\d{2}$/.test(iso)||!Number.isFinite(+parsed)||parsed.toISOString().slice(0,10)!==iso)skip('INVALID_DATE','The reservation date is not a valid ISO or US report date.')
 return iso
}
function reservationTime(value:string){
 const us=/^(\d{1,2}):([0-5]\d)\s*([AP]M)$/i.exec(value)
 if(us&&Number(us[1])>=1&&Number(us[1])<=12)return `${String(Number(us[1])%12+(us[3].toUpperCase()==='PM'?12:0)).padStart(2,'0')}:${us[2]}`
 if(/^\d:\d{2}$/.test(value))return value.padStart(5,'0')
 return value
}
export function readSevenRoomsReservations(csv:string,mapping:unknown,venue:string,timezone:string,report:Report){
 const resolve=localResolver(timezone)
 return readRows<keyof typeof reservationFields,SevenRoomsReservation>(csv,'reservations',reservationFields,[['id'],['date'],['covers'],['status'],['client','email','phone']],mapping,venue,report,(get,row,issue):SevenRoomsReservation=>{
  if(!row.id)skip('NO_RESERVATION_ID','The reservation has no confirmation number or stable reservation ID.')
  const sourceStatus=get('status'),status=Object.hasOwn(statuses,sourceStatus.toLowerCase())?statuses[sourceStatus.toLowerCase()]:undefined
  if(!status)skip('UNMAPPED_RESERVATION_STATUS','This status cannot be represented as a Placemat booking or terminal visit.')
  const covers=integer(get('covers'),1,500)
  if(covers===undefined)skip('INVALID_COVERS','The cover count must be a whole number from 1 to 500.')
  const date=reservationDate(get('date')),time=get('time'),zone=get('timezone'),offset=get('offset')
  if(zone&&zone!==timezone)skip('TIMEZONE_MISMATCH','The reported timezone differs from the configured venue timezone.')
  if(!time&&offset)skip('MISSING_TIME','A source UTC offset requires a reservation time.')
  let resolved
  if(time){
   try{resolved=resolve(date,reservationTime(time),offset||undefined)}
   catch(error){if(!(error instanceof Problem))throw error;skip('INVALID_LOCAL_TIME',error.message)}
  }
  if(!resolved&&['booked','seated'].includes(status))skip('MISSING_TIME','A live reservation needs its original arrival time.')
  const name=get('name')||[get('first'),get('last')].filter(Boolean).join(' '),email=get('email'),phone=get('phone')
  if(get('name')&&(get('first')||get('last'))&&sourceName(get('name'))!==sourceName([get('first'),get('last')].filter(Boolean).join(' ')))issue('SECONDARY_NAME','The report lists inconsistent name fields.','name')
  validContact(email,phone)
  const notes=get('notes'),tags=tagList(get('tags')),tables=tagList(get('tables'))
  if(notes.length>4000||tags.length>50||tables.length>20)skip('RESERVATION_LIMIT','The notes, tags or table list exceeds the supported reservation size.')
  return {...row,client:get('client'),name,email,phone,date,...resolved,service:get('service'),tables,covers,status,sourceStatus,notes,tags,bookedBy:get('bookedBy')}
 })
}
