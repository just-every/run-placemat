import { readFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import { parseArgs } from 'node:util'

const {values:options}=parseArgs({options:{
 origin:{type:'string'},'session-file':{type:'string'},venue:{type:'string'},
 clients:{type:'string'},reservations:{type:'string'},mapping:{type:'string'},confirm:{type:'string'},
}})
const {origin,'session-file':sessionFile,venue,clients,reservations,mapping,confirm}=options
if(!origin||!sessionFile||!venue||!clients||!reservations){
 console.error('Usage: node scripts/move-in-sevenrooms.mjs --origin URL --session-file PRIVATE-FILE --venue NAME --clients CLIENTS.csv --reservations RESERVATIONS.csv [--mapping MAP.json] [--confirm REVIEWED-FINGERPRINT]')
 process.exit(2)
}

async function readCsv(path){
 const bytes=await readFile(path)
 try{return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)}
 catch{throw Error('The CSV is not valid UTF-8. Export or convert the source file to UTF-8 before previewing it.')}
}

try{
 const target=new URL(origin)
 if(target.origin!==origin||!(target.protocol==='https:'||target.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(target.hostname))){
  throw Error('Use the installation origin with HTTPS, or loopback HTTP for local rehearsal.')
 }
 const [clientCsv,reservationCsv,cookie,configuration]=await Promise.all([
  readCsv(clients),readCsv(reservations),readFile(sessionFile,'utf8'),mapping?readFile(mapping,'utf8'):undefined,
 ])
 const cookieHeader=cookie.trim()
 if(/[^\x20-\x7e]/.test(cookieHeader))throw Error('Use one Cookie header value in the private session file.')
 const {columns,services,tables}=configuration?JSON.parse(configuration):{}
 const started=performance.now()
 const response=await fetch(new URL('/api/import/sevenrooms/'+(confirm?'apply':'dry-run'),target),{
  method:'POST',redirect:'error',signal:AbortSignal.timeout(120_000),
  headers:{'Content-Type':'application/json',Origin:target.origin,Cookie:cookieHeader},
  body:JSON.stringify({sourceVenue:venue,clients:clientCsv,reservations:reservationCsv,columns,services,tables,confirm}),
 })
 const body=await response.json()
 if(!response.ok)throw Error(`HTTP ${response.status}: ${body.error??'Move-in failed.'}`)
 console.log(JSON.stringify({...body.result,elapsedMs:Math.round(performance.now()-started)},null,2))
}catch(error){
 console.error(error.message)
 process.exitCode=1
}
