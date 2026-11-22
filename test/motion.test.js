import {test} from 'node:test';
import assert from 'node:assert/strict';
import {swipeAway} from '../public/motion.js';
import {commitAction} from '../public/logic.js';

test('departures continue from the thumb toward the matching action and can restore the card',async()=>{
  for(const [action,dx,sign]of [['read',130,1],['share',-130,-1]]){
    let cancelled=false,frames,options;
    const card={animate:(f,o)=>{frames=f;options=o;return {finished:Promise.resolve(),cancel:()=>cancelled=true};}};
    const departure=swipeAway(card,action,dx,{width:390});
    assert.ok(frames[0].transform.includes(`${dx}px`));
    assert.match(frames[1].transform,sign===1?/translate3d\([\d.]+px/:/translate3d\(-[\d.]+px/);
    assert.equal(frames[1].opacity,0);assert.equal(options.fill,'forwards');
    await departure.finished;departure.cancel();assert.equal(cancelled,true);
  }
});
test('reduced motion and browsers without animation still complete actions',async()=>{
  await swipeAway({animate:()=>assert.fail('must not animate')},'read',120,{width:390,reducedMotion:true}).finished;
  await swipeAway({},'share',-120,{width:390}).finished;
});
test('advance waits for an asynchronous departure before the action completes',async()=>{
  let finish,done=false;const events=[];
  const animation=new Promise(resolve=>finish=resolve);
  const task=commitAction('read',{mark:async()=>events.push('mark'),advance:async()=>{await animation;events.push('advance');}}).then(()=>done=true);
  await Promise.resolve();assert.equal(done,false);assert.deepEqual(events,['mark']);
  finish();await task;assert.deepEqual(events,['mark','advance']);
});
test('share rejection keeps the story and allows departure to be rolled back',async()=>{
  let restored=false,marked=false,advanced=false;
  const departure=swipeAway({animate:()=>({finished:Promise.resolve(),cancel:()=>restored=true})},'share',-120,{width:390});
  try{await assert.rejects(commitAction('share',{share:async()=>{throw Object.assign(new Error('cancel'),{name:'AbortError'});},mark:async()=>marked=true,advance:()=>advanced=true}));}finally{departure.cancel();}
  assert.equal(restored,true);assert.equal(marked,false);assert.equal(advanced,false);
});
