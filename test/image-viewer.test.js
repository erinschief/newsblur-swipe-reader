import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bindImageViewer} from '../public/image-viewer.js';

function fixture({reducedMotion=false}={}){
  const timers=new Map(),frames=new Map(),animations=[];
  let id=0;
  const page=Object.assign(new EventTarget(),{
    setTimeout(fn,delay){timers.set(++id,{fn,delay});return id;},
    clearTimeout:timer=>timers.delete(timer),
    requestAnimationFrame(fn){frames.set(++id,fn);return id;},
    cancelAnimationFrame:frame=>frames.delete(frame)
  });
  const dialog=Object.assign(new EventTarget(),{
    open:false,
    showModal(){this.open=true;},
    close(){this.open=false;this.dispatchEvent(new Event('close'));},
    getBoundingClientRect:()=>({width:400,height:800}),
    setPointerCapture:()=>{}
  });
  const image=Object.assign(new EventTarget(),{
    naturalWidth:800,naturalHeight:1600,style:{},
    removeAttribute(name){delete this[name];},
    animate(keyframes){
      let finish;
      const finished=new Promise(resolve=>{finish=resolve;});
      animations.push({keyframes,finish});
      return {finished,cancel:finish};
    }
  });
  const closeButton=new EventTarget();
  const viewer=bindImageViewer({dialog,image,closeButton,page,reducedMotion:()=>reducedMotion});
  const open=()=>viewer.open({currentSrc:'https://publisher.example/photo.jpg',alt:'Photo'});
  const fire=(type,x,y,pointerId=1)=>{
    dialog.dispatchEvent(Object.assign(new Event(type),{clientX:x,clientY:y,pointerId,button:0}));
  };
  const tap=(x=200,y=400)=>{fire('pointerdown',x,y);fire('pointerup',x,y);};
  const paint=()=>{for(const [key,run] of frames){frames.delete(key);run();}};
  const expire=()=>{for(const [key,timer] of timers){timers.delete(key);timer.fn();}};
  return {viewer,image,open,fire,tap,paint,expire,timers,animations};
}

test('single tap closes the viewer and double tap toggles zoom instead of closing',()=>{
  const r=fixture();
  assert.equal(r.open(),true);
  r.tap();assert.equal(r.viewer.active,true);
  r.tap();assert.match(r.image.style.transform,/scale\(2.5\)$/);
  assert.equal(r.timers.size,0);
  r.tap();r.tap();assert.match(r.image.style.transform,/scale\(1\)$/);
  r.tap();r.expire();
  assert.equal(r.viewer.active,false);
  assert.equal(r.image.src,undefined);
});

test('dragging the second tap zooms around the tap point and keeps the new scale for panning',()=>{
  const r=fixture();r.open();
  r.tap(200,300);
  r.fire('pointerdown',200,300);
  r.expire();
  assert.equal(r.viewer.active,true);
  r.fire('pointermove',200,540);r.paint();
  assert.match(r.image.style.transform,/translate3d\(0px,300px,0\) rotate\(0deg\) scale\(4\)/);
  r.fire('pointerup',200,540);
  r.fire('pointerdown',200,400);
  r.fire('pointermove',250,400);r.paint();
  assert.match(r.image.style.transform,/translate3d\(50px,300px,0\) rotate\(0deg\) scale\(4\)/);
  r.fire('pointerup',250,400);
  assert.equal(r.timers.size,0);

  r.tap(200,500);
  r.fire('pointerdown',200,500);
  r.fire('pointermove',200,380);r.paint();
  assert.match(r.image.style.transform,/scale\(2\)$/);
  r.fire('pointermove',200,200);r.paint();
  assert.match(r.image.style.transform,/translate3d\(0px,0px,0\) rotate\(0deg\) scale\(1\)/);
  r.fire('pointerup',200,200);
  assert.equal(r.viewer.active,true);
  assert.equal(r.animations.length,0);
  assert.equal(r.timers.size,0);
});

test('pinching zooms around the fingers and a subsequent drag pans the zoomed image',()=>{
  const r=fixture();r.open();
  r.fire('pointerdown',150,400,1);
  r.fire('pointerdown',250,400,2);
  r.fire('pointermove',50,400,1);
  r.fire('pointermove',350,400,2);r.paint();
  assert.match(r.image.style.transform,/scale\(3\)$/);
  r.fire('pointerup',350,400,2);
  r.fire('pointerup',50,400,1);
  assert.equal(r.timers.size,0);
  r.fire('pointerdown',100,250);
  r.fire('pointermove',250,350);r.paint();
  assert.match(r.image.style.transform,/translate3d\(150px,100px,0\) rotate\(0deg\) scale\(3\)/);
  r.fire('pointerup',250,350);
  assert.equal(r.animations.length,0);
  assert.equal(r.viewer.active,true);
});

test('short drags snap back and a full-fit swipe rotates out before closing',async()=>{
  const r=fixture();r.open();
  r.fire('pointerdown',100,300);
  r.fire('pointermove',140,320);r.paint();
  assert.match(r.image.style.transform,/rotate\(1\./);
  r.fire('pointerup',140,320);
  assert.match(r.image.style.transform,/translate3d\(0px,0px,0\) rotate\(0deg\)/);
  r.fire('pointerdown',100,300);
  r.fire('pointermove',250,320);
  r.fire('pointerup',250,320);
  assert.equal(r.viewer.active,true);
  assert.match(r.animations[0].keyframes[1].transform,/rotate\(22\./);
  r.animations[0].finish();await Promise.resolve();
  assert.equal(r.viewer.active,false);
  r.open();
  assert.match(r.image.style.transform,/translate3d\(0px,0px,0\) rotate\(0deg\) scale\(1\)/);
});

test('reduced motion skips the swipe departure animation',()=>{
  const r=fixture({reducedMotion:true});r.open();
  r.fire('pointerdown',100,300);
  r.fire('pointermove',250,320);r.paint();
  assert.match(r.image.style.transform,/rotate\(0deg\)/);
  r.fire('pointerup',250,320);
  assert.equal(r.viewer.active,false);
  assert.equal(r.animations.length,0);
});
