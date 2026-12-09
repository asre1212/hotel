const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {randomUUID}=require('node:crypto'),core=require('../assistant-inbox-core.js')('hotel');
test('documented delivery CLI encrypts synthetic entries without overwriting an existing packet',async()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'hotel-cli-fixture-'));
 try{
  const keys=await crypto.subtle.generateKey({name:'RSA-OAEP',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},false,['encrypt','decrypt']);
  const publicKey=await crypto.subtle.exportKey('jwk',keys.publicKey),keyId=await core.keyId(publicKey),id=randomUUID();
  const input={app:'hotel',version:1,id,entries:[{id:randomUUID(),name:'Synthetic CLI hotel',city:'Synthetic City',status:'stayed',rating:null,notes:'Synthetic CLI note'}]};
  const keyFile=path.join(directory,'public-key.json'),plainFile=path.join(directory,'synthetic-input.json'),output=path.join(directory,id+'.json');
  fs.writeFileSync(keyFile,JSON.stringify({type:'hotel-assistant-public-key',version:1,keyId,publicKey}),{mode:0o600});fs.writeFileSync(plainFile,JSON.stringify(input),{mode:0o600});
  const command=[path.join(__dirname,'..','scripts/create-delivery.mjs'),keyFile,plainFile,output];
  const run=spawnSync(process.execPath,command,{encoding:'utf8'});assert.equal(run.status,0,run.stderr);
  const text=fs.readFileSync(output,'utf8');assert.equal(text.includes('Synthetic CLI hotel'),false);assert.equal(fs.statSync(output).mode&0o777,0o600);
  const decrypted=await core.decryptDelivery(JSON.parse(text),{keyId,privateKey:keys.privateKey});assert.equal(decrypted.entries[0].name,'Synthetic CLI hotel');assert.equal(decrypted.entries[0].rating,null);
  const duplicate=spawnSync(process.execPath,command,{encoding:'utf8'});assert.equal(duplicate.status,1);assert.equal(fs.readFileSync(output,'utf8'),text);
 }finally{fs.rmSync(directory,{recursive:true,force:true});}
});
