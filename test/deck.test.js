import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deckLayout,paperTilt} from '../public/deck.js';
import {appendUnread} from '../public/library.js';
import {swipeAway} from '../public/motion.js';
test('deck variations change paper shapes each turn and expose three offset layers',()=>{
  const tops=new Set();for(let turn=0;turn<6;turn++){const pose=deckLayout(turn);tops.add(pose.top);assert.equal(pose.back.length,3);assert.equal(new Set(pose.back.map(p=>p.shape)).size,3);assert.deepEqual(pose.back.map(p=>p.y),[4,8,12]);}
  assert.equal(tops.size,6);assert.deepEqual(deckLayout(0),deckLayout(6));
});
test('paper tilt is independent of level text and bounded for very tall articles',()=>{
  for(const height of [500,5000,50000])for(const dx of [-500,-100,100,500])assert.ok(Math.abs(Math.tan(paperTilt(dx,800,height)*Math.PI/180)*height)<=10.001);
});
test('initial queues sort oldest-first and upcoming refreshes retain the current article',()=>{
  const story=(id,date)=>({story_hash:id,story_timestamp:Date.parse(date)/1000});
  const old=story('old','2020-01-01'),middle=story('middle','2023-01-01'),fresh=story('new','2026-01-01');
  assert.deepEqual(appendUnread([],[fresh,old,middle]).map(s=>s.story_hash),['old','middle','new']);
  const queued=appendUnread([middle,fresh],[old]);assert.equal(queued[0],middle);assert.deepEqual(queued.map(s=>s.story_hash),['middle','old','new']);
});
test('pull-up departure preserves the vertical drag offset and keeps text horizontal',async()=>{
  let frames;const motion=swipeAway({animate:f=>{frames=f;return {finished:Promise.resolve(),cancel:()=>{}};}},'read',0,{width:390,height:800,axis:'up',dy:-90});
  assert.equal(frames[0].transform,'translate3d(0,-90px,0) rotate(0deg)');assert.match(frames[1].transform,/translate3d\(0,-\d+px,0\) rotate\(0deg\)/);await motion.finished;
});
