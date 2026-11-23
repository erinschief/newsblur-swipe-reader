import {appendUnread} from './library.js';

// Reused from geocache-field-site: damped rise, overshoot, and centered roll.
export function animateUndoToast(button,reducedMotion=false){
  if(reducedMotion||!button.animate)return null;
  const tempo=1.12,rise=.420,roll=11,frequency=3.4,damping=5.2,zeta=.60;
  const duration=Math.max(.85,rise+3.4/damping)/tempo,omega=6/rise,wd=omega*Math.sqrt(1-zeta*zeta),distance=button.offsetHeight+65,frames=[];
  for(let i=0;i<120;i++){
    const time=duration*i/120*tempo;
    const y=distance*Math.exp(-zeta*omega*time)*(Math.cos(wd*time)+zeta/Math.sqrt(1-zeta*zeta)*Math.sin(wd*time));
    const rockTime=Math.max(0,time-rise*.60),angle=-roll*Math.exp(-damping*rockTime)*Math.cos(2*Math.PI*frequency*rockTime);
    frames.push({offset:i/120,transform:`translate(-50%,${y}px) rotate(${angle}deg)`});
  }
  frames.push({offset:1,transform:'translate(-50%,0px) rotate(0deg)'});
  const animation=button.animate(frames,{duration:duration*1000,fill:'forwards',easing:'linear'});
  animation.finished?.catch(()=>{});return animation;
}

export function restoreUndoQueue(record,current,consumed){
  const restoredConsumed=new Set(consumed);restoredConsumed.delete(record.story.story_hash);
  const deferred=new Set(record.deferred);
  const previous=record.queue.filter(story=>!restoredConsumed.has(story.story_hash)&&Number(story.read_status)!==1);
  return {stories:appendUnread(previous,[record.story,...current],restoredConsumed,deferred),consumed:restoredConsumed,deferred};
}

export function createUndoToast({button,title,subtitle,region,onUndo,onError=()=>{},canUndo=()=>true,onIdle=()=>{},reducedMotion=()=>false,now=Date.now,schedule=setTimeout,unschedule=clearTimeout}){
  let record=null,deadline=0,timer=null,animation=null,working=false;
  function clear(notify=true){
    if(timer!==null)unschedule(timer);timer=null;animation?.cancel();animation=null;record=null;button.hidden=true;button.disabled=false;
    if(notify)onIdle();
  }
  function expire(){if(record&&!working&&now()>=deadline)clear();}
  function arm(){if(timer!==null)unschedule(timer);deadline=now()+5000;timer=schedule(expire,5000);}
  function label(){title.textContent=record.title;subtitle.textContent='tap to undo';button.setAttribute('aria-label',record.title+'. Tap to undo');}
  button.onclick=async()=>{
    expire();if(!record||working||!canUndo())return;
    const current=record;working=true;if(timer!==null)unschedule(timer);timer=null;
    button.disabled=true;title.textContent='Undoing…';subtitle.textContent='Please wait';button.setAttribute('aria-label','Undoing last action');
    try{await onUndo(current);if(record===current)clear(false);}
    catch(error){if(record===current){label();arm();}onError(error);}
    finally{working=false;button.disabled=false;onIdle();}
  };
  region?.addEventListener?.('visibilitychange',expire);
  return {show(value){clear(false);record=value;label();button.hidden=false;animation=animateUndoToast(button,reducedMotion());arm();},clear:notify=>clear(notify!==false),expire,get active(){return Boolean(record)||working;}};
}
