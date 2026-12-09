const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {webcrypto,createHash}=require('node:crypto');
const source=fs.readFileSync(require('node:path').join(__dirname,'..','auto-backup.js'),'utf8');
const hash=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex');
function harness({folderUnavailable=false,applyFails=false,applyWarning=false}={}){
 const elements=[],applied=[];let validated=0,confirmed=0,read=0;
 const document={body:{append(){}},createElement(tag){
  const element={tag,style:{},children:[],open:false,setAttribute(){},append(...children){this.children.push(...children);},replaceChildren(...children){this.children=children;},showModal(){this.open=true;},close(){this.open=false;}};
  elements.push(element);return element;
 }};
 const window={crypto:webcrypto,navigator:{},confirm(){confirmed++;return true;}};
 if(folderUnavailable){window.showDirectoryPicker=async()=>{throw Error('Must not request a folder for manual restore');};window.indexedDB={open(){const request={error:Error('Synthetic folder metadata unavailable')};queueMicrotask(()=>request.onerror?.());return request;}};}
 vm.runInNewContext(source,{window,document,TextEncoder,Uint8Array,Blob});
 const api=window.AutoBackup.create({id:'hotel-journal',name:'Hotel Journal',read(){read++;return {};},validate(data){validated++;return {entries:data.entries};},apply(data){if(applyFails)throw Error('Synthetic local apply failure');applied.push(data);if(applyWarning)return {warning:'The view could not refresh. Reload to view your restored journal.'};}});
 async function pick(item){
  api.open();await new Promise(resolve=>setImmediate(resolve));
  const input=elements.filter(e=>e.tag==='input').at(-1);
  input.files=[{size:200,text:async()=>JSON.stringify(item)}];await input.onchange();
 }
 return {api,pick,applied,stats:()=>({validated,confirmed,read}),status:()=>elements.filter(e=>e.tag==='p').at(-1).textContent};
}
function envelope(data){return {format:'local-auto-backup',version:1,app:'hotel-journal',savedAt:'2026-12-08T22:00:00.000Z',seq:1,digest:hash(data),data};}
test('manual current backup verifies exact writer payload before normalization, without folder setup',async()=>{
 const h=harness(),data={entries:[{name:'Synthetic Hotel'}],ignoredByAdapter:'included in writer digest'};
 await h.pick(envelope(data));
 assert.equal(h.applied.length,1);assert.equal(h.applied[0].entries[0].name,'Synthetic Hotel');
 assert.equal(Object.hasOwn(h.applied[0],'ignoredByAdapter'),false);
 assert.deepEqual(h.stats(),{validated:1,confirmed:1,read:0});
 assert.equal(h.status(),'Backup restored.');
});
test('changed payload and malformed or missing digests fail before validation, confirmation or apply',async()=>{
 const item=envelope({entries:[]});
 for(const invalid of [ {...item,data:{entries:[{name:'Tampered'}]}},...['0'.repeat(64),'invalid',null,undefined,'A'.repeat(64)].map(digest=>({...item,digest}))]){
  const h=harness();await h.pick(invalid);
  assert.equal(h.applied.length,0);assert.deepEqual(h.stats(),{validated:0,confirmed:0,read:0});
  assert.match(h.status(),/verification/i);
 }
});
test('unsupported envelope is not applied even if digest is valid',async()=>{
 for(const fields of [{app:'another-app'},{version:0},{version:2},{format:'unsupported-legacy-auto'}]){
  const h=harness();await h.pick({...envelope({entries:[]}),...fields});
  assert.equal(h.applied.length,0);assert.equal(h.stats().confirmed,0);
 }
});
test('capture without a configured external destination never reads notebook data',async()=>{
 const h=harness();assert.equal(await h.api.capture(),false);assert.equal(h.stats().read,0);
});

test('manual restore success remains distinct from unavailable automatic folder metadata',async()=>{
 const h=harness({folderUnavailable:true});await h.pick(envelope({entries:[{name:'Synthetic restored hotel'}]}));
 assert.equal(h.applied.length,1);assert.equal(h.stats().read,0);assert.match(h.status(),/^Backup restored\./);assert.match(h.status(),/folder.*metadata unavailable/i);
});
test('failed local restore never reports success when folder metadata is unavailable',async()=>{
 const h=harness({folderUnavailable:true,applyFails:true});await h.pick(envelope({entries:[]}));
 assert.equal(h.applied.length,0);assert.equal(h.stats().read,0);assert.equal(h.status(),'Synthetic local apply failure');
});

test('committed adapter warning survives unavailable-folder warning without becoming failure',async()=>{
 const h=harness({folderUnavailable:true,applyWarning:true});await h.pick(envelope({entries:[]}));
 assert.equal(h.applied.length,1);assert.match(h.status(),/^Backup restored\./);assert.match(h.status(),/view could not refresh/);assert.match(h.status(),/folder.*metadata unavailable/i);
});
