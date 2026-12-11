import {isVisible,isActive,publicationDate} from './visibility.js';
const collator=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
const compare=(a,b)=>collator.compare(a,b);
export function unreadCount(feed){if(!isActive(feed))return 0;return ['ps','nt'].reduce((n,key)=>n+Math.max(0,Number(feed?.[key])||0),0);}
export function normalizeFeeds(value){return Array.isArray(value)?Object.fromEntries(value.map(feed=>[String(feed.id),feed])):value||{};}
export function libraryOptions(folders,feeds,{includeEmpty=false}={}){
  const collect=items=>[...new Set((items||[]).flatMap(x=>typeof x==='object'&&x!==null?Object.values(x).flatMap(collect):[String(x)]))];
  function visit(items,depth=0,parent=[]){
    return (items||[]).filter(x=>typeof x==='object'&&x!==null).flatMap(Object.entries).sort(([a],[b])=>compare(a,b)).flatMap(([title,children])=>{
      const ids=collect(children),count=ids.reduce((n,id)=>n+unreadCount(feeds[id]),0),path=[...parent,title];
      if(!count&&!includeEmpty)return [];
      return [{value:'folder:'+JSON.stringify(path),title,depth,feeds:ids,count},...visit(children,depth+1,path)];
    });
  }
  return {folders:visit(folders),feeds:Object.entries(feeds).map(([id,f])=>({value:'feed:'+id,title:f.feed_title||'Untitled feed',feeds:[id],count:unreadCount(f)})).filter(f=>(includeEmpty||f.count>0)&&isActive(feeds[f.feeds[0]])).sort((a,b)=>compare(a.title,b.title)),total:Object.values(feeds).reduce((n,f)=>n+unreadCount(f),0)};
}
export function feedFolderPaths(folders,feedId,parent=[]){
  const paths=[];
  if(folders.some(item=>typeof item!=='object'&&String(item)===String(feedId)))paths.push(parent);
  for(const item of folders)if(item&&typeof item==='object'){
    for(const [name,children] of Object.entries(item))paths.push(...feedFolderPaths(children,feedId,[...parent,name]));
  }
  return paths;
}
export function appendUnread(current,incoming,consumed=new Set(),deferred=new Set(),preserveActive=true){
  current=current.filter(isVisible);
  const seen=new Set([...current.map(s=>s.story_hash),...consumed]);
  const added=[];
  for(const story of incoming){if(!isVisible(story)||!story.story_hash||seen.has(story.story_hash)||Number(story.read_status)===1)continue;seen.add(story.story_hash);added.push(story);}
  const queue=[...current,...added];
  const active=preserveActive?current[0]:null;
  const upcoming=active?queue.slice(1):queue;
  const ranks=new Map([...deferred].map((hash,index)=>[hash,index]));
  upcoming.sort((a,b)=>{const ar=ranks.get(a.story_hash),br=ranks.get(b.story_hash);if(ar!==undefined||br!==undefined)return ar===undefined?-1:br===undefined?1:ar-br;return (publicationDate(a)?.getTime()??Number.MAX_SAFE_INTEGER)-(publicationDate(b)?.getTime()??Number.MAX_SAFE_INTEGER);});
  return active?[active,...upcoming]:upcoming;
}

export function prioritizeFolder(queue,feedIds,preserveActive=false,deferred=new Set()){
  if(!feedIds.length||!queue.length)return queue;
  const ids=new Set(feedIds),favorite=[],rest=[],postponed=[];
  for(const story of preserveActive?queue.slice(1):queue){
    if(deferred.has(story.story_hash))postponed.push(story);
    else (ids.has(String(story.story_feed_id))?favorite:rest).push(story);
  }
  return preserveActive?[queue[0],...favorite,...rest,...postponed]:[...favorite,...rest,...postponed];
}

export function placeResumedStory(queue,current,{favoriteIds=[],startedReading=false,deferred=new Set()}={}){
  if(!current)return queue;
  const others=prioritizeFolder(queue.filter(story=>story.story_hash!==current.story_hash),favoriteIds,false,deferred);
  if(startedReading||!favoriteIds.length)return [current,...others];
  const ids=new Set(favoriteIds);
  if(ids.has(String(current.story_feed_id)))return [current,...others];
  const favorite=[],after=[];
  for(const story of others){
    if(!deferred.has(story.story_hash)&&ids.has(String(story.story_feed_id)))favorite.push(story);
    else after.push(story);
  }
  return favorite.length?[...favorite,current,...after]:[current,...others];
}

// The active deck tracks its deferred cards in FIFO order.
export function sendToBottom(queue,deferred,consumed){
  const current=queue[0];if(!current)return queue;
  deferred.delete(current.story_hash);deferred.add(current.story_hash);
  return appendUnread([], [...queue.slice(1),current],consumed,deferred,false);
}

// Keep zero-count entries only to find the completed scope's position. Targets
// always come from the same picker category and must still have visible unread.
export function nextUnreadScope(folders,feeds,selected){
  if(selected==='all')return null;
  const full=libraryOptions(folders,feeds,{includeEmpty:true});
  const items=selected.startsWith('folder:')?full.folders:full.feeds;
  const index=items.findIndex(item=>item.value===selected);
  for(let step=1;step<=items.length;step++){const item=items[(index+step+items.length)%items.length];if(item.value!==selected&&item.count>0)return item;}
  return selected.startsWith('folder:')?(full.feeds.find(item=>item.count>0)||null):null;
}
