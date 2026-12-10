import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bindSelectionDismissal} from '../public/gestures.js';
function setup(){
  const handlers={},node={},range={startContainer:node,startOffset:0,endContainer:node,endOffset:5,getClientRects:()=>[{left:100,right:200,top:80,bottom:100,width:100,height:20}]};
  let clears=0;
  const selection={isCollapsed:false,rangeCount:1,getRangeAt:()=>range,removeAllRanges(){clears++;this.isCollapsed=true;this.rangeCount=0;}};
  const document={getSelection:()=>selection,getElementById:()=>({getBoundingClientRect:()=>({top:770,bottom:800})}),addEventListener:(name,fn,options)=>{handlers[name]={fn,options};}};
  const controller=bindSelectionDismissal(document);
  const point=(x,y=160)=>({identifier:1,clientX:x,clientY:y});
  const fire=(name,props={})=>{let prevented=false;handlers[name].fn({target:{},preventDefault:()=>{prevented=true;},...props});assert.equal(prevented,false);};
  const start=(x=300,y=160,target={})=>fire('touchstart',{target,touches:[point(x,y)],changedTouches:[point(x,y)]});
  const move=(x,y=160)=>fire('touchmove',{touches:[point(x,y)]});
  const end=(x=300,y=160)=>fire('touchend',{touches:[],changedTouches:[point(x,y)]});
  return {controller,handlers,range,selection,fire,start,move,end,point,get clears(){return clears;}};
}
test('an outside tap explicitly clears a retained highlight only on release, without preventing native events',()=>{
  const s=setup();s.start();assert.equal(s.clears,0);s.move(303);s.end(303);assert.equal(s.clears,1);
  assert.equal(s.handlers.touchend.options.passive,true);assert.equal(s.handlers.touchend.options.capture,true);
});
test('inside-selection, handle-buffer, protected home-bar, editable-field and keep-selection taps leave selection alone',()=>{
  const keepSelection={closest:selector=>selector.includes('[data-keep-selection]')?{}:null};
  for(const [x,y,target]of [[150,90,{}],[95,90,{}],[300,790,{}],[300,160,{closest:()=>({})}],[300,160,keepSelection]]){
    const s=setup();s.start(x,y,target);s.end(x,y);assert.equal(s.clears,0);
  }
});
test('outside swipes, native vertical scrolling, and out-and-back motion do not dismiss the highlight',()=>{
  for(const [x,y]of [[150,160],[300,300]]){const s=setup();s.start();s.move(x,y);s.move(300,160);s.end();assert.equal(s.clears,0);}
});
test('a changed or newly created selection is preserved rather than mistaken for an outside dismissal',()=>{
  const changed=setup();changed.start();changed.range.endOffset++;changed.end();assert.equal(changed.clears,0);
  const created=setup();created.selection.isCollapsed=true;created.start();created.selection.isCollapsed=false;created.end();assert.equal(created.clears,0);
});
test('cancelled touches, context menus, selected-text drags and multitouch never clear selection',()=>{
  for(const type of ['touchcancel','contextmenu','dragstart']){const s=setup();s.start();s.fire(type);s.end();assert.equal(s.clears,0);}
  const multi=setup();multi.start();multi.fire('touchmove',{touches:[multi.point(300),{identifier:2}]});multi.end();assert.equal(multi.clears,0);
});
test('mouse and pen taps dismiss selection while touch compatibility pointer events are ignored',()=>{
  for(const pointerType of ['mouse','pen','touch']){
    const s=setup(),props={pointerType,isPrimary:true,button:0,pointerId:1,clientX:300,clientY:160};
    s.fire('pointerdown',props);s.fire('pointerup',props);assert.equal(s.clears,pointerType==='touch'?0:1);
  }
});

test('navigation reset forgets a pending outside-selection touch',()=>{const s=setup();s.start();s.controller.reset();s.end();assert.equal(s.clears,0);});
