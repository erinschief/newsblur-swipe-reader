import {isNewsletter} from './logic.js';
import {eligibleStory,publicationDate,hasMoreStories,storyScore} from './visibility.js';
export const OFFLINE_LIMIT=50;
const fields=['story_hash','is_newsletter','story_feed_id','story_title','story_authors','story_tags','publisher','story_date','story_timestamp','story_permalink','story_content','body','image_urls','intelligence','score','read_status','textFailed','offlineReady','offlineImages'];
export function savedStory(story){return Object.fromEntries(fields.filter(key=>story[key]!==undefined).map(key=>[key,story[key]]));}
export function oldestUnread(stories,feeds,excluded=new Set()){
  const unique=new Map();for(const story of stories)if(story?.story_hash&&!excluded.has(story.story_hash)&&Number(story.read_status)!==1&&eligibleStory(story,feeds))unique.set(story.story_hash,story);
  return [...unique.values()].sort((a,b)=>(publicationDate(a)?.getTime()??Infinity)-(publicationDate(b)?.getTime()??Infinity)||a.story_hash.localeCompare(b.story_hash)).slice(0,OFFLINE_LIMIT);
}
// Never replace a verified cache with an unfinished hidden-heavy scan.
export async function collectOfflineWindow(fetchPage,{feeds,excluded=new Set(),previous=[],startPage=1,maxPages=16}={}){
  let stories=previous,page=startPage,more=true;const all=new Map(previous.map(story=>[story.story_hash,story]));
  for(let i=0;i<maxPages&&page<=400;i++,page++){
    const data=await fetchPage(page);for(const story of data.stories||[])if(story.story_hash&&!excluded.has(story.story_hash)&&Number(story.read_status)!==1&&eligibleStory(story,feeds))all.set(story.story_hash,story);stories=oldestUnread([...all.values()],feeds,excluded);more=hasMoreStories(data)&&page<400;
    if(stories.length>=OFFLINE_LIMIT||!more)return {stories,buffered:[...all.values()],complete:true,exhausted:!more,nextPage:page+1};
  }
  return {stories,buffered:[...all.values()],complete:false,exhausted:false,nextPage:page};
}
export function indexedLibrary(indexedDB=globalThis.indexedDB){
  if(!indexedDB)return null;let opened;
  function db(){return opened ||= new Promise((resolve,reject)=>{const request=indexedDB.open('fieldnotes-offline',1);request.onupgradeneeded=()=>request.result.createObjectStore('library');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);request.onblocked=()=>reject(Error('Offline storage is busy in another window.'));});}
  async function transaction(mode,operation){const database=await db();return new Promise((resolve,reject)=>{const tx=database.transaction('library',mode),request=operation(tx.objectStore('library'));tx.oncomplete=()=>resolve(request.result);tx.onabort=tx.onerror=()=>reject(tx.error||request.error||Error('Could not save offline articles.'));});}
  return {load:()=>transaction('readonly',store=>store.get('snapshot')),save:value=>transaction('readwrite',store=>store.put(value,'snapshot')),clear:()=>transaction('readwrite',store=>store.clear()),
    loadReadingStory:()=>transaction('readonly',store=>store.get('readingStory')),
    saveReadingStory:value=>transaction('readwrite',store=>store.put(value,'readingStory'))};
}
const empty=()=>({stories:[],feeds:{},folders:[],holds:[],pending:[],verifiedAt:0,serial:0});
export function createOfflineLibrary({backend=indexedLibrary(),now=Date.now,schedule=setTimeout,unschedule=clearTimeout,onChange=()=>{}}={}){
  let state=empty(),enabled=Boolean(backend),tail=Promise.resolve(),timer=null,holdTimer=null,generation=0,flushing=null,inflight=null,error='',saves=0;
  const snapshot=()=>structuredClone({...state,stories:state.stories.map(savedStory),holds:state.holds.map(item=>({...item,story:savedStory(item.story)}))});
  function changed(){onChange();}
  function prune(){state.holds=state.holds.filter(item=>item.until>now());if(holdTimer!==null)unschedule(holdTimer);holdTimer=null;if(state.holds.length)holdTimer=schedule(()=>{prune();commit().catch(()=>{});},Math.max(1,Math.min(...state.holds.map(item=>item.until))-now()));}
  function commit(){
    if(!enabled)return Promise.resolve();if(timer!==null)unschedule(timer);timer=null;prune();const value=snapshot(),epoch=generation;saves++;
    tail=tail.catch(()=>{}).then(()=>{if(epoch===generation)return backend.save(value);}).then(()=>{if(epoch===generation){error='';changed();}},e=>{if(epoch===generation){error='Could not save offline articles: '+e.message;changed();}throw e;}).finally(()=>{saves--;changed();});return tail;
  }
  function later(){if(!enabled)return;if(timer!==null)unschedule(timer);timer=schedule(()=>{timer=null;commit().catch(()=>{});},150);changed();}
  function queue(hash,action){state.pending=state.pending.filter(item=>item.hash!==hash);state.pending.push({hash,action,id:++state.serial});}
  const api={
    async loadReadingStory(){try{return await backend?.loadReadingStory?.();}catch{return null;}},
    async saveReadingStory(story,following=[]){try{await backend?.saveReadingStory?.(following.length?{story:savedStory(story),following:following.map(savedStory)}:savedStory(story));}catch{/* Fall back to the regular cache. */}},

    get enabled(){return enabled;},get writing(){return Boolean(flushing);},get saving(){return saves>0||timer!==null;},get pending(){return state.pending.length;},get error(){return error;},
    get ready(){return state.stories.filter(story=>story.offlineReady).length;},get count(){return state.stories.length;},
    list:()=>state.stories.slice(),data:()=>state,commit,
    async load(){if(!enabled)return null;try{const value=await backend.load();if(value){state={...empty(),...value};state.stories=oldestUnread(state.stories,state.feeds);prune();}changed();return snapshot();}catch(e){enabled=false;error='Offline storage is unavailable: '+e.message;changed();return null;}},
    reconcile(stories,{feeds,folders,excluded=new Set()}={}){
      if(!enabled)return;
      const old=new Map(state.stories.map(story=>[story.story_hash,story]));
      state.feeds=Object.fromEntries(Object.entries(feeds).map(([id,feed])=>[id,{...Object.fromEntries(['feed_title','feed_link','active','nt','ps','ng'].filter(key=>feed[key]!==undefined).map(key=>[key,feed[key]])),is_newsletter:isNewsletter({},feed)}]));state.folders=folders;
      const omitted=new Set([...excluded,...state.pending.filter(item=>item.action==='read').map(item=>item.hash)]);
      state.stories=oldestUnread(stories,state.feeds,omitted).map(story=>{const cached=old.get(story.story_hash);return savedStory(cached?.offlineReady&&cached.story_content===story.story_content?{...story,body:cached.body,offlineReady:true,textFailed:false}:story);});
      state.verifiedAt=now();later();return state.stories;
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
    updateStory(story){const index=state.stories.findIndex(item=>item.story_hash===story.story_hash);if(index<0){const held=state.holds.find(item=>item.story.story_hash===story.story_hash);if(held){held.story=savedStory(story);later();}return;}if(state.stories[index].story_content!==story.story_content)return;state.stories[index]=savedStory(story);later();},
    async markRead(story,{hold=5000,queueWrite=false}={}){
      if(!enabled){if(queueWrite)throw Error('Offline storage is unavailable. Reconnect before marking this story read.');return;}
      const before=snapshot();const feed=state.feeds[story.story_feed_id],bucket=storyScore(story)>0?'ps':'nt';if(feed)feed[bucket]=Math.max(0,Number(feed[bucket]||0)-1);
      state.stories=state.stories.filter(item=>item.story_hash!==story.story_hash);state.holds=state.holds.filter(item=>item.story.story_hash!==story.story_hash);
      if(hold>0)state.holds.push({story:savedStory(story),until:now()+hold});if(queueWrite)queue(story.story_hash,'read');changed();try{await commit();}catch(e){state=before;changed();throw e;}
    },
    retainForUndo(story){const item=state.holds.find(item=>item.story.story_hash===story.story_hash);if(item){item.until=now()+5000;later();prune();}},
    restore(story,{queueWrite=false}={}){
      if(!enabled)return Promise.resolve();const feed=state.feeds[story.story_feed_id],bucket=storyScore(story)>0?'ps':'nt';if(feed)feed[bucket]=Number(feed[bucket]||0)+1;state.holds=state.holds.filter(item=>item.story.story_hash!==story.story_hash);state.stories=oldestUnread([{...savedStory(story),read_status:0},...state.stories],state.feeds);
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
    async clear(){generation++;if(timer!==null)unschedule(timer);if(holdTimer!==null)unschedule(holdTimer);timer=holdTimer=null;state=empty();error='';if(backend){tail=tail.catch(()=>{}).then(()=>backend.clear());await tail;}changed();},
    images(){prune();return [...new Set([...state.stories,...state.holds.map(item=>item.story)].flatMap(story=>story.offlineImages||story.image_urls||[]).filter(url=>{try{const value=new URL(url);return value.protocol==='https:'&&!value.username&&!value.password&&!(value.hostname.endsWith('newsblur.com')&&!/^\/(media|static)\//.test(value.pathname));}catch{return false;}}))];}
  };return api;
}
