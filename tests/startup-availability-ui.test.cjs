// Hotel has no app-shell worker. This records startup limitations and store preservation, not offline readiness.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
(async()=>{
 const root=path.resolve(__dirname,'..');let documentUnavailable=false;
 const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://localhost');if(documentUnavailable&&url.pathname==='/'){res.writeHead(503,{'Content-Type':'text/html'});res.end('<!doctype html><title>Synthetic unavailable</title><h1>Synthetic document503</h1>');return;}const file=path.resolve(root,'.'+url.pathname.replace(/\/$/,'/index.html'));if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}fs.readFile(file,(e,data)=>{res.writeHead(e?404:200,{'Content-Type':file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html'});res.end(e?'Not found':data);});});await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']});const base='http://127.0.0.1:'+server.address().port+'/';
  const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage();await context.route('https://**',r=>r.abort());await page.goto(base);
  const before=await page.evaluate(async()=>{
   const c=document.createElement('canvas');c.width=c.height=2;const blob=await new Promise(r=>c.toBlob(r,'image/png'));await photoPut({id:'synthetic-startup-photo',full:blob,thumb:blob,created:1});
   const r={id:'11111111-1111-4111-8111-111111111111',path:'inbox/11111111-1111-4111-8111-111111111111.json',sha:'a'.repeat(40),acceptedAt:1};
   JournalInbox.saveData(localStorage,[{id:'synthetic-startup-hotel',name:'Synthetic startup hotel',city:'Synthetic City',photos:['synthetic-startup-photo'],rating:null,contacts:[{name:'Synthetic desk',email:'desk@example.test'}]}],[r]);localStorage.setItem('hj.sort.v1',JSON.stringify('rating'));
   return {text:localStorage.getItem('hj.hotels.v1'),photo:[...new Uint8Array(await blob.arrayBuffer())],sort:localStorage.getItem('hj.sort.v1')};
  });
  await page.reload();assert.equal(await page.locator('#list .entry').count(),1);assert.equal(await page.evaluate(async()=>(await navigator.serviceWorker.getRegistrations()).length),0);
  await context.setOffline(true);await assert.rejects(page.reload({timeout:5000,waitUntil:'domcontentloaded'}),/ERR_INTERNET_DISCONNECTED|ERR_FAILED/);await context.setOffline(false);await page.goto(base);
  async function verify(){const actual=await page.evaluate(async()=>({text:localStorage.getItem('hj.hotels.v1'),photo:[...new Uint8Array(await (await photoGet('synthetic-startup-photo')).full.arrayBuffer())],sort:localStorage.getItem('hj.sort.v1')}));assert.deepEqual(actual,before);assert.equal(await page.locator('#list .entry').count(),1);}
  await verify();documentUnavailable=true;const unavailable=await page.goto(base+'?fixture=503');assert.equal(unavailable.status(),503);assert.equal(await page.locator('#list').count(),0);documentUnavailable=false;await page.goto(base);await verify();
  const fresh=await browser.newContext({viewport:{width:320,height:844}}),cold=await fresh.newPage();await fresh.setOffline(true);await assert.rejects(cold.goto(base,{timeout:5000,waitUntil:'domcontentloaded'}),/ERR_INTERNET_DISCONNECTED|ERR_FAILED/);await fresh.close();await context.close();
  console.log('Hotel startup: no owned worker; cold/populated offline navigation unavailable, document503 not app-ready; online recovery preserves synthetic receipt/hotel/photo bytes/settings. Worker upgrade N/A.');
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
