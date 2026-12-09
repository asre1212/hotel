// Local synthetic app-shell fixtures: Hotel's updater must preserve same-origin offline apps.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
(async()=>{
 const root=path.resolve(__dirname,'..');
 const hotelAssets=['','auto-backup.js','assistant-inbox-core.js?v=1','assistant-inbox.js?v=1','assistant-inbox.css?v=1','voice-parser.js?v=1.7.0','voice.js?v=1.7.0'];
 const worker=(prefix,assets)=>`
 const CACHE=${JSON.stringify(prefix+'healthy-shell')};
 const ASSETS=${JSON.stringify(assets.map(p=>'/'+prefix+p))};
 self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
 self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
 self.addEventListener('fetch',e=>{
  if(new URL(e.request.url).origin!==self.location.origin)return;
  e.respondWith(fetch(e.request).catch(async()=>{
   const cache=await caches.open(CACHE),hit=await cache.match(e.request.mode==='navigate'?ASSETS[0]:e.request);
   return hit||Response.error();
  }));
 });`;
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost'),name=url.pathname;
  if(name.endsWith('/fixture-sw.js')){const prefix=name.startsWith('/hotel/')?'hotel/':'sibling/';res.writeHead(200,{'Content-Type':'application/javascript'});res.end(worker(prefix,prefix==='hotel/'?hotelAssets:['']));return;}
  if(name==='/failed-published.html'){res.writeHead(503,{'Content-Type':'text/html'});res.end('Synthetic unavailable update');return;}
  if(name==='/published.html'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<script>const VERSION = \"synthetic-update\";</script>');return;}
  if(name==='/sibling/'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><title>Synthetic sibling</title><h1>Sibling offline shell</h1>');return;}
  const file=path.resolve(root,'.'+name.replace(/^\/hotel/,'').replace(/\/$/,'/index.html'));
  if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
  fs.readFile(file,(error,data)=>{res.writeHead(error?404:200,{'Content-Type':file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html'});res.end(error?'Not found':data);});
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']});
  const context=await browser.newContext({viewport:{width:390,height:844}});
  await context.route('https://**',r=>r.abort());
  const base='http://127.0.0.1:'+server.address().port,hotel=await context.newPage(),sibling=await context.newPage();
  await hotel.goto(base+'/hotel/');await sibling.goto(base+'/sibling/');
  for(const page of [hotel,sibling]){
   await page.evaluate(async()=>{await navigator.serviceWorker.register('fixture-sw.js');await navigator.serviceWorker.ready;});
   await page.waitForFunction(()=>navigator.serviceWorker.controller);
  }
  const initialCaches=await hotel.evaluate(()=>caches.keys());
  const initialScopes=await hotel.evaluate(async()=>(await navigator.serviceWorker.getRegistrations()).map(r=>r.scope).sort());
  assert.equal(initialCaches.length,2);assert.equal(initialScopes.length,2);
  await hotel.evaluate(()=>localStorage.setItem('hj.hotels.v1',JSON.stringify([{id:'synthetic',name:'Synthetic preserved hotel',city:'Test City',notes:'Synthetic note'}])));
  await context.setOffline(true);
  await hotel.reload();await sibling.reload();
  assert.equal(await hotel.locator('#list .entry').count(),1);
  assert.equal(await sibling.locator('h1').textContent(),'Sibling offline shell');
  await hotel.locator('#openSettings').click();
  hotel.once('dialog',dialog=>dialog.accept());
  await Promise.all([hotel.waitForURL(url=>url.searchParams.has('cb')),hotel.locator('#forceUpdateBtn').click()]);
  await hotel.waitForLoadState('domcontentloaded');
  assert.equal(await hotel.locator('#list .entry').count(),1);
  assert.deepEqual(await hotel.evaluate(()=>caches.keys()),initialCaches,'Manual reload retains healthy app shells');
  assert.deepEqual(await hotel.evaluate(async()=>(await navigator.serviceWorker.getRegistrations()).map(r=>r.scope).sort()),initialScopes,'Manual reload does not unregister same-origin apps');
  await sibling.reload();
  assert.equal(await sibling.locator('h1').textContent(),'Sibling offline shell');
  await context.setOffline(false);
  await hotel.locator('#openSettings').click();
  await hotel.locator('#s-rawurl').fill(base+'/published.html');
  hotel.once('dialog',dialog=>dialog.accept());
  const previous=hotel.url();
  await Promise.all([hotel.waitForURL(url=>url.toString()!==previous),hotel.locator('#checkUpdateBtn').click()]);
  await hotel.waitForLoadState('domcontentloaded');
  assert.equal(await hotel.locator('#list .entry').count(),1);
  assert.deepEqual(await hotel.evaluate(()=>caches.keys()),initialCaches);
  await hotel.locator('#openSettings').click();await hotel.locator('#s-rawurl').fill(base+'/failed-published.html');
  const beforeFailure=hotel.url();await hotel.locator('#checkUpdateBtn').click();
  await hotel.waitForFunction(()=>document.querySelector('#toast').textContent.includes('Update check failed: HTTP 503'));
  assert.equal(hotel.url(),beforeFailure);assert.deepEqual(await hotel.evaluate(()=>caches.keys()),initialCaches);
  assert.deepEqual(await hotel.evaluate(async()=>(await navigator.serviceWorker.getRegistrations()).map(r=>r.scope).sort()),initialScopes);
  await context.setOffline(true);await sibling.reload();
  assert.equal(await sibling.locator('h1').textContent(),'Sibling offline shell');
  await context.close();
  console.log('Hotel updater: real mobile manual reload offline and published-version check online retains both synthetic same-origin app shells, workers and journal data');
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
})().catch(error=>{console.error(error);process.exitCode=1;});
