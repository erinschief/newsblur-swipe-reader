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

const READ_LATER_BOOKMARKS_KEY='fieldnotes.readLaterBookmarks';
const READ_LATER_BOOKMARKS_LIMIT=200;
const BOOKMARK_BLOCK_TAGS=new Set(['P','H1','H2','H3','H4','H5','H6','BLOCKQUOTE','UL','OL','PRE','FIGURE','HR']);
const BOOKMARK_WRAPPER_TAGS=new Set(['DIV','SECTION','ARTICLE','MAIN']);

export function createReadLaterBookmarkStore(storage){
  let map=new Map();

  function load(){
    map=new Map();
    try{
      const raw=JSON.parse(storage?.getItem?.(READ_LATER_BOOKMARKS_KEY)||'null');
      if(raw&&typeof raw==='object'&&!Array.isArray(raw)){
        const entries=Object.entries(raw)
          .filter(([hash,entry])=>typeof hash==='string'&&hash.length>0&&entry&&Number.isInteger(entry.blockIndex)&&entry.blockIndex>=0)
          .map(([hash,entry])=>[hash,{
            blockIndex:entry.blockIndex,
            snippet:typeof entry.snippet==='string'?entry.snippet.slice(0,120):'',
            savedAt:Number.isFinite(entry.savedAt)?entry.savedAt:0
          }])
          .sort((a,b)=>a[1].savedAt-b[1].savedAt)
          .slice(-READ_LATER_BOOKMARKS_LIMIT);
        for(const [hash,entry] of entries)map.set(hash,entry);
      }
    }catch{map=new Map();}
  }

  function save(){
    try{
      const entries=[...map.entries()].sort((a,b)=>a[1].savedAt-b[1].savedAt).slice(-READ_LATER_BOOKMARKS_LIMIT);
      map=new Map(entries);
      storage?.setItem?.(READ_LATER_BOOKMARKS_KEY,JSON.stringify(Object.fromEntries(entries)));
      return true;
    }catch{return false;}
  }

  load();

  return {
    get(hash){return hash&&map.has(hash)?{...map.get(hash)}:null;},
    has(hash){return Boolean(hash&&map.has(hash));},
    set(hash,{blockIndex,snippet='',savedAt=Date.now()}={}){
      if(typeof hash!=='string'||!hash||!Number.isInteger(blockIndex)||blockIndex<0)return null;
      const entry={blockIndex,snippet:String(snippet||'').slice(0,120),savedAt:Number.isFinite(savedAt)?savedAt:Date.now()};
      map.delete(hash);
      map.set(hash,entry);
      save();
      return {...entry};
    },
    remove(hash){
      if(!hash||!map.delete(hash))return false;
      save();
      return true;
    },
    latestFor(stories=[]){
      let best=null,bestTime=-1;
      for(const story of stories||[]){
        const entry=story?.story_hash?map.get(story.story_hash):null;
        if(entry&&entry.savedAt>=bestTime){
          best=story;
          bestTime=entry.savedAt;
        }
      }
      return best;
    },
    clear(){
      map.clear();
      try{storage?.removeItem?.(READ_LATER_BOOKMARKS_KEY);}catch{}
    }
  };
}

function isSkippableBookmarkChild(el){
  if(!el||el.hidden)return true;
  const tag=(el.tagName||'').toUpperCase();
  if(tag==='SCRIPT'||tag==='STYLE'||tag==='TEMPLATE')return true;
  if(el.classList?.contains?.('reader-bookmark-marker')||el.classList?.contains?.('raindrop-reader-tools'))return true;
  return false;
}

function hasNestedBookmarkBlocks(el){
  for(const child of el.children||[]){
    if(isSkippableBookmarkChild(child))continue;
    const tag=(child.tagName||'').toUpperCase();
    if(BOOKMARK_BLOCK_TAGS.has(tag))return true;
    if(BOOKMARK_WRAPPER_TAGS.has(tag)&&hasNestedBookmarkBlocks(child))return true;
  }
  return false;
}

export function collectBookmarkBlocks(body){
  const blocks=[];
  if(!body)return blocks;
  const walk=parent=>{
    for(const child of parent.children||[]){
      if(isSkippableBookmarkChild(child))continue;
      const tag=(child.tagName||'').toUpperCase();
      if(BOOKMARK_BLOCK_TAGS.has(tag)){
        blocks.push(child);
      }else if(BOOKMARK_WRAPPER_TAGS.has(tag)){
        if(hasNestedBookmarkBlocks(child))walk(child);
        else if((child.textContent||'').trim()||child.querySelector?.('img,figure,video'))blocks.push(child);
      }
    }
  };
  walk(body);
  return blocks;
}

export function bookmarkBlockSnippet(el){
  return String(el?.textContent||'').replace(/\s+/g,' ').trim().slice(0,64);
}

export function findBookmarkGap(body,clientY,{target=null}={}){
  if(!body||!Number.isFinite(clientY))return null;
  const blocks=collectBookmarkBlocks(body);
  if(blocks.length<2)return null;
  const measured=[];
  for(let i=0;i<blocks.length;i++){
    const rect=blocks[i].getBoundingClientRect?.();
    if(!rect||!Number.isFinite(rect.top)||!Number.isFinite(rect.bottom))continue;
    if(rect.bottom<=rect.top&&(blocks[i].tagName||'').toUpperCase()!=='HR')continue;
    measured.push({index:i,el:blocks[i],rect});
  }
  if(measured.length<2)return null;

  const targetTag=(target?.tagName||'').toUpperCase();
  const directWhitespace=!target||target===body||BOOKMARK_WRAPPER_TAGS.has(targetTag)||targetTag==='ARTICLE';
  let best=null,bestDist=Infinity;

  for(let i=0;i<measured.length-1;i++){
    const prev=measured[i],next=measured[i+1];
    const gapTop=prev.rect.bottom;
    const gapBottom=next.rect.top;
    if(gapBottom<gapTop-4)continue;
    const pad=directWhitespace?10:6;
    if(clientY>=gapTop-pad&&clientY<=gapBottom+pad){
      const mid=(gapTop+gapBottom)/2;
      const dist=Math.abs(clientY-mid);
      if(dist<bestDist){
        bestDist=dist;
        best={blockIndex:prev.index,prev:prev.el,next:next.el,snippet:bookmarkBlockSnippet(prev.el)};
      }
    }
  }
  return best;
}

export function resolveBookmarkAnchor(body,entry){
  if(!body||!entry||!Number.isInteger(entry.blockIndex)||entry.blockIndex<0)return null;
  const blocks=collectBookmarkBlocks(body);
  if(blocks.length<2)return null;
  const maxIndex=blocks.length-2;
  const snippet=String(entry.snippet||'').trim();
  const direct=blocks[entry.blockIndex];
  if(direct&&entry.blockIndex<=maxIndex&&(!snippet||bookmarkBlockSnippet(direct)===snippet)){
    return {blockIndex:entry.blockIndex,anchor:direct};
  }
  if(snippet){
    for(let i=0;i<=maxIndex;i++){
      if(bookmarkBlockSnippet(blocks[i])===snippet)return {blockIndex:i,anchor:blocks[i]};
    }
  }
  const clamped=Math.min(entry.blockIndex,maxIndex);
  return {blockIndex:clamped,anchor:blocks[clamped]};
}

export function createBookmarkMarker(doc,{blockIndex=0}={}){
  const marker=doc.createElement('button');
  marker.type='button';
  marker.className='reader-bookmark-marker';
  marker.dataset.bookmarkIndex=String(blockIndex);
  marker.setAttribute('aria-label','Reading bookmark — tap to remove');
  marker.innerHTML='<svg class="reader-bookmark-triangle" width="9" height="12" viewBox="0 0 9 12" aria-hidden="true" focusable="false"><polygon points="0,0 9,6 0,12"/></svg><span class="reader-bookmark-line" aria-hidden="true"></span>';
  return marker;
}

export function snapScrollYToParagraphBreak(body,scrollY,{inset=16,viewportHeight=800}={}){
  const y=Math.max(0,Number(scrollY)||0);
  if(!body||y<=0)return y;
  const blocks=collectBookmarkBlocks(body);
  if(!blocks.length)return y;
  const readingLine=Math.max(0,Number(inset)||0);
  const maxSnapBack=Math.max(120,Math.round((Number(viewportHeight)||800)*0.65));
  for(const block of blocks){
    const rect=block.getBoundingClientRect?.();
    if(!rect||!Number.isFinite(rect.top)||!Number.isFinite(rect.bottom)||rect.bottom<=rect.top)continue;
    if(rect.top<readingLine&&rect.bottom>readingLine){
      const snapped=Math.max(0,Math.round(y+rect.top-readingLine));
      const delta=y-snapped;
      if(delta>=0&&delta<=maxSnapBack)return snapped;
      return y;
    }
    if(rect.top>=readingLine)break;
  }
  return y;
}


