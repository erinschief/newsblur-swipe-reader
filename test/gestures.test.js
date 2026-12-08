import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bindFocusInput,bindSwipe,bindEdgeOpen,bindNativePickerHold,bindNativePickerOptions,atArticleEnd,atArticleTop} from '../public/gestures.js';
import {direction} from '../public/logic.js';
test('touch and mouse suppress focus rings without blurring keyboard or accessibility focus on return',()=>{
  const document=new EventTarget(),dataset={};
  let blurred=0,contrast=false;
  document.documentElement={dataset};
  document.defaultView={matchMedia:()=>({matches:contrast})};
  document.activeElement={blur:()=>blurred++};
  const clear=bindFocusInput(document);
  const fire=(type,properties={})=>document.dispatchEvent(Object.assign(new Event(type),properties));
  fire('touchstart');assert.equal(dataset.focusInput,'pointer');
  clear();assert.equal(blurred,1);
  fire('keydown',{key:'Tab'});assert.equal(dataset.focusInput,undefined);
  clear();assert.equal(blurred,1);
  fire('click',{detail:0});assert.equal(dataset.focusInput,undefined);
  fire('pointerdown');assert.equal(dataset.focusInput,'pointer');
  contrast=true;clear();assert.equal(blurred,1);
  fire('keydown',{key:'ArrowDown'});assert.equal(dataset.focusInput,undefined);
});

function pickerHold(){
  const focus=[],picker=new EventTarget(),document=new EventTarget();
  picker.ownerDocument=document;picker.focus=options=>focus.push(options);
  bindNativePickerHold(picker);
  const at=(x=100,id=1)=>({identifier:id,clientX:x,clientY:80});
  function send(type,timeStamp,touch=at(),details={},target=picker){
    const event=new Event(type,{cancelable:true});
    for(const [key,value] of Object.entries({isTrusted:true,timeStamp,touches:type==='touchend'?[]:[touch],changedTouches:[touch],...details})){
      Object.defineProperty(event,key,{value});
    }
    return target.dispatchEvent(event);
  }
  return {picker,document,focus,at,send};
}
test('a native picker hold focuses the existing select only on a trusted stationary release',()=>{
  const {at,focus,send}=pickerHold();
  send('touchstart',100);assert.deepEqual(focus,[]);
  assert.equal(send('touchend',160),true,'a short tap keeps the native default');
  send('touchstart',200);send('touchmove',360,at(103));assert.deepEqual(focus,[]);
  assert.equal(send('touchend',650,at(103)),true,'hold activation also leaves the native default available');
  assert.deepEqual(focus,[{preventScroll:true}]);
  send('touchstart',700);send('touchend',1200,at(),{isTrusted:false});
  assert.equal(focus.length,1);
});
test('native picker holds leave scroll, interruptions, multitouch, and disabled controls alone',()=>{
  const {at,focus,send,picker,document}=pickerHold();
  send('touchstart',100);assert.equal(send('touchmove',180,at(130)),true);
  send('touchend',650);
  send('touchstart',700);send('touchcancel',900);send('touchend',1300);
  send('touchstart',1400);send('touchstart',1450,at(250,2),{touches:[at(),at(250,2)]},document);send('touchend',1950);
  send('touchstart',2000);picker.disabled=true;send('touchend',2500);
  assert.deepEqual(focus,[]);
});

test('native picker options keep the latest update pending until a selection closes the popup',async()=>{
  const picker=new EventTarget(),document=new EventTarget(),applied=[];
  let open=false,idle=0;
  picker.ownerDocument=document;
  document.defaultView={CSS:{supports:()=>true}};
  picker.matches=()=>open;
  const options=bindNativePickerOptions(picker,()=>idle++);
  const update=value=>options.update(()=>applied.push(value));
  update('initial');
  picker.dispatchEvent(new Event('pointerdown'));
  open=true;
  update('older');update('latest');
  picker.dispatchEvent(new Event('change'));
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.deepEqual(applied,['initial']);assert.equal(options.active,true);
  open=false;
  picker.dispatchEvent(new Event('change'));
  assert.deepEqual(applied,['initial']);
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.deepEqual(applied,['initial','latest']);assert.equal(idle,1);assert.equal(options.active,false);
});

test('a native picker that retains focus after cancel refreshes on its next page activation',()=>{
  const picker=new EventTarget(),applied=[];
  const options=bindNativePickerOptions(picker);
  picker.dispatchEvent(new Event('pointerdown'));
  options.update(()=>applied.push('updated'));
  assert.deepEqual(applied,[]);
  picker.dispatchEvent(new Event('pointerdown'));
  assert.deepEqual(applied,['updated']);assert.equal(options.active,true);
});

function setup({atEnd=false,atTop=false,safeTop,allowLinkStart=false,onTap=null,userActivation=null,onShareDebug=null}={}){
  const handlers={},moves=[],actions=[],pulls=[],downPulls=[],releases=[];let resets=0,captures=0,released=0,allowed=true,selection=null;const documentHandlers={};
  const card={ownerDocument:{defaultView:userActivation?{navigator:{userActivation}}:undefined,getSelection:()=>selection,addEventListener:(name,fn)=>documentHandlers[name]=fn,getElementById:()=>safeTop===undefined?null:{getBoundingClientRect:()=>({top:safeTop,bottom:844})}},addEventListener:(name,fn,options)=>handlers[name]={fn,options},setPointerCapture:()=>{captures++;},releasePointerCapture:()=>{released++;}};
  const controller=bindSwipe(card,{allowLinkStart,onTap,onShareDebug,canStart:()=>allowed,onStart:()=>{},onMove:x=>moves.push(x),onCancel:()=>resets++,canPullDown:()=>atTop,onPullDown:d=>downPulls.push(d),canPullUp:()=>atEnd,onPull:d=>pulls.push(d),onRelease:(a,dx,motion)=>{actions.push(a);releases.push({a,dx,motion});}});
  const fire=(name,props={})=>{let prevented=false;handlers[name].fn({target:card,cancelable:true,preventDefault:()=>prevented=true,...props});return prevented;};
  const documentFire=(name,props={})=>{let prevented=false;documentHandlers[name]?.({target:card,cancelable:true,preventDefault:()=>prevented=true,...props});return prevented;};
  const point=(x,y=0)=>({identifier:7,clientX:x,clientY:y});
  const start=(x=200,y=0)=>fire('touchstart',{touches:[point(x,y)],changedTouches:[point(x,y)]});
  const move=(x,y=0)=>fire('touchmove',{touches:[point(x,y)]});
  const end=x=>fire('touchend',{touches:[],changedTouches:[point(x)]});
  return {controller,handlers,card,fire,documentFire,start,move,end,point,moves,actions,pulls,downPulls,releases,get released(){return released;},setSelection:value=>selection=value,selectionChange:()=>documentHandlers.selectionchange(),setTop:value=>atTop=value,setEnd:value=>atEnd=value,get captures(){return captures;},get resets(){return resets;},disable:()=>allowed=false};
}
test('Safari touch swipe follows thumb and commits only at release',()=>{
  const s=setup();s.start();assert.equal(s.move(70),true);assert.deepEqual(s.moves,[-130]);assert.deepEqual(s.actions,[]);s.end(70);assert.deepEqual(s.actions,['share']);assert.equal(s.resets,0,'committed release must retain the drag offset for departure');assert.equal(s.handlers.touchmove.options.passive,false);
});
test('fast flicks without a locking touchmove and activated touch pointerup commit share once',()=>{
  const flick=setup();
  flick.start(220,300);flick.fire('touchend',{touches:[],changedTouches:[flick.point(80,300)]});
  flick.start(220,300);flick.fire('touchend',{touches:[],changedTouches:[flick.point(360,300)]});
  assert.deepEqual(flick.actions,['share','read']);
  const traces=[];
  const activated=setup({userActivation:{isActive:true},onShareDebug:trace=>traces.push(trace)});
  activated.fire('pointerdown',{pointerType:'touch',isPrimary:true,button:0,pointerId:1,clientX:220,clientY:300});
  activated.start(220,300);
  activated.move(80,300);
  activated.documentFire('pointerup',{pointerType:'touch',isPrimary:true,pointerId:1,clientX:80,clientY:300});
  assert.deepEqual(activated.actions,['share']);
  assert.equal(traces[0].event,'pointerup');assert.equal(traces[0].pointerUp,true);assert.equal(traces[0].pointerUpActive,true);assert.equal(traces[0].pointerCancel,false);
  activated.fire('touchend',{touches:[],changedTouches:[activated.point(80,300)]});
  assert.deepEqual(activated.actions,['share'],'subsequent touchend must not duplicate share');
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
test('pull-up arms only at an article end and commits on release past threshold',()=>{
  const s=setup({atEnd:true});s.start(200,500);
  assert.equal(s.move(200,497),true,'claim eligible upward motion before native overscroll');
  assert.equal(s.move(200,360),true);assert.deepEqual(s.pulls,[140]);assert.deepEqual(s.actions,[]);
  s.fire('touchend',{touches:[],changedTouches:[s.point(200,360)]});
  assert.deepEqual(s.releases,[{a:'read',dx:0,motion:{axis:'up',dy:-140}}]);
});
test('scrolling to the end mid-gesture never turns that scroll into a read action',()=>{
  const s=setup();s.start(200,500);s.setEnd(true);assert.equal(s.move(200,200),false);s.fire('touchend',{touches:[],changedTouches:[s.point(200,200)]});assert.deepEqual(s.actions,[]);assert.deepEqual(s.pulls,[]);
});
test('downward scrolling and horizontal swipes still work at the article end',()=>{
  const s=setup({atEnd:true});s.start(200,300);assert.equal(s.move(200,500),false);s.fire('touchend',{touches:[],changedTouches:[s.point(200,500)]});assert.deepEqual(s.actions,[]);
  s.start(200,300);s.move(50,300);s.fire('touchend',{touches:[],changedTouches:[s.point(50,300)]});assert.deepEqual(s.actions,['share']);
});
test('short pull, retreat, cancellation, and native-owned scroll never mark read',()=>{
  const s=setup({atEnd:true});s.start(200,500);s.move(200,430);s.fire('touchend',{touches:[],changedTouches:[s.point(200,430)]});assert.deepEqual(s.actions,[]);
  s.start(200,500);s.move(200,330);s.move(200,450);s.fire('touchend',{touches:[],changedTouches:[s.point(200,450)]});assert.deepEqual(s.actions,[]);
  s.start(200,500);s.move(200,330);s.fire('touchcancel');s.fire('touchend',{touches:[],changedTouches:[s.point(200,330)]});assert.deepEqual(s.actions,[]);
  s.start(200,500);s.fire('touchmove',{cancelable:false,touches:[s.point(200,330)]});s.fire('touchend',{touches:[],changedTouches:[s.point(200,330)]});assert.deepEqual(s.actions,[]);
});
test('end eligibility requires the actual article endpoint to be visible',()=>{
  assert.equal(atArticleEnd({top:600,bottom:680},800),true);assert.equal(atArticleEnd({top:900,bottom:1000},800),false);assert.equal(atArticleEnd({top:-200,bottom:-100},800),false);assert.equal(atArticleEnd(undefined,800),false);assert.equal(atArticleEnd({top:-150,bottom:-100},800,-250),true,'the card’s own upward movement must not disarm an eligible pull');
});
test('a pull-up cancels if a layout change moves the article end out of view',()=>{
  const s=setup({atEnd:true});s.start(200,500);s.move(200,330);s.setEnd(false);s.fire('touchend',{touches:[],changedTouches:[s.point(200,330)]});assert.deepEqual(s.actions,[]);
});
test('pull-down at an already-visible article top releases a defer action, not read',()=>{
  const s=setup({atTop:true});s.start(200,200);assert.equal(s.move(200,203),true);assert.equal(s.move(200,350),true);assert.deepEqual(s.downPulls,[150]);assert.deepEqual(s.actions,[]);
  s.fire('touchend',{touches:[],changedTouches:[s.point(200,350)]});assert.deepEqual(s.releases,[{a:'defer',dx:0,motion:{axis:'down',dy:150}}]);
});
test('scrolling toward the top does not acquire a defer action mid-gesture',()=>{
  const s=setup();s.start(200,200);s.setTop(true);assert.equal(s.move(200,500),false);s.fire('touchend',{touches:[],changedTouches:[s.point(200,500)]});assert.deepEqual(s.actions,[]);
});
test('top pull cancels below threshold, on retreat, interruption, or lost boundary',()=>{
  const s=setup({atTop:true});
  s.start(200,200);s.move(200,270);s.fire('touchend',{touches:[],changedTouches:[s.point(200,270)]});assert.deepEqual(s.actions,[]);
  s.start(200,200);s.move(200,400);s.move(200,240);s.fire('touchend',{touches:[],changedTouches:[s.point(200,240)]});assert.deepEqual(s.actions,[]);
  s.start(200,200);s.move(200,400);s.fire('touchcancel');s.fire('touchend',{touches:[],changedTouches:[s.point(200,400)]});assert.deepEqual(s.actions,[]);
  s.start(200,200);s.move(200,400);s.setTop(false);s.fire('touchend',{touches:[],changedTouches:[s.point(200,400)]});assert.deepEqual(s.actions,[]);
});
test('upward native scrolling and horizontal swipes remain available at the top',()=>{
  const s=setup({atTop:true});s.start(200,400);assert.equal(s.move(200,200),false);s.fire('touchend',{touches:[],changedTouches:[s.point(200,200)]});assert.deepEqual(s.actions,[]);
  s.start(200,300);s.move(350,300);s.fire('touchend',{touches:[],changedTouches:[s.point(350,300)]});assert.deepEqual(s.actions,['read']);
});
test('vertical action direction stays locked when both ends of a short card are visible',()=>{
  const s=setup({atTop:true,atEnd:true});s.start(200,300);s.move(200,450);s.move(200,100);s.fire('touchend',{touches:[],changedTouches:[s.point(200,100)]});assert.deepEqual(s.actions,[]);
});
test('top eligibility accounts for viewport position and the card’s own downward translation',()=>{
  assert.equal(atArticleTop({top:150},800),true);assert.equal(atArticleTop({top:-20},800),false);assert.equal(atArticleTop({top:790},800),false);assert.equal(atArticleTop({top:250},800,100),true);assert.equal(atArticleTop(undefined,800),false);
});


test('home-bar starts never arm a touch action or claim native scrolling after leaving the safe area',()=>{
  for(const [x,y] of [[200,600],[20,820],[370,820],[200,844]]){
    const s=setup({atEnd:true,atTop:true,safeTop:798});
    s.start(200,820);assert.equal(s.move(x,y),false);
    s.fire('touchend',{touches:[],changedTouches:[s.point(x,y)]});
    assert.deepEqual(s.actions,[]);assert.deepEqual(s.moves,[]);assert.deepEqual(s.pulls,[]);assert.deepEqual(s.downPulls,[]);assert.equal(s.resets,0);
  }
});
test('home-bar guard covers pointer starts and its boundary without limiting valid drags above it',()=>{
  const s=setup({atEnd:true,safeTop:798}),props={pointerType:'pen',isPrimary:true,button:0,pointerId:9,clientX:200,clientY:798};
  s.fire('pointerdown',props);s.fire('pointermove',{...props,clientY:500});s.fire('pointerup',{...props,clientY:500});assert.deepEqual(s.actions,[]);
  s.start(200,797);assert.equal(s.move(200,600),true);s.fire('touchend',{touches:[],changedTouches:[s.point(200,600)]});assert.deepEqual(s.actions,['read']);
  s.start(200,600);s.move(350,600);s.move(350,820);s.fire('touchend',{touches:[],changedTouches:[s.point(350,820)]});assert.deepEqual(s.actions,['read','read'],'a valid gesture may cross into the safe area');
});

function highlighted(rects=[{left:100,right:250,top:80,bottom:105,width:150,height:25}]){
  const node={},range={startContainer:node,startOffset:0,endContainer:node,endOffset:5,getClientRects:()=>rects};
  return {isCollapsed:false,rangeCount:1,getRangeAt:()=>range,range};
}
test('creating a highlight cancels an active swipe, including a held drag beyond the action threshold',()=>{
  for(const dragged of [false,true]){
    const s=setup();s.start(200,100);if(dragged)s.move(350,100);
    s.setSelection(highlighted());s.selectionChange();assert.equal(s.resets,1);assert.equal(s.move(400,100),false);
    s.fire('touchend',{touches:[],changedTouches:[s.point(400,100)]});assert.deepEqual(s.actions,[]);
  }
});
test('selection and handle starts stay native and cannot become swipes after deselection mid-touch',()=>{
  for(const [x,y]of [[150,90],[95,90],[250,115]]){
    const s=setup({atTop:true,atEnd:true});s.setSelection(highlighted());s.start(x,y);s.setSelection(null);
    assert.equal(s.move(350,300),false);s.fire('touchend',{touches:[],changedTouches:[s.point(350,300)]});assert.deepEqual(s.actions,[]);assert.deepEqual(s.pulls,[]);assert.deepEqual(s.downPulls,[]);
    s.start(150,90);s.move(300,90);s.fire('touchend',{touches:[],changedTouches:[s.point(300,90)]});assert.deepEqual(s.actions,['read'],'a new gesture after deselection may swipe');
  }
});
test('swipes may start outside a highlight but any change to its boundaries cancels them',()=>{
  const s=setup(),selection=highlighted();s.setSelection(selection);s.start(300,160);s.move(150,160);s.selectionChange();
  s.fire('touchend',{touches:[],changedTouches:[s.point(150,160)]});assert.deepEqual(s.actions,['share']);
  s.start(300,160);s.move(150,160);selection.range.endOffset++;s.selectionChange();s.fire('touchend',{touches:[],changedTouches:[s.point(150,160)]});assert.deepEqual(s.actions,['share']);assert.equal(s.resets,1);
});
test('a selection discovered on move or release cancels even before selectionchange fires',()=>{
  for(const atRelease of [false,true]){
    const s=setup();s.start(300,160);s.move(150,160);s.setSelection(highlighted());if(!atRelease)assert.equal(s.move(100,160),false);
    s.fire('touchend',{touches:[],changedTouches:[s.point(100,160)]});assert.deepEqual(s.actions,[]);assert.equal(s.resets,1);
  }
});
test('selection drags and native context menus cancel pointer actions without preventing native handling',()=>{
  for(const type of ['dragstart','contextmenu']){
    const s=setup(),props={pointerType:'mouse',isPrimary:true,button:0,pointerId:1,clientX:300,clientY:160};
    s.setSelection(highlighted());s.fire('pointerdown',props);s.fire('pointermove',{...props,clientX:150});assert.equal(s.fire(type),false);s.fire('pointerup',{...props,clientX:150});assert.deepEqual(s.actions,[]);assert.equal(s.resets,1);
  }
});

test('linked card text keeps stationary taps native but supports both horizontal swipe actions',()=>{
  for(const dx of [-140,140]){
    const s=setup({allowLinkStart:true}),link={},target={closest:selector=>selector==='a'?link:null},start=()=>s.fire('touchstart',{target,touches:[s.point(200,300)],changedTouches:[s.point(200,300)]});
    start();s.fire('touchend',{touches:[],changedTouches:[s.point(200,300)]});assert.equal(s.fire('click',{target,detail:1,stopImmediatePropagation:()=>{}}),false);assert.deepEqual(s.actions,[]);
    start();assert.equal(s.move(200+dx,300),true);assert.deepEqual(s.moves,[dx]);assert.deepEqual(s.actions,[]);s.fire('touchend',{touches:[],changedTouches:[s.point(200+dx,300)]});assert.deepEqual(s.actions,[dx<0?'share':'read']);
    let stopped=false;assert.equal(s.fire('click',{target,detail:1,stopImmediatePropagation:()=>stopped=true}),true);assert.equal(stopped,true);
  }
});
test('vertical linked-text scrolling stays native away from article boundaries',()=>{
  const s=setup({allowLinkStart:true}),link={},target={closest:selector=>selector==='a'?link:null};
  s.fire('touchstart',{target,touches:[s.point(200,300)],changedTouches:[s.point(200,300)]});assert.equal(s.move(200,180),false);assert.deepEqual(s.moves,[]);assert.deepEqual(s.pulls,[]);assert.deepEqual(s.downPulls,[]);s.fire('touchend',{touches:[],changedTouches:[s.point(200,180)]});assert.deepEqual(s.actions,[]);
});
test('link swiping still defers to text selection and prevents native link dragging during a card gesture',()=>{
  const s=setup({allowLinkStart:true}),link={},target={closest:selector=>selector==='a'?link:null};s.setSelection(highlighted());
  s.fire('touchstart',{target,touches:[s.point(150,90)],changedTouches:[s.point(150,90)]});assert.equal(s.move(300,90),false);s.fire('touchend',{touches:[],changedTouches:[s.point(300,90)]});assert.deepEqual(s.actions,[]);
  s.setSelection(null);s.fire('pointerdown',{target,pointerType:'mouse',isPrimary:true,button:0,pointerId:1,clientX:300,clientY:160});assert.equal(s.fire('dragstart',{target:{closest:()=>link}}),true);
});

test('programmatic title activation does not consume the guard against the edge drag source link click',()=>{
  const s=setup({allowLinkStart:true}),link={},target={closest:selector=>selector==='a'?link:null};
  s.fire('touchstart',{target,touches:[s.point(200,300)],changedTouches:[s.point(200,300)]});s.move(50,300);s.fire('touchend',{touches:[],changedTouches:[s.point(50,300)]});
  assert.equal(s.fire('click',{target,detail:0,stopImmediatePropagation:()=>{}}),false);
  assert.equal(s.fire('click',{target:{closest:()=>({})},detail:1,stopImmediatePropagation:()=>{}}),false);
  assert.equal(s.fire('click',{target,detail:1,stopImmediatePropagation:()=>{}}),true);
});

test('linked title taps tolerate finger jitter at either article boundary while reserving vertical pulls',()=>{
  for(const [x,y]of [[202,303],[198,297],[206,301]]){
    let taps=0;const s=setup({allowLinkStart:true,atTop:true,atEnd:true,onTap:()=>{taps++;return true;}}),link={},target={closest:selector=>selector==='a'?link:null};
    s.fire('touchstart',{target,touches:[s.point(200,300)],changedTouches:[s.point(200,300)]});assert.equal(s.move(x,y),Math.abs(y-300)>Math.abs(x-200)*1.25);assert.deepEqual(s.moves,[]);assert.deepEqual(s.pulls,[]);assert.deepEqual(s.downPulls,[]);
    s.fire('touchend',{touches:[],changedTouches:[s.point(x,y)]});assert.equal(taps,1);assert.deepEqual(s.actions,[]);
  }
});
test('linked mouse and pen taps do not capture the pointer until a real drag is recognized',()=>{
  const s=setup({allowLinkStart:true}),link={},target={closest:selector=>selector==='a'?link:null},props={target,pointerType:'mouse',isPrimary:true,button:0,pointerId:1,clientX:200,clientY:300};
  s.fire('pointerdown',props);assert.equal(s.captures,0);s.fire('pointermove',{...props,clientX:205});assert.equal(s.captures,0);s.fire('pointerup',{...props,clientX:205});assert.deepEqual(s.actions,[]);
  s.fire('pointerdown',props);s.fire('pointermove',{...props,clientX:340});assert.equal(s.captures,1);s.fire('pointerup',{...props,clientX:340});assert.deepEqual(s.actions,['read']);
});

test('reset releases pointer capture, cancels an interrupted gesture and clears click suppression for browser Back',()=>{
  const s=setup({allowLinkStart:true}),link={},target={closest:selector=>selector==='a'?link:null},props={target,pointerType:'mouse',isPrimary:true,button:0,pointerId:1,clientX:200,clientY:300};
  s.fire('pointerdown',props);s.fire('pointermove',{...props,clientX:340});assert.equal(s.captures,1);
  s.controller.reset({notify:false});assert.equal(s.released,1);assert.equal(s.resets,0);s.fire('pointerup',{...props,clientX:340});assert.deepEqual(s.actions,[]);
  assert.equal(s.fire('click',{target,detail:1,stopImmediatePropagation:()=>{}}),false);
  s.fire('pointerdown',props);s.fire('pointermove',{...props,clientX:340});s.fire('pointerup',{...props,clientX:340});assert.equal(s.released,2);assert.deepEqual(s.actions,['read']);
});

test('short linked touches activate explicitly without waiting for click, while long presses remain native',t=>{
  let now=1000;t.mock.method(Date,'now',()=>now);const taps=[],s=setup({allowLinkStart:true,onTap:link=>{taps.push(link);return true;}}),link={},target={closest:selector=>selector==='a'?link:null};
  const start=()=>s.fire('touchstart',{target,touches:[s.point(200,300)],changedTouches:[s.point(200,300)]});start();s.move(202,303);assert.equal(s.fire('touchend',{touches:[],changedTouches:[s.point(202,303)]}),true);assert.equal(taps.length,1);assert.equal(s.handlers.touchend.options.passive,false);
  start();now+=600;s.fire('touchend',{touches:[],changedTouches:[s.point(200,300)]});assert.equal(taps.length,1);assert.deepEqual(s.actions,[]);
});
test('both edges open exactly once when the inward swipe crosses the threshold',()=>{
  for(const [side,start,sign] of [['left',5,1],['right',385,-1]]){
    const handlers={},surface={addEventListener:(name,fn)=>handlers[name]=fn};let opened=0;
    bindEdgeOpen(surface,{canStart:()=>true,viewportWidth:()=>390,onStart:point=>assert.equal(point.edge,side),onMove:()=>{},onCancel:()=>{},onOpen:()=>opened++});
    const point=x=>({identifier:1,clientX:x,clientY:300});
    const fire=(name,distance=0)=>{const touch=point(start+sign*distance);handlers[name]({target:{},cancelable:true,preventDefault:()=>{},touches:name==='touchend'?[]:[touch],changedTouches:[touch]});};
    fire('touchstart');fire('touchmove',-130);assert.equal(opened,0);fire('touchmove',85);assert.equal(opened,0);
    fire('touchmove',115);assert.equal(opened,1);fire('touchmove',35);fire('touchmove',185);fire('touchend',185);
    assert.equal(opened,1);fire('touchstart');fire('touchmove',115);assert.equal(opened,2);
  }
});

test('title boundary pulls prevent the first small move from becoming a Safari page scroll',()=>{
  for(const sign of [-1,1]){
    let taps=0;const s=setup({allowLinkStart:true,atTop:sign>0,atEnd:sign<0,onTap:()=>{taps++;return true;}}),link={},target={closest:selector=>selector==='a'?link:null};
    s.fire('touchstart',{target,touches:[s.point(200,300)],changedTouches:[s.point(200,300)]});
    const claimed=s.move(201,300+sign*4);assert.equal(claimed,true,'Safari must be stopped before the linked-text dead zone is crossed');
    s.fire('touchmove',{target,touches:[s.point(202,300+sign*150)],cancelable:claimed});assert.deepEqual(sign>0?s.downPulls:s.pulls,[150]);assert.deepEqual(s.actions,[]);
    s.fire('touchend',{target,touches:[],changedTouches:[s.point(202,300+sign*150)]});assert.deepEqual(s.actions,[sign>0?'defer':'read']);assert.equal(taps,0);assert.equal(s.fire('click',{target,detail:1,stopImmediatePropagation:()=>{}}),true);
  }
});
