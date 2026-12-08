const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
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
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  for(const [name,rating] of [['Unrated synthetic stay',''],['Zero-rated synthetic stay','0'],['Rated synthetic stay','4.5']]){
   await page.locator('#addBtn').click();await page.locator('#f-city').fill('Synthetic City');
   await page.locator('#f-name').fill(name);await page.locator('#f-rating').fill(rating);
   await page.locator('#f-notes').fill('Synthetic preserved note');
   await page.locator('[data-contact-name]').fill('Synthetic Desk');
   await page.locator('[data-contact-email]').fill('desk@example.test');
   if(rating===''){
    const image=await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=canvas.height=8;return canvas.toDataURL('image/png').split(',')[1];});
    await page.locator('#photoFile').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});
    await page.locator('#photoGrid .photo-thumb').waitFor({state:'visible'});
   }
   await page.locator('#saveBtn').click();
  }
  const entry=name=>page.locator('#list .entry').filter({has:page.locator('h3',{hasText:new RegExp('^(?:\\d+\\.)?'+name+'$')})});
  assert.equal(await entry('Unrated synthetic stay').locator('.rating .n').textContent(),'—');
  assert.equal(await entry('Zero-rated synthetic stay').locator('.rating .n').textContent(),'0.0');
  assert.equal(await entry('Rated synthetic stay').locator('.rating .n').textContent(),'4.5');
  await entry('Unrated synthetic stay').click();
  assert.equal(await page.locator('#detailBody .rating-big .n').textContent(),'—');
  await page.locator('#detailPhotos img').waitFor({state:'visible'});await page.locator('#detailPhotos img').click();
  await page.locator('#lightbox.show').waitFor({state:'visible'});await page.locator('#lightbox').click();
  assert.equal(await page.locator('#detailBody a[href="mailto:desk%40example.test"]').count(),1);
  await page.locator('#detailSheet [data-close]').click();
  await page.locator('[data-sort="rating"]').click();
  assert.deepEqual(await page.locator('#list .hotel-name').allTextContents(),['1.Rated synthetic stay','2.Zero-rated synthetic stay','3.Unrated synthetic stay']);
  await page.locator('#searchBtn').click();await page.locator('#searchInput').fill('desk@example.test');
  await page.waitForFunction(()=>document.getElementById('countN').textContent==='3');
  await page.locator('#searchInput').fill('Unrated synthetic');
  await page.waitForFunction(()=>document.querySelectorAll('#list .entry').length===1);
  await page.locator('#searchClear').click();
  await entry('Unrated synthetic stay').click();page.once('dialog',d=>d.accept());await page.locator('#delFromDetail').click();
  assert.equal(await page.locator('#list .entry').count(),2);await page.getByRole('button',{name:'Undo',exact:true}).click();
  assert.equal(await page.locator('#list .entry').count(),3);
  await page.reload();assert.equal(await entry('Unrated synthetic stay').locator('.rating .n').textContent(),'—');
  const ratings=await page.evaluate(()=>JournalInbox.readCollection(localStorage).data.map(h=>h.rating));
  assert.deepEqual(ratings,[null,0,4.5]);
  assert.equal(await page.evaluate(async()=>{const h=JournalInbox.readCollection(localStorage).data[0];return (await photoGet(h.photos[0])).full.size>0;}),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.deepEqual(errors,[]);
  await context.close();console.log('Hotel mobile journal: absent/zero/positive ratings, detail, contacts, ranking, search, delete/undo and reload passed without changing stored ratings');
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
})().catch(error=>{console.error(error);process.exitCode=1;});
