import {test} from 'node:test';
import assert from 'node:assert/strict';
import {swipeAway,swipeTransform,tuckUnderDeck,cardFrame,riseStack,exitStack,bindStackCount} from '../public/motion.js';
import {deckLayout,paperTransform} from '../public/deck.js';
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

test('horizontal back-and-forth motion retains v8 thumb translation after a downward departure',async()=>{
  await swipeAway({animate:()=>({finished:Promise.resolve(),cancel:()=>{}})},'defer',0,{width:390,axis:'down',dy:90}).finished;
  for(const dx of [-160,-60,0,60,160,0]){
    const expected=`translate3d(${dx}px,${-Math.min(10,Math.abs(dx)*.04)}px,0) rotate(0deg)`;
    assert.equal(swipeTransform(dx),expected);
    let frames;swipeAway({animate:f=>{frames=f;return {finished:Promise.resolve(),cancel:()=>{}};}},dx<0?'share':'read',dx,{width:390});assert.equal(frames[0].transform,expected);
  }
});

test('tuck animation moves a paper-only skin behind the next card and cleans up on completion or cancellation',async()=>{
  for(const interrupted of [false,true]){
    let frames,finish,removed=false,cancelled=false;const classes=new Set();
    const skin={style:{},setAttribute:(key,value)=>assert.equal(key==='aria-hidden'&&value==='true',true),animate:f=>{frames=f;return {finished:new Promise(resolve=>finish=resolve),cancel:()=>cancelled=true};},remove:()=>removed=true};
    const stage={animate:()=>{},ownerDocument:{createElement:tag=>{assert.equal(tag,'div');return skin;}},classList:{add:name=>classes.add(name),remove:name=>classes.delete(name)},append:element=>assert.equal(element,skin)};
    const motion=tuckUnderDeck(stage,{height:5000,dy:170,targetTransform:'matrix(1,0,0,1,5,-12)'});
    assert.equal(skin.className,'paper tucked-paper');assert.equal(skin.style.height,'5000px');assert.ok(classes.has('tucking'));assert.match(frames[0].transform,/0,170px/);assert.equal(frames[1].transform,'matrix(1,0,0,1,5,-12)');
    if(interrupted)motion.cancel();finish();await motion.finished;assert.equal(removed,true);assert.equal(cancelled,true);assert.equal(classes.has('tucking'),false);
  }
});

test('reduced motion skips the under-deck skin as well as the departure',async()=>{
  const stage={animate:()=>assert.fail(),ownerDocument:{createElement:()=>assert.fail()}};
  await tuckUnderDeck(stage,{reducedMotion:true}).finished;
  await tuckUnderDeck({},{}).finished;
});

test('card border holds its resting shape through back-and-forth and vertical drags at any article length',()=>{
  for(const height of [280,5000,50000])for(let turn=0;turn<6;turn++){
    const pose=deckLayout(turn).top,outline=paperTransform(pose,height);
    for(const dx of [-180,-60,0,60,180,60,0,-60]){
      const visual=cardFrame({dx,pose,height});assert.equal(visual.card,swipeTransform(dx));assert.equal(visual.paper,outline);
    }
    for(const [axis,dy]of [['down',110],['up',-110],['horizontal',0]]){
      const visual=cardFrame({axis,dy,pose,height});assert.equal(visual.paper,outline);assert.match(visual.card,/rotate\(0deg\)/);
    }
  }
});


test('large vertical releases start departure and bottom insertion at the full drag offset',async()=>{
  for(const [axis,dy,action] of [['up',-520,'read'],['down',520,'defer']]){
    let frames;const departure=swipeAway({animate:f=>{frames=f;return {finished:Promise.resolve(),cancel(){}};}},action,0,{width:390,height:844,axis,dy});assert.equal(frames[0].transform,`translate3d(0,${dy}px,0) rotate(0deg)`);await departure.finished;
    if(axis==='down'){
      const endY=Number(frames[1].transform.match(/0,([\d.]+)px/)[1]);
      assert.ok(endY>844&&endY>dy,'downward departure clears the bottom of the screen');
      assert.equal(frames[0].opacity,1);
      assert.equal(frames[1].opacity,1);
    }else assert.ok(Number(frames[1].transform.match(/0,(-[\d.]+)px/)[1])<dy);
  }
});


test('a next-folder deck continues upward from its release offset without a fade or bounce',async()=>{
 let frames,options,cancelled=false;const motion=riseStack({animate:(f,o)=>{frames=f;options=o;return {finished:Promise.resolve(),cancel:()=>cancelled=true};}},{fromY:420});assert.equal(frames[0].transform,'translate3d(0,420px,0)');assert.equal(frames[1].transform,'translate3d(0,0,0)');assert.equal(options.duration,320);assert.equal(frames.some(frame=>'opacity'in frame),false);await motion.finished;motion.cancel();assert.equal(cancelled,true);
 await riseStack({animate:()=>assert.fail()},{fromY:420,reducedMotion:true}).finished;await riseStack({animate:()=>assert.fail()},{fromY:0}).finished;
});

test('exitStack animates a cloned stack vertically offscreen and removes it on completion',async()=>{
  let frames,options,removed=false,appended=null,strippedIds=0;
  const ghost={
    className:'stage',style:{},
    removeAttribute(name){if(name==='id')strippedIds++;},
    querySelectorAll(){return [{removeAttribute(name){if(name==='id')strippedIds++;}}];},
    setAttribute(){},
    animate(f,o){frames=f;options=o;return {finished:Promise.resolve(),cancel(){}};},
    remove(){removed=true;}
  };
  const stage={
    hidden:false,
    animate(){},
    getBoundingClientRect:()=>({top:120,left:20,width:350,height:600}),
    cloneNode:()=>ghost,
    ownerDocument:{body:{append(node){appended=node;}}}
  };
  const motion=exitStack(stage,{toY:-800});
  assert.equal(appended,ghost);
  assert.equal(strippedIds,2);
  assert.equal(frames.length,3);
  assert.equal(frames[0].transform,'translate3d(0,0,0)');
  assert.equal(frames[1].transform,'translate3d(0,14px,0)');
  assert.equal(frames[2].transform,'translate3d(0,-800px,0)');
  assert.equal(options.duration,560);
  await motion.finished;
  assert.equal(removed,true);
  await exitStack(stage,{toY:-800,reducedMotion:true}).finished;
});

function stackCountTest(){
  const callbacks=new Map();
  let nextFrame=0,reduced=false;
  const element=()=>({children:[],style:{},setAttribute(){},append(...children){this.children.push(...children);},
    replaceChildren(...children){this.children=children;}});
  const defaultView={
    requestAnimationFrame(callback){callbacks.set(++nextFrame,callback);return nextFrame;},
    cancelAnimationFrame(id){callbacks.delete(id);}
  };
  const number=element(),digits=element();
  const setCount=bindStackCount({document:{createElement:element,defaultView},number,digits,caption:element(),reducedMotion:()=>reduced});
  return {number,digits,setCount,callbacks,reduce(){reduced=true;},
    advance(timestamp){const pending=[...callbacks.values()];callbacks.clear();pending.forEach(callback=>callback(timestamp));},
    read:()=>digits.children.map(child=>child.textContent).join(''),
    face:index=>digits.children.map(column=>column.children[index].textContent).join('').trim()};
}

test('a fifteen-count roll traverses each number and moves higher digits at carries and borrows',()=>{
  for(const [from,to] of [[97,112],[112,97]]){
    const counter=stackCountTest();
    counter.setCount(from,'all',false);
    counter.setCount(to,'all',true);
    counter.advance(0);
    assert.equal(counter.number.textContent,String(to));
    const sign=Math.sign(to-from);
    for(let step=0;step<15;step++){
      counter.advance(step*40+20);
      const before=from+sign*step,after=before+sign;
      assert.equal(counter.face(0),String(Math.min(before,after)));
      assert.equal(counter.face(1),String(Math.max(before,after)));
      const movingPlaces=counter.digits.children.map(column=>Boolean(column.children[0].style.transform));
      const lower=String(Math.min(before,after)).padStart(3),higher=String(Math.max(before,after)).padStart(3);
      assert.deepEqual(movingPlaces,Array.from(lower,(digit,index)=>digit!==higher[index]));
    }
    const restingFace=()=>counter.digits.children.at(-1).children[sign>0?1:0];
    counter.advance(600);
    const first=restingFace().style.opacity;
    counter.advance(625);
    const next=restingFace().style.opacity;
    counter.advance(650);
    const last=restingFace().style.opacity;
    assert.equal(restingFace().textContent,String(to).at(-1));
    assert.ok(next-first>last-next&&last>next,'the last digit slows as it settles');
    counter.advance(675);
    assert.equal(counter.read(),String(to));
    assert.equal(counter.callbacks.size,0);
  }
});

test('the unread count reverses from its current pose and clears old motion on scope changes or reduced motion',()=>{
  const counter=stackCountTest();
  counter.setCount(98,'all',false);
  assert.equal(counter.callbacks.size,0);
  counter.setCount(99,'all',true);
  counter.advance(0);
  counter.advance(60);
  const outgoing=counter.digits.children.at(-1).children[0];
  const position=()=>parseFloat(outgoing.style.transform.slice('translateY('.length));
  const beforeReverse=position();
  assert.ok(beforeReverse<0);
  counter.setCount(98,'all',true);
  assert.equal(counter.callbacks.size,1);
  counter.advance(60);
  assert.equal(position(),beforeReverse);
  counter.advance(100);
  assert.ok(position()>beforeReverse);
  counter.setCount(7,'feed:1',true);
  assert.equal(counter.callbacks.size,0);
  assert.equal(counter.number.textContent,'7');
  assert.equal(counter.read(),'7');
  counter.setCount(12,'feed:1',true);
  counter.reduce();
  counter.setCount(12,'feed:1',true);
  assert.equal(counter.callbacks.size,0);
  assert.equal(counter.read(),'12');
});
