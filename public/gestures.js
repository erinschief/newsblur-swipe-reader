import {direction,releaseAction,threshold} from './logic.js';

export function bindFocusInput(document){
  const root=document.documentElement;
  if(!root)return ()=>{};
  const pointer=()=>{root.dataset.focusInput='pointer';};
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
export function bindSwipe(surface,{canStart,onStart,onMove,onCancel,onRelease,canPullUp=()=>false,onPull=()=>{},canPullDown=()=>false,onPullDown=()=>{},allowLinkStart=false,allowImageTap=false,onTap=null}){
  let active=null,blockedClick=null;const document=surface.ownerDocument||surface;
  const ignored=target=>target?.closest?.('button,input,select,textarea')||(!allowLinkStart&&target?.closest?.('a'));
  const imageTarget=target=>allowImageTap?target?.closest?.('img[data-viewer-image]'):null;
  function blockClick(){if(active.tapTarget)blockedClick={target:active.tapTarget,link:active.link,until:Date.now()+1000};}
  function begin(id,x,y,target,kind){
    blockedClick=null;
    // Read the fixed home-bar guard once at gesture start, never while tracking.
    const safeArea=document.getElementById?.('gestureSafeArea')?.getBoundingClientRect();
    if(safeArea&&safeArea.bottom>safeArea.top&&y>=safeArea.top&&y<=safeArea.bottom)return;
    if(!canStart({x,y,target})||ignored(target))return;
    const selection=selectedRanges(document);if(insideSelection(selection,x,y))return;
    const link=target?.closest?.('a');
    active={id,x,y,axis:null,kind,pullAllowed:false,downAllowed:false,verticalMode:null,selection,startedAt:Date.now(),link,tapTarget:imageTarget(target)||link};onStart({x,y});active.pullAllowed=canPullUp();active.downAllowed=canPullDown();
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
    active.axis ||= direction(dx,dy);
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
  function finish(id,x,y,event){
    if(!active||active.id!==id)return;
    if(cancelForSelection())return;
    const dx=x-active.x,dy=y-active.y;
    const pull=active.verticalMode==='up'&&active.pullAllowed&&canPullUp();
    const down=active.verticalMode==='down'&&active.downAllowed&&canPullDown();
    const action=pull?(dy<=-threshold?'read':null):down?(dy>=threshold?'defer':null):releaseAction(dx,active.axis);
    const tap=onTap&&active.tapTarget&&!active.axis&&Math.hypot(dx,dy)<16&&Date.now()-active.startedAt<=400?active.tapTarget:null;
    const link=active.link;
    clearActive();
    if(tap&&onTap(tap)){
      blockedClick={target:tap,link,until:Date.now()+1000};
      event?.preventDefault?.();onCancel();return;
    }
    // Run synchronously inside the release handler to retain Web Share activation.
    if(action)onRelease(action,pull||down?0:dx,pull||down?{axis:pull?'up':'down',dy}:undefined);else onCancel();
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
    if(t)finish(t.identifier,t.clientX,t.clientY,event);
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
    if(active?.kind==='pointer')finish(event.pointerId,event.clientX,event.clientY,event);
  });
  surface.addEventListener('pointercancel',event=>{
    if(active?.kind==='pointer'&&active.id===event.pointerId)cancel();
  });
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
