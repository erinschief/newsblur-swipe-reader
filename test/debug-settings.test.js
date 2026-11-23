import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {debugPreferences} from '../public/preferences.js';

async function settings(storage){
  const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,{value:'',checked:false,setAttribute:()=>{},classList:{toggle:()=>{}}});return nodes.get(id);};
  const context={storage,document:{getElementById:get,documentElement:{dataset:{},style:{setProperty:()=>{}}},addEventListener:()=>{}},matchMedia:()=>({matches:false,addEventListener:()=>{}})};
  const source=(await readFile(new URL('../public/preferences.js',import.meta.url),'utf8')).replace(/^export /gm,'');
  const api=vm.runInNewContext(source+'\ninitSettings({storage,onRetry:()=>{}})',context);
  return {api,get};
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
