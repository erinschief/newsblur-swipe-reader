import {isVisible,isActive,publicationDate} from './visibility.js';
const compare=(a,b)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:'base'});
export function unreadCount(feed){if(!isActive(feed))return 0;return ['ps','nt'].reduce((n,key)=>n+Math.max(0,Number(feed?.[key])||0),0);}
export function normalizeFeeds(value){return Array.isArray(value)?Object.fromEntries(value.map(feed=>[String(feed.id),feed])):value||{};}
export function libraryOptions(folders,feeds){
  const collect=items=>[...new Set((items||[]).flatMap(x=>typeof x==='object'&&x!==null?Object.values(x).flatMap(collect):[String(x)]))];
  function visit(items,depth=0,parent=[]){
    return (items||[]).filter(x=>typeof x==='object'&&x!==null).flatMap(Object.entries).sort(([a],[b])=>compare(a,b)).flatMap(([title,children])=>{
      const ids=collect(children),count=ids.reduce((n,id)=>n+unreadCount(feeds[id]),0),path=[...parent,title];
      if(!count)return [];
      return [{value:'folder:'+JSON.stringify(path),title,depth,feeds:ids,count},...visit(children,depth+1,path)];
    });
  }
  return {folders:visit(folders),feeds:Object.entries(feeds).map(([id,f])=>({value:'feed:'+id,title:f.feed_title||'Untitled feed',feeds:[id],count:unreadCount(f)})).filter(f=>f.count>0).sort((a,b)=>compare(a.title,b.title)),total:Object.values(feeds).reduce((n,f)=>n+unreadCount(f),0)};
}
export function appendUnread(current,incoming,consumed=new Set()){
  current=current.filter(isVisible);
  const seen=new Set([...current.map(s=>s.story_hash),...consumed]);
  const added=[];
  for(const story of incoming){if(!isVisible(story)||!story.story_hash||seen.has(story.story_hash)||Number(story.read_status)===1)continue;seen.add(story.story_hash);added.push(story);}
  const queue=[...current,...added];
  const active=current[0];
  const upcoming=active?queue.slice(1):queue;
  upcoming.sort((a,b)=>(publicationDate(a)?.getTime()??Number.MAX_SAFE_INTEGER)-(publicationDate(b)?.getTime()??Number.MAX_SAFE_INTEGER));
  return active?[active,...upcoming]:upcoming;
}
