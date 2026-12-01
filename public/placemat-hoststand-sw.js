self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));

self.addEventListener('fetch',event=>{
 const {request}=event;
 if(request.mode!=='navigate'||request.method!=='GET'||new URL(request.url).pathname!=='/hoststand')return;
 // Only the public navigation has an offline response. Floor data and mutations
 // always go directly to the server and are never stored by the worker.
 event.respondWith(fetch(request).catch(()=>new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Host stand offline · Placemat</title></head><body><main>
<h1>Host stand offline</h1><p>Reconnect to the internet to open the shared host stand.</p>
<p><a href="/hoststand">Reconnect</a></p>
</main></body></html>`,{headers:{
  'content-type':'text/html; charset=utf-8',
  'cache-control':'no-store',
  'content-security-policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'"
 }})));
});
