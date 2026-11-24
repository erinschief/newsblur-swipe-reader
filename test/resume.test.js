import {test} from 'node:test';
import assert from 'node:assert/strict';
import {saveUpdateResume,takeUpdateResume,saveReadingPosition,loadReadingPosition,clearReadingPosition} from '../public/resume.js';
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

test('reading memory persists locally across launches, saves deep positions and excludes sensitive fields',()=>{
  const s=storage(),state={hash:'1:abc',scope:'all',scrollY:1500,createdAt:1000,authenticated:true,accessToken:'secret',story_content:'private body'};
  assert.equal(saveReadingPosition(s,state,800),true);const saved=loadReadingPosition(s,100000000);assert.equal(saved.scrollY,1500);assert.equal(saved.hash,'1:abc');assert.equal(loadReadingPosition(s,100000000).hash,'1:abc');assert.doesNotMatch([...s.map.values()][0],/secret|private body/);
  for(const y of [0,400,800]){saveReadingPosition(s,{...state,scrollY:y},800);assert.equal(loadReadingPosition(s,1001).scrollY,0);}
  clearReadingPosition(s);assert.equal(loadReadingPosition(s,1001),null);
});
test('reading memory tolerates unavailable or invalid storage and forgets deferred deck order on reload',()=>{
  const blocked={getItem:()=>{throw Error('blocked');},setItem:()=>{throw Error('blocked');},removeItem:()=>{throw Error('blocked');}};assert.equal(saveReadingPosition(blocked,{scrollY:1400},800),false);assert.equal(loadReadingPosition(blocked),null);assert.doesNotThrow(()=>clearReadingPosition(blocked));
  const s=storage();s.setItem('fieldnotes.readingPosition','invalid');assert.equal(loadReadingPosition(s),null);saveReadingPosition(s,{hash:'1:abc',scope:'all',scrollY:1400,createdAt:1000,resetDeck:true},800);const value=loadReadingPosition(s,1001);assert.equal(value.hash,'');assert.equal(value.scrollY,0);
});
