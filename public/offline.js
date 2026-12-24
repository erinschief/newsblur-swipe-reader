import {isNewsletter} from './logic.js';
import {eligibleStory,publicationDate,hasMoreStories,storyScore} from './visibility.js';
export const OFFLINE_LIMIT=50;
export function offlineLimit(value){
  if(value==='all'||value===Infinity)return Infinity;
  return ['0','50','100'].includes(String(value))?Number(value):OFFLINE_LIMIT;
}
const fields=['story_hash','id','is_newsletter','story_feed_id','story_title','story_authors','story_tags','publisher','story_date','story_timestamp','story_permalink','story_content','body','image_urls','leadImage','leadImageVerified','leadImageChecked','coverVerified','rejectedCovers','publisherHeadline','publisherHeadlineChecked','secure_image_urls','intelligence','score','read_status','textFailed','linkedTextChecked','offlineReady','offlineImages'];
const preparedMeta=['coverVerified','rejectedCovers','publisherHeadline','publisherHeadlineChecked'];
export function savedStory(story){return Object.fromEntries(fields.filter(key=>story[key]!==undefined).map(key=>[key,story[key]]));}
function mergeCached(story,cached,{preserveBody=true}={}){
  if(!cached||cached===story||cached.story_content!==story.story_content||cached.story_permalink!==story.story_permalink)return story;
  const merged={...story};
  for(const key of preparedMeta){
    if(merged[key]===undefined&&cached[key]!==undefined)merged[key]=cached[key];
  }
  if(merged.rejectedCovers&&cached.rejectedCovers){
    merged.rejectedCovers=[...new Set([...cached.rejectedCovers,...merged.rejectedCovers])];
  }
  if(!merged.leadImageChecked){
    if(merged.leadImage===undefined&&cached.leadImage!==undefined)merged.leadImage=cached.leadImage;
    if(merged.leadImageVerified===undefined&&cached.leadImageVerified!==undefined)merged.leadImageVerified=cached.leadImageVerified;
    if(cached.leadImageChecked!==undefined)merged.leadImageChecked=cached.leadImageChecked;
  }
  if(cached.offlineReady&&((preserveBody&&!merged.offlineReady)||merged.body===undefined)){
    merged.body=cached.body;
    merged.offlineReady=true;
    if(merged.offlineImages===undefined&&cached.offlineImages!==undefined)merged.offlineImages=cached.offlineImages;
    if(merged.linkedTextChecked===undefined&&cached.linkedTextChecked!==undefined)merged.linkedTextChecked=cached.linkedTextChecked;
    merged.textFailed=false;
  }
  return merged;
}
export function oldestUnread(stories,feeds,excluded=new Set(),limit=OFFLINE_LIMIT){
  if(!limit)return [];
  const unique=new Map();for(const story of stories)if(story?.story_hash&&!excluded.has(story.story_hash)&&Number(story.read_status)!==1&&eligibleStory(story,feeds))unique.set(story.story_hash,story);
  return [...unique.values()].sort((a,b)=>(publicationDate(a)?.getTime()??Infinity)-(publicationDate(b)?.getTime()??Infinity)||a.story_hash.localeCompare(b.story_hash)).slice(0,limit);
}
// Never replace a verified cache with an unfinished hidden-heavy scan.
export async function collectOfflineWindow(fetchPage,{feeds,excluded=new Set(),previous=[],startPage=1,maxPages=16,limit=OFFLINE_LIMIT}={}){
  const all=new Map();
  const add=stories=>{for(const story of stories)if(story.story_hash&&!excluded.has(story.story_hash)&&Number(story.read_status)!==1&&eligibleStory(story,feeds))all.set(story.story_hash,story);};
  add(previous);
  let page=startPage,more=true;
  for(let i=0;i<maxPages&&more&&all.size<limit;i++,page++){
    const data=await fetchPage(page);add(data.stories||[]);more=hasMoreStories(data);
  }
  const buffered=[...all.values()];
  const stories=oldestUnread(buffered,feeds,excluded,limit);
  return {stories,buffered,complete:stories.length>=limit||!more,exhausted:!more,nextPage:page};
}
function indexedLibrary(indexedDB=globalThis.indexedDB){
  if(!indexedDB)return null;let opened;
  function db(){return opened ||= new Promise((resolve,reject)=>{const request=indexedDB.open('fieldnotes-offline',1);request.onupgradeneeded=()=>request.result.createObjectStore('library');request.onsuccess=()=>{const database=request.result;database.onversionchange=()=>{database.close();opened=null;};resolve(database);};request.onerror=()=>{opened=null;reject(request.error);};request.onblocked=()=>{opened=null;reject(Error('Offline storage is busy in another window.'));};});}
  async function transaction(mode,operation){const database=await db();return new Promise((resolve,reject)=>{const tx=database.transaction('library',mode),request=operation(tx.objectStore('library'));tx.oncomplete=()=>resolve(request.result);tx.onabort=tx.onerror=()=>reject(tx.error||request.error||Error('Could not save offline articles.'));});}
  return {load:()=>transaction('readonly',store=>store.get('snapshot')),save:value=>transaction('readwrite',store=>store.put(value,'snapshot')),clear:()=>transaction('readwrite',store=>store.clear()),
    loadReadingStory:()=>transaction('readonly',store=>store.get('readingStory')),
    saveReadingStory:value=>transaction('readwrite',store=>value?store.put(value,'readingStory'):store.delete('readingStory'))};
}
const empty=()=>({stories:[],feeds:{},folders:[],holds:[],pending:[],verifiedAt:0,serial:0});
const encoder=new TextEncoder(),recordSizes=new WeakMap();
function recordBytes(record){
  if(!recordSizes.has(record))recordSizes.set(record,encoder.encode(JSON.stringify(record)).byteLength);
  return recordSizes.get(record);
}
function storyImages(story){return story.offlineImages||story.image_urls||[];}
function allowedImage(url){
  try{const value=new URL(url);return value.protocol==='https:'&&!value.username&&!value.password&&!(value.hostname.endsWith('newsblur.com')&&!/^\/(media|static)\//.test(value.pathname));}catch{return false;}
}
function estimateStorage(stories,imageSizes){
  const seen=new Set();let bytes=0,unknownImages=0;
  for(const story of stories){
    bytes+=recordBytes(story);
    for(const url of storyImages(story))if(!seen.has(url)&&imageSizes.has(url)){
      seen.add(url);
      const size=imageSizes.get(url);
      if(size===null)unknownImages++;else bytes+=size;
    }
  }
  return {bytes,unknownImages};
}
export function estimateSnapshotBytes(snapshot){
  if(!snapshot)return 0;
  return recordBytes(snapshot);
}
export function formatDownloadSuccess({saved=0,failed=0,total=0}={}){
  const attempted=saved+failed;
  if(attempted>0){
    const pct=Math.round((saved/attempted)*100);
    return `${pct}% (${saved}/${attempted})`;
  }
  if(total>0)return `Pending (0/${total})`;
  return '—';
}
export async function cachedImageSizes(sizes=new Map(),storage=globalThis.caches){
  if(!storage)return new Map();
  const cache=await storage.open('fieldnotes-article-images-v1');
  const keys=(await cache.keys()).filter(request=>!request.url.endsWith('/__article_images__'));
  const measured=new Map();let next=0;
  await Promise.all([0,1].map(async()=>{
    while(next<keys.length){
      const request=keys[next++];
      if(sizes.has(request.url)){measured.set(request.url,sizes.get(request.url));continue;}
      try{
        const response=await cache.match(request,{ignoreVary:true});
        if(response)measured.set(request.url,response.type==='opaque'?null:(await response.blob()).size);
      }catch{measured.set(request.url,null);}
    }
  }));
  return measured;
}
export function createOfflineLibrary({limit=OFFLINE_LIMIT,backend=indexedLibrary(),now=Date.now,schedule=setTimeout,unschedule=clearTimeout,onChange=()=>{}}={}){
  let state=empty(),enabled=Boolean(backend),tail=Promise.resolve(),timer=null,holdTimer=null,generation=0,flushing=null,inflight=null,error='',saves=0;
  let reading=null,readingTail=Promise.resolve(),loadTask=null;
  const snapshot=()=>structuredClone({...state,stories:state.stories.map(savedStory),holds:state.holds.map(item=>({...item,story:savedStory(item.story)}))});
  function changed(){onChange();}
  function prune(){state.holds=state.holds.filter(item=>item.until>now());if(holdTimer!==null)unschedule(holdTimer);holdTimer=null;if(state.holds.length)holdTimer=schedule(()=>{prune();commit().catch(()=>{});},Math.max(1,Math.min(...state.holds.map(item=>item.until))-now()));}
  function commit(){
    if(!enabled)return Promise.resolve();if(timer!==null)unschedule(timer);timer=null;prune();const value=snapshot(),epoch=generation;saves++;
    tail=tail.catch(()=>{}).then(()=>{if(epoch===generation)return backend.save(value);}).then(()=>{if(epoch===generation){error='';changed();}},e=>{if(epoch===generation){error='Could not save offline articles: '+e.message;changed();}throw e;}).finally(()=>{saves--;changed();});return tail;
  }
  function later(){if(!enabled)return;if(timer!==null)unschedule(timer);timer=schedule(()=>{timer=null;commit().catch(()=>{});},150);changed();}
  function queue(hash,action){state.pending=state.pending.filter(item=>item.hash!==hash);state.pending.push({hash,action,id:++state.serial});}
  function writeReading(value){
    reading=value;
    readingTail=readingTail.then(()=>backend?.saveReadingStory?.(value)).catch(()=>{/* The regular cache can still restore the article. */});
    return readingTail;
  }
  const api={
    async loadReadingStory(){
      const epoch=generation;
      try{
        const value=await backend?.loadReadingStory?.();
        if(epoch!==generation)return null;
        if(limit&&value){reading=value;return value;}
        if(value)await writeReading(null);
        return null;
      }catch{return null;}
    },
    saveReadingStory(story,following=[]){
      if(limit&&enabled&&backend.saveReadingStory)return writeReading(following.length?{story:savedStory(story),following:following.map(savedStory)}:savedStory(story));
    },
    async setLimit(value){
      const next=offlineLimit(value);
      if(next>limit)state.verifiedAt=0;
      limit=next;
      state.stories=state.stories.slice(0,limit);
      const clearReading=!limit?writeReading(null):null;
      if(!limit){state.holds=[];prune();}
      changed();
      if(loadTask)await loadTask;
      await Promise.all([commit(),clearReading]);
    },
    storageUsage(imageSizes=new Map()){
      const checkpoint=reading?.story?[reading.story,...(reading.following||[])]:reading?[reading]:[];
      return {
        total:estimateStorage([...state.stories,...state.holds.map(item=>item.story),...checkpoint],imageSizes),
        oldest50:estimateStorage(state.stories.slice(0,50),imageSizes),
        oldest100:estimateStorage(state.stories.slice(0,100),imageSizes),
        oldest1000:estimateStorage(state.stories.slice(0,1000),imageSizes)
      };
    },

    get limit(){return limit;},get enabled(){return enabled;},get writing(){return Boolean(flushing);},get saving(){return saves>0||timer!==null;},get pending(){return state.pending.length;},get error(){return error;},
    get ready(){return state.stories.filter(story=>story.offlineReady).length;},get count(){return state.stories.length;},
    list:()=>state.stories.slice(),data:()=>state,commit,
    get(hash){
      if(!enabled||!hash)return null;
      return state.stories.find(item=>item.story_hash===hash)||state.holds.find(item=>item.story.story_hash===hash)?.story||null;
    },
    hydrate(stories){
      if(!enabled||!Array.isArray(stories)||!stories.length)return stories;
      const byHash=new Map();
      for(const item of state.holds)byHash.set(item.story.story_hash,item.story);
      for(const item of state.stories)byHash.set(item.story_hash,item);
      return stories.map(story=>mergeCached(story,byHash.get(story?.story_hash)));
    },
    load(){
      if(!enabled)return Promise.resolve(null);
      if(loadTask)return loadTask;
      const epoch=generation;
      loadTask=(async()=>{
        try{
          const value=await backend.load();
          if(epoch!==generation)return null;
          if(value){
            state={...empty(),...value};
            state.stories=oldestUnread(state.stories,state.feeds,new Set(),limit);
            if(!limit)state.holds=[];
            prune();
            if(state.stories.length!==value.stories?.length||state.holds.length!==value.holds?.length)later();
          }
          changed();return snapshot();
        }catch(e){enabled=false;error='Offline storage is unavailable: '+e.message;changed();return null;}
      })().finally(()=>{loadTask=null;});
      return loadTask;
    },
    reconcile(stories,{feeds,folders,excluded=new Set(),complete=true}={}){
      if(!enabled)return;
      const old=new Map(state.stories.map(story=>[story.story_hash,story]));
      state.feeds=Object.fromEntries(Object.entries(feeds).map(([id,feed])=>[id,{...Object.fromEntries(['feed_title','feed_link','feed_address','active','nt','ps','ng'].filter(key=>feed[key]!==undefined).map(key=>[key,feed[key]])),is_newsletter:isNewsletter({},feed)}]));state.folders=folders;
      const omitted=new Set([...excluded,...state.pending.filter(item=>item.action==='read').map(item=>item.hash)]);
      const candidates=complete?stories:[...state.stories,...stories];
      state.stories=oldestUnread(candidates,state.feeds,omitted,limit).map(story=>{
        const cached=old.get(story.story_hash);
        if(cached===story)return cached;
        return savedStory(mergeCached(story,cached));
      });
      if(complete)state.verifiedAt=now();
      later();return state.stories;
    },
    invalidateFeed(feedId){
      if(!enabled)return;
      state.stories=state.stories.filter(story=>String(story.story_feed_id)!==String(feedId));
      later();
    },
    dropMissing(feedIds,unreadHashes){
      if(!enabled)return;
      const remaining=state.stories.filter(story=>!feedIds.has(String(story.story_feed_id))||unreadHashes.has(story.story_hash));
      if(remaining.length!==state.stories.length){state.stories=remaining;later();}
    },
    updateStory(story,{insert=false}={}){
      if(!enabled||!story?.story_hash)return;
      const index=state.stories.findIndex(item=>item.story_hash===story.story_hash);
      if(index<0){
        const held=state.holds.find(item=>item.story.story_hash===story.story_hash);
        if(held){held.story=savedStory(mergeCached(story,held.story,{preserveBody:false}));later();return;}
        if(insert&&limit&&Number(story.read_status)!==1&&!state.pending.some(item=>item.hash===story.story_hash&&item.action==='read')&&eligibleStory(story,state.feeds)){
          const next=oldestUnread([savedStory(story),...state.stories],state.feeds,new Set(),limit);
          if(next.some(item=>item.story_hash===story.story_hash)){state.stories=next;later();}
        }
        return;
      }
      if(state.stories[index].story_content!==story.story_content)return;
      state.stories[index]=savedStory(mergeCached(story,state.stories[index],{preserveBody:false}));
      later();
    },
    async markRead(story,{hold=5000,queueWrite=false}={}){
      if(!enabled){if(queueWrite)throw Error('Offline storage is unavailable. Reconnect before marking this story read.');return;}
      const prevStories=state.stories,prevHolds=state.holds.slice(),prevPending=state.pending,prevSerial=state.serial;
      const feed=state.feeds[story.story_feed_id],bucket=storyScore(story)>0?'ps':'nt',prevCount=feed?.[bucket];
      if(feed)feed[bucket]=Math.max(0,Number(feed[bucket]||0)-1);
      state.stories=state.stories.filter(item=>item.story_hash!==story.story_hash);state.holds=state.holds.filter(item=>item.story.story_hash!==story.story_hash);
      if(limit&&hold>0)state.holds.push({story:savedStory(story),until:now()+hold});if(queueWrite)queue(story.story_hash,'read');changed();
      try{await commit();}
      catch(e){if(feed)feed[bucket]=prevCount;state.stories=prevStories.slice(0,limit);state.holds=limit?prevHolds:[];state.pending=prevPending;state.serial=prevSerial;changed();throw e;}
    },
    retainForUndo(story){const item=state.holds.find(item=>item.story.story_hash===story.story_hash);if(item){item.until=now()+5000;later();prune();}},
    restore(story,{queueWrite=false}={}){
      if(!enabled)return Promise.resolve();const feed=state.feeds[story.story_feed_id],bucket=storyScore(story)>0?'ps':'nt';if(feed)feed[bucket]=Number(feed[bucket]||0)+1;state.holds=state.holds.filter(item=>item.story.story_hash!==story.story_hash);state.stories=oldestUnread([{...savedStory(story),read_status:0},...state.stories],state.feeds,new Set(),limit);
      if(queueWrite){const pending=state.pending.find(item=>item.hash===story.story_hash);if(pending?.action==='read'&&pending!==inflight)state.pending=state.pending.filter(item=>item!==pending);else queue(story.story_hash,'unread');}
      changed();return commit();
    },
    async beforeRead(hash){
      if(inflight?.hash===hash){try{await flushing;}catch{}}
      if(state.pending.some(item=>item.hash===hash)){state.pending=state.pending.filter(item=>item.hash!==hash);await commit();}
    },
    flush(send){
      if(flushing)return flushing;if(!state.pending.length)return Promise.resolve();const epoch=generation;
      flushing=(async()=>{while(state.pending.length&&epoch===generation){const item=state.pending[0];inflight=item;await send(item.action,item.hash);if(epoch!==generation)return;state.pending=state.pending.filter(current=>current.id!==item.id);await commit();}})().finally(()=>{flushing=null;inflight=null;changed();});changed();return flushing;
    },
    async clear(){generation++;if(timer!==null)unschedule(timer);if(holdTimer!==null)unschedule(holdTimer);timer=holdTimer=null;state=empty();reading=null;error='';if(backend){tail=Promise.all([tail.catch(()=>{}),readingTail]).then(()=>backend.clear());await tail;}changed();},
    images(){prune();return [...new Set([...state.stories,...state.holds.map(item=>item.story)].flatMap(storyImages).filter(allowedImage))];}
  };return api;
}
