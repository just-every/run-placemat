import {readFile} from 'node:fs/promises'
import {resolve,extname} from 'node:path'

const contentTypes={'.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2'}

// Serve an installation's public files and Worker to a browser context.
export async function transport(context,h,cookie=''){
 if(cookie)await context.addCookies(cookie.split('; ').map(v=>{const i=v.indexOf('=');return {name:v.slice(0,i),value:v.slice(i+1),url:h.origin,secure:true,sameSite:'Lax'}}))
 const publicFile=async pathname=>{
  const file=resolve('public','.'+pathname)
  if(!file.startsWith(resolve('public')+'/')||!extname(file))return
  try{return {status:200,contentType:contentTypes[extname(file)]||'application/octet-stream',body:await readFile(file)}}
  catch(error){if(error.code!=='ENOENT')throw error}
 }
 const worker=async request=>{
  const body=request.postDataBuffer(),host=new URL(request.url()).host
  const response=await h.mf.dispatchFetch(request.url(),{method:request.method(),headers:{...request.headers(),host},...(body?{body}:{})})
  return {status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())}
 }
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());if(url.origin!==h.origin){await route.abort();return}
  const answer=await publicFile(url.pathname)??await worker(request)
  // Answer each request once. A page that closed while its last files were loading no longer needs one.
  try{await route.fulfill(answer)}catch(error){if(!request.frame().page().isClosed())throw error}
 })
}
