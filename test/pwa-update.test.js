import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
async function setup(reg,{blocked=false}={}){
  const elements=Object.fromEntries(['installStatus','aboutButton','checkUpdates','updateStatus'].map(id=>[id,{hidden:true,textContent:'',classes:new Set(),attributes:{},classList:{toggle(name,on){on?elements[id].classes.add(name):elements[id].classes.delete(name);}},setAttribute(name,value){this.attributes[name]=value;}}]));
  const events={},states=[];let reloads=0,saves=0;
  const page=new EventTarget();page.addEventListener('fieldnotes:update-state',event=>states.push(event.detail));page.addEventListener('fieldnotes:before-update',e=>e.detail.defer=blocked);page.addEventListener('fieldnotes:save-update',()=>saves++);
  const serviceWorker={register:async()=>reg,ready:Promise.resolve(reg),addEventListener:(name,fn)=>(events[name]||=[]).push(fn)};
  const context={document:{getElementById:id=>elements[id],addEventListener:()=>{}},window:page,CustomEvent,Event,navigator:{serviceWorker,onLine:true},matchMedia:()=>({matches:false}),isSecureContext:true,location:{reload:()=>reloads++}};
  vm.runInNewContext(await readFile(new URL('../public/pwa.js',import.meta.url),'utf8'),context);await Promise.resolve();await Promise.resolve();
  return {elements,states,event:name=>events[name]?.forEach(fn=>fn()),idle:()=>page.dispatchEvent(new Event('fieldnotes:idle')),setBlocked:value=>blocked=value,get reloads(){return reloads;},get saves(){return saves;}};
}
function registration(active,waiting){const events=new EventTarget();return {active,waiting,installing:null,addEventListener:events.addEventListener.bind(events),dispatchEvent:events.dispatchEvent.bind(events),update:async()=>{}};}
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


test('the About icon shows update activity through download, deferred installation, and activation',async()=>{
  const reg=registration({},null),s=await setup(reg,{blocked:true}),button=s.elements.aboutButton;
  assert.equal(button.classes.has('is-updating'),false);assert.equal(button.attributes['aria-busy'],'false');
  const worker=new EventTarget();worker.state='installing';const messages=[];worker.postMessage=value=>messages.push(value);reg.installing=worker;reg.dispatchEvent(new Event('updatefound'));
  assert.equal(button.classes.has('is-updating'),true);assert.match(button.attributes['aria-label'],/downloading/);assert.match(s.elements.updateStatus.textContent,/Downloading/);
  worker.state='installed';reg.installing=null;reg.waiting=worker;worker.dispatchEvent(new Event('statechange'));assert.equal(button.classes.has('is-updating'),true);assert.match(button.attributes['aria-label'],/waiting for reader/);assert.equal(messages.length,0);
  s.setBlocked(false);s.idle();assert.deepEqual(messages,['ACTIVATE_UPDATE']);assert.match(button.attributes['aria-label'],/installing/);assert.equal(button.attributes['aria-busy'],'true');assert.equal(button.classes.has('update-available'),false);s.event('controllerchange');assert.equal(s.reloads,1);
});

test('a failed download restores the ordinary About icon and successful first installation stays ordinary',async()=>{
  const reg=registration({},null),s=await setup(reg),worker=new EventTarget();worker.state='installing';reg.installing=worker;reg.dispatchEvent(new Event('updatefound'));assert.equal(s.elements.aboutButton.classes.has('is-updating'),true);
  worker.state='redundant';worker.dispatchEvent(new Event('statechange'));assert.equal(s.elements.aboutButton.classes.has('is-updating'),false);assert.equal(s.elements.aboutButton.attributes['aria-busy'],'false');assert.match(s.elements.updateStatus.textContent,/could not be installed/);
  const first=registration(null,null),initial=new EventTarget();initial.state='installing';first.installing=initial;const install=await setup(first);assert.equal(install.elements.aboutButton.classes.has('is-updating'),false);
});


test('reader receives update state before activation gates, and failure publishes idle to resume fetching',async()=>{
  const reg=registration({},null),s=await setup(reg,{blocked:true}),worker=new EventTarget();worker.state='installing';worker.postMessage=()=>{};reg.installing=worker;reg.dispatchEvent(new Event('updatefound'));assert.equal(s.states.at(-1).phase,'downloading');assert.equal(s.states.at(-1).active,true);
  reg.waiting=worker;reg.installing=null;worker.state='installed';worker.dispatchEvent(new Event('statechange'));assert.equal(s.states.at(-1).phase,'ready');s.setBlocked(false);s.idle();assert.equal(s.states.at(-1).phase,'installing');worker.state='redundant';worker.dispatchEvent(new Event('statechange'));assert.equal(s.states.at(-1).phase,'idle');assert.equal(s.states.at(-1).active,false);
});
