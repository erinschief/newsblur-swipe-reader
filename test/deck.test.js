import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deckLayout,paperTransform} from '../public/deck.js';
import {appendUnread} from '../public/library.js';
import {swipeAway} from '../public/motion.js';
test('deck variations change paper shapes each turn and expose three offset layers',()=>{
  const tops=new Set();for(let turn=0;turn<6;turn++){const pose=deckLayout(turn);tops.add(pose.top.angle);assert.equal(pose.back.length,3);assert.equal(new Set(pose.back.map(p=>p.angle)).size,3);assert.ok(pose.back[0].y<0,'even a two-card stack exposes an upper corner');assert.ok(pose.back.some(p=>p.y>0),'lower corners remain visible');}
  assert.equal(tops.size,6);assert.deepEqual(deckLayout(0),deckLayout(6));
});
test('paper fan angles are visible while side drift stays bounded on long articles',()=>{
  for(const height of [500,5000,50000])for(const dx of [-500,-100,100,500]){
    const pose=deckLayout(0).top,values=paperTransform(pose,height,dx,800).slice(7,-1).split(',').map(Number);
    assert.ok(Math.abs(values[2]*height)<=22.001);assert.ok(Number.isFinite(values[1]));
  }
  assert.ok(Math.abs(deckLayout(0).back[0].angle)>2);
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
