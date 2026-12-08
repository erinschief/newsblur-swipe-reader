import {direction,releaseAction,threshold} from './logic.js';

export function bindFocusInput(document){
  const root=document.documentElement;
  if(!root)return ()=>{};
  const pointer=()=>{if(root.dataset.focusInput!=='pointer')root.dataset.focusInput='pointer';};
  for(const type of ['pointerdown','touchstart'])document.addEventListener(type,pointer,{capture:true,passive:true});
  document.addEventListener('click',event=>{if(event.detail>0)pointer();},true);
  document.addEventListener('keydown',event=>{
    if(event.altKey||event.ctrlKey||event.metaKey)return;
    const editing=event.target?.isContentEditable||event.target?.matches?.('textarea,input:not([type=radio],[type=checkbox],[type=range],[type=button],[type=submit])');
    if(event.key==='Tab'||(!editing&&/^(?:Enter| |Arrow(?:Up|Down|Left|Right))$/.test(event.key)))delete root.dataset.focusInput;
  },true);
  return ()=>{
    if(root.dataset.focusInput==='pointer'&&
       !document.defaultView?.matchMedia?.('(forced-colors: active), (prefers-contrast: more)').matches)document.activeElement?.blur?.();
  };
}

export function bindNativePickerHold(picker){
  let hold=null;
  const passive={passive:true};
  const reset=()=>{hold=null;};
  function stayedNear(touch){
    return Math.hypot(touch.clientX-hold.x,touch.clientY-hold.y)<=10;
  }
  picker.ownerDocument?.addEventListener('touchstart',event=>{
    if(event.touches.length>1)reset();
  },{capture:true,passive:true});
  picker.addEventListener('touchstart',event=>{
    reset();
    if(!event.isTrusted||picker.disabled||event.touches.length!==1)return;
    const touch=event.changedTouches[0];
    hold={id:touch.identifier,x:touch.clientX,y:touch.clientY,startedAt:event.timeStamp};
  },passive);
  picker.addEventListener('touchmove',event=>{
    if(!hold)return;
    const touch=event.touches[0];
    if(event.touches.length!==1||touch.identifier!==hold.id||!stayedNear(touch))reset();
  },passive);
  picker.addEventListener('touchcancel',reset,passive);
  picker.addEventListener('touchend',event=>{
    if(!hold)return;
    const touch=Array.from(event.changedTouches).find(touch=>touch.identifier===hold.id);
    const held=touch&&stayedNear(touch)&&event.timeStamp-hold.startedAt>=400;
    reset();
    // iOS WebKit can present its native form input when focus changes during
    // a trusted touch event. Keep default tap activation and scrolling available.
    if(held&&event.isTrusted&&!picker.disabled&&!event.touches.length)picker.focus({preventScroll:true});
  },passive);
}

// Native pickers own their scrolling. Replacing options while they have the
// control can reset the highlighted row or the scroll position.
export function bindNativePickerOptions(picker,onIdle=()=>{}){
  const document=picker.ownerDocument;
  const supportsOpen=document?.defaultView?.CSS?.supports('selector(:open)');
  const isOpen=()=>supportsOpen&&picker.matches(':open');
  let engaged=false,pending=null,interaction=0;
  function applyPending(){
    const apply=pending;pending=null;
    apply?.();
  }
  function release(){
    if((!engaged&&!pending)||isOpen())return;
    engaged=false;applyPending();onIdle();
  }
  function afterInteraction(){
    const turn=interaction;
    // Let the picker finish delivering its selection before writing options.
    setTimeout(()=>{if(turn===interaction)release();},0);
  }
  function engage(){
    if(picker.disabled)return;
    interaction++;engaged=true;
  }
  picker.addEventListener('pointerdown',()=>{
    if(picker.disabled)return;
    // A fresh press on the page control also covers cancellation on browsers
    // that keep focus after dismissing their native picker.
    if(!isOpen())applyPending();
    engage();
  });
  for(const type of ['focus','click'])picker.addEventListener(type,engage);
  picker.addEventListener('blur',afterInteraction);
  if(supportsOpen){
    picker.addEventListener('change',afterInteraction);
    picker.addEventListener('keydown',event=>{if(event.key==='Escape')afterInteraction();});
  }
  document?.addEventListener('pointerdown',event=>{
    if((engaged||pending)&&!picker.contains(event.target))afterInteraction();
  },true);
  return {
    get active(){return Boolean(engaged||isOpen());},
    update(apply){pending=apply;if(!engaged&&!isOpen())applyPending();}
  };
}

export function atArticleEnd(rect,viewportHeight,translationY=0){return Boolean(rect&&Number.isFinite(rect.bottom)&&rect.bottom-translationY<=viewportHeight-12&&rect.bottom-translationY>=0&&rect.top-translationY<viewportHeight);}

export function atArticleTop(rect,viewportHeight,translationY=0){return Boolean(rect&&Number.isFinite(rect.top)&&rect.top-translationY>=-2&&rect.top-translationY<viewportHeight-80);}

// Snapshot boundaries without reading layout; geometry is needed only at start.
function selectedRanges(document){
  try{
    const selection=document.getSelection?.()||document.defaultView?.getSelection?.();
    if(!selection||selection.isCollapsed||!selection.rangeCount)return [];
    return Array.from({length:selection.rangeCount},(_,index)=>{
      const range=selection.getRangeAt(index);
      return {range,startContainer:range.startContainer,startOffset:range.startOffset,endContainer:range.endContainer,endOffset:range.endOffset};
    });
  }catch{return [];}
}
function changedSelection(before,after){
  return after.length>0&&(before.length!==after.length||after.some((range,index)=>['startContainer','startOffset','endContainer','endOffset'].some(key=>range[key]!==before[index][key])));
}
function insideSelection(ranges,x,y){
  // Include a small buffer for iOS selection handles at the text's edges.
  return ranges.some(({range})=>Array.from(range.getClientRects()).some(rect=>rect.width>0&&rect.height>0&&x>=rect.left-12&&x<=rect.right+12&&y>=rect.top-12&&y<=rect.bottom+12));
}

// Touch Events let Safari keep native vertical scrolling while we prevent its
// default handling only after a horizontal intent is clear. Mouse/pen use capture.
export function bindSwipe(surface,{canStart,onStart,onMove,onCancel,onRelease,canPullUp=()=>false,onPull=()=>{},canPullDown=()=>false,onPullDown=()=>{},allowLinkStart=false,allowImageTap=false,onTap=null,onShareDebug=null,horizontalDistance,horizontalBias}){
  let active=null,blockedClick=null;const document=surface.ownerDocument||surface;
  const ignored=target=>target?.closest?.('button,input,select,textarea')||(!allowLinkStart&&target?.closest?.('a'));
  const imageTarget=target=>allowImageTap?target?.closest?.('img[data-viewer-image]'):null;
  const userActivationActive=()=>Boolean(document.defaultView?.navigator?.userActivation?.isActive);
  function blockClick(){if(active.tapTarget)blockedClick={target:active.tapTarget,link:active.link,until:Date.now()+1000};}
  function begin(id,x,y,target,kind){
    blockedClick=null;
    if(!canStart({x,y,target})||ignored(target))return;
    // Read the fixed home-bar guard once at gesture start, never while tracking.
    const safeArea=document.getElementById?.('gestureSafeArea')?.getBoundingClientRect();
    if(safeArea&&safeArea.bottom>safeArea.top&&y>=safeArea.top&&y<=safeArea.bottom)return;
    const selection=selectedRanges(document);if(insideSelection(selection,x,y))return;
    const link=target?.closest?.('a');
    active={id,x,y,axis:null,kind,pullAllowed:false,downAllowed:false,verticalMode:null,selection,startedAt:Date.now(),link,tapTarget:imageTarget(target)||link,pointerCancel:false,pointerUp:false,pointerUpActive:null};onStart({x,y});active.pullAllowed=canPullUp();active.downAllowed=canPullDown();
  }
  function move(id,x,y,event){
    if(!active||active.id!==id)return;
    if(cancelForSelection())return;
    const dx=x-active.x,dy=y-active.y;
    const eligibleDirection=(dy<0&&active.pullAllowed)||(dy>0&&active.downAllowed);
    // Claim boundary pulls on the first move, before Safari locks in page scrolling.
    // Linked titles still keep their tap-sized dead zone; release activates the tap.
    if(!active.axis&&eligibleDirection&&Math.abs(dy)>Math.abs(dx)*1.25&&event.cancelable)event.preventDefault();
    if(active.tapTarget&&!active.axis&&Math.hypot(dx,dy)<16)return;
    active.axis ||= direction(dx,dy,horizontalDistance,horizontalBias);
    if(active.axis==='vertical'){
      if(!active.verticalMode&&eligibleDirection)active.verticalMode=dy<0?'up':'down';
      if(active.verticalMode){
        if(!event.cancelable){cancel();return;}
        capturePointer();
        blockClick();
        event.preventDefault();
        if(active.verticalMode==='up')onPull(Math.max(0,-dy));else onPullDown(Math.max(0,dy));
      }
      return;
    }
    if(active.axis!=='horizontal')return;
    if(active.kind==='touch'&&!event.cancelable){cancel();return;}
    capturePointer();
    blockClick();
    if(event.cancelable)event.preventDefault();
    onMove(dx);
  }
  function capturePointer(){if(active?.kind!=='pointer'||active.captured)return;active.captured=true;try{surface.setPointerCapture(active.id);}catch{/* Document-level tracking does not require capture. */}}
  function clearActive(){const previous=active;active=null;if(previous?.captured)try{surface.releasePointerCapture?.(previous.id);}catch{/* Capture may already be released by the browser. */}return previous;}
  function cancel(){if(!active)return;clearActive();onCancel();}
  function cancelForSelection(){if(active&&changedSelection(active.selection,selectedRanges(document))){cancel();return true;}return false;}
  document.addEventListener?.('selectionchange',cancelForSelection);
  surface.addEventListener('contextmenu',event=>{
    // Leave the browser's image menu alone, but ignore a follow-up tap from the hold.
    if(active?.kind==='touch'&&imageTarget(event.target))blockClick();
    cancel();
  });
  surface.addEventListener('dragstart',event=>{
    if(selectedRanges(document).length){cancel();return;}
    if(active&&allowLinkStart&&event.target?.closest?.('a,img'))event.preventDefault();
  });
  function finish(id,x,y,event,source){
    if(!active||active.id!==id)return;
    if(cancelForSelection())return;
    const dx=x-active.x,dy=y-active.y;
    // Fast flicks can cross threshold on release even when Safari coalesced
    // touchmove samples. Resolve the horizontal axis from the release sample.
    const axis=active.axis||direction(dx,dy,horizontalDistance,horizontalBias);
    const pull=active.verticalMode==='up'&&active.pullAllowed&&canPullUp();
    const down=active.verticalMode==='down'&&active.downAllowed&&canPullDown();
    const action=pull?(dy<=-threshold?'read':null):down?(dy>=threshold?'defer':null):releaseAction(dx,axis);
    const tap=onTap&&active.tapTarget&&!axis&&Math.hypot(dx,dy)<16&&Date.now()-active.startedAt<=400?active.tapTarget:null;
    const link=active.link;
    const shareTrace=action==='share'&&onShareDebug?{event:source||event?.type||'',userActivation:userActivationActive(),pointerUp:active.pointerUp,pointerUpActive:active.pointerUpActive,pointerCancel:active.pointerCancel,dx:Math.round(dx)}:null;
    if(action)blockClick();
    clearActive();
    if(tap&&onTap(tap)){
      blockedClick={target:tap,link,until:Date.now()+1000};
      event?.preventDefault?.();onCancel();return;
    }
    if(shareTrace)onShareDebug(shareTrace);
    // Run synchronously inside the release handler to retain Web Share activation.
    if(action)onRelease(action,pull||down?0:dx,pull||down?{axis:pull?'up':'down',dy}:undefined);else onCancel();
  }
  function handleTouchPointerUp(event){
    if(active?.kind!=='touch'||event.pointerType!=='touch'||event.isPrimary===false||active.verticalMode)return;
    const ua=userActivationActive();
    active.pointerUp=true;
    active.pointerUpActive=ua;
    if(!ua)return;
    const dx=event.clientX-active.x,dy=event.clientY-active.y;
    const axis=active.axis||direction(dx,dy,horizontalDistance,horizontalBias);
    if(releaseAction(dx,axis)==='share')finish(active.id,event.clientX,event.clientY,event,'pointerup');
  }
  function handleTouchPointerCancel(event){
    if(active?.kind==='touch'&&event.pointerType==='touch'&&event.isPrimary!==false)active.pointerCancel=true;
  }
  if(allowLinkStart||allowImageTap)surface.addEventListener('click',event=>{
    // Programmatic title activation and keyboard clicks must not consume the
    // guard for a later synthetic click on the link beneath the dragged thumb.
    if(event.detail===0)return;
    const block=blockedClick;if(!block)return;
    if(Date.now()>block.until){blockedClick=null;return;}
    if(imageTarget(event.target)===block.target||(block.link&&event.target?.closest?.('a')===block.link)){blockedClick=null;event.preventDefault();event.stopImmediatePropagation();}
  },true);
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
    if(t)finish(t.identifier,t.clientX,t.clientY,event,'touchend');
  },{passive:!onTap});
  surface.addEventListener('touchcancel',cancel,{passive:true});
  surface.addEventListener('pointerdown',event=>{
    if(event.pointerType==='touch'||!event.isPrimary||event.button!==0)return;
    begin(event.pointerId,event.clientX,event.clientY,event.target,'pointer');
    if(active?.kind==='pointer'&&!active.tapTarget)capturePointer();
  });
  surface.addEventListener('pointermove',event=>{
    if(active?.kind==='pointer')move(event.pointerId,event.clientX,event.clientY,event);
  });
  surface.addEventListener('pointerup',event=>{
    if(active?.kind==='pointer'){finish(event.pointerId,event.clientX,event.clientY,event,'pointerup');return;}
    handleTouchPointerUp(event);
  });
  surface.addEventListener('pointercancel',event=>{
    if(active?.kind==='pointer'&&active.id===event.pointerId){cancel();return;}
    handleTouchPointerCancel(event);
  });
  if(document!==surface&&document?.addEventListener){
    document.addEventListener('pointerup',handleTouchPointerUp);
    document.addEventListener('pointercancel',handleTouchPointerCancel);
  }
  surface.addEventListener('lostpointercapture',event=>{
    // Descendants' implicit capture can be lost and bubble through the article.
    // That is not a loss of this surface's active pointer.
    if(event.target===surface&&active?.kind==='pointer'&&active.id===event.pointerId)cancel();
  });
  return {reset({notify=true}={}){blockedClick=null;const previous=clearActive();if(previous&&notify)onCancel();}};
}

export function openingEdge(x,width){
  if(!Number.isFinite(width)||width<=0||x<0||x>width)return null;
  if(x>=width-24)return 'right';
  return x<=24?'left':null;
}
// Reserve edge-origin swipes for opening, keeping ordinary article swipes separate.
export function bindEdgeOpen(surface,{canStart,viewportWidth,onStart,onMove,onCancel,onOpen,onTap=null,allowImageTap=false}){
  let opened=false,edge;
  return bindSwipe(surface,{
    canStart:point=>openingEdge(point.x,viewportWidth())&&canStart(point),
    onStart:point=>{opened=false;edge=openingEdge(point.x,viewportWidth());onStart({...point,edge});},allowLinkStart:true,allowImageTap,onTap,
    onMove:dx=>{
      const distance=Math.max(0,edge==='left'?dx:-dx);onMove(distance);
      if(!opened&&distance>=threshold){opened=true;onOpen();}
    },
    onCancel,onRelease:()=>onCancel()
  });
}

// Safari can retain a highlight after a plain outside tap. Dismiss it explicitly
// on release, without intercepting scrolling, links, selection handles, or swipes.
export function bindSelectionDismissal(document){
  let pending=null;
  function start(id,x,y,target,kind){
    pending=null;
    if(target?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"])'))return;
    const selection=selectedRanges(document);
    if(!selection.length||insideSelection(selection,x,y))return;
    const safe=document.getElementById?.('gestureSafeArea')?.getBoundingClientRect();
    if(safe&&safe.bottom>safe.top&&y>=safe.top&&y<=safe.bottom)return;
    pending={id,x,y,kind,selection,moved:false};
  }
  function move(id,x,y){if(pending?.id===id&&Math.hypot(x-pending.x,y-pending.y)>=9)pending.moved=true;}
  function finish(id,x,y){
    if(!pending||pending.id!==id)return;
    move(id,x,y);const tap=pending;pending=null;
    if(tap.moved)return;
    const current=selectedRanges(document);
    if(!current.length||changedSelection(tap.selection,current))return;
    try{(document.getSelection?.()||document.defaultView?.getSelection?.())?.removeAllRanges();}catch{/* A disappearing selection must not interrupt a tap. */}
  }
  const observe={capture:true,passive:true};
  document.addEventListener('touchstart',event=>{
    if(event.touches.length!==1){pending=null;return;}
    const point=event.changedTouches[0];if(point)start(point.identifier,point.clientX,point.clientY,event.target,'touch');
  },observe);
  document.addEventListener('touchmove',event=>{
    if(pending?.kind!=='touch')return;
    if(event.touches.length!==1){pending=null;return;}
    const point=Array.from(event.touches).find(point=>point.identifier===pending.id);if(point)move(point.identifier,point.clientX,point.clientY);
  },observe);
  document.addEventListener('touchend',event=>{
    if(pending?.kind!=='touch')return;
    const point=Array.from(event.changedTouches).find(point=>point.identifier===pending.id);if(point)finish(point.identifier,point.clientX,point.clientY);
  },observe);
  document.addEventListener('pointerdown',event=>{
    if(event.pointerType!=='touch'&&event.isPrimary&&event.button===0)start(event.pointerId,event.clientX,event.clientY,event.target,'pointer');
  },observe);
  document.addEventListener('pointermove',event=>{if(pending?.kind==='pointer')move(event.pointerId,event.clientX,event.clientY);},observe);
  document.addEventListener('pointerup',event=>{if(pending?.kind==='pointer')finish(event.pointerId,event.clientX,event.clientY);},observe);
  for(const type of ['touchcancel','pointercancel','contextmenu','dragstart'])document.addEventListener(type,()=>{pending=null;},observe);
  return {reset(){pending=null;}};
}

export function bindSheetDismissal({dialog,requestClose,close,canDrag=()=>true,canBackdrop=()=>true,reducedMotion=()=>false}){
  let drag=null,departure=null,backdropTap=null;
  function dismiss(offset=0,onDismiss=close){
    if(departure)return;
    if(!dialog.animate||reducedMotion())return onDismiss();
    dialog.classList.add('training-interacting');
    departure=dialog.animate([{transform:`translateY(${offset}px)`},{transform:'translateY(100%)'}],
      {duration:190,easing:'ease-in',fill:'forwards'});
    departure.onfinish=onDismiss;
  }
  function resetDrag(){
    drag=null;
    dialog.style.transition='';
    dialog.style.transform='';
  }
  function isBackdrop(target,point){
    // The native backdrop retargets its pointer events to the dialog itself.
    if(target!==dialog)return false;
    const {left,right,top,bottom}=dialog.getBoundingClientRect();
    return point.clientX<left||point.clientX>right||point.clientY<top||point.clientY>bottom;
  }
  function startDrag(target,point,id,kind){
    if(!canDrag()||departure||drag||
      isBackdrop(target,point)||target.closest('.training-surface, button, input, textarea, select, a, label, [contenteditable]'))return;
    drag={id,kind,x:point.clientX,y:point.clientY,active:false};
  }
  function moveDrag(point,id,kind,event){
    if(drag?.kind!==kind||drag.id!==id)return;
    const dx=Math.abs(point.clientX-drag.x),dy=point.clientY-drag.y;
    if(!drag.active){
      if(dy<=0||dy<=dx*1.25){
        if(Math.max(dx,Math.abs(dy))>=8)resetDrag();
        return;
      }
      if(kind==='touch'&&!event.cancelable){resetDrag();return;}
      drag.active=true;
      dialog.classList.add('training-interacting');
      dialog.style.transition='none';
      if(kind==='pointer')dialog.setPointerCapture?.(id);
    }
    event.preventDefault();
    dialog.style.transform=`translateY(${Math.max(0,dy)}px)`;
  }
  function endDrag(point,id,kind){
    if(drag?.kind!==kind||drag.id!==id)return;
    const offset=drag.active&&point?point.clientY-drag.y:0;
    resetDrag();
    if(offset>=90)requestClose(offset);
  }
  dialog.addEventListener('touchstart',event=>{
    if(event.touches.length!==1){if(drag?.kind==='touch')resetDrag();return;}
    const point=event.changedTouches[0];
    startDrag(event.target,point,point.identifier,'touch');
  },{passive:true});
  dialog.addEventListener('touchmove',event=>{
    for(const point of event.changedTouches)moveDrag(point,point.identifier,'touch',event);
  },{passive:false});
  dialog.addEventListener('touchend',event=>{
    for(const point of event.changedTouches)endDrag(point,point.identifier,'touch');
  });
  dialog.addEventListener('touchcancel',event=>{
    for(const point of event.changedTouches)endDrag(null,point.identifier,'touch');
  });
  dialog.addEventListener('pointerdown',event=>{
    backdropTap=null;
    if(!event.isPrimary||event.button!==0)return;
    if(isBackdrop(event.target,event)){
      backdropTap={id:event.pointerId,x:event.clientX,y:event.clientY};
    }else if(event.pointerType!=='touch')startDrag(event.target,event,event.pointerId,'pointer');
  });
  function movedFromBackdrop(event){
    return Math.hypot(event.clientX-backdropTap.x,event.clientY-backdropTap.y)>10;
  }
  dialog.addEventListener('pointermove',event=>{
    if(backdropTap?.id===event.pointerId&&movedFromBackdrop(event))backdropTap=null;
    moveDrag(event,event.pointerId,'pointer',event);
  });
  dialog.addEventListener('click',event=>{
    const tapped=backdropTap&&!movedFromBackdrop(event)&&isBackdrop(event.target,event);
    backdropTap=null;
    if(tapped&&canBackdrop())requestClose();
  });
  dialog.addEventListener('pointerup',event=>endDrag(event,event.pointerId,'pointer'));
  for(const type of ['pointercancel','lostpointercapture','pointerleave']){
    dialog.addEventListener(type,event=>{
      if(type==='pointercancel'&&backdropTap?.id===event.pointerId)backdropTap=null;
      if(type!=='pointerleave'||!drag?.active)endDrag(null,event.pointerId,'pointer');
    });
  }
  dialog.addEventListener('cancel',event=>{event.preventDefault();requestClose();});
  return {
    dismiss,
    get leaving(){return Boolean(departure);},
    reset(){
      backdropTap=null;
      departure?.cancel();
      departure=null;
      resetDrag();
      dialog.classList.remove('training-interacting');
    }
  };
}
