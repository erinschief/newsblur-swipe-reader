import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
async function setup(reg,{blocked=false}={}){
  const elements=Object.fromEntries(['installStatus','aboutButton','checkUpdates','updateStatus'].map(id=>[id,{hidden:true,textContent:'',classList:{toggle:()=>{}},setAttribute:()=>{}}]));
  const events={};let reloads=0,saves=0;
  const page=new EventTarget();page.addEventListener('fieldnotes:before-update',e=>e.detail.defer=blocked);page.addEventListener('fieldnotes:save-update',()=>saves++);
  const serviceWorker={register:async()=>reg,ready:Promise.resolve(reg),addEventListener:(name,fn)=>(events[name]||=[]).push(fn)};
  const context={document:{getElementById:id=>elements[id],addEventListener:()=>{}},window:page,CustomEvent,Event,navigator:{serviceWorker,onLine:true},matchMedia:()=>({matches:false}),isSecureContext:true,location:{reload:()=>reloads++}};
  vm.runInNewContext(await readFile(new URL('../public/pwa.js',import.meta.url),'utf8'),context);await Promise.resolve();await Promise.resolve();
  return {elements,event:name=>events[name]?.forEach(fn=>fn()),idle:()=>page.dispatchEvent(new Event('fieldnotes:idle')),setBlocked:value=>blocked=value,get reloads(){return reloads;},get saves(){return saves;}};
}
function registration(active,waiting){return {active,waiting,installing:null,addEventListener:()=>{},update:async()=>{}};}
test('first installation does not reload itself',async()=>{
  const worker={postMessage:()=>assert.fail('first install must not request activation')};const reg=registration(null,worker),s=await setup(reg);reg.active=worker;reg.waiting=null;s.event('controllerchange');assert.equal(s.reloads,0);assert.equal(s.saves,0);
});
test('a waiting upgrade installs automatically and reloads once without a button',async()=>{
  const messages=[];const s=await setup(registration({},{postMessage:value=>messages.push(value)}));assert.deepEqual(messages,['ACTIVATE_UPDATE']);assert.equal(s.saves,1);assert.equal(s.reloads,0);s.event('controllerchange');s.event('controllerchange');assert.equal(s.reloads,1);
});
test('a held swipe/share blocks an upgrade until idle, then installs automatically',async()=>{
  let messages=0;const s=await setup(registration({},{postMessage:()=>messages++}),{blocked:true});assert.equal(messages,0);assert.match(s.elements.updateStatus.textContent,/automatically/);s.setBlocked(false);s.idle();assert.equal(messages,1);assert.equal(s.saves,1);s.event('controllerchange');assert.equal(s.reloads,1);
});
test('explicit checking reports current version without reloading if nothing changed',async()=>{
  let calls=0;const reg=registration({},null);reg.update=async()=>{calls++;};const s=await setup(reg);const initial=calls;await s.elements.checkUpdates.onclick();assert.equal(calls,initial+1);assert.match(s.elements.updateStatus.textContent,/up to date/);assert.equal(s.reloads,0);
});
test('failed update checks report failure and allow retry',async()=>{
  const reg=registration({},null);reg.update=async()=>{throw Error('offline');};const s=await setup(reg);await s.elements.checkUpdates.onclick();assert.match(s.elements.updateStatus.textContent,/Could not check/);assert.equal(s.elements.checkUpdates.disabled,false);assert.equal(s.reloads,0);
});
