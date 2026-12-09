const assert=require('node:assert/strict');
// Await Promise predicates explicitly; browser waitForFunction must not treat their Promise as truthy.
module.exports=async function waitForState(page,predicate,arg,{timeout=5000,interval=25}={}){
 const deadline=Date.now()+timeout;let matched=false;
 const evaluate=async()=>{
  let timer;
  try{return await Promise.race([page.evaluate(predicate,arg),new Promise((_,reject)=>{
   timer=setTimeout(()=>reject(Error('Timed out awaiting browser state predicate')),Math.max(1,deadline-Date.now()));
  })]);}finally{clearTimeout(timer);}
 };
 do{
  if(await evaluate()===true){matched=true;break;}
  if(Date.now()>=deadline)break;
  await new Promise(resolve=>setTimeout(resolve,interval));
 }while(Date.now()<deadline);
 assert.equal(matched,true,'Timed out waiting for the browser state predicate to resolve true');
 assert.equal(await evaluate(),true,'Final browser state must still satisfy the predicate');
};
