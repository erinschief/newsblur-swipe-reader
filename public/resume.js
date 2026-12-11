const key='fieldnotes.updateResume';
const readingOrder=hashes=>Array.isArray(hashes)?hashes.filter(hash=>typeof hash==='string'&&hash.length>0&&hash.length<=512).slice(0,512):[];
export function saveUpdateResume(storage,state){
  try{
    const marker={hash:state.resetDeck?'':state.hash,scope:state.scope,scrollY:state.resetDeck?0:state.scrollY,createdAt:state.createdAt,authenticated:Boolean(state.authenticated),deckTurn:state.deckTurn,consumedDemo:Array.isArray(state.consumedDemo)?state.consumedDemo.filter(x=>typeof x==='string'&&/^sample:\d+$/.test(x)).slice(0,100):[]};
    if(!state.resetDeck){
      if(state.browserReturn)marker.browserReturn=true;
      const savedDeferred=readingOrder(state.deferred);
      if(savedDeferred.length)marker.deferred=savedDeferred;
    }
    storage.setItem(key,JSON.stringify(marker));return true;
  }catch{return false;}
}
export function takeUpdateResume(storage,now=Date.now(),maxAge=1800000){
  try{
    const value=JSON.parse(storage.getItem(key)||'null');storage.removeItem(key);
    if(!value||!Number.isFinite(value.createdAt)||now-value.createdAt>maxAge||value.createdAt>now||typeof value.hash!=='string'||value.hash.length>512||typeof value.scope!=='string'||value.scope.length>4096||!Number.isFinite(value.scrollY)||value.scrollY<0||value.scrollY>1e7)return null;
    if(value.browserReturn===true||value.deferred!==undefined)value.deferred=readingOrder(value.deferred);
    return value;
  }catch{return null;}
}

const readingKey='fieldnotes.readingPosition';
// Store one reading bookmark, independently of the one-use update/navigation marker.
export function saveReadingPosition(storage,state,viewportHeight){
  const scrollY=state.browserReturn===true||state.scrollY>Math.max(0,Number(viewportHeight)||0)?Math.max(0,state.scrollY):0;
  return saveUpdateResume({setItem:(_,value)=>storage.setItem(readingKey,value)},{...state,scrollY});
}
export function loadReadingPosition(storage,now=Date.now()){
  return takeUpdateResume({getItem:()=>storage.getItem(readingKey),removeItem:()=>{}},now,Infinity);
}
export function clearReadingPosition(storage){try{storage.removeItem(readingKey);}catch{/* Reading remains usable when storage is blocked. */}}

// iOS scrolls to the top by itself. It does not dispatch a page tap for the status bar.
export function createScrollToTopTracker({now=Date.now}={}){
  let previous=0,lastScroll=-Infinity,lastInput=-Infinity,burst=null;
  return {
    reset(y){
      previous=Math.max(0,y);
      lastScroll=-Infinity;
      lastInput=-Infinity;
      burst=null;
    },
    input(){lastInput=now();burst=null;},
    observe(y){
      const time=now(),position=Math.max(0,y),before=previous;
      previous=position;
      if(position===before)return null;
      if(time-lastInput<350){
        // Keep suppressing the momentum tail of a page scroll.
        lastInput=time;
        burst=null;
      }else if(position>before){
        burst=null;
      }else if(!burst||time-lastScroll>180){
        burst={start:before,time};
      }
      lastScroll=time;
      if(position>2||!burst)return null;
      const {start,time:started}=burst;
      burst=null;
      return start>=96&&time-started<=1000?start:null;
    }
  };
}
