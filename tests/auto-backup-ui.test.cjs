const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const waitForState=require('./helpers/wait-for-state.cjs');
const {createHash}=require('node:crypto');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
(async()=>{
 const root=path.resolve(__dirname,'..');
 const server=http.createServer((req,res)=>{
  const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
  if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
  fs.readFile(file,(error,data)=>{res.writeHead(error?404:200,{'Content-Type':file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html'});res.end(error?'Not found':data);});
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']});
  const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await context.route('https://**',r=>r.abort());
  await page.addInitScript(()=>{
   window.pickerCalls=0;window.showDirectoryPicker=async()=>{window.pickerCalls++;throw Error('Folder selection is not required');};
   window.confirmCalls=0;window.confirm=()=>{window.confirmCalls++;return true;};
  });
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await page.locator('#openSettings').click();
  await page.locator('#autoBackupBtn').click();
  const dialog=page.getByRole('dialog',{name:'Auto Backup'});
  await dialog.waitFor({state:'visible'});
  const image=await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=canvas.height=2;return canvas.toDataURL('image/png');});
  const receipt={id:'11111111-1111-4111-8111-111111111111',path:'inbox/11111111-1111-4111-8111-111111111111.json',sha:'a'.repeat(40),acceptedAt:1};
  const data={hotels:[{id:'synthetic-hotel',name:'Synthetic Hotel',city:'Test City',notes:'Keep this note',photos:['attached-photo']}],receipts:[receipt],photos:[{id:'attached-photo',full:image,thumb:image,created:1},{id:'unreferenced-photo',full:image,thumb:image,created:1}]};
  const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const envelope={format:'local-auto-backup',version:1,app:'hotel-journal',savedAt:'2026-12-08T22:00:00.000Z',seq:1,digest:hash(data),data};
  async function pick(value){
   await dialog.locator('input[type=file]').setInputFiles({name:'synthetic-backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
  }
  const original=await page.evaluate(()=>({...localStorage}));
  // Current envelope integrity is checked before any confirmation, normalization or writes.
  for(const digest of ['0'.repeat(64),'not-a-digest',null]){
   await pick({...envelope,digest});
   await page.waitForFunction(()=>document.querySelector('dialog[open] [role=status]')?.textContent.includes('verification'));
   assert.deepEqual(await page.evaluate(()=>({...localStorage})),original,'Rejected digest must not write journal data');
   assert.equal(await page.evaluate(()=>window.confirmCalls),0,'Rejected digest must not ask to apply');
   assert.match(await dialog.getByRole('status').textContent(),/verification/i);
   assert.equal(await page.evaluate(async()=>{
    if(!(await indexedDB.databases()).some(db=>db.name==='hj-photos'))return 0;
    const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('hj-photos',1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
    if(!db.objectStoreNames.contains('photos')){db.close();return 0;}
    return await new Promise((resolve,reject)=>{const tx=db.transaction('photos'),r=tx.objectStore('photos').count();r.onsuccess=()=>{db.close();resolve(r.result);};r.onerror=()=>reject(r.error);});
   }),0);
  }
  // Digest covers the serialized writer payload, including data removed by normalization.
  await pick(envelope);
  await page.waitForFunction(()=>JournalInbox.readCollection(localStorage).data.length===1);
  assert.equal(await page.evaluate(()=>JournalInbox.readCollection(localStorage).data[0].notes),'Keep this note');
  const restored=await page.evaluate(async()=>{const h=JournalInbox.readCollection(localStorage).data[0],photo=await photoGet(h.photos[0]);return {ids:h.photos,type:photo.full.type,size:photo.full.size,receipts:JournalInbox.readCollection(localStorage).receipts};});
  assert.equal(restored.ids.length,1);assert.notEqual(restored.ids[0],'attached-photo');assert.equal(restored.type,'image/png');assert.ok(restored.size>0);assert.deepEqual(restored.receipts,[receipt]);
  assert.equal(await page.evaluate(()=>window.confirmCalls),1);
  assert.match(await dialog.getByRole('status').textContent(),/Backup restored/);
  assert.equal(await page.evaluate(()=>window.pickerCalls),0);
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  // The native manual export/import remains independent of the automatic envelope.
  const downloadEvent=page.waitForEvent('download');
  await page.locator('#exportJsonBtn').click();
  const download=await downloadEvent;
  const native=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
  assert.equal(native.hotels[0].name,'Synthetic Hotel');assert.equal(native.format,undefined);assert.deepEqual(native.assistantReceipts,[receipt]);assert.equal(JSON.stringify(native).includes(image),false);
  await page.locator('#importJsonBtn').click();await waitForState(page,()=>document.getElementById('importSheet').getAttribute('aria-hidden')==='false'&&!document.getElementById('importSheet').inert);
  await page.locator('#importText').fill(JSON.stringify({...native,hotels:[{...native.hotels[0],name:'Manual Roundtrip'}]}));
  await page.locator('#doImportBtn').click();
  await page.waitForFunction(()=>JournalInbox.readCollection(localStorage).data[0].name==='Manual Roundtrip');
  // Supported legacy native payloads have no receipts/version, and still use Import JSON.
  await page.locator('#openSettings').click();await page.locator('#importJsonBtn').click();await waitForState(page,()=>document.getElementById('importSheet').getAttribute('aria-hidden')==='false'&&!document.getElementById('importSheet').inert);
  await page.locator('#importText').fill(JSON.stringify({hotels:[{name:'Legacy Synthetic Hotel',city:'Legacy City'}]}));
  await page.locator('#doImportBtn').click();
  await page.waitForFunction(()=>JournalInbox.readCollection(localStorage).data[0].name==='Legacy Synthetic Hotel');
  assert.deepEqual(await page.evaluate(()=>JournalInbox.readCollection(localStorage).receipts),[receipt]);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  // Original version1 writer fixture remains readable; unsupported formats are not silently migrated.
  const baseline=JSON.parse(fs.readFileSync(path.join(root,'tests/fixtures/auto-backup-v1-baseline.json'),'utf8'));
  await page.locator('#openSettings').click();await page.locator('#autoBackupBtn').click();await dialog.waitFor({state:'visible'});await pick(baseline);
  await waitForState(page,()=>JournalInbox.readCollection(localStorage).data[0].name==='Baseline Synthetic Hotel');
  assert.equal(await page.evaluate(()=>JournalInbox.readCollection(localStorage).receipts.length),2);
  const baselineSaved=await page.evaluate(()=>localStorage.getItem('hj.hotels.v1'));await pick({...baseline,digest:'0'.repeat(64)});
  await waitForState(page,()=>document.querySelector('dialog[open] [role=status]').textContent.includes('verification'));
  assert.equal(await page.evaluate(()=>localStorage.getItem('hj.hotels.v1')),baselineSaved);
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('Hotel mobile UI: invalid/missing digests rejected without writes or confirmation; raw-payload valid restore without folder; native and legacy manual imports passed');
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1});
