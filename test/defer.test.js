import {test} from 'node:test';
import assert from 'node:assert/strict';
import {appendUnread,sendToBottom} from '../public/library.js';
import {commitAction} from '../public/logic.js';
import {swipeAway} from '../public/motion.js';
import {saveUpdateResume,takeUpdateResume} from '../public/resume.js';
const story=(hash,day)=>({story_hash:hash,story_timestamp:Date.parse(`2026-11-${day}T12:00:00Z`)/1000,read_status:0});
const a=story('A','01'),b=story('B','02'),c=story('C','03'),d=story('D','04');
const hashes=queue=>queue.map(s=>s.story_hash);
test('send-to-bottom cycles deferred cards after ordinary cards in move order',()=>{
  const deferred=new Set();let queue=[a,b,c];queue=sendToBottom(queue,deferred);assert.deepEqual(hashes(queue),['B','C','A']);queue=sendToBottom(queue,deferred);assert.deepEqual(hashes(queue),['C','A','B']);
  queue=queue.slice(1);assert.deepEqual(hashes(queue),['A','B']);queue=sendToBottom(queue,deferred);assert.deepEqual(hashes(queue),['B','A']);assert.deepEqual([...deferred],['B','A']);assert.equal(a.read_status,0);assert.equal(queue.length,2);
});
test('background refresh preserves the current card but cannot sort deferred articles back up',()=>{
  const deferred=new Set(['A']);const queue=appendUnread([b,c,a],[d,a],new Set(),deferred);assert.equal(queue[0],b);assert.deepEqual(hashes(queue),['B','C','D','A']);
  assert.deepEqual(hashes(appendUnread([], [a,b,c,d],new Set(),deferred)),['B','C','D','A']);
});
test('after a deferral a newly fetched ordinary card precedes the deferred-only tail',()=>{
  const deferred=new Set(['A','B']);assert.deepEqual(hashes(appendUnread([a,b],[c,d],new Set(),deferred,false)),['C','D','A','B']);
});
test('reload discards in-memory deferral and restores true oldest-first',()=>{
  const deferred=new Set(['A']);assert.deepEqual(hashes(appendUnread([], [c,a,b],new Set(),deferred)),['B','C','A']);assert.deepEqual(hashes(appendUnread([], [c,a,b])),['A','B','C']);
});
test('defer transaction never invokes sharing, mark read, or read advancement',async()=>{
  const calls=[];await commitAction('defer',{defer:async()=>calls.push('defer'),share:async()=>assert.fail(),mark:async()=>assert.fail(),advance:async()=>assert.fail()});assert.deepEqual(calls,['defer']);
});
test('a one-card deck stays unread and its bottom is still the same card',()=>{
  const deferred=new Set();assert.deepEqual(sendToBottom([a],deferred),[a]);assert.equal(a.read_status,0);assert.deepEqual([...deferred],['A']);assert.deepEqual(sendToBottom([],deferred),[]);
});
test('downward departure sweeps off the bottom of the screen at full opacity without rotating text',async()=>{
  let frames;const result=swipeAway({animate:f=>{frames=f;return {finished:Promise.resolve(),cancel:()=>{}};}},'defer',0,{width:390,height:800,axis:'down',dy:80});
  assert.equal(frames[0].transform,'translate3d(0,80px,0) rotate(0deg)');
  assert.equal(frames[0].opacity,1);
  assert.equal(frames[1].transform,'translate3d(0,848px,0) rotate(0deg)');
  assert.equal(frames[1].opacity,1);
  await result.finished;
});
test('automatic reload after deferral cannot pin a deferred card above the oldest',()=>{
  let data;const storage={setItem:(_,value)=>data=value,getItem:()=>data,removeItem:()=>data=null};saveUpdateResume(storage,{resetDeck:true,hash:'B',scope:'all',scrollY:1500,createdAt:100,authenticated:true,deferred:['A'],consumedDemo:[]});
  assert.doesNotMatch(data,/deferred/);const restored=takeUpdateResume(storage,101);assert.equal(restored.hash,'');assert.equal(restored.scrollY,0);
});
