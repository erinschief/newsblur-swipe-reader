import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bindSwipe} from '../public/gestures.js';
import {direction} from '../public/logic.js';
function setup(){
  const handlers={},moves=[],actions=[];let resets=0,allowed=true;
  const card={addEventListener:(name,fn,options)=>handlers[name]={fn,options},setPointerCapture:()=>{}};
  bindSwipe(card,{canStart:()=>allowed,onStart:()=>{},onMove:x=>moves.push(x),onCancel:()=>resets++,onRelease:a=>actions.push(a)});
  const fire=(name,props={})=>{let prevented=false;handlers[name].fn({target:card,cancelable:true,preventDefault:()=>prevented=true,...props});return prevented;};
  const point=(x,y=0)=>({identifier:7,clientX:x,clientY:y});
  const start=(x=200,y=0)=>fire('touchstart',{touches:[point(x,y)],changedTouches:[point(x,y)]});
  const move=(x,y=0)=>fire('touchmove',{touches:[point(x,y)]});
  const end=x=>fire('touchend',{touches:[],changedTouches:[point(x)]});
  return {handlers,card,fire,start,move,end,point,moves,actions,get resets(){return resets;},disable:()=>allowed=false};
}
test('Safari touch swipe follows thumb and commits only at release',()=>{
  const s=setup();s.start();assert.equal(s.move(70),true);assert.deepEqual(s.moves,[-130]);assert.deepEqual(s.actions,[]);s.end(70);assert.deepEqual(s.actions,['share']);assert.equal(s.resets,0,'committed release must retain the drag offset for departure');assert.equal(s.handlers.touchmove.options.passive,false);
});
test('scroll and ambiguous initial movement do not cancel native scrolling',()=>{
  const s=setup();s.start();assert.equal(s.move(202,80),false);assert.equal(s.move(20,90),false);s.end(20);assert.deepEqual(s.actions,[]);assert.equal(direction(10,9),null);
});
test('cross threshold and return, touchcancel, or second finger never commits',()=>{
  const s=setup();s.start();s.move(350);s.move(250);s.end(250);assert.deepEqual(s.actions,[]);
  s.start();s.move(350);s.fire('touchcancel');s.end(350);assert.deepEqual(s.actions,[]);
  s.start();s.move(350);s.fire('touchstart',{touches:[s.point(350),{identifier:8}],changedTouches:[{identifier:8}]});s.end(350);assert.deepEqual(s.actions,[]);
});
test('descendant lostpointercapture must not cancel a pointer swipe',()=>{
  const s=setup();const props={pointerType:'pen',isPrimary:true,button:0,pointerId:9,clientX:200,clientY:0};
  s.fire('pointerdown',props);s.fire('pointermove',{...props,clientX:340});
  s.fire('lostpointercapture',{target:{tagName:'P'},pointerId:9});
  s.fire('pointerup',{...props,clientX:340});assert.deepEqual(s.actions,['read']);
});
test('surface capture loss cancels; compatibility pointer events cannot duplicate touch actions',()=>{
  const s=setup();s.fire('pointerdown',{pointerType:'mouse',isPrimary:true,button:0,pointerId:1,clientX:200,clientY:0});s.fire('lostpointercapture',{pointerId:1});s.fire('pointerup',{pointerId:1,clientX:400});assert.deepEqual(s.actions,[]);
  s.fire('pointerdown',{pointerType:'touch',isPrimary:true,button:0,pointerId:1,clientX:200,clientY:0});s.start();s.move(60);s.fire('pointerup',{pointerType:'touch',pointerId:1,clientX:60});s.end(60);assert.deepEqual(s.actions,['share']);
});
test('interactive targets and busy state do not start actions',()=>{
  const s=setup();s.fire('touchstart',{target:{closest:()=>({tagName:'A'})},touches:[s.point(200)],changedTouches:[s.point(200)]});s.move(40);s.end(40);assert.deepEqual(s.actions,[]);s.disable();s.start();s.move(40);s.end(40);assert.deepEqual(s.actions,[]);
});
