const tapWindow=260;
const holdDelay=300;
const doubleTapDistance=40;
const dragThreshold=9;
const browseGap=24;
const maxZoom=10;
const zoomDoubleDistance=120;
const panVelocityWindow=100;
const panIdleCutoff=80;
const panGlideTau=220;
const panMinSpeed=0.08;
const panStopSpeed=0.02;
const panMaxSpeed=3.5;
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const midpoint=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});

export function bindImageViewer({dialog,image,neighbor,closeButton,page=window,reducedMotion=()=>false,now=()=>page.performance?.now?.()??Date.now()}){
  const pointers=new Map();
  let gesture=null,pinch=null,tap=null,tapTimer=null,holdTimer=null,neighborHideTimer=null,departure=null,settle=null,frame=null,momentum=null;
  let gallery=[],index=0,neighborIndex=-1,neighborOffset=null;
  let pose={x:0,y:0,zoom:1,rotation:0};
  let size={width:0,height:0,fittedWidth:0,fittedHeight:0};

  if(!neighbor&&dialog.ownerDocument?.createElement){
    neighbor=dialog.ownerDocument.createElement('img');
    neighbor.alt='';
    neighbor.draggable=false;
    neighbor.hidden=true;
    neighbor.setAttribute?.('aria-hidden','true');
    dialog.append?.(neighbor);
  }
  const stride=()=>(size.width||400)+browseGap;
  const itemInfo=source=>{
    const inlineUrl=source?.currentSrc||source?.getAttribute?.('src')||'';
    const highRes=source?.dataset?.viewerSrc||source?.getAttribute?.('data-viewer-src')||'';
    const url=highRes||inlineUrl;
    return url?{source,url,fallbackUrl:inlineUrl&&inlineUrl!==url?inlineUrl:'',alt:source.alt||''}:null;
  };
  function measure(){
    const {width,height}=dialog.getBoundingClientRect();
    const fit=image.naturalWidth&&image.naturalHeight?
      Math.min(width/image.naturalWidth,height/image.naturalHeight):1;
    size={width,height,fittedWidth:image.naturalWidth*fit||width,fittedHeight:image.naturalHeight*fit||height};
  }
  function aspectZoomFactor(){
    if(!size.width||!size.height||!size.fittedWidth||!size.fittedHeight)return 1;
    return Math.max(1,size.width/size.fittedWidth,size.height/size.fittedHeight);
  }
  function effectiveMaxZoom(){
    return Math.max(maxZoom,Math.ceil(aspectZoomFactor()*5));
  }
  function doubleTapZoom(){
    return Math.min(effectiveMaxZoom(),Math.max(3.5,aspectZoomFactor()*1.15));
  }
  function constrain(next){
    const maxX=Math.max(0,(size.fittedWidth*next.zoom-size.width)/2);
    const maxY=Math.max(0,(size.fittedHeight*next.zoom-size.height)/2);
    return {...next,x:clamp(next.x,-maxX,maxX),y:clamp(next.y,-maxY,maxY),rotation:0};
  }
  function transform({x,y,zoom,rotation}){
    return `translate3d(${x}px,${y}px,0) rotate(${rotation}deg) scale(${zoom})`;
  }
  function cancelNeighborHide(){
    if(neighborHideTimer!==null)page.clearTimeout(neighborHideTimer);
    neighborHideTimer=null;
  }
  function hideNeighbor(){
    cancelNeighborHide();
    neighborIndex=-1;
    neighborOffset=null;
    if(!neighbor)return;
    neighbor.hidden=true;
    neighbor.style.transition='none';
    neighbor.style.transform='';
    neighbor.removeAttribute?.('src');
  }
  function paint(){
    frame=null;
    image.style.transform=transform(pose);
    if(neighbor&&neighborOffset!==null){
      neighbor.style.transform=transform({x:neighborOffset,y:0,zoom:1,rotation:0});
    }
  }
  function cancelMomentum(){
    if(!momentum)return false;
    if(momentum.frame!==null)page.cancelAnimationFrame(momentum.frame);
    momentum=null;
    return true;
  }
  function recordPanSample(activeGesture,at,time){
    const samples=activeGesture.samples;
    samples.push({x:at.x,y:at.y,t:time});
    const cutoff=time-panVelocityWindow;
    while(samples.length>2&&samples[0].t<cutoff)samples.shift();
  }
  function panVelocity(activeGesture,at,time){
    const samples=activeGesture.samples;
    if(!samples||!samples.length)return {vx:0,vy:0};
    const last=samples[samples.length-1];
    if(time-last.t>panIdleCutoff)return {vx:0,vy:0};
    const cutoff=time-panVelocityWindow;
    let first=samples[0];
    for(const sample of samples){
      if(sample.t>=cutoff){first=sample;break;}
    }
    const end=(at.x!==last.x||at.y!==last.y)&&time>last.t?{x:at.x,y:at.y,t:time}:last;
    const dt=end.t-first.t;
    if(dt<4)return {vx:0,vy:0};
    let vx=(end.x-first.x)/dt;
    let vy=(end.y-first.y)/dt;
    const speed=Math.hypot(vx,vy);
    if(speed>panMaxSpeed){
      const scale=panMaxSpeed/speed;
      vx*=scale;
      vy*=scale;
    }
    return {vx,vy};
  }
  function startMomentum(vx,vy){
    cancelMomentum();
    if(reducedMotion()||pose.zoom<=1||!dialog.open||departure)return;
    if(Math.hypot(vx,vy)<panMinSpeed)return;
    if(frame!==null){page.cancelAnimationFrame(frame);paint();}
    const active={vx,vy,lastTime:now(),zeroTicks:0,frame:null};
    momentum=active;
    const tick=()=>{
      if(momentum!==active||!dialog.open||departure||pose.zoom<=1){
        if(momentum===active)momentum=null;
        return;
      }
      active.frame=null;
      const currentTime=now();
      const dt=clamp(currentTime-active.lastTime,0,64);
      active.lastTime=currentTime;
      if(dt>0){
        active.zeroTicks=0;
        const decay=Math.exp(-dt/panGlideTau);
        const step=(1-decay)*panGlideTau;
        const rawX=pose.x+active.vx*step;
        const rawY=pose.y+active.vy*step;
        const next=constrain({...pose,x:rawX,y:rawY});
        if(next.x!==rawX)active.vx=0;
        if(next.y!==rawY)active.vy=0;
        const moved=next.x!==pose.x||next.y!==pose.y;
        pose=next;
        image.style.transition='none';
        paint();
        active.vx*=decay;
        active.vy*=decay;
        if(!moved){
          momentum=null;
          return;
        }
      }else if(++active.zeroTicks>3){
        momentum=null;
        return;
      }
      if(Math.hypot(active.vx,active.vy)<panStopSpeed){
        momentum=null;
        return;
      }
      active.frame=page.requestAnimationFrame(tick);
    };
    active.frame=page.requestAnimationFrame(tick);
  }
  function setPose(next,animate=false,nextNeighborOffset=null){
    if(animate)cancelMomentum();
    pose=next;
    neighborOffset=nextNeighborOffset;
    const transition=animate&&!reducedMotion()?'transform 180ms ease-out':'none';
    image.style.transition=transition;
    if(neighbor&&neighborOffset!==null)neighbor.style.transition=transition;
    if(animate){
      if(frame!==null)page.cancelAnimationFrame(frame);
      paint();
    }else if(frame===null)frame=page.requestAnimationFrame(paint);
  }
  function cancelTap(){
    if(tapTimer!==null)page.clearTimeout(tapTimer);
    tapTimer=null;tap=null;
  }
  function cancelHold(){
    if(holdTimer!==null)page.clearTimeout(holdTimer);
    holdTimer=null;
  }
  function cancelSettle(){
    if(!settle)return;
    const active=settle;
    settle=null;
    active.imageAnim.cancel();
    active.neighborAnim.cancel();
  }
  function finishSettle(){
    if(!settle)return;
    const active=settle;
    settle=null;
    active.imageAnim.cancel();
    active.neighborAnim.cancel();
    showItem(active.targetIndex);
  }
  function cleanup(){
    cancelMomentum();
    cancelTap();
    cancelHold();
    cancelSettle();
    hideNeighbor();
    pointers.clear();gesture=null;pinch=null;
    gallery=[];index=0;
    departure?.cancel();departure=null;
    if(frame!==null)page.cancelAnimationFrame(frame);
    frame=null;pose={x:0,y:0,zoom:1,rotation:0};
    image.style.transition='none';
    paint();
    image.removeAttribute('src');
  }
  function close(){
    if(dialog.open)dialog.close();
    cleanup();
  }
  let currentFallbackUrl='';
  function showItem(nextIndex){
    const item=gallery[nextIndex];
    if(!item)return false;
    cancelMomentum();
    hideNeighbor();
    index=nextIndex;
    image.alt=item.alt;
    currentFallbackUrl=item.fallbackUrl||'';
    image.src=item.url;
    pose={x:0,y:0,zoom:1,rotation:0};
    image.style.transition='none';
    if(frame!==null)page.cancelAnimationFrame(frame);
    paint();
    measure();
    return true;
  }
  image.addEventListener?.('error',()=>{
    const fallback=currentFallbackUrl;
    if(fallback&&image.src!==fallback){
      currentFallbackUrl='';
      image.src=fallback;
    }
  });
  function open(source,{keyboard=false,items=[]}={}){
    if(dialog.open||!dialog.showModal)return false;
    const current=itemInfo(source);
    if(!current)return false;
    cleanup();
    const list=[];
    for(const entry of items||[]){
      const info=itemInfo(entry);
      if(info)list.push(info);
    }
    const found=list.findIndex(item=>item.source===source);
    gallery=found>=0?list:[current];
    index=found>=0?found:0;
    image.alt=current.alt;
    image.src=current.url;
    // A touch-opened dialog should not restore focus to the image or its link.
    const active=dialog.ownerDocument?.activeElement;
    if(!keyboard&&(active===source||active&&active===source.closest?.('a')))active.blur();
    dialog.showModal();
    measure();
    return true;
  }
  const point=event=>({x:event.clientX,y:event.clientY});
  function zoomFrom(base,zoom,origin,destination=origin){
    const factor=zoom/base.zoom;
    const centerX=size.width/2,centerY=size.height/2;
    return constrain({
      x:destination.x-centerX-(origin.x-centerX-base.x)*factor,
      y:destination.y-centerY-(origin.y-centerY-base.y)*factor,
      zoom
    });
  }
  function startPinch(){
    cancelMomentum();
    cancelHold();
    hideNeighbor();
    const [a,b]=pointers.values();
    if(pose.rotation||(pose.zoom===1&&(pose.x||pose.y)))setPose({x:0,y:0,zoom:1,rotation:0});
    pinch={origin:midpoint(a,b),distance:Math.max(1,distance(a,b)),base:pose};
    gesture=null;
    cancelTap();
  }
  function scrubStepWidth(){
    const span=Math.max(160,(size.width||400)*0.75);
    return clamp(span/Math.max(1,gallery.length-1),16,44);
  }
  function navigate(direction){
    const nextIndex=index+direction;
    if(nextIndex<0||nextIndex>=gallery.length)return false;
    cancelTap();
    return showItem(nextIndex);
  }
  function completeSwipe(direction){
    const targetIndex=index+direction;
    if(targetIndex<0||targetIndex>=gallery.length)return false;
    cancelTap();
    cancelSettle();
    if(reducedMotion()||!neighbor||!image.animate||!neighbor.animate){
      return showItem(targetIndex);
    }
    const distanceTotal=stride();
    if(neighborIndex!==targetIndex){
      neighborIndex=targetIndex;
      neighbor.src=gallery[targetIndex].url;
      neighbor.alt=gallery[targetIndex].alt;
    }
    cancelNeighborHide();
    neighbor.hidden=false;
    const fromImageX=pose.x;
    const fromNeighborX=fromImageX+direction*distanceTotal;
    const remaining=Math.abs(fromNeighborX);
    const duration=clamp(Math.round((remaining/distanceTotal)*220),110,220);
    const options={duration,easing:'cubic-bezier(.22,.7,.3,1)',fill:'forwards'};
    const imageAnim=image.animate(
      [{transform:transform({x:fromImageX,y:0,zoom:1,rotation:0})},{transform:transform({x:-direction*distanceTotal,y:0,zoom:1,rotation:0})}],
      options
    );
    const neighborAnim=neighbor.animate(
      [{transform:transform({x:fromNeighborX,y:0,zoom:1,rotation:0})},{transform:transform({x:0,y:0,zoom:1,rotation:0})}],
      options
    );
    const active={targetIndex,imageAnim,neighborAnim};
    settle=active;
    Promise.all([imageAnim.finished,neighborAnim.finished]).then(()=>{
      if(settle!==active||!dialog.open||departure)return;
      finishSettle();
    },()=>{});
    return true;
  }
  function snapBackBrowse(direction){
    if(neighbor&&!neighbor.hidden&&direction){
      const offscreen=direction*stride();
      setPose({x:0,y:0,zoom:1,rotation:0},true,offscreen);
      if(reducedMotion())hideNeighbor();
      else{
        cancelNeighborHide();
        neighborHideTimer=page.setTimeout(hideNeighbor,180);
      }
      return;
    }
    hideNeighbor();
    setPose({x:0,y:0,zoom:1,rotation:0},true);
  }
  function dismissBySwipe(dx,dy){
    cancelMomentum();
    cancelTap();
    cancelHold();
    cancelSettle();
    hideNeighbor();
    if(reducedMotion()||!image.animate){close();return;}
    const extent=Math.hypot(dx,dy),travel=Math.hypot(size.width,size.height)/extent;
    const final={...pose,x:dx*travel,y:dy*travel,rotation:pose.rotation+Math.sign(dx||dy)*16};
    const running=image.animate(
      [{transform:transform(pose),opacity:1},{transform:transform(final),opacity:0}],
      {duration:240,easing:'cubic-bezier(.22,.7,.3,1)',fill:'forwards'}
    );
    departure=running;
    running.finished.then(()=>{if(departure===running)close();},()=>{});
  }
  function handleTap(at,doubleTap){
    if(doubleTap){
      const zoom=pose.zoom>1?1:doubleTapZoom();
      setPose(zoomFrom(pose,zoom,at),true);
      return;
    }
    tap=at;
    tapTimer=page.setTimeout(close,tapWindow);
  }
  dialog.addEventListener('pointerdown',event=>{
    if(!dialog.open||departure||event.button!==0)return;
    if(settle)finishSettle();
    const caughtMomentum=cancelMomentum();
    cancelNeighborHide();
    const at=point(event);
    const doubleTap=tap!==null&&distance(tap,at)<=doubleTapDistance;
    cancelTap();
    cancelHold();
    pointers.set(event.pointerId,at);
    try{dialog.setPointerCapture(event.pointerId);}catch{/* Safari may already have implicit capture. */}
    if(pointers.size>=2){startPinch();return;}
    const startTime=now();
    const activeGesture={pointerId:event.pointerId,start:at,base:pose,time:startTime,moved:false,afterPinch:false,doubleTap,caughtMomentum,mode:null,scrubStartX:at.x,scrubBaseIndex:index,samples:[{x:at.x,y:at.y,t:startTime}]};
    gesture=activeGesture;
    if(!doubleTap&&pose.zoom<=1&&gallery.length>1){
      holdTimer=page.setTimeout(()=>{
        holdTimer=null;
        if(gesture!==activeGesture||gesture.moved||pinch||!dialog.open||departure)return;
        const current=pointers.get(activeGesture.pointerId)||activeGesture.start;
        gesture.mode='scrub';
        gesture.scrubStartX=current.x;
        gesture.scrubBaseIndex=index;
      },holdDelay);
    }
  });
  dialog.addEventListener('pointermove',event=>{
    if(!pointers.has(event.pointerId))return;
    const at=point(event);pointers.set(event.pointerId,at);
    if(pinch){
      const [a,b]=pointers.values();
      const zoom=clamp(pinch.base.zoom*distance(a,b)/pinch.distance,1,effectiveMaxZoom());
      setPose(zoomFrom(pinch.base,zoom,pinch.origin,midpoint(a,b)));
      return;
    }
    if(!gesture)return;
    if(gesture.mode==='scrub'){
      const targetIndex=clamp(gesture.scrubBaseIndex+Math.round((gesture.scrubStartX-at.x)/scrubStepWidth()),0,gallery.length-1);
      if(targetIndex!==index)showItem(targetIndex);
      return;
    }
    const dx=at.x-gesture.start.x,dy=at.y-gesture.start.y;
    if(Math.hypot(dx,dy)>dragThreshold&&!gesture.moved){
      gesture.moved=true;
      cancelHold();
      if(!gesture.doubleTap&&gesture.base.zoom<=1&&!gesture.afterPinch){
        gesture.mode=gallery.length>1&&Math.abs(dx)>Math.abs(dy)?'browse':'dismiss';
      }
    }
    if(!gesture.moved)return;
    if(gesture.doubleTap){
      const zoom=clamp(gesture.base.zoom*2**(dy/zoomDoubleDistance),1,effectiveMaxZoom());
      setPose(zoomFrom(gesture.base,zoom,gesture.start));
    }else if(gesture.base.zoom>1){
      recordPanSample(gesture,at,now());
      setPose(constrain({...gesture.base,x:gesture.base.x+dx,y:gesture.base.y+dy}));
    }else if(!gesture.afterPinch){
      if(gesture.mode==='browse'){
        const direction=dx<0?1:dx>0?-1:0;
        const targetIndex=index+direction;
        const hasTarget=direction!==0&&targetIndex>=0&&targetIndex<gallery.length;
        if(hasTarget){
          if(neighbor){
            cancelNeighborHide();
            if(neighborIndex!==targetIndex){
              neighborIndex=targetIndex;
              neighbor.src=gallery[targetIndex].url;
              neighbor.alt=gallery[targetIndex].alt;
            }
            neighbor.hidden=false;
          }
          setPose({x:dx,y:0,zoom:1,rotation:0},false,dx+direction*stride());
        }else{
          hideNeighbor();
          setPose({x:dx*0.25,y:0,zoom:1,rotation:0});
        }
      }else{
        const twist=dx||dy;
        setPose({x:dx,y:dy,zoom:1,rotation:reducedMotion()?0:clamp(twist/22,-15,15)});
      }
    }
  });
  function endPointer(event,cancelled=false){
    if(!pointers.delete(event.pointerId))return;
    cancelHold();
    if(pinch){
      pinch=null;
      if(pointers.size>=2)startPinch();
      else if(pointers.size){
        gesture={start:pointers.values().next().value,base:pose,moved:false,afterPinch:true,mode:null};
      }
      return;
    }
    const previous=gesture;gesture=null;
    if(!previous)return;
    if(previous.afterPinch||previous.mode==='scrub')return;
    const at=point(event),dx=at.x-previous.start.x,dy=at.y-previous.start.y;
    const moved=previous.moved||Math.hypot(dx,dy)>dragThreshold;
    if(moved){
      // Releasing a zoom drag keeps its scale, even when it ends at fit-to-screen.
      if(previous.doubleTap)return;
      if(previous.base.zoom>1){
        if(!cancelled){
          const {vx,vy}=panVelocity(previous,at,now());
          startMomentum(vx,vy);
        }
        return;
      }
      const mode=previous.mode||(gallery.length>1&&Math.abs(dx)>Math.abs(dy)?'browse':'dismiss');
      if(mode==='browse'){
        const direction=dx<0?1:dx>0?-1:0;
        const hasTarget=(direction===1&&index<gallery.length-1)||(direction===-1&&index>0);
        const browseThreshold=Math.min(72,(size.width||400)*0.2);
        if(!cancelled&&hasTarget&&Math.abs(dx)>=browseThreshold)completeSwipe(direction);
        else snapBackBrowse(hasTarget?direction:0);
        return;
      }
      if(!cancelled&&Math.hypot(dx,dy)>=96)dismissBySwipe(dx,dy);
      else setPose({x:0,y:0,zoom:1,rotation:0},true);
    }else if(!cancelled&&Math.hypot(dx,dy)<=dragThreshold&&now()-previous.time<=500){
      if(previous.caughtMomentum&&!previous.doubleTap)return;
      handleTap(at,previous.doubleTap);
    }
  }
  dialog.addEventListener('pointerup',event=>endPointer(event));
  dialog.addEventListener('pointercancel',event=>endPointer(event,true));
  dialog.addEventListener('lostpointercapture',event=>endPointer(event,true));
  dialog.addEventListener('keydown',event=>{
    if(!dialog.open||departure||gallery.length<=1)return;
    if(settle)finishSettle();
    if(event.key==='ArrowRight'){event.preventDefault();navigate(1);}
    else if(event.key==='ArrowLeft'){event.preventDefault();navigate(-1);}
  });
  dialog.addEventListener('contextmenu',event=>event.preventDefault());
  dialog.addEventListener('wheel',event=>event.preventDefault(),{passive:false});
  dialog.addEventListener('close',()=>{if(!dialog.open)cleanup();});
  closeButton.addEventListener('click',close);
  function refit(){
    if(!dialog.open||departure)return;
    if(settle)finishSettle();
    cancelMomentum();
    hideNeighbor();
    measure();pointers.clear();gesture=null;pinch=null;cancelTap();cancelHold();
    setPose(constrain(pose),true);
  }
  image.addEventListener('load',()=>{
    if(!dialog.open||departure)return;
    measure();
    if(!pointers.size&&pose.zoom>1)setPose(constrain(pose),true);
  });
  page.addEventListener('resize',refit);
  page.addEventListener('pagehide',close);
  return {open,close,get active(){return dialog.open;}};
}
