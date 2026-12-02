import { Problem } from '../model'

export const CSV_LIMIT=64*1024
export const ROW_LIMIT=100
export const TABLEIN_HEADER=['guest_id','name','email','phone','notes','visit_date','party_size','visit_status']

export type CsvRow = { cells: string[]; line: number }

/** Bounded RFC 4180 parser: quoted commas/newlines and doubled quotes are accepted. */
export function parseCsv(csv:string,maxColumns=128,limits:{bytes:number;rows:number;keepEmptyRecords?:boolean}={bytes:CSV_LIMIT,rows:ROW_LIMIT}):CsvRow[] {
 if(new TextEncoder().encode(csv).length>limits.bytes) throw new Problem(413,`CSV exceeds ${limits.bytes/1024} KiB.`)
 if(csv.includes('\0')) throw new Problem(400,'CSV contains a NUL character.')
 const text=csv.charCodeAt(0)===0xfeff?csv.slice(1):csv, rows:CsvRow[]=[]
 let row:string[]=[],field='',quoted=false,closed=false
 let physicalLine=1,rowStart=1
 const cell=()=>{row.push(field);field='';closed=false;if(row.length>maxColumns)throw new Problem(400,'CSV has too many columns.')}
 const line=()=>{
  const explicitRecord=row.length>0||field!==''||closed
  cell()
  if(row.some(value=>value!=='')||limits.keepEmptyRecords&&explicitRecord)rows.push({cells:row,line:rowStart})
  row=[]
  if(rows.length>limits.rows+1)throw new Problem(413,`CSV exceeds ${limits.rows} data rows.`)
 }
 for(let i=0;i<text.length;i++){
  const c=text[i]
  if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++}else{quoted=false;closed=true}}else {field+=c;if(c==='\n'||(c==='\r'&&text[i+1]!=='\n'))physicalLine++}continue}
  if(c===','){cell();continue}
  if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;line();rowStart=++physicalLine;continue}
  if(closed)throw new Problem(400,'Unexpected text after a closing CSV quote.')
  if(c==='"'){if(field)throw new Problem(400,'Unexpected quote in an unquoted CSV field.');quoted=true}else field+=c
 }
 if(quoted)throw new Problem(400,'Unclosed CSV quote.')
 if(field||row.length||closed)line()
 return rows
}
