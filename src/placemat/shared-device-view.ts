import {themeFrame} from '../base/theme-frame'
import {fontHead} from '../base/font-head'
export async function sharedDevicePage(request:Request){
 const frame=await themeFrame({href:'/rer-theme.css',productName:'Placemat',accentColor:'#36746B'})
 return new Response(request.method==='HEAD'?null:`<!doctype html>
<html lang="en"${frame.htmlClass}><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#36746b"><meta name="apple-mobile-web-app-capable" content="yes">
<title>Shared host stand · Placemat</title>
<link rel="manifest" href="/placemat-hoststand.webmanifest"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
${fontHead}${frame.head}<link rel="stylesheet" href="/placemat.css"><script type="module" src="/placemat-hoststand.js"></script>
</head><body><main class="booking-shell host-stand-shell">
<h1>Shared host stand</h1>
<p class="help">Bookings, seating, waitlist and assigned guest follow-up. The stand locks after two minutes without an operation. Use your full personal session for restricted actions.</p>
<details class="help host-stand-install"><summary>Add to Home Screen</summary><p>On iPad or iPhone, open Safari’s Share menu and choose Add to Home Screen. On Android, open Chrome’s menu and choose Install app or Add to Home screen.</p></details>
<div id="host-notice" role="status" aria-live="polite"></div><div id="host-stand"></div>
<noscript>Enable JavaScript to use the host stand.</noscript>
</main></body></html>`,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','x-frame-options':'DENY','content-security-policy':`default-src 'self'; script-src 'self'; ${frame.policy}; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`}})
}
