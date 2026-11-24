import {direction,releaseAction,threshold} from './logic.js';

export function atArticleEnd(rect,viewportHeight,translationY=0){return Boolean(rect&&Number.isFinite(rect.bottom)&&rect.bottom-translationY<=viewportHeight-12&&rect.bottom-translationY>=0&&rect.top-translationY<viewportHeight);}

export function atArticleTop(rect,viewportHeight,translationY=0){return Boolean(rect&&Number.isFinite(rect.top)&&rect.top-translationY>=-2&&rect.top-translationY<viewportHeight-80);}

// Touch Events let Safari keep native vertical scrolling while we prevent its
// default handling only after a horizontal intent is clear. Mouse/pen use capture.
export function bindSwipe(surface,{canStart,onStart,onMove,onCancel,onRelease,canPullUp=()=>false,onPull=()=>{},canPullDown=()=>false,onPullDown=()=>{}}){
  let active=null;
  const ignored=target=>target?.closest?.('a,button,input,select,textarea');
  function begin(id,x,y,target,kind){
    // Read the fixed home-bar guard once at gesture start, never while tracking.
    const safeArea=(surface.ownerDocument||surface).getElementById?.('gestureSafeArea')?.getBoundingClientRect();
    if(safeArea&&safeArea.bottom>safeArea.top&&y>=safeArea.top&&y<=safeArea.bottom)return;
    if(!canStart({x,y,target})||ignored(target))return;
    active={id,x,y,axis:null,kind,pullAllowed:false,downAllowed:false,verticalMode:null};onStart({x,y});active.pullAllowed=canPullUp();active.downAllowed=canPullDown();
  }
  function move(id,x,y,event){
    if(!active||active.id!==id)return;
    const dx=x-active.x,dy=y-active.y;
    const eligibleDirection=(dy<0&&active.pullAllowed)||(dy>0&&active.downAllowed);
    if(!active.axis&&eligibleDirection&&Math.abs(dy)>Math.abs(dx)*1.25&&event.cancelable)event.preventDefault();
    active.axis ||= direction(dx,dy);
    if(active.axis==='vertical'){
      if(!active.verticalMode&&eligibleDirection)active.verticalMode=dy<0?'up':'down';
      if(active.verticalMode){
        if(!event.cancelable){cancel();return;}
        event.preventDefault();
        if(active.verticalMode==='up')onPull(Math.max(0,-dy));else onPullDown(Math.max(0,dy));
      }
      return;
    }
    if(active.axis!=='horizontal')return;
    if(event.cancelable)event.preventDefault();
    onMove(dx);
  }
  function cancel(){if(!active)return;active=null;onCancel();}
  function finish(id,x,y){
    if(!active||active.id!==id)return;
    const dx=x-active.x,dy=y-active.y;
    const pull=active.verticalMode==='up'&&active.pullAllowed&&canPullUp();
    const down=active.verticalMode==='down'&&active.downAllowed&&canPullDown();
    const action=pull?(dy<=-threshold?'read':null):down?(dy>=threshold?'defer':null):releaseAction(dx,active.axis);
    active=null;
    // Run synchronously inside the release handler to retain Web Share activation.
    if(action)onRelease(action,pull||down?0:dx,pull||down?{axis:pull?'up':'down',dy}:undefined);else onCancel();
  }
  surface.addEventListener('touchstart',event=>{
    if(event.touches.length!==1){cancel();return;}
    const t=event.changedTouches[0];begin(t.identifier,t.clientX,t.clientY,event.target,'touch');
  },{passive:true});
  surface.addEventListener('touchmove',event=>{
    if(!active||active.kind!=='touch')return;
    if(event.touches.length!==1){cancel();return;}
    const t=Array.from(event.touches).find(t=>t.identifier===active.id);
    if(t)move(t.identifier,t.clientX,t.clientY,event);
  },{passive:false});
  surface.addEventListener('touchend',event=>{
    if(!active||active.kind!=='touch')return;
    const t=Array.from(event.changedTouches).find(t=>t.identifier===active.id);
    if(t)finish(t.identifier,t.clientX,t.clientY);
  },{passive:true});
  surface.addEventListener('touchcancel',cancel,{passive:true});
  surface.addEventListener('pointerdown',event=>{
    if(event.pointerType==='touch'||!event.isPrimary||event.button!==0)return;
    begin(event.pointerId,event.clientX,event.clientY,event.target,'pointer');
    if(active?.kind==='pointer'){
      try{surface.setPointerCapture(event.pointerId);}catch{/* Capture may be unavailable for synthetic input. */}
    }
  });
  surface.addEventListener('pointermove',event=>{
    if(active?.kind==='pointer')move(event.pointerId,event.clientX,event.clientY,event);
  });
  surface.addEventListener('pointerup',event=>{
    if(active?.kind==='pointer')finish(event.pointerId,event.clientX,event.clientY);
  });
  surface.addEventListener('pointercancel',event=>{
    if(active?.kind==='pointer'&&active.id===event.pointerId)cancel();
  });
  surface.addEventListener('lostpointercapture',event=>{
    // Descendants' implicit capture can be lost and bubble through the article.
    // That is not a loss of this surface's active pointer.
    if(event.target===surface&&active?.kind==='pointer'&&active.id===event.pointerId)cancel();
  });
}

export function isRightEdge(x,width){return Number.isFinite(width)&&width>0&&x>=width-24&&x<=width;}
// Reserve edge-origin swipes for opening, keeping ordinary article swipes separate.
export function bindEdgeOpen(surface,{canStart,viewportWidth,onStart,onMove,onCancel,onOpen}){
  bindSwipe(surface,{
    canStart:point=>isRightEdge(point.x,viewportWidth())&&canStart(point),onStart,
    onMove:dx=>onMove(Math.max(0,-dx)),onCancel,
    onRelease:(action,dx)=>{try{if(action==='share'&&dx<=-threshold)onOpen();}finally{onCancel();}}
  });
}
