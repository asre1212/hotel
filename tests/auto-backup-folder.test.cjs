// Synthetic File System Access/IndexedDB adapters; no real folder or journal is touched.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {webcrypto,createHash}=require('node:crypto');
const source=fs.readFileSync(require('node:path').join(__dirname,'..','auto-backup.js'),'utf8');
function setup(){
 const elements=[],files=new Map(),applied=[];let config=null,permission='granted',data={entries:['first']},reads=0,writes=0;
 const handle={name:'Synthetic external folder',queryPermission:async()=>permission,requestPermission:async()=>permission,isSameEntry:async other=>other===handle,
  async getFileHandle(name,{create=false}={}){
   if(!files.has(name)&&!create)throw Object.assign(Error('Not found'),{name:'NotFoundError'});
   return {getFile:async()=>({size:Buffer.byteLength(files.get(name)||''),text:async()=>files.get(name)||''}),createWritable:async()=>{
    let body;return {write:async next=>{body=next;},close:async()=>{files.set(name,body);writes++;},abort:async()=>{}};
   }};
  }};
 const indexedDB={open(){const request={};queueMicrotask(()=>{
  request.result={close(){},transaction(){
   const tx={objectStore:()=>({get:()=>({result:config}),put:value=>{config=value;return {result:'hotel-journal'};},delete:()=>{config=null;return {};}})};
   queueMicrotask(()=>tx.oncomplete?.());return tx;
  }};request.onsuccess();
 });return request;}};
 const document={body:{append(){}},createElement(tag){const e={tag,style:{},open:false,children:[],setAttribute(){},replaceChildren(...children){this.children=children;},showModal(){this.open=true;},close(){this.open=false;}};elements.push(e);return e;}};
 const window={showDirectoryPicker:async()=>handle,indexedDB,crypto:webcrypto,navigator:{},confirm:()=>true};
 vm.runInNewContext(source,{window,document,TextEncoder,Uint8Array,Blob});
 const api=window.AutoBackup.create({id:'hotel-journal',name:'Hotel Journal',read(){reads++;return data;},validate:value=>value,apply:value=>{applied.push(value);data=value;}});
 const current=()=>elements.find(e=>e.tag==='dialog').children;
 const click=label=>current().find(e=>e.tag==='button'&&e.textContent===label).onclick();
 const open=async()=>{api.open();await new Promise(r=>setImmediate(r));};
 return {api,files,applied,open,click,setData:next=>data=next,setPermission:next=>permission=next,stats:()=>({reads,writes}),status:()=>current().at(-1).textContent};
}
test('external folder keeps two verified distinct copies and restores previous without data-format changes',async()=>{
 const h=setup();await h.open();await h.click('Choose backup folder');
 assert.equal(h.files.size,1);assert.equal(h.stats().writes,1);
 assert.equal(await h.api.capture(),false);assert.equal(h.stats().writes,1,'Unchanged payload is not rewritten');
 for(const entry of ['second','third']){h.setData({entries:[entry]});assert.equal(await h.api.capture(),true);}
 assert.equal(h.files.size,2);
 const saved=[...h.files.values()].map(JSON.parse).sort((a,b)=>a.seq-b.seq);
 assert.deepEqual(saved.map(x=>x.seq),[2,3]);assert.deepEqual(saved.map(x=>x.data.entries[0]),['second','third']);
 for(const item of saved){assert.equal(item.format,'local-auto-backup');assert.equal(item.version,1);assert.equal(item.app,'hotel-journal');assert.equal(item.digest,createHash('sha256').update(JSON.stringify(item.data)).digest('hex'));}
 await h.click('Restore previous');assert.equal(h.applied.length,1);assert.equal(h.applied[0].entries[0],'second');
 assert.equal(h.files.size,2);assert.equal(h.stats().writes,4);assert.match(h.status(),/^Backup restored\. Backup saved to the selected folder\./);
});
test('invalid folder slot is not overwritten and permission loss causes no notebook read or write',async()=>{
 const h=setup();await h.open();await h.click('Choose backup folder');
 const [name,body]=[...h.files][0],item=JSON.parse(body);item.digest='0'.repeat(64);h.files.set(name,JSON.stringify(item));
 const before=[...h.files];h.setData({entries:['new']});assert.equal(await h.api.capture(),false);
 assert.deepEqual([...h.files],before);assert.match(h.status(),/verification/);assert.equal(h.stats().writes,1);
 h.setPermission('denied');const stats=h.stats();assert.equal(await h.api.capture(),false);
 assert.deepEqual(h.stats(),stats);assert.deepEqual([...h.files],before);assert.match(h.status(),/Reconnect/);
});
test('pausing automatic backup retains external copies and prevents data capture',async()=>{
 const h=setup();await h.open();await h.click('Choose backup folder');await h.click('Pause Auto Backup');
 const stats=h.stats(),before=[...h.files];h.setData({entries:['paused']});assert.equal(await h.api.capture(),false);
 assert.deepEqual(h.stats(),stats);assert.deepEqual([...h.files],before);
});
