const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const waitForState=require('./helpers/wait-for-state.cjs');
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
  async function setup(metadataFault=false){
   const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await context.route('https://**',r=>r.abort());
   await page.addInitScript(fault=>{
    window.directoryPicks=0;window.folderReads=0;
    if(fault){window.showDirectoryPicker=async()=>{window.directoryPicks++;throw Error('Unexpected folder request');};const open=indexedDB.open.bind(indexedDB);indexedDB.open=function(name,...args){if(name==='journal-external-folder-v1'){window.folderReads++;const request={error:Error('Synthetic external-folder metadata unavailable')};queueMicrotask(()=>request.onerror?.());return request;}return open(name,...args);};}
    const text=File.prototype.text;window.readGates={};window.finishedReads={};
    File.prototype.text=async function(){const value=await text.call(this);if(this.name.includes('slow'))await new Promise(r=>window.readGates[this.name]=r);window.finishedReads[this.name]=true;if(this.name.includes('failed'))throw Error('Synthetic file read failed');return value;};
   },metadataFault);
   await page.goto('http://127.0.0.1:'+server.address().port+'/');return {context,page,errors};
  }
  const file=(name,data)=>({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
  if(!process.argv.includes('--file-only')){
   const {context,page,errors}=await setup(true);await page.locator('#openSettings').click();await page.locator('#autoBackupBtn').click();
   const dialog=page.getByRole('dialog',{name:'Auto Backup'});await dialog.waitFor({state:'visible'});
   const data={hotels:[{id:'synthetic-restored',name:'Synthetic recovered hotel',city:'Synthetic City',photos:[]}],receipts:[],photos:[]};
   const backup={format:'local-auto-backup',version:1,app:'hotel-journal',savedAt:'2026-12-08T22:00:00Z',seq:1,data,digest:createHash('sha256').update(JSON.stringify(data)).digest('hex')};
   page.once('dialog',d=>d.accept());await dialog.locator('input[type=file]').setInputFiles(file('synthetic-auto.json',backup));
   await waitForState(page,()=>document.querySelector('dialog[open] [role=status]').textContent.startsWith('Backup restored.'));
   assert.match(await dialog.getByRole('status').textContent(),/metadata unavailable/);assert.equal(await page.evaluate(()=>JournalInbox.readCollection(localStorage).data[0].name),'Synthetic recovered hotel');
   assert.equal(await page.evaluate(()=>window.directoryPicks),0);assert.ok(await page.evaluate(()=>window.folderReads)>0);
   const saved=await page.evaluate(()=>localStorage.getItem('hj.hotels.v1'));
   await page.evaluate(()=>{const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='hj.hotels.v1')throw Error('Synthetic local save failed');return set.call(this,k,v);};});
   page.once('dialog',d=>d.accept());await dialog.locator('input[type=file]').setInputFiles(file('synthetic-auto-retry.json',backup));
   await waitForState(page,()=>document.querySelector('dialog[open] [role=status]').textContent==='Synthetic local save failed');assert.equal(await page.evaluate(()=>localStorage.getItem('hj.hotels.v1')),saved);
   assert.deepEqual(errors,[]);await context.close();console.log('Hotel manual restore: local success remains visible with unavailable-folder warning/no folder picker; failed local apply remains failure');
  }
  if(!process.argv.includes('--restore-only')){
   const {context,page,errors}=await setup();
   const payload=name=>({hotels:[{name,city:'Synthetic City'}]});
   async function openImport(){await page.locator('#openSettings').click();await page.locator('#importJsonBtn').click();await waitForState(page,()=>document.getElementById('importSheet').getAttribute('aria-hidden')==='false'&&!document.getElementById('importSheet').inert);}
   await openImport();await page.locator('#importFile').setInputFiles(file('slow-old.json',payload('Old file')));
   await waitForState(page,()=>typeof window.readGates['slow-old.json']==='function');
   await page.locator('#importFile').setInputFiles(file('fast-new.json',payload('New file')));await waitForState(page,()=>document.getElementById('importText').value.includes('New file'));
   await page.evaluate(()=>readGates['slow-old.json']());await waitForState(page,()=>window.finishedReads['slow-old.json']===true);await page.evaluate(()=>new Promise(r=>setTimeout(r,0)));
   assert.match(await page.locator('#importText').inputValue(),/New file/,'Older selected file must not overwrite newer selection');
   await page.locator('#importFile').setInputFiles(file('slow-close.json',payload('Closed file')));await waitForState(page,()=>typeof window.readGates['slow-close.json']==='function');
   await page.locator('#importSheet [data-close]').click();await openImport();const manual=JSON.stringify(payload('Typed new draft'));await page.locator('#importText').fill(manual);
   await page.evaluate(()=>readGates['slow-close.json']());await waitForState(page,()=>window.finishedReads['slow-close.json']===true);await page.evaluate(()=>new Promise(r=>setTimeout(r,0)));assert.equal(await page.locator('#importText').inputValue(),manual);
   await page.locator('#importFile').setInputFiles(file('failed-read.json',payload('Unreadable')));await waitForState(page,()=>document.getElementById('toast').textContent==='Could not read file');assert.equal(await page.locator('#importText').inputValue(),manual);
   await page.locator('#importFile').setInputFiles(file('fast-new.json',payload('New file')));await waitForState(page,()=>document.getElementById('importText').value.includes('New file'));
   page.once('dialog',d=>d.accept());await page.locator('#doImportBtn').click();assert.equal(await page.evaluate(()=>JournalInbox.readCollection(localStorage).data[0].name),'New file');assert.deepEqual(errors,[]);
   await context.close();console.log('Hotel native file read: latest selection wins; close/reopen ignores old read; read failure preserves typed text; reselection/import recovers');
  }
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
})().catch(error=>{console.error(error);process.exitCode=1;});
