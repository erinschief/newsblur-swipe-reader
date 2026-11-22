import {direction,releaseAction} from './logic.js';

// Touch Events let Safari keep native vertical scrolling while we prevent its
// default handling only after a horizontal intent is clear. Mouse/pen use capture.
export function bindSwipe(surface,{canStart,onStart,onMove,onCancel,onRelease}){
  let active=null;
  const ignored=target=>target?.closest?.('a,button,input,select,textarea');
  function begin(id,x,y,target,kind){
    if(!canStart()||ignored(target))return;
    active={id,x,y,axis:null,kind};onStart({x,y});
  }
  function move(id,x,y,event){
    if(!active||active.id!==id)return;
    const dx=x-active.x,dy=y-active.y;
    active.axis ||= direction(dx,dy);
    if(active.axis!=='horizontal')return;
    if(event.cancelable)event.preventDefault();
    onMove(dx);
  }
  function cancel(){if(!active)return;active=null;onCancel();}
  function finish(id,x){
    if(!active||active.id!==id)return;
    const dx=x-active.x,action=releaseAction(dx,active.axis);
    active=null;
    // Run synchronously inside the release handler to retain Web Share activation.
    if(action)onRelease(action,dx);else onCancel();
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
    if(t)finish(t.identifier,t.clientX);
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
    if(active?.kind==='pointer')finish(event.pointerId,event.clientX);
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
