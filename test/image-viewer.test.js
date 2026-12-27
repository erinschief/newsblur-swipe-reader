import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bindImageViewer} from '../public/image-viewer.js';

function fixture({reducedMotion=false}={}){
  const timers=new Map(),frames=new Map(),animations=[];
  let id=0,clock=0;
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
  const makeImage=()=>Object.assign(new EventTarget(),{
    naturalWidth:800,naturalHeight:1600,hidden:false,style:{},
    removeAttribute(name){delete this[name];},
    animate(keyframes){
      let finish;
      const finished=new Promise(resolve=>{finish=resolve;});
      animations.push({keyframes,finish});
      return {finished,cancel:finish};
    }
  });
  const image=makeImage();
  const neighbor=makeImage();neighbor.hidden=true;
  const closeButton=new EventTarget();
  const viewer=bindImageViewer({dialog,image,neighbor,closeButton,page,reducedMotion:()=>reducedMotion,now:()=>clock});
  const open=(source={currentSrc:'https://publisher.example/photo.jpg',alt:'Photo'},options)=>viewer.open(source,options);
  const fire=(type,x,y,pointerId=1)=>{
    dialog.dispatchEvent(Object.assign(new Event(type),{clientX:x,clientY:y,pointerId,button:0}));
  };
  const key=(name)=>{
    let prevented=false;
    dialog.dispatchEvent(Object.assign(new Event('keydown'),{key:name,preventDefault(){prevented=true;}}));
    return prevented;
  };
  const tap=(x=200,y=400)=>{fire('pointerdown',x,y);fire('pointerup',x,y);};
  const paint=()=>{for(const [key,run] of [...frames]){frames.delete(key);run();}};
  const advance=ms=>{clock+=ms;};
  const stepFrame=(ms=16)=>{clock+=ms;paint();};
  const expire=()=>{for(const [key,timer] of timers){timers.delete(key);timer.fn();}};
  return {viewer,image,neighbor,open,fire,key,tap,paint,advance,stepFrame,expire,timers,frames,animations};
}

test('single tap closes the viewer and double tap toggles zoom instead of closing',()=>{
  const r=fixture();
  assert.equal(r.open(),true);
  r.tap();assert.equal(r.viewer.active,true);
  r.tap();assert.match(r.image.style.transform,/scale\(3\.5\)$/);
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

test('swiping left and right reveals the adjacent photo side-by-side and settles smoothly',async()=>{
  const r=fixture();
  const photos=[
    {currentSrc:'https://publisher.example/one.jpg',alt:'First'},
    {currentSrc:'https://publisher.example/two.jpg',alt:'Second'},
    {currentSrc:'https://publisher.example/three.jpg',alt:'Third'}
  ];
  assert.equal(r.open(photos[1],{items:photos}),true);
  assert.equal(r.image.src,photos[1].currentSrc);
  assert.equal(r.neighbor.hidden,true);

  // Short horizontal drag peeks the next photo side-by-side and snaps back on release.
  r.fire('pointerdown',200,400);
  r.fire('pointermove',160,405);r.paint();
  assert.equal(r.image.style.transform,'translate3d(-40px,0px,0) rotate(0deg) scale(1)');
  assert.equal(r.neighbor.hidden,false);
  assert.equal(r.neighbor.src,photos[2].currentSrc);
  assert.equal(r.neighbor.style.transform,'translate3d(384px,0px,0) rotate(0deg) scale(1)');
  r.fire('pointerup',160,405);
  assert.equal(r.image.style.transform,'translate3d(0px,0px,0) rotate(0deg) scale(1)');
  assert.equal(r.neighbor.style.transform,'translate3d(424px,0px,0) rotate(0deg) scale(1)');
  r.expire();
  assert.equal(r.neighbor.hidden,true);
  assert.equal(r.image.src,photos[1].currentSrc);

  // Swipe left reveals the next photo while dragging and finishes settling into place.
  r.fire('pointerdown',260,400);
  r.fire('pointermove',160,410);r.paint();
  assert.equal(r.image.style.transform,'translate3d(-100px,0px,0) rotate(0deg) scale(1)');
  assert.equal(r.neighbor.hidden,false);
  assert.equal(r.neighbor.src,photos[2].currentSrc);
  assert.equal(r.neighbor.style.transform,'translate3d(324px,0px,0) rotate(0deg) scale(1)');
  r.fire('pointerup',160,410);
  assert.equal(r.animations.length,2);
  assert.equal(r.animations[0].keyframes[1].transform,'translate3d(-424px,0px,0) rotate(0deg) scale(1)');
  assert.equal(r.animations[1].keyframes[1].transform,'translate3d(0px,0px,0) rotate(0deg) scale(1)');
  r.animations[0].finish();r.animations[1].finish();await Promise.resolve();await Promise.resolve();
  assert.equal(r.viewer.active,true);
  assert.equal(r.image.src,photos[2].currentSrc);
  assert.equal(r.image.alt,'Third');
  assert.equal(r.neighbor.hidden,true);
  assert.equal(r.image.style.transform,'translate3d(0px,0px,0) rotate(0deg) scale(1)');

  // Swiping left on the last photo resists and snaps back without showing a neighbor or closing.
  r.fire('pointerdown',260,400);
  r.fire('pointermove',160,400);r.paint();
  assert.equal(r.neighbor.hidden,true);
  assert.equal(r.image.style.transform,'translate3d(-25px,0px,0) rotate(0deg) scale(1)');
  r.fire('pointerup',160,400);
  assert.equal(r.viewer.active,true);
  assert.equal(r.image.src,photos[2].currentSrc);
  assert.equal(r.image.style.transform,'translate3d(0px,0px,0) rotate(0deg) scale(1)');

  // Swipe right reveals the previous photo from the left and settles into place.
  r.fire('pointerdown',120,400);
  r.fire('pointermove',220,405);r.paint();
  assert.equal(r.neighbor.hidden,false);
  assert.equal(r.neighbor.src,photos[1].currentSrc);
  assert.equal(r.neighbor.style.transform,'translate3d(-324px,0px,0) rotate(0deg) scale(1)');
  r.fire('pointerup',220,405);
  assert.equal(r.animations.length,4);
  r.animations[2].finish();r.animations[3].finish();await Promise.resolve();await Promise.resolve();
  assert.equal(r.image.src,photos[1].currentSrc);
  assert.equal(r.image.alt,'Second');

  // Vertical swipe still dismisses the viewer in a multi-photo article.
  r.fire('pointerdown',200,300);
  r.fire('pointermove',210,450);r.paint();
  assert.match(r.image.style.transform,/rotate\(/);
  r.fire('pointerup',210,450);
  assert.equal(r.animations.length,5);
  r.animations[4].finish();await Promise.resolve();
  assert.equal(r.viewer.active,false);
});

test('tap-and-hold drag scrubs directly between photos without moving or animating the image',()=>{
  const r=fixture();
  const photos=[
    {currentSrc:'https://publisher.example/one.jpg',alt:'First'},
    {currentSrc:'https://publisher.example/two.jpg',alt:'Second'},
    {currentSrc:'https://publisher.example/three.jpg',alt:'Third'}
  ];
  r.open(photos[1],{items:photos});

  // Hold to enter scrub mode, then drag left for next and right for previous.
  r.fire('pointerdown',200,400);
  r.expire();
  r.fire('pointermove',156,400);
  assert.equal(r.image.src,photos[2].currentSrc);
  assert.equal(r.neighbor.hidden,true);
  assert.equal(r.image.style.transform,'translate3d(0px,0px,0) rotate(0deg) scale(1)');
  assert.equal(r.animations.length,0);

  // Drag back to center and then right to the first photo.
  r.fire('pointermove',200,400);
  assert.equal(r.image.src,photos[1].currentSrc);
  r.fire('pointermove',244,400);
  assert.equal(r.image.src,photos[0].currentSrc);
  // Dragging further right clamps at the first photo.
  r.fire('pointermove',380,400);
  assert.equal(r.image.src,photos[0].currentSrc);

  // Releasing after a scrub stays open on the selected photo and does not schedule a tap-to-close.
  r.fire('pointerup',380,400);
  assert.equal(r.viewer.active,true);
  assert.equal(r.timers.size,0);
  assert.equal(r.image.src,photos[0].currentSrc);
});

test('zoomed horizontal drags pan instead of switching photos and arrow keys step immediately',()=>{
  const r=fixture({reducedMotion:true});
  const photos=[
    {currentSrc:'https://publisher.example/one.jpg',alt:'First'},
    {currentSrc:'https://publisher.example/two.jpg',alt:'Second'}
  ];
  r.open(photos[0],{items:photos});
  // Double-tap to zoom in, then drag horizontally: should pan, not switch photos.
  r.tap(200,400);r.tap(200,400);
  r.fire('pointerdown',260,400);
  r.fire('pointermove',120,400);r.paint();
  r.fire('pointerup',120,400);
  assert.equal(r.image.src,photos[0].currentSrc);

  // Double-tap back to 1x, then swipe left: switches immediately with reduced motion.
  r.tap(200,400);r.tap(200,400);
  r.fire('pointerdown',260,400);
  r.fire('pointermove',140,400);
  r.fire('pointerup',140,400);
  assert.equal(r.image.src,photos[1].currentSrc);
  assert.equal(r.animations.length,0);

  // ArrowLeft and ArrowRight step immediately between photos.
  assert.equal(r.key('ArrowLeft'),true);
  assert.equal(r.image.src,photos[0].currentSrc);
  assert.equal(r.key('ArrowRight'),true);
  assert.equal(r.image.src,photos[1].currentSrc);
});

test('double-tap-and-hold zooms past 5x and clamps at 10x',()=>{
  const r=fixture();r.open();
  r.tap(200,400);
  r.fire('pointerdown',200,400);
  r.fire('pointermove',200,760);r.paint();
  assert.match(r.image.style.transform,/scale\(8\)$/);
  r.fire('pointermove',200,920);r.paint();
  assert.match(r.image.style.transform,/scale\(10\)$/);
  r.fire('pointerup',200,920);
  assert.equal(r.viewer.active,true);
});

function parseTranslate(transform){
  const match=/translate3d\(([-\d.]+)px,([-\d.]+)px,0\)/.exec(transform||'');
  assert.ok(match,`expected translate3d in ${transform}`);
  return {x:Number(match[1]),y:Number(match[2])};
}

test('zoomed pan stays 1:1 while dragging and glides with momentum on release',()=>{
  const r=fixture();r.open();
  // Double-tap center to zoom to 3.5x (maxX=500, maxY=1000).
  r.tap(200,400);r.tap(200,400);
  assert.match(r.image.style.transform,/scale\(3\.5\)$/);

  // Drag 1:1 with realistic timing (~0.8 px/ms right and ~0.4 px/ms down).
  r.fire('pointerdown',200,400);
  r.advance(25);
  r.fire('pointermove',220,410);r.paint();
  assert.deepEqual(parseTranslate(r.image.style.transform),{x:20,y:10});
  r.advance(25);
  r.fire('pointermove',240,420);r.paint();
  assert.deepEqual(parseTranslate(r.image.style.transform),{x:40,y:20});
  r.fire('pointerup',240,420);

  // Release schedules momentum frames and continues gliding past (40, 20).
  assert.equal(r.frames.size,1);
  r.stepFrame(16);
  const afterFirst=parseTranslate(r.image.style.transform);
  assert.ok(afterFirst.x>40&&afterFirst.y>20,'glides forward after release');
  for(let i=0;i<120&&r.frames.size>0;i++)r.stepFrame(16);
  const settled=parseTranslate(r.image.style.transform);
  assert.equal(r.frames.size,0,'momentum decelerates to a clean stop');
  assert.ok(settled.x>afterFirst.x&&settled.x<=500,'glides further then stops within horizontal bounds');
  assert.ok(settled.y>afterFirst.y&&settled.y<=1000,'glides further then stops within vertical bounds');
});

test('catching a gliding image stops momentum without closing, and pausing before release skips glide',()=>{
  const r=fixture();r.open();
  r.tap(200,400);r.tap(200,400);

  // Flick to start momentum glide.
  r.fire('pointerdown',200,400);
  r.advance(20);
  r.fire('pointermove',230,400);r.paint();
  r.fire('pointerup',230,400);
  r.stepFrame(16);
  const midGlide=parseTranslate(r.image.style.transform);
  assert.ok(midGlide.x>30&&r.frames.size>0);

  // Tap to catch the gliding photo: stops immediately and does not schedule close.
  r.fire('pointerdown',230,400);
  assert.equal(r.frames.size,0,'touching mid-glide cancels momentum immediately');
  r.advance(10);
  r.fire('pointerup',230,400);
  r.expire();
  assert.equal(r.viewer.active,true,'catching a glide does not close the viewer');
  assert.deepEqual(parseTranslate(r.image.style.transform),midGlide);

  // Drag then pause > 80ms before lifting: no momentum glide.
  r.fire('pointerdown',200,400);
  r.advance(20);
  r.fire('pointermove',230,400);r.paint();
  r.advance(120);
  r.fire('pointerup',230,400);
  assert.equal(r.frames.size,0,'pausing before release does not start momentum');
});

test('reduced motion disables zoomed pan momentum glide',()=>{
  const r=fixture({reducedMotion:true});r.open();
  r.tap(200,400);r.tap(200,400);
  r.fire('pointerdown',200,400);
  r.advance(20);
  r.fire('pointermove',240,400);r.paint();
  r.fire('pointerup',240,400);
  assert.equal(r.frames.size,0);
  assert.deepEqual(parseTranslate(r.image.style.transform),{x:40,y:0});
});

