const key='fieldnotes.updateResume';
export function saveUpdateResume(storage,state){try{const marker={hash:state.resetDeck?'':state.hash,scope:state.scope,scrollY:state.resetDeck?0:state.scrollY,createdAt:state.createdAt,authenticated:Boolean(state.authenticated),deckTurn:state.deckTurn,consumedDemo:Array.isArray(state.consumedDemo)?state.consumedDemo.filter(x=>typeof x==='string'&&/^sample:\d+$/.test(x)).slice(0,100):[]};storage.setItem(key,JSON.stringify(marker));return true;}catch{return false;}}
export function takeUpdateResume(storage,now=Date.now(),maxAge=1800000){
  try{
    const value=JSON.parse(storage.getItem(key)||'null');storage.removeItem(key);
    if(!value||!Number.isFinite(value.createdAt)||now-value.createdAt>maxAge||value.createdAt>now||typeof value.hash!=='string'||value.hash.length>512||typeof value.scope!=='string'||value.scope.length>4096||!Number.isFinite(value.scrollY)||value.scrollY<0||value.scrollY>1e7)return null;
    return value;
  }catch{return null;}
}

const readingKey='fieldnotes.readingPosition';
// Store one reading bookmark, independently of the one-use update/navigation marker.
export function saveReadingPosition(storage,state,viewportHeight){
  const scrollY=state.scrollY>Math.max(0,Number(viewportHeight)||0)?state.scrollY:0;
  return saveUpdateResume({setItem:(_,value)=>storage.setItem(readingKey,value)},{...state,scrollY});
}
export function loadReadingPosition(storage,now=Date.now()){
  return takeUpdateResume({getItem:()=>storage.getItem(readingKey),removeItem:()=>{}},now,Infinity);
}
export function clearReadingPosition(storage){try{storage.removeItem(readingKey);}catch{/* Reading remains usable when storage is blocked. */}}
