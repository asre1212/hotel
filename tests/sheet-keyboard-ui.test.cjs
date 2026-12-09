const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright'),assert=require('node:assert/strict');
const waitForState=require('./helpers/wait-for-state.cjs');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
(async()=>{
 const root=path.resolve(__dirname,'..'),server=http.createServer((req,res)=>{
  const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
  if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
  fs.readFile(file,(e,data)=>{res.writeHead(e?404:200,{'Content-Type':file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html'});res.end(e?'Not found':data);});
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']});
  for(const width of [320,390]){
   const context=await browser.newContext({viewport:{width,height:844}}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await context.route('https://**',r=>r.abort());
   await page.addInitScript(()=>localStorage.setItem('hj.hotels.v1',JSON.stringify([{id:'synthetic-keyboard',name:'Synthetic keyboard hotel',city:'Synthetic City',rating:null,notes:'Synthetic note',photos:[]}])));
   await page.goto('http://127.0.0.1:'+server.address().port+'/');
   await page.locator('#openSettings').focus();await page.keyboard.press('Enter');
   if(!process.argv.includes('--nested-only')){
    assert.equal(await page.evaluate(()=>document.activeElement.id),'settingsTitle','Settings opens with focus in its named sheet');
    assert.equal(await page.locator('#settingsSheet').getAttribute('role'),'dialog');assert.equal(await page.locator('.app').evaluate(e=>e.inert),true);assert.equal(await page.locator('#toast').evaluate(e=>e.inert),true);
    await page.keyboard.press('Shift+Tab');assert.equal(await page.evaluate(()=>document.activeElement.id),'wipeBtn');
    await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.matches('#settingsSheet [data-close]')),true);
    await page.keyboard.press('Shift+Tab');assert.equal(await page.evaluate(()=>document.activeElement.id),'wipeBtn');
    for(let i=0;i<12;i++){await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.getElementById('settingsSheet').contains(document.activeElement)),true);}
   }
   await page.locator('#autoBackupBtn').focus();await page.keyboard.press('Enter');await page.getByRole('dialog',{name:'Auto Backup'}).waitFor({state:'visible'});await page.keyboard.press('Escape');
   await waitForState(page,()=>document.querySelector('dialog[open]')===null);
   assert.equal(await page.locator('#settingsSheet').getAttribute('aria-hidden'),'false','Escape dismisses only the native child dialog');
   if(!process.argv.includes('--nested-only')){
    assert.equal(await page.evaluate(()=>document.activeElement.id),'autoBackupBtn');await page.keyboard.press('Escape');await waitForState(page,()=>document.activeElement.id==='openSettings');
    const card=page.locator('#list .entry');await card.focus();assert.equal(await card.evaluate(el=>getComputedStyle(el).outlineStyle),'solid');await page.keyboard.press('Enter');assert.equal(await page.evaluate(()=>document.activeElement.id),'detailTitle');await page.keyboard.press('Escape');await waitForState(page,()=>document.activeElement.matches('#list .entry'));
    await page.keyboard.press('Space');assert.equal(await page.locator('#detailSheet').getAttribute('aria-hidden'),'false');await page.locator('#editFromDetail').focus();await page.keyboard.press('Enter');
    await waitForState(page,()=>document.activeElement.id==='editTitle');await page.keyboard.press('Shift+Tab');assert.equal(await page.evaluate(()=>document.activeElement.id),'saveBtn');await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.id),'voice-record');
    await page.keyboard.press('Escape');await waitForState(page,()=>document.activeElement.matches('#list .entry'));await page.evaluate(()=>new Promise(r=>setTimeout(r,350)));assert.equal(await page.evaluate(()=>document.activeElement.matches('#list .entry')),true,'Closed edit sheet must not steal focus via a delayed input callback');
    await card.focus();await page.keyboard.press('Enter');await page.locator('#editFromDetail').focus();await page.keyboard.press('Enter');await waitForState(page,()=>document.activeElement.id==='editTitle');await page.locator('#f-notes').fill('Keyboard saved note');await page.locator('#saveBtn').focus();await page.keyboard.press('Enter');await waitForState(page,()=>document.activeElement.id==='addBtn');assert.equal(await page.evaluate(()=>JournalInbox.readCollection(localStorage).data[0].notes),'Keyboard saved note');
    await page.locator('#openSettings').focus();await page.keyboard.press('Enter');await page.locator('#importJsonBtn').focus();await page.keyboard.press('Enter');await waitForState(page,()=>document.activeElement.id==='importTitle');
    await page.keyboard.press('Shift+Tab');assert.equal(await page.evaluate(()=>document.activeElement.id),'doImportBtn');await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.matches('#importSheet [data-close]')),true);const chooser=page.waitForEvent('filechooser',{timeout:3000});await page.locator('#pickFileBtn').focus();await page.keyboard.press('Enter');await (await chooser).setFiles({name:'synthetic-keyboard-import.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({hotels:[{name:'Unapplied file',city:'Synthetic City'}]}))});await waitForState(page,()=>document.getElementById('importText').value.includes('Unapplied file'));
    await page.keyboard.press('Escape');await waitForState(page,()=>document.activeElement.id==='openSettings');
    assert.equal(await page.locator('.app').evaluate(e=>e.inert),false);assert.equal(await page.locator('#toast').evaluate(e=>e.inert),false);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.equal(await page.evaluate(()=>JournalInbox.readCollection(localStorage).data[0].name),'Synthetic keyboard hotel');
   }
   assert.deepEqual(errors,[]);await context.close();console.log('Hotel '+width+'px keyboard: named sheet focus, contained Tab/Shift+Tab, native child Escape, opener return, cards and transitions passed');
  }
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
