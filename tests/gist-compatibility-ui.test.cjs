// Every cloud response is a synthetic route fixture; no live/private Gist is accessed.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
(async()=>{
 const root=path.resolve(__dirname,'..'),server=http.createServer((req,res)=>{
  const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
  if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
  fs.readFile(file,(error,data)=>{res.writeHead(error?404:200,{'Content-Type':file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html'});res.end(error?'Not found':data);});
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']});
  const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));await context.route('https://**',r=>r.abort());
  let remote,writes=0,lastPayload,unavailable=false;
  await context.route('https://api.github.com/gists/synthetic-fixture',async route=>{
   const req=route.request();assert.equal(req.headers().authorization,'token synthetic-only-token');
   if(unavailable)return route.fulfill({status:503,body:'Synthetic unavailable'});
   if(req.method()==='PATCH'){lastPayload=req.postDataJSON();remote=JSON.parse(lastPayload.files['hotel-journal-data.json'].content);writes++;return route.fulfill({status:200,contentType:'application/json',body:'{}'});}
   assert.equal(req.method(),'GET');return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({files:{'hotel-journal-data.json':{content:JSON.stringify(remote)}}})});
  });
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await page.locator('#addBtn').click();await page.locator('#f-city').fill('Synthetic City');await page.locator('#f-name').fill('Synthetic local');
  const image=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=8;return c.toDataURL('image/png').split(',')[1];});
  await page.locator('#photoFile').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});await page.locator('#photoGrid .photo-thumb').waitFor({state:'visible'});await page.locator('#saveBtn').click();
  const original=await page.evaluate(()=>JournalInbox.readCollection(localStorage).data[0]);
  const receipt=n=>({id:`${n}${n}${n}${n}${n}${n}${n}${n}-${n}${n}${n}${n}-4${n}${n}${n}-8${n}${n}${n}-${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}${n}`,acceptedAt:1,sha:'a'.repeat(40)});
  const localReceipt=receipt('1'),remoteReceipt=receipt('2');for(const r of [localReceipt,remoteReceipt])r.path='inbox/'+r.id+'.json';
  await page.evaluate(r=>JournalInbox.saveData(localStorage,state.hotels,[r]),localReceipt);
  remote={version:'legacy-fixture',updated:Date.now()+100000,hotels:[{...original,id:'synthetic-remote',name:'Synthetic remote',notes:'Mock cloud note'}],assistantReceipts:[remoteReceipt]};
  await page.locator('#openSettings').click();await page.locator('#s-token').fill('synthetic-only-token');await page.locator('#s-gist').fill('synthetic-fixture');
  const before=await page.evaluate(()=>localStorage.getItem('hj.hotels.v1'));
  await page.evaluate(()=>{const set=Storage.prototype.setItem;window.failPull=true;Storage.prototype.setItem=function(k,v){if(k==='hj.hotels.v1'&&window.failPull)throw new DOMException('Synthetic full storage','QuotaExceededError');return set.call(this,k,v);};});
  await page.locator('#pullBtn').click();await page.waitForFunction(()=>document.getElementById('toast').textContent.includes('Pull failed:'));
  assert.equal(await page.evaluate(()=>localStorage.getItem('hj.hotels.v1')),before);assert.equal(await page.evaluate(async id=>!!(await photoGet(id)),original.photos[0]),true);
  await page.evaluate(()=>window.failPull=false);await page.locator('#pullBtn').click();await page.waitForFunction(()=>state.hotels[0].name==='Synthetic remote');
  let collection=await page.evaluate(()=>JournalInbox.readCollection(localStorage));assert.equal(collection.data.length,1);assert.deepEqual(collection.receipts,[localReceipt,remoteReceipt]);assert.equal(await page.evaluate(async id=>!!(await photoGet(id)),original.photos[0]),true);
  await page.locator('#pushBtn').click();await page.waitForFunction(()=>document.getElementById('toast').textContent==='Synced to cloud');
  assert.equal(writes,1);assert.equal(remote.hotels[0].name,'Synthetic remote');assert.deepEqual(remote.assistantReceipts,[localReceipt,remoteReceipt]);assert.equal(JSON.stringify(lastPayload).includes('synthetic-only-token'),false);assert.equal(JSON.stringify(lastPayload).includes('data:image/'),false);
  // Existing Sync now chooses a direction by timestamps; it does not merge hotel records.
  remote={...remote,updated:Date.now()+100000,hotels:[{...remote.hotels[0],name:'Synthetic newer remote'}]};
  await page.locator('#syncNowBtn').click();await page.waitForFunction(()=>state.hotels[0].name==='Synthetic newer remote');assert.equal(writes,1);
  remote.updated=0;await page.locator('#syncNowBtn').click();await page.waitForFunction(()=>document.getElementById('toast').textContent==='Synced to cloud');assert.equal(writes,2);
  unavailable=true;const unchanged=await page.evaluate(()=>localStorage.getItem('hj.hotels.v1'));await page.locator('#syncNowBtn').click();await page.waitForFunction(()=>document.getElementById('toast').textContent.includes('Sync failed:'));
  assert.equal(await page.evaluate(()=>localStorage.getItem('hj.hotels.v1')),unchanged);assert.deepEqual(errors,[]);
  await context.close();console.log('Hotel mocked Gist UI: failed pull preserves local data/photos; pull replaces entries with receipt union; push excludes photo bytes/credentials; existing timestamp directions and unavailable response preserve expected state');
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
})().catch(error=>{console.error(error);process.exitCode=1;});
