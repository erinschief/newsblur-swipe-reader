import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {debugPreferences} from '../public/preferences.js';

async function settings(storage,{dark=false}={}){
  const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,{value:'',checked:false,setAttribute:()=>{},classList:{toggle:()=>{}}});return nodes.get(id);};
  let onAppearanceChange=()=>{};const media={matches:dark,addEventListener:(name,fn)=>{onAppearanceChange=fn;}},chrome={setAttribute:(name,value)=>{chrome[name]=value;}};
  const context={storage,document:{getElementById:get,documentElement:{dataset:{},style:{setProperty:()=>{}}},querySelector:()=>chrome,addEventListener:()=>{}},matchMedia:()=>media};
  const source=(await readFile(new URL('../public/preferences.js',import.meta.url),'utf8')).replace(/^export /gm,'');
  const api=vm.runInNewContext(source+'\ninitSettings({storage,onRetry:()=>{}})',context);
  return {api,get,root:context.document.documentElement,chrome,setDark:value=>{media.matches=value;onAppearanceChange();}};
}

test('debug override defaults off and persists only a boolean device preference',async()=>{
  for(const value of [undefined,null,{}, {tidyEveryReturn:'true'},{tidyEveryReturn:1}])assert.equal(debugPreferences(value).tidyEveryReturn,false);
  const saved=new Map(),storage={getItem:key=>saved.get(key)||null,setItem:(key,value)=>saved.set(key,value)};
  const first=await settings(storage);assert.equal(first.api.tidyEveryReturn(),false);assert.equal(first.get('debugTidyReturns').checked,false);
  first.get('debugTidyReturns').onchange({target:{checked:true}});assert.equal(first.api.tidyEveryReturn(),true);assert.deepEqual([...saved.keys()],['fieldnotes.debug']);assert.deepEqual(JSON.parse(saved.get('fieldnotes.debug')),{tidyEveryReturn:true});
  const reloaded=await settings(storage);assert.equal(reloaded.get('debugTidyReturns').checked,true);assert.equal(reloaded.api.tidyEveryReturn(),true);
  reloaded.get('debugTidyReturns').onchange({target:{checked:false}});assert.equal((await settings(storage)).api.tidyEveryReturn(),false);
});

test('blocked device storage still allows a session-only debug toggle and explains it',async()=>{
  const s=await settings({getItem:()=>{throw Error('blocked');},setItem:()=>{throw Error('blocked');}});
  s.get('debugTidyReturns').onchange({target:{checked:true}});assert.equal(s.api.tidyEveryReturn(),true);assert.match(s.get('debugStatus').textContent,/this session/);
});


test('Green is the default; both palettes honor system and explicit appearance and persist locally',async()=>{
  const saved=new Map(),storage={getItem:key=>saved.get(key)||null,setItem:(key,value)=>saved.set(key,value)};
  const s=await settings(storage);assert.equal(s.root.dataset.palette,'green');assert.equal(s.root.dataset.theme,'light');assert.equal(s.chrome.content,'#f6f3eb');
  s.setDark(true);assert.equal(s.root.dataset.theme,'dark');assert.equal(s.chrome.content,'#18221e');
  s.get('pref-palette').onchange({target:{value:'lire'}});assert.equal(s.root.dataset.palette,'lire');assert.equal(s.root.dataset.theme,'dark');assert.equal(s.chrome.content,'#1f1f1f');
  s.setDark(false);assert.equal(s.root.dataset.theme,'light');assert.equal(s.chrome.content,'#f6f4f4');
  s.get('pref-theme').onchange({target:{value:'dark'}});s.setDark(false);assert.equal(s.root.dataset.theme,'dark');assert.equal(s.get('themeSummary').textContent,'lire · Dark');
  const reloaded=await settings(storage);assert.equal(reloaded.root.dataset.palette,'lire');assert.equal(reloaded.root.dataset.theme,'dark');
  reloaded.get('pref-palette').onchange({target:{value:'green'}});assert.equal(reloaded.root.dataset.theme,'dark');assert.equal(reloaded.chrome.content,'#18221e');
  reloaded.get('pref-theme').onchange({target:{value:'light'}});reloaded.setDark(true);assert.equal(reloaded.root.dataset.theme,'light');
  assert.deepEqual([...saved.keys()],['fieldnotes.preferences']);
});
test('existing appearance choices migrate to Green and unavailable storage does not block palette changes',async()=>{
  const old=await settings({getItem:key=>key==='fieldnotes.preferences'?JSON.stringify({theme:'dark',font:'sans',size:22}):null,setItem:()=>{}});
  assert.equal(old.root.dataset.palette,'green');assert.equal(old.root.dataset.theme,'dark');assert.equal(old.get('pref-font').value,'sans');assert.equal(old.get('pref-size').value,'22');
  const s=await settings({getItem:()=>{throw Error('blocked');},setItem:()=>{throw Error('blocked');}});
  s.get('pref-palette').onchange({target:{value:'lire'}});assert.equal(s.root.dataset.palette,'lire');assert.match(s.get('preferenceStatus').textContent,/could not save/);
});
