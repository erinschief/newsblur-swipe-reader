import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
async function setup(reg,{blocked=false,version='v27',storage,controller=null,online=true,visibility='visible'}={}){
  const data=new Map();storage ||= {getItem:key=>data.get(key)||null,setItem:(key,value)=>data.set(key,value)};
  const events={},documentEvents={},states=[],timers=[];let reloads=0,saves=0;
  const page=new EventTarget();page.addEventListener('fieldnotes:update-state',event=>states.push(event.detail));page.addEventListener('fieldnotes:before-update',e=>e.detail.defer=blocked);page.addEventListener('fieldnotes:save-update',()=>saves++);
  const serviceWorker={controller,register:async()=>reg,ready:Promise.resolve(reg),addEventListener:(name,fn)=>(events[name]||=[]).push(fn)};
  const lastUpdatedTime={textContent:'',dateTime:'',attributes:{},setAttribute(name,value){this.attributes[name]=value;}};
  const document={getElementById:id=>id==='versionNote'?{textContent:version+' · test release'}:id==='lastUpdatedTime'?lastUpdatedTime:null,addEventListener:(name,fn)=>(documentEvents[name]||=[]).push(fn),visibilityState:visibility};
  const navigator={serviceWorker,onLine:online};
  const context={localStorage:storage,document,window:page,CustomEvent,Event,navigator,setTimeout:(run,delay)=>timers.push({run,delay}),matchMedia:()=>({matches:false}),isSecureContext:true,location:{reload:()=>reloads++}};
  vm.runInNewContext(await readFile(new URL('../public/pwa.js',import.meta.url),'utf8'),context);await Promise.resolve();await Promise.resolve();
  return {states,timers,lastUpdatedTime,event:name=>events[name]?.forEach(fn=>fn()),idle:()=>page.dispatchEvent(new Event('fieldnotes:idle')),setBlocked:value=>blocked=value,visibility(value){document.visibilityState=value;documentEvents.visibilitychange?.forEach(fn=>fn());},reconnect(){navigator.onLine=true;page.dispatchEvent(new Event('online'));},get reloads(){return reloads;},get saves(){return saves;}};
}
function registration(active,waiting){const events=new EventTarget();return {active,waiting,installing:null,addEventListener:events.addEventListener.bind(events),dispatchEvent:events.dispatchEvent.bind(events),update:async()=>{}};}
test('first installation does not reload itself',async()=>{
  const worker={postMessage:()=>assert.fail('first install must not request activation')};const reg=registration(null,worker),s=await setup(reg);reg.active=worker;reg.waiting=null;s.event('controllerchange');assert.equal(s.reloads,0);assert.equal(s.saves,0);
});
test('a waiting upgrade installs automatically and reloads once without a button',async()=>{
  const messages=[];const s=await setup(registration({},{postMessage:value=>messages.push(value)}));assert.deepEqual(messages,['ACTIVATE_UPDATE']);assert.equal(s.saves,1);assert.equal(s.reloads,0);s.event('controllerchange');s.event('controllerchange');assert.equal(s.reloads,1);
});
test('a held swipe/share blocks an upgrade until idle, then installs automatically',async()=>{
  let messages=0;const s=await setup(registration({},{postMessage:()=>messages++}),{blocked:true});assert.equal(messages,0);assert.equal(s.states.at(-1).phase,'ready');s.setBlocked(false);s.idle();assert.equal(messages,1);assert.equal(s.saves,1);s.event('controllerchange');assert.equal(s.reloads,1);
});
test('checks still run automatically at startup and on returning to the foreground',async()=>{
  let calls=0;const reg=registration({},null);reg.update=async()=>{calls++;};const s=await setup(reg);
  assert.equal(calls,1);s.visibility('hidden');assert.equal(calls,1);s.visibility('visible');assert.equal(calls,2);
  assert.equal(s.reloads,0);
});
test('reconnection checks for updates and a rejected check allows another automatic attempt',async()=>{
  let calls=0;const reg=registration({},null);reg.update=async()=>{if(++calls===1)throw Error('offline');};
  const s=await setup(reg,{online:false});assert.equal(calls,0);s.reconnect();assert.equal(calls,1);await Promise.resolve();
  s.visibility('visible');assert.equal(calls,2);assert.equal(s.reloads,0);
});


test('reader receives update state before activation gates, and failure publishes idle to resume fetching',async()=>{
  const reg=registration({},null),s=await setup(reg,{blocked:true}),worker=new EventTarget();worker.state='installing';worker.postMessage=()=>{};reg.installing=worker;reg.dispatchEvent(new Event('updatefound'));assert.equal(s.states.at(-1).phase,'downloading');assert.equal(s.states.at(-1).active,true);
  reg.waiting=worker;reg.installing=null;worker.state='installed';worker.dispatchEvent(new Event('statechange'));assert.equal(s.states.at(-1).phase,'ready');s.setBlocked(false);s.idle();assert.equal(s.states.at(-1).phase,'installing');worker.state='redundant';worker.dispatchEvent(new Event('statechange'));assert.equal(s.states.at(-1).phase,'idle');assert.equal(s.states.at(-1).active,false);
});


test('first installation and unavailable storage leave the banner idle',async()=>{
  const reg=registration(null,null),worker=new EventTarget();worker.state='installing';reg.installing=worker;
  const fresh=await setup(reg);assert.equal(fresh.states.at(-1).phase,'idle');
  const existing=await setup(registration({},null),{controller:{}});assert.equal(existing.states.at(-1).phase,'idle');
  const blocked=await setup(registration({},null),{storage:{getItem:()=>{throw Error('blocked');},setItem:()=>{throw Error('blocked');}}});
  assert.equal(blocked.states.at(-1).phase,'idle');
});

test('a new release announces its version and note once for five seconds in the foreground and stores install timestamp',async()=>{
  const data=new Map([['fieldnotes.releaseNotice',JSON.stringify({version:'v26',installedAt:'2026-12-01T10:00:00.000Z'})]]);
  const storage={getItem:key=>data.get(key)||null,setItem:(key,value)=>data.set(key,value)};
  const s=await setup(registration({},null),{storage,visibility:'hidden'});
  assert.equal(s.states.at(-1).phase,'idle');assert.equal(s.timers.length,0);
  s.visibility('visible');await Promise.resolve();s.idle();
  assert.equal(s.states.at(-1).phase,'applied');
  assert.equal(s.states.at(-1).message,'App updated · v27 · test release');
  assert.equal(s.states.at(-1).active,false);
  assert.equal(s.timers.length,1);assert.equal(s.timers[0].delay,5000);
  s.timers[0].run();assert.equal(s.states.at(-1).phase,'idle');
  const receipt=JSON.parse(data.get('fieldnotes.releaseNotice'));
  assert.equal(receipt.version,'v27');
  assert.equal(Number.isNaN(Date.parse(receipt.installedAt)),false);
  assert.equal(s.lastUpdatedTime.attributes.datetime,receipt.installedAt);
  assert.equal(Boolean(s.lastUpdatedTime.textContent),true);
  const same=await setup(registration({},null),{storage});
  assert.equal(same.states.some(state=>state.phase==='applied'),false);
  assert.equal(JSON.parse(data.get('fieldnotes.releaseNotice')).installedAt,receipt.installedAt);
});
