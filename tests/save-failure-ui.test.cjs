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
  const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));await context.route('https://**',r=>r.abort());
  await page.addInitScript(()=>{
   const set=Storage.prototype.setItem;window.failWrites=false;
   Storage.prototype.setItem=function(key,value){
    if(key==='hj.hotels.v1'&&window.failWrites==='drop')return;
    if(key==='hj.hotels.v1'&&window.failWrites)throw new DOMException('Synthetic full storage','QuotaExceededError');
    return set.call(this,key,value);
   };
  });
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  const image=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=8;return c.toDataURL('image/png').split(',')[1];});
  async function addPhoto(){await page.locator('#photoFile').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});await page.locator('#photoGrid .photo-thumb').waitFor({state:'visible'});}
  async function edit(){await page.locator('#list .entry').click();await page.locator('#editFromDetail').click();await page.locator('#editSheet.show').waitFor({state:'visible'});}
  await page.locator('#addBtn').click();await page.locator('#f-city').fill('Synthetic City');await page.locator('#f-name').fill('Original synthetic hotel');await addPhoto();await page.locator('#saveBtn').click();
  const original=await page.evaluate(()=>({text:localStorage.getItem('hj.hotels.v1'),hotel:JournalInbox.readCollection(localStorage).data[0]}));
  await page.evaluate(()=>window.failWrites=true);
  await edit();await page.locator('#f-name').fill('Changed synthetic hotel');await page.locator('#f-notes').fill('Preserve this unsaved draft');
  await page.locator('#photoGrid .rm').click();await addPhoto();
  const replacement=await page.locator('#photoGrid .photo-thumb').getAttribute('data-pid');
  await page.locator('#saveBtn').click();
  assert.equal(await page.locator('#editSheet').getAttribute('aria-hidden'),'false','Failed save keeps the editable draft open');
  assert.equal(await page.locator('#f-name').inputValue(),'Changed synthetic hotel');assert.equal(await page.locator('#f-notes').inputValue(),'Preserve this unsaved draft');
  assert.match(await page.locator('#toast').textContent(),/Could not save/);
  assert.equal(await page.evaluate(()=>localStorage.getItem('hj.hotels.v1')),original.text);
  assert.equal(await page.evaluate(()=>state.hotels[0].name),original.hotel.name);
  assert.equal(await page.evaluate(async id=>!!(await photoGet(id)),original.hotel.photos[0]),true,'Failed save keeps the original saved photo');
  assert.equal(await page.evaluate(async id=>!!(await photoGet(id)),replacement),true,'Failed save keeps the new draft photo for retry');
  // A successful retry commits exactly one replacement before cleaning its old photo.
  await page.evaluate(()=>window.failWrites=false);await page.locator('#saveBtn').click();
  await page.waitForFunction(()=>document.getElementById('editSheet').getAttribute('aria-hidden')==='true');
  await waitForState(page,async id=>(await photoGet(id))===null,original.hotel.photos[0]);
  assert.equal(await page.evaluate(()=>JournalInbox.readCollection(localStorage).data.length),1);
  assert.equal(await page.evaluate(()=>JournalInbox.readCollection(localStorage).data[0].name),'Changed synthetic hotel');
  assert.deepEqual(await page.evaluate(()=>JournalInbox.readCollection(localStorage).data[0].photos),[replacement]);
  // Cancel after a failed second edit discards only its new draft photo.
  const committed=await page.evaluate(()=>localStorage.getItem('hj.hotels.v1'));
  await edit();await page.locator('#f-name').fill('Cancelled synthetic draft');await page.locator('#photoGrid .rm').click();await addPhoto();
  const cancelled=await page.locator('#photoGrid .photo-thumb').getAttribute('data-pid');
  await page.evaluate(()=>window.failWrites='drop');await page.locator('#saveBtn').click();assert.equal(await page.locator('#editSheet').getAttribute('aria-hidden'),'false');await page.locator('#editSheet [data-close]').click();
  await waitForState(page,async id=>(await photoGet(id))===null,cancelled);
  assert.equal(await page.evaluate(()=>localStorage.getItem('hj.hotels.v1')),committed);
  assert.equal(await page.evaluate(async id=>!!(await photoGet(id)),replacement),true);
  // First save failure also retains a new entry without adding a phantom/duplicate record.
  await page.locator('#addBtn').click();await page.locator('#f-city').fill('Synthetic City');await page.locator('#f-name').fill('New synthetic hotel');await addPhoto();
  await page.locator('#saveBtn').click();assert.equal(await page.locator('#editSheet').getAttribute('aria-hidden'),'false');
  assert.equal(await page.evaluate(()=>state.hotels.length),1);
  await page.evaluate(()=>window.failWrites=false);await page.locator('#saveBtn').click();await page.reload();
  assert.equal(await page.locator('#list .entry').count(),2);
  // Failed delete/erase must not publish removal or schedule cleanup of saved photos.
  const saved=await page.evaluate(()=>localStorage.getItem('hj.hotels.v1'));
  await page.evaluate(()=>window.failWrites=true);await page.locator('#list .entry').first().click();
  page.once('dialog',d=>d.accept());await page.locator('#delFromDetail').click();
  assert.equal(await page.locator('#list .entry').count(),2);assert.equal(await page.locator('#detailSheet').getAttribute('aria-hidden'),'false');
  assert.equal(await page.evaluate(()=>localStorage.getItem('hj.hotels.v1')),saved);
  assert.equal(await page.evaluate(()=>_pendingDelete),null);
  await page.locator('#detailSheet [data-close]').click();await page.locator('#openSettings').click();
  page.once('dialog',d=>d.accept());await page.locator('#wipeBtn').click();
  assert.equal(await page.locator('#list .entry').count(),2);assert.equal(await page.evaluate(()=>localStorage.getItem('hj.hotels.v1')),saved);
  assert.equal(await page.evaluate(async id=>!!(await photoGet(id)),replacement),true);
  await page.locator('#settingsSheet [data-close]').click();
  // Undo failure retains the durable deletion and a retry action; retry restores once.
  await page.evaluate(()=>window.failWrites=false);await page.locator('#list .entry').first().click();
  page.once('dialog',d=>d.accept());await page.locator('#delFromDetail').click();
  const deleted=await page.evaluate(()=>localStorage.getItem('hj.hotels.v1'));assert.equal(await page.locator('#list .entry').count(),1);
  await page.evaluate(()=>window.failWrites=true);await page.getByRole('button',{name:'Undo',exact:true}).click();
  assert.equal(await page.locator('#list .entry').count(),1);assert.equal(await page.evaluate(()=>localStorage.getItem('hj.hotels.v1')),deleted);
  assert.match(await page.locator('#toast').textContent(),/retry Undo/);
  await page.evaluate(()=>window.failWrites=false);await page.getByRole('button',{name:'Undo',exact:true}).click();
  assert.equal(await page.locator('#list .entry').count(),2);assert.equal(await page.evaluate(()=>_pendingDelete),null);
  assert.equal(await page.evaluate(async id=>!!(await photoGet(id)),replacement),true);assert.deepEqual(errors,[]);
  await context.close();console.log('Hotel mobile saves: failed edit/new/delete/erase and Undo preserve saved state/photos; form retry commits once then cleans removed photo; cancelled drafts clean only new photos; Undo retry restores once');
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
})().catch(error=>{console.error(error);process.exitCode=1;});
