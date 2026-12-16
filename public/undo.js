import {appendUnread} from './library.js';

// Reused from geocache-field-site: damped rise, overshoot, and centered roll.
export function animateUndoToast(button,reducedMotion=false,placement='bottom'){
  if(reducedMotion||!button.animate)return null;
  const tempo=1.12,rise=.420,roll=11,frequency=3.4,damping=5.2,zeta=.60;
  const duration=Math.max(.85,rise+3.4/damping)/tempo,omega=6/rise,wd=omega*Math.sqrt(1-zeta*zeta),distance=button.offsetHeight+65,frames=[];
  for(let i=0;i<120;i++){
    const time=duration*i/120*tempo;
    const y=(placement==='top'?-1:1)*distance*Math.exp(-zeta*omega*time)*(Math.cos(wd*time)+zeta/Math.sqrt(1-zeta*zeta)*Math.sin(wd*time));
    const rockTime=Math.max(0,time-rise*.60),angle=-roll*Math.exp(-damping*rockTime)*Math.cos(2*Math.PI*frequency*rockTime);
    frames.push({offset:i/120,transform:`translate(-50%,${y}px) rotate(${angle}deg)`});
  }
  frames.push({offset:1,transform:'translate(-50%,0px) rotate(0deg)'});
  const animation=button.animate(frames,{duration:duration*1000,fill:'none',easing:'linear'});
  animation.finished?.catch(()=>{});return animation;
}

export function animateUndoToastExit(button,reducedMotion=false,placement='bottom'){
  if(reducedMotion||!button.animate)return null;
  const direction=placement==='top'?-1:1,distance=button.offsetHeight+65;
  const animation=button.animate([
    {transform:'translate(-50%,0px) rotate(0deg)'},
    {transform:`translate(-50%,${direction*distance}px) rotate(${direction*5}deg)`}
  ],{duration:220,fill:'forwards',easing:'cubic-bezier(.4,0,1,1)'});
  animation.finished?.catch(()=>{});return animation;
}

export function restoreUndoQueue(record,current,consumed){
  const restoredConsumed=new Set(consumed);restoredConsumed.delete(record.story.story_hash);
  const deferred=new Set(record.deferred);
  const previous=record.queue.filter(story=>!restoredConsumed.has(story.story_hash)&&Number(story.read_status)!==1);
  return {stories:appendUnread(previous,[record.story,...current],restoredConsumed,deferred),consumed:restoredConsumed,deferred};
}

export function createUndoToast({button,title,subtitle,region,onUndo,onDismiss=()=>{},placement='bottom',actionLabel='tap to undo',onError=()=>{},canUndo=()=>true,onIdle=()=>{},reducedMotion=()=>false,now=Date.now,schedule=setTimeout,unschedule=clearTimeout}){
  let record=null,deadline=0,timer=null,animation=null,working=false,generation=0;
  function cancelAnimations(){
    animation?.cancel?.();animation=null;
    for(const running of button.getAnimations?.()||[])running.cancel?.();
  }
  function clear(notify=true){
    generation++;if(timer!==null)unschedule(timer);timer=null;cancelAnimations();record=null;button.hidden=true;button.disabled=false;
    if(notify)onIdle();
  }
  function dismiss(force=false,notifyDismiss=true){
    if(!record||(working&&!force))return;
    const dismissed=record;
    if(timer!==null)unschedule(timer);timer=null;record=null;button.disabled=false;
    cancelAnimations();
    if(notifyDismiss&&dismissed)onDismiss(dismissed);
    if(reducedMotion()||!button.animate||region?.visibilityState==='hidden'){button.hidden=true;onIdle();return;}
    const current=++generation,exit=animateUndoToastExit(button,false,placement);
    if(!exit){button.hidden=true;onIdle();return;}
    animation=exit;
    const finishExit=()=>{
      if(generation!==current)return;
      button.hidden=true;exit.cancel?.();animation=null;onIdle();
    };
    Promise.resolve(exit.finished).then(finishExit,finishExit);
  }
  function expire(){if(record&&!working&&now()>=deadline)dismiss();}
  function arm(){if(timer!==null)unschedule(timer);deadline=now()+5000;timer=schedule(expire,5000);}
  function label(){title.textContent=record.title;subtitle.textContent=actionLabel;button.setAttribute('aria-label',record.title+(record.title.endsWith('?')?' ':'. ')+actionLabel[0].toUpperCase()+actionLabel.slice(1));}
  button.onclick=async()=>{
    expire();if(!record||working||!canUndo())return;
    const current=record;working=true;if(timer!==null)unschedule(timer);timer=null;
    button.disabled=true;title.textContent='Undoing…';subtitle.textContent='Please wait';button.setAttribute('aria-label','Undoing last action');
    try{await onUndo(current);if(record===current)dismiss(true,false);}
    catch(error){if(record===current){label();arm();}onError(error);}
    finally{working=false;button.disabled=false;onIdle();}
  };
  region?.addEventListener?.('visibilitychange',expire);
  return {show(value){const previous=record;clear(false);record=value;label();button.hidden=false;animation=animateUndoToast(button,reducedMotion(),placement);arm();if(previous)onDismiss(previous);},clear:notify=>clear(notify!==false),expire,get active(){return Boolean(record)||working;}};
}

// Pending writes are memory-only and scoped to the current account. Reads of the
// same story wait for its unread write so the server sees the user's latest intent.
export function createUnreadWrites({send,onChange=()=>{},onError=()=>{}}){
  const entries=new Map();
  function start(hash){
    const entry={error:null,task:null};entries.set(hash,entry);
    entry.task=Promise.resolve().then(()=>{if(entries.get(hash)===entry)return send(hash);}).then(()=>{
      if(entries.get(hash)===entry){entries.delete(hash);onChange();}
    },error=>{
      if(entries.get(hash)===entry){entry.error=error;onError(error);onChange();}
    });
    return entry.task;
  }
  return {
    add:hash=>entries.get(hash)?.task||start(hash),
    retry(){return Promise.all([...entries].filter(([,entry])=>entry.error&&!entry.reading).map(([hash])=>start(hash)));},
    async beforeRead(hash){const entry=entries.get(hash);if(!entry)return false;entry.reading=true;await entry.task;return true;},
    readFailed(hash){const entry=entries.get(hash);if(entry)entry.reading=false;},
    readSucceeded(hash){entries.delete(hash);},
    clear(){entries.clear();},
    get active(){return entries.size>0;},
    get pending(){return [...entries.values()].some(entry=>!entry.error);},
    get failed(){return [...entries.values()].some(entry=>entry.error);}
  };
}

// Background mark-read writes advance the reader immediately while serializing
// against any Undo write for the same story hash.
export function createReadWrites({send,onChange=()=>{},onError=()=>{}}){
  const entries=new Map();
  function start(hash){
    const entry={error:null,task:null,cancelled:false};entries.set(hash,entry);
    let request;
    try{request=Promise.resolve(send(hash));}catch(error){request=Promise.reject(error);}
    entry.task=request.then(()=>{
      if(entries.get(hash)===entry){entries.delete(hash);onChange();}
    },error=>{
      if(entries.get(hash)===entry&&!entry.cancelled){entry.error=error;onError(error,hash);onChange();}
    });
    return entry.task;
  }
  return {
    add:hash=>entries.get(hash)?.task||start(hash),
    retry(){return Promise.all([...entries].filter(([,entry])=>entry.error&&!entry.cancelled).map(([hash])=>start(hash)));},
    async beforeUnread(hash){
      const entry=entries.get(hash);
      if(!entry)return;
      if(entry.error){entry.cancelled=true;entries.delete(hash);onChange();return;}
      await entry.task;
      if(entries.get(hash)===entry&&entry.error){entry.cancelled=true;entries.delete(hash);onChange();}
    },
    clear(){for(const entry of entries.values())entry.cancelled=true;entries.clear();},
    get active(){return entries.size>0;},
    get pending(){return [...entries.values()].some(entry=>!entry.error);},
    get failed(){return [...entries.values()].some(entry=>entry.error);}
  };
}
