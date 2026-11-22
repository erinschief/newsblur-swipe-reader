import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
async function setup(reg){
  const elements=Object.fromEntries(['installStatus','updateApp','aboutButton','checkUpdates','updateStatus'].map(id=>[id,{hidden:true,textContent:'',classList:{toggle:()=>{}},setAttribute:()=>{}}]));
  const events={};let reloads=0;
  const serviceWorker={register:async()=>reg,ready:Promise.resolve(reg),addEventListener:(name,fn)=>(events[name]||=[]).push(fn)};
  const context={document:{getElementById:id=>elements[id]},navigator:{serviceWorker,onLine:true},matchMedia:()=>({matches:false}),isSecureContext:true,location:{reload:()=>reloads++}};
  vm.runInNewContext(await readFile(new URL('../public/pwa.js',import.meta.url),'utf8'),context);await Promise.resolve();await Promise.resolve();
  return {elements,event:name=>events[name]?.forEach(fn=>fn()),get reloads(){return reloads;}};
}
function registration(active,waiting){return {active,waiting,installing:null,addEventListener:()=>{},update:async()=>{}};}
test('first installation does not offer an update that has already activated',async()=>{
  const worker={postMessage:()=>assert.fail('first install must not ask for an update')};const reg=registration(null,worker),s=await setup(reg);
  assert.equal(s.elements.updateApp.hidden,true);reg.active=worker;reg.waiting=null;s.event('controllerchange');assert.equal(s.elements.updateApp.hidden,true);assert.equal(s.reloads,0);
});
test('a waiting upgrade reloads only after explicit acceptance',async()=>{
  let message;const waiting={postMessage:value=>message=value},s=await setup(registration({},waiting));
  assert.equal(s.elements.updateApp.hidden,false);assert.equal(s.reloads,0);s.elements.updateApp.onclick();assert.equal(message,'ACTIVATE_UPDATE');assert.equal(s.reloads,0);s.event('controllerchange');assert.equal(s.reloads,1);
});
test('explicit update checking reports current version without reloading the story',async()=>{
  let calls=0;const reg=registration({},null);reg.update=async()=>{calls++;};const s=await setup(reg);const initial=calls;
  await s.elements.checkUpdates.onclick();assert.equal(calls,initial+1);assert.match(s.elements.updateStatus.textContent,/up to date/);assert.equal(s.reloads,0);assert.equal(s.elements.checkUpdates.disabled,false);
});
test('failed update checks are reported and allow retry',async()=>{
  const reg=registration({},null);reg.update=async()=>{throw Error('offline');};const s=await setup(reg);await s.elements.checkUpdates.onclick();assert.match(s.elements.updateStatus.textContent,/Could not check/);assert.equal(s.elements.checkUpdates.disabled,false);assert.equal(s.reloads,0);
});
