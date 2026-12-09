const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const waitForState=require('./helpers/wait-for-state.cjs');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
(async()=>{
 const root=path.resolve(__dirname,'..');
 const server=http.createServer((req,res)=>{
  const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
  if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
  fs.readFile(file,(error,data)=>{res.writeHead(error?404:200,{'Content-Type':file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html'});res.end(error?'Not found':data);});
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']});
  const base='http://127.0.0.1:'+server.address().port;
  async function setup(){
   const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage(),errors=[];
   page.on('pageerror',e=>errors.push(e.message));await context.route('https://**',r=>r.abort());await page.goto(base);
   const image=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=8;return c.toDataURL('image/png').split(',')[1];});
   const addPhoto=()=>page.locator('#photoFile').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});
   return {context,page,errors,addPhoto};
  }
  if(!process.argv.includes('--photo-only')){
   const {context,page,errors,addPhoto}=await setup();
   await page.locator('#addBtn').click();await page.locator('#f-city').fill('Synthetic City');await page.locator('#f-name').fill('Synthetic original');await addPhoto();
   await page.locator('#photoGrid .photo-thumb').waitFor({state:'visible'});await page.locator('#saveBtn').click();
   const receipt={id:'11111111-1111-4111-8111-111111111111',path:'inbox/11111111-1111-4111-8111-111111111111.json',sha:'a'.repeat(40),acceptedAt:1};
   await page.evaluate(r=>JournalInbox.saveData(localStorage,state.hotels,[r]),receipt);
   await page.locator('#openSettings').click();const downloaded=page.waitForEvent('download');await page.locator('#exportJsonBtn').click();
   const native=JSON.parse(fs.readFileSync(await (await downloaded).path(),'utf8'));
   await page.locator('#settingsSheet [data-close]').click();await page.locator('#list .entry').click();page.once('dialog',d=>d.accept());await page.locator('#delFromDetail').click();
   const deleted=await page.evaluate(()=>localStorage.getItem('hj.hotels.v1')),photo=native.hotels[0].photos[0];
   await page.locator('#openSettings').click();await page.locator('#importJsonBtn').click();await waitForState(page,()=>document.getElementById('importSheet').getAttribute('aria-hidden')==='false'&&!document.getElementById('importSheet').inert);
   await page.locator('#importFile').setInputFiles({name:'synthetic-native.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(native))});
   await page.waitForFunction(()=>document.getElementById('importText').value.includes('Synthetic original'));
   // Rejecting confirmation is a no-op; a failed write must also retain Undo/photo recovery.
   page.once('dialog',d=>d.dismiss());await page.locator('#doImportBtn').click();assert.equal(await page.evaluate(()=>localStorage.getItem('hj.hotels.v1')),deleted);
   await page.evaluate(()=>{const set=Storage.prototype.setItem;window.failImport=true;Storage.prototype.setItem=function(k,v){if(k==='hj.hotels.v1'&&window.failImport)throw new DOMException('Synthetic full storage','QuotaExceededError');return set.call(this,k,v);};});
   page.once('dialog',d=>d.accept());await page.locator('#doImportBtn').click();
   assert.equal(await page.evaluate(()=>_pendingDelete!==null),true,'Failed import must not finalize a recoverable deletion');
   assert.equal(await page.evaluate(async id=>!!(await photoGet(id)),photo),true);
   assert.equal(await page.evaluate(()=>localStorage.getItem('hj.hotels.v1')),deleted);assert.equal(await page.locator('#importSheet').getAttribute('aria-hidden'),'false');
   assert.match(await page.locator('#toast').textContent(),/Import failed/);assert.match(await page.locator('#importText').inputValue(),/Synthetic original/);
   await page.evaluate(()=>window.failImport=false);page.once('dialog',d=>d.accept());await page.locator('#doImportBtn').click();
   assert.equal(await page.locator('#list .entry').count(),1);assert.equal(await page.evaluate(()=>_pendingDelete),null);
   assert.equal(await page.evaluate(async id=>!!(await photoGet(id)),photo),true,'Same-device native import retains an existing referenced photo');
   assert.deepEqual(await page.evaluate(()=>JournalInbox.readCollection(localStorage).receipts),[receipt]);
   await page.locator('#openSettings').click();await page.locator('#importJsonBtn').click();await waitForState(page,()=>document.getElementById('importSheet').getAttribute('aria-hidden')==='false'&&!document.getElementById('importSheet').inert);
   await page.locator('#importText').fill(JSON.stringify({hotels:[{name:'Synthetic legacy',city:'Legacy City',contactName:'Synthetic Desk',contactEmail:'desk@example.test'}]}));
   page.once('dialog',d=>d.accept());await page.locator('#doImportBtn').click();
   const legacy=await page.evaluate(()=>JournalInbox.readCollection(localStorage));assert.equal(legacy.data.length,1);assert.equal(legacy.data[0].name,'Synthetic legacy');assert.equal(legacy.data[0].contacts[0].email,'desk@example.test');assert.deepEqual(legacy.receipts,[receipt]);
   assert.deepEqual(errors,[]);await context.close();console.log('Hotel native import: cancellation/failure preserve recoverable photo/Undo; retry replaces entries with receipt union; current same-device photo refs and legacy contacts remain compatible');
  }
  if(!process.argv.includes('--import-only')){
   const {context,page,errors,addPhoto}=await setup();
   await page.locator('#addBtn').click();await page.locator('#f-city').fill('Synthetic City');await page.locator('#f-name').fill('First draft');
   await page.evaluate(()=>{const compress=compressPhoto;window.normalCompress=compress;compressPhoto=async file=>{window.photoStarted=true;await new Promise(r=>window.releasePhoto=r);const result=await compress(file);window.compressionFinished=true;return result;};});
   await addPhoto();await page.waitForFunction(()=>window.photoStarted);await page.locator('#saveBtn').click();
   assert.equal(await page.locator('#editSheet').getAttribute('aria-hidden'),'false','Save must wait for pending photo ingestion');
   assert.equal(await page.evaluate(()=>JournalInbox.readCollection(localStorage).data.length),0);
   await page.locator('#editSheet [data-close]').click();await page.locator('#addBtn').click();await page.locator('#f-name').fill('Second draft');
   await page.evaluate(()=>releasePhoto());await page.waitForFunction(()=>window.compressionFinished);await page.evaluate(()=>new Promise(r=>setTimeout(r,0)));
   assert.equal(await page.locator('#f-name').inputValue(),'Second draft');assert.equal(await page.locator('#photoGrid .photo-thumb').count(),0);
   assert.equal(await page.evaluate(()=>editPhotos.length),0);assert.equal(await page.evaluate(()=>newPhotoIds.length),0);
   assert.equal(await page.evaluate(()=>photoTx('readonly',s=>s.count())),0);
   await page.evaluate(()=>compressPhoto=window.normalCompress);await page.locator('#f-city').fill('Synthetic City');await addPhoto();await page.locator('#photoGrid .photo-thumb').waitFor({state:'visible'});await page.locator('#saveBtn').click();
   assert.equal(await page.evaluate(()=>JournalInbox.readCollection(localStorage).data[0].name),'Second draft');assert.equal(await page.evaluate(()=>JournalInbox.readCollection(localStorage).data[0].photos.length),1);
   await context.close();assert.deepEqual(errors,[]);
   // Interrupt after the actual photo transaction, before the event handler can attach it.
   const next=await setup(),p=next.page;
   await p.locator('#addBtn').click();await p.evaluate(()=>{const put=photoPut;photoPut=async rec=>{await put(rec);window.latePhoto=rec.id;await new Promise(r=>window.releasePut=r);};});
   await next.addPhoto();await p.waitForFunction(()=>window.latePhoto);await p.locator('#editSheet [data-close]').click();await p.locator('#addBtn').click();await p.locator('#f-name').fill('Fresh draft');
   await p.evaluate(()=>releasePut());await waitForState(p,async()=>(await photoGet(window.latePhoto))===null);
   assert.equal(await p.locator('#f-name').inputValue(),'Fresh draft');assert.equal(await p.evaluate(()=>editPhotos.length),0);assert.equal(await p.locator('#photoGrid .photo-thumb').count(),0);assert.deepEqual(next.errors,[]);
   await next.context.close();console.log('Hotel photo ingestion: pending Save stays open; close/new draft cancels late compression and late committed photo without cross-draft attachment or orphan');
  }
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
})().catch(error=>{console.error(error);process.exitCode=1;});
