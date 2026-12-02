const tapWindow=260;
const doubleTapDistance=40;
const dragThreshold=9;
const maxZoom=5;
const zoomDoubleDistance=120;
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const midpoint=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});

export function bindImageViewer({dialog,image,closeButton,page=window,reducedMotion=()=>false}){
  const pointers=new Map();
  let gesture=null,pinch=null,tap=null,tapTimer=null,departure=null,frame=null;
  let pose={x:0,y:0,zoom:1,rotation:0};
  let size={width:0,height:0,fittedWidth:0,fittedHeight:0};

  function measure(){
    const {width,height}=dialog.getBoundingClientRect();
    const fit=image.naturalWidth&&image.naturalHeight?
      Math.min(width/image.naturalWidth,height/image.naturalHeight):1;
    size={width,height,fittedWidth:image.naturalWidth*fit||width,fittedHeight:image.naturalHeight*fit||height};
  }
  function constrain(next){
    const maxX=Math.max(0,(size.fittedWidth*next.zoom-size.width)/2);
    const maxY=Math.max(0,(size.fittedHeight*next.zoom-size.height)/2);
    return {...next,x:clamp(next.x,-maxX,maxX),y:clamp(next.y,-maxY,maxY),rotation:0};
  }
  function transform({x,y,zoom,rotation}){
    return `translate3d(${x}px,${y}px,0) rotate(${rotation}deg) scale(${zoom})`;
  }
  function paint(){
    frame=null;
    image.style.transform=transform(pose);
  }
  function setPose(next,animate=false){
    pose=next;
    image.style.transition=animate&&!reducedMotion()?'transform 180ms ease-out':'none';
    if(animate){
      if(frame!==null)page.cancelAnimationFrame(frame);
      paint();
    }else if(frame===null)frame=page.requestAnimationFrame(paint);
  }
  function cancelTap(){
    if(tapTimer!==null)page.clearTimeout(tapTimer);
    tapTimer=null;tap=null;
  }
  function cleanup(){
    cancelTap();
    pointers.clear();gesture=null;pinch=null;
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
  function open(source,{keyboard=false}={}){
    if(dialog.open||!dialog.showModal)return false;
    const url=source.currentSrc||source.getAttribute('src');
    if(!url)return false;
    cleanup();
    image.alt=source.alt||'';
    image.src=url;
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
    const [a,b]=pointers.values();
    if(pose.rotation)setPose({x:0,y:0,zoom:1,rotation:0});
    pinch={origin:midpoint(a,b),distance:Math.max(1,distance(a,b)),base:pose};
    gesture=null;
    cancelTap();
  }
  function dismissBySwipe(dx,dy){
    cancelTap();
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
      const zoom=pose.zoom>1?1:2.5;
      setPose(zoomFrom(pose,zoom,at),true);
      return;
    }
    tap=at;
    tapTimer=page.setTimeout(close,tapWindow);
  }
  dialog.addEventListener('pointerdown',event=>{
    if(!dialog.open||departure||event.button!==0)return;
    const at=point(event);
    const doubleTap=tap!==null&&distance(tap,at)<=doubleTapDistance;
    cancelTap();
    pointers.set(event.pointerId,at);
    try{dialog.setPointerCapture(event.pointerId);}catch{/* Safari may already have implicit capture. */}
    if(pointers.size>=2){startPinch();return;}
    gesture={start:at,base:pose,time:Date.now(),moved:false,afterPinch:false,doubleTap};
  });
  dialog.addEventListener('pointermove',event=>{
    if(!pointers.has(event.pointerId))return;
    const at=point(event);pointers.set(event.pointerId,at);
    if(pinch){
      const [a,b]=pointers.values();
      const zoom=clamp(pinch.base.zoom*distance(a,b)/pinch.distance,1,maxZoom);
      setPose(zoomFrom(pinch.base,zoom,pinch.origin,midpoint(a,b)));
      return;
    }
    if(!gesture)return;
    const dx=at.x-gesture.start.x,dy=at.y-gesture.start.y;
    if(Math.hypot(dx,dy)>dragThreshold)gesture.moved=true;
    if(!gesture.moved)return;
    if(gesture.doubleTap){
      const zoom=clamp(gesture.base.zoom*2**(dy/zoomDoubleDistance),1,maxZoom);
      setPose(zoomFrom(gesture.base,zoom,gesture.start));
    }else if(gesture.base.zoom>1){
      setPose(constrain({...gesture.base,x:gesture.base.x+dx,y:gesture.base.y+dy}));
    }else if(!gesture.afterPinch){
      const twist=dx||dy;
      setPose({x:dx,y:dy,zoom:1,rotation:reducedMotion()?0:clamp(twist/22,-15,15)});
    }
  });
  function endPointer(event,cancelled=false){
    if(!pointers.delete(event.pointerId))return;
    if(pinch){
      pinch=null;
      if(pointers.size>=2)startPinch();
      else if(pointers.size){
        gesture={start:pointers.values().next().value,base:pose,moved:false,afterPinch:true};
      }
      return;
    }
    const previous=gesture;gesture=null;
    if(!previous)return;
    if(previous.afterPinch)return;
    const at=point(event),dx=at.x-previous.start.x,dy=at.y-previous.start.y;
    if(previous.moved){
      // Releasing a zoom drag keeps its scale, even when it ends at fit-to-screen.
      if(previous.doubleTap||previous.base.zoom>1)return;
      if(!cancelled&&Math.hypot(dx,dy)>=96)dismissBySwipe(dx,dy);
      else setPose({x:0,y:0,zoom:1,rotation:0},true);
    }else if(!cancelled&&Math.hypot(dx,dy)<=dragThreshold&&Date.now()-previous.time<=500){
      handleTap(at,previous.doubleTap);
    }
  }
  dialog.addEventListener('pointerup',event=>endPointer(event));
  dialog.addEventListener('pointercancel',event=>endPointer(event,true));
  dialog.addEventListener('lostpointercapture',event=>endPointer(event,true));
  dialog.addEventListener('contextmenu',event=>event.preventDefault());
  dialog.addEventListener('wheel',event=>event.preventDefault(),{passive:false});
  dialog.addEventListener('close',()=>{if(!dialog.open)cleanup();});
  closeButton.addEventListener('click',close);
  function refit(){
    if(!dialog.open||departure)return;
    measure();pointers.clear();gesture=null;pinch=null;cancelTap();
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
