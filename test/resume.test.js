import {test} from 'node:test';
import assert from 'node:assert/strict';
import {saveUpdateResume,takeUpdateResume} from '../public/resume.js';
function storage(){const map=new Map();return {getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k),map};}
test('automatic reload marker is one-use local metadata and excludes tokens/article bodies',()=>{
  const s=storage(),state={hash:'1:abc',scope:'all',scrollY:1520,createdAt:10000,authenticated:true,deckTurn:4,accessToken:'must-not-save',story_content:'must-not-save',consumedDemo:[]};
  assert.equal(saveUpdateResume(s,state),true);const raw=[...s.map.values()][0];assert.doesNotMatch(raw,/must-not-save/);const restored=takeUpdateResume(s,10001);assert.equal(restored.hash,'1:abc');assert.equal(restored.scrollY,1520);assert.equal(takeUpdateResume(s,10001),null);
});
test('expired or malformed reload markers cannot hijack reader state',()=>{
  const s=storage();saveUpdateResume(s,{hash:'1:abc',scope:'all',scrollY:100,createdAt:1});assert.equal(takeUpdateResume(s,1800002),null);s.setItem('fieldnotes.updateResume','invalid');assert.equal(takeUpdateResume(s),null);
});
test('unavailable local session storage does not block an app update',()=>{
  const s={setItem:()=>{throw Error('blocked');},getItem:()=>{throw Error('blocked');}};assert.equal(saveUpdateResume(s,{}),false);assert.equal(takeUpdateResume(s),null);
});
