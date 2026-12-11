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
test('reading memory persists deferred story order unless resetDeck is set and tolerates unavailable or invalid storage',()=>{
  const blocked={getItem:()=>{throw Error('blocked');},setItem:()=>{throw Error('blocked');},removeItem:()=>{throw Error('blocked');}};assert.equal(saveReadingPosition(blocked,{scrollY:1400},800),false);assert.equal(loadReadingPosition(blocked),null);assert.doesNotThrow(()=>clearReadingPosition(blocked));
  const s=storage();s.setItem('fieldnotes.readingPosition','invalid');assert.equal(loadReadingPosition(s),null);
  saveReadingPosition(s,{hash:'1:b',scope:'all',scrollY:240,createdAt:1000,authenticated:true,deferred:['1:a','']},0);
  const kept=loadReadingPosition(s,1001);assert.equal(kept.hash,'1:b');assert.equal(kept.scrollY,240);assert.deepEqual(kept.deferred,['1:a']);
  saveReadingPosition(s,{hash:'1:abc',scope:'all',scrollY:1400,createdAt:1000,resetDeck:true,deferred:['1:a']},800);const value=loadReadingPosition(s,1001);assert.equal(value.hash,'');assert.equal(value.scrollY,0);assert.equal(value.deferred,undefined);
});

test('scroll-to-top detection saves the start of a native animated jump and ignores touch momentum',async()=>{
  const {createScrollToTopTracker}=await import('../public/resume.js');
  let clock=0;
  const tracker=createScrollToTopTracker({now:()=>clock});
  tracker.reset(1800);
  for(const [time,y] of [[10,1650],[100,900],[185,220],[260,40]]){
    clock=time;
    assert.equal(tracker.observe(y),null);
  }
  clock=315;
  assert.equal(tracker.observe(0),1800);
  tracker.reset(1800);
  tracker.input();
  for(const [time,y] of [[375,1700],[600,1200],[850,400],[1100,0]]){
    clock=time;
    assert.equal(tracker.observe(y),null);
  }
});
