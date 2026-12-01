import {chromium} from '@playwright/test'

export async function runBrowserJourneys(...journeys) {
 const browser=await chromium.launch({headless:true,args:['--use-mock-keychain','--password-store=basic']})
 try {
  for(const journey of journeys){
   try{await journey(browser)}
   finally{await Promise.all(browser.contexts().map(context=>context.close()))}
  }
 } finally {await browser.close()}
}
