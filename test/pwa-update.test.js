import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
async function setup(reg,{blocked=false,version='v27',storage,controller=null,online=true,visibility='visible'}={}){
  const elements=Object.fromEntries(['aboutButton','versionNote'].map(id=>[id,{hidden:true,textContent:'',classes:new Set(),attributes:{},classList:{toggle(name,on){on?elements[id].classes.add(name):elements[id].classes.delete(name);}},setAttribute(name,value){this.attributes[name]=value;}}]));
  elements.versionNote.textContent=version+' · test release';
  const data=new Map();storage ||= {getItem:key=>data.get(key)||null,setItem:(key,value)=>data.set(key,value)};
  const events={},documentEvents={},states=[],timers=[];let reloads=0,saves=0;
  const page=new EventTarget();page.addEventListener('fieldnotes:update-state',event=>states.push(event.detail));page.addEventListener('fieldnotes:before-update',e=>e.detail.defer=blocked);page.addEventListener('fieldnotes:save-update',()=>saves++);
  const serviceWorker={controller,register:async()=>reg,ready:Promise.resolve(reg),addEventListener:(name,fn)=>(events[name]||=[]).push(fn)};
  const document={getElementById:id=>elements[id],addEventListener:(name,fn)=>(documentEvents[name]||=[]).push(fn),visibilityState:visibility};
  const navigator={serviceWorker,onLine:online};
  const context={localStorage:storage,document,window:page,CustomEvent,Event,navigator,setTimeout:(run,delay)=>timers.push({run,delay}),matchMedia:()=>({matches:false}),isSecureContext:true,location:{reload:()=>reloads++}};
  vm.runInNewContext(await readFile(new URL('../public/pwa.js',import.meta.url),'utf8'),context);await Promise.resolve();await Promise.resolve();
  return {elements,states,timers,openAbout:()=>page.dispatchEvent(new Event('fieldnotes:about-open')),event:name=>events[name]?.forEach(fn=>fn()),idle:()=>page.dispatchEvent(new Event('fieldnotes:idle')),setBlocked:value=>blocked=value,visibility(value){document.visibilityState=value;documentEvents.visibilitychange?.forEach(fn=>fn());},reconnect(){navigator.onLine=true;page.dispatchEvent(new Event('online'));},get reloads(){return reloads;},get saves(){return saves;}};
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


test('the About icon shows update activity through download, deferred installation, and activation',async()=>{
  const reg=registration({},null),s=await setup(reg,{blocked:true}),button=s.elements.aboutButton;
  assert.equal(button.classes.has('is-updating'),false);assert.equal(button.attributes['aria-busy'],'false');
  const worker=new EventTarget();worker.state='installing';const messages=[];worker.postMessage=value=>messages.push(value);reg.installing=worker;reg.dispatchEvent(new Event('updatefound'));
  assert.equal(button.classes.has('is-updating'),true);assert.match(button.attributes['aria-label'],/downloading/);
  worker.state='installed';reg.installing=null;reg.waiting=worker;worker.dispatchEvent(new Event('statechange'));assert.equal(button.classes.has('is-updating'),true);assert.match(button.attributes['aria-label'],/waiting for reader/);assert.equal(messages.length,0);
  s.setBlocked(false);s.idle();assert.deepEqual(messages,['ACTIVATE_UPDATE']);assert.match(button.attributes['aria-label'],/installing/);assert.equal(button.attributes['aria-busy'],'true');assert.equal(button.classes.has('update-available'),false);s.event('controllerchange');assert.equal(s.reloads,1);
});

test('a failed download restores the ordinary About icon and successful first installation stays ordinary',async()=>{
  const reg=registration({},null),s=await setup(reg),worker=new EventTarget();worker.state='installing';reg.installing=worker;reg.dispatchEvent(new Event('updatefound'));assert.equal(s.elements.aboutButton.classes.has('is-updating'),true);
  worker.state='redundant';worker.dispatchEvent(new Event('statechange'));assert.equal(s.elements.aboutButton.classes.has('is-updating'),false);assert.equal(s.elements.aboutButton.attributes['aria-busy'],'false');
  const first=registration(null,null),initial=new EventTarget();initial.state='installing';first.installing=initial;const install=await setup(first);assert.equal(install.elements.aboutButton.classes.has('is-updating'),false);
});


test('reader receives update state before activation gates, and failure publishes idle to resume fetching',async()=>{
  const reg=registration({},null),s=await setup(reg,{blocked:true}),worker=new EventTarget();worker.state='installing';worker.postMessage=()=>{};reg.installing=worker;reg.dispatchEvent(new Event('updatefound'));assert.equal(s.states.at(-1).phase,'downloading');assert.equal(s.states.at(-1).active,true);
  reg.waiting=worker;reg.installing=null;worker.state='installed';worker.dispatchEvent(new Event('statechange'));assert.equal(s.states.at(-1).phase,'ready');s.setBlocked(false);s.idle();assert.equal(s.states.at(-1).phase,'installing');worker.state='redundant';worker.dispatchEvent(new Event('statechange'));assert.equal(s.states.at(-1).phase,'idle');assert.equal(s.states.at(-1).active,false);
});


test('a newly installed version shows a blue-dot state until About is opened, including across launches',async()=>{
 const data=new Map([['fieldnotes.releaseNotice',JSON.stringify({version:'v26',unseen:false})]]),storage={getItem:key=>data.get(key)||null,setItem:(key,value)=>data.set(key,value)};
 const first=await setup(registration({},null),{storage});assert.equal(first.elements.aboutButton.classes.has('has-installed-update'),true);assert.match(first.elements.aboutButton.attributes['aria-label'],/new version installed/);
 const again=await setup(registration({},null),{storage});assert.equal(again.elements.aboutButton.classes.has('has-installed-update'),true);again.openAbout();assert.equal(again.elements.aboutButton.classes.has('has-installed-update'),false);assert.equal(JSON.parse(data.get('fieldnotes.releaseNotice')).unseen,false);
 const read=await setup(registration({},null),{storage});assert.equal(read.elements.aboutButton.classes.has('has-installed-update'),false);const next=await setup(registration({},null),{storage,version:'v28'});assert.equal(next.elements.aboutButton.classes.has('has-installed-update'),true);
});

test('first installation has no update dot; existing installs can bootstrap the release receipt',async()=>{
 const fresh=await setup(registration(null,null));assert.equal(fresh.elements.aboutButton.classes.has('has-installed-update'),false);
 const existing=await setup(registration({},null),{controller:{}});assert.equal(existing.elements.aboutButton.classes.has('has-installed-update'),true);
 const blocked=await setup(registration({},null),{storage:{getItem:()=>{throw Error('blocked');},setItem:()=>{throw Error('blocked');}}});assert.equal(blocked.elements.aboutButton.attributes['aria-busy'],'false');
});

test('a new release announces its version and note once for five seconds in the foreground',async()=>{
  const data=new Map([['fieldnotes.releaseNotice',JSON.stringify({version:'v26',unseen:false})]]);
  const storage={getItem:key=>data.get(key)||null,setItem:(key,value)=>data.set(key,value)};
  const s=await setup(registration({},null),{storage,visibility:'hidden'});
  assert.equal(s.states.at(-1).phase,'idle');assert.equal(s.timers.length,0);
  s.visibility('visible');await Promise.resolve();s.idle();
  assert.equal(s.states.at(-1).phase,'applied');
  assert.equal(s.states.at(-1).message,'App updated · v27 · test release');
  assert.equal(s.states.at(-1).active,false);
  assert.equal(s.timers.length,1);assert.equal(s.timers[0].delay,5000);
  s.timers[0].run();assert.equal(s.states.at(-1).phase,'idle');
  assert.equal(s.elements.aboutButton.classes.has('has-installed-update'),true);
  const same=await setup(registration({},null),{storage});
  assert.equal(same.states.some(state=>state.phase==='applied'),false);
});
