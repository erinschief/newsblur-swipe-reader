import {api,configureAuth} from './newsblur.js';
import {createAuth} from './auth.js';
import {swipeAway,swipeTransform,pivotAt} from './motion.js';
import {bindSwipe} from './gestures.js';
import {threshold,excerpt,commitAction} from './logic.js';
import {appendUnread,libraryOptions,normalizeFeeds} from './library.js';
import {initSettings} from './preferences.js';
const $=id=>document.getElementById(id),card=$('card'),picker=$('picker'),status=$('status');
const deviceStorage={getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value),removeItem:key=>localStorage.removeItem(key)};
const auth=createAuth({storage:deviceStorage,baseUrl:new URL('./',location.href).href});
configureAuth(auth);
let demo=true,stories=[],feeds={},rawFolders=[],menu={folders:[],feeds:[],total:0};
let selected='all',scopeFeeds=[],busy=false,dragging=false,version=0,syncing=false,syncAgain=false,syncTask=null;
let issue='',lastSync=0,dx=0,frame=0,gestureY=window.innerHeight/2;
const prepared=new Map(),consumed=new Set();
const settings=initSettings({storage:deviceStorage,onRetry:()=>sync()});
function updateConnection(){settings.connection({connected:auth.hasSession(),issue,lastSync,syncing});}
function noteIssue(error){issue=error.message||'NewsBlur is unavailable. Please retry.';updateConnection();}
const sample=[['The quiet pleasure of taking the long way home','Maya Chen','The Everyday','Life'],['What a city can learn from its trees','Oliver Reed','Common Ground','Design'],['A small observatory, a very big sky','Nora Ellis','The Everyday','Life']].map(([title,author,publisher,folder],i)=>({story_hash:'sample:'+i,story_feed_id:String(i%2+1),story_title:title,story_authors:author,publisher,folder,story_date:'2026-11-20T09:00:00Z',story_permalink:'https://example.com/?story='+i,story_content:`<p>There is a different kind of attention that comes with slowing down. On an ordinary morning, the familiar can become something worth looking at again.</p><h2>Room to notice</h2>${Array.from({length:7},(_,j)=>`<p>${['A walk without a destination makes space for small discoveries: light moving across a wall, the rhythm of a neighborhood, a garden just beyond the pavement.','The best ideas often begin with a simple question. What would change if we made a little more room for curiosity in the everyday?','These quiet observations add up. Over time, they become a way of understanding the places we share and the people who make them feel like home.'][j%3]}</p>`).join('')}`}));
// Rebuild remote HTML using a small allowlist; never attach remote nodes or attributes.
function clean(html){const doc=new DOMParser().parseFromString(html||'','text/html');const out=document.createDocumentFragment();const allowed=new Set(['P','BR','H2','H3','H4','BLOCKQUOTE','UL','OL','LI','STRONG','B','EM','I','A','IMG','FIGURE','FIGCAPTION','PRE','CODE','HR']);function copy(n,parent){if(n.nodeType===3){parent.append(document.createTextNode(n.textContent));return;}if(n.nodeType!==1||['SCRIPT','STYLE','IFRAME','OBJECT','FORM','SVG','MATH'].includes(n.tagName))return;let el=parent;if(allowed.has(n.tagName)){el=document.createElement(n.tagName);if(n.tagName==='A'||n.tagName==='IMG'){try{const u=new URL(n.getAttribute(n.tagName==='A'?'href':'src'),stories[0]?.story_permalink||location.href);if(u.protocol==='https:'||u.protocol==='http:'){if(n.tagName==='A'){el.href=u.href;el.target='_blank';el.rel='noopener noreferrer';}else{el.src=u.href;el.loading='lazy';el.alt=n.getAttribute('alt')||'';}}}catch{}}parent.append(el);}for(const child of n.childNodes)copy(child,el);}for(const node of doc.body.childNodes)copy(node,out);return out;}
function options(){
  menu=libraryOptions(rawFolders,feeds);
  const chosen=picker.selectedOptions[0]?.textContent||'Current folder';
  picker.replaceChildren(new Option(`All Unread (${menu.total})`,'all'));
  if(menu.folders.length){const group=document.createElement('optgroup');group.label='Folders';for(const f of menu.folders)group.append(new Option(`${'\u00a0\u00a0\u00a0'.repeat(f.depth)}${f.title} (${f.count})`,f.value));picker.append(group);}
  if(menu.feeds.length){const group=document.createElement('optgroup');group.label='Feeds';for(const f of menu.feeds)group.append(new Option(`${f.title} (${f.count})`,f.value));picker.append(group);}
  if(selected!=='all'&&![...menu.folders,...menu.feeds].some(f=>f.value===selected)){
    // Retain the active scope/title without listing an empty folder as a choice.
    const current=new Option(chosen,selected);current.hidden=true;current.disabled=true;picker.add(current);
  }
  picker.value=selected;
  const scope=[...menu.folders,...menu.feeds].find(f=>f.value===selected);if(scope)scopeFeeds=scope.feeds;
  updateCount();
}
function selectedFeeds(){return selected==='all'?Object.keys(feeds).filter(id=>menu.total===0||Number(feeds[id].ps||0)+Number(feeds[id].nt||0)+Number(feeds[id].ng||0)>0):scopeFeeds;}
function updateCount(){$('count').textContent=stories.length+' stories ready';}
function prepare(s){
  if(!s)return Promise.resolve();
  if(!prepared.has(s.story_hash))prepared.set(s.story_hash,(async()=>{
    let body=s.story_content||'';
    if(!demo&&excerpt(s)){try{const data=await api('text?hash='+encodeURIComponent(s.story_hash));body=data.original_text||data.story_content||body;}catch(e){s.textFailed=true;noteIssue(e);}}
    s.body=body;
    const image=s.image_urls?.[0];if(image&&/^https?:/.test(image)){const img=new Image();img.src=image;}
    return s;
  })());
  return prepared.get(s.story_hash);
}
function render(){
  card.replaceChildren();card.dataset.storyHash=stories[0]?.story_hash||'';dx=0;paint();updateCount();
  $('read').disabled=$('share').disabled=busy||!stories.length;picker.disabled=busy;$('account').disabled=busy;
  if(!stories.length){
    const h=document.createElement('h1');h.textContent=syncing?'Finding your next story…':issue&&!demo?'Unable to load unread stories.':'All caught up.';card.append(h);
    if(!syncing){const button=document.createElement('button');button.textContent=demo?'Read samples again':'Check unread';button.onclick=()=>{if(demo){consumed.clear();loadSamples();}else sync();};card.append(button);}
    return;
  }
  const s=stories[0],h=document.createElement('h1');h.textContent=s.story_title;card.append(h);
  const m=document.createElement('div');m.className='meta';const date=new Date(s.story_date||Number(s.story_timestamp)*1000);
  m.textContent=[s.story_authors||'Unknown author',s.publisher||feeds[s.story_feed_id]?.feed_title||'NewsBlur',Number.isNaN(+date)?'':date.toLocaleDateString(undefined,{month:'long',day:'numeric',year:'numeric'})].filter(Boolean).join(' · ');card.append(m);
  if(/^https?:/.test(s.image_urls?.[0])){const img=document.createElement('img');img.className='thumbnail';img.src=s.image_urls[0];img.alt='';card.append(img);}
  const body=document.createElement('div');body.className='body';body.append(clean(s.body??s.story_content));card.append(body);
  if(s.textFailed){const button=document.createElement('button');button.textContent='Retry full text';button.onclick=async()=>{const scroll=window.scrollY;prepared.delete(s.story_hash);s.textFailed=false;await prepare(s);if(stories[0]===s&&!busy&&!dragging){render();window.scrollTo(0,scroll);}};card.append(button);}
  prepare(stories[1]);
}
function loadSamples(){
  for(const [id,feed] of Object.entries(feeds))feed.nt=sample.filter(s=>s.story_feed_id===id&&!consumed.has(s.story_hash)).length;
  options();
  const ids=selectedFeeds();stories=sample.filter(s=>(!ids.length||ids.includes(s.story_feed_id))&&!consumed.has(s.story_hash)).map(s=>({...s}));
  options();render();
}
async function sync({refill=false}={}){
  if(demo||!auth.hasSession())return false;
  if(!navigator.onLine){issue='Offline · unread sync will retry when the connection returns.';updateConnection();if(!stories.length)render();return false;}
  if(syncing){syncAgain=true;return syncTask;}
  const v=version,scope=selected;syncing=true;updateConnection();
  syncTask=(async()=>{
    try{
      const metadata=await api('feeds');if(v!==version)return false;
      feeds=normalizeFeeds(metadata.feeds);rawFolders=metadata.folders||[];options();
      const ids=selectedFeeds(),known=new Set([...stories.map(s=>s.story_hash),...consumed]);
      const empty=stories.length===0;let incoming=[];
      if(ids.length){
        // Foreground refresh gets newest unread; refill walks the oldest unread
        // frontier so older items aren't starved by new arrivals. Both append.
        for(let page=1;page<=4;page++){
          const q=new URLSearchParams({page:String(page),order:refill?'oldest':'newest'});ids.forEach(id=>q.append('feed',id));
          const data=await api('stories?'+q);if(v!==version||scope!==selected)return false;
          const batch=data.stories||[];incoming.push(...batch);
          if(empty||refill||batch.some(s=>known.has(s.story_hash))||data.has_more===false||batch.length<30)break;
        }
      }
      if(v!==version)return false;
      stories=appendUnread(stories,incoming,consumed);lastSync=Date.now();issue='';updateCount();
      if(!card.dataset.storyHash&&stories.length)await prepare(stories[0]);
      if(v!==version)return false;
      // Background refresh must never replace the article DOM or its scroll state.
      if(!card.dataset.storyHash&&!busy&&!dragging)render();
      prepare(stories[1]);return true;
    }catch(error){if(v===version){noteIssue(error);status.textContent=issue;}return false;}
    finally{
      syncing=false;updateConnection();
      if(v===version&&!stories.length&&!busy&&!dragging)render();
      if(syncAgain){syncAgain=false;queueMicrotask(()=>sync());}
    }
  })();
  return syncTask;
}
function highlightAction(action,ready=false){for(const name of ['read','share']){$(name).classList.toggle('is-active',name===action);$(name).classList.toggle('is-ready',name===action&&ready);}}
function setPivot(clientY){
  const rect=card.getBoundingClientRect();gestureY=clientY;
  card.style.transformOrigin=`50% ${pivotAt(clientY,rect.top,rect.height)}px`;
  $('bubble').style.top=Math.max(80,Math.min(window.innerHeight-100,clientY-31))+'px';
}
async function act(action,releaseDx=0){
  if(busy||!stories.length)return;
  busy=true;const s=stories[0];let marking=false;
  if(frame){cancelAnimationFrame(frame);frame=0;}
  if(!dragging)setPivot(window.innerHeight/2);
  dragging=false;dx=releaseDx;paint();highlightAction(action,true);
  $('read').disabled=$('share').disabled=picker.disabled=$('account').disabled=true;
  const departure=swipeAway(card,action,releaseDx,{width:window.innerWidth,height:window.innerHeight,reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches});
  try{
    await commitAction(action,{
      share:()=>{if(!navigator.share)throw new Error('Native sharing needs Safari on HTTPS. Your article is still unread.');return navigator.share({url:s.story_permalink});},
      mark:async()=>{if(!demo){marking=true;await api('read',{hash:s.story_hash});marking=false;}},
      advance:async()=>{
        await departure.finished;departure.cancel();consumed.add(s.story_hash);stories=stories.filter(item=>item.story_hash!==s.story_hash);prepared.delete(s.story_hash);
        const feed=feeds[s.story_feed_id];if(feed){for(const key of ['nt','ps','ng']){if(Number(feed[key])>0){feed[key]--;break;}}}
        options();window.scrollTo(0,0);status.textContent=action==='share'?'Shared and marked read.':'Marked read.';
      }
    });
    render();if(!demo&&stories.length<4)sync({refill:true});
  }catch(error){if(marking)noteIssue(error);status.textContent=error.name==='AbortError'?'Share cancelled. Kept unread.':error.message||'Sharing failed. Kept unread.';}
  finally{departure.cancel();busy=false;resetDrag();$('read').disabled=$('share').disabled=!stories.length;picker.disabled=$('account').disabled=false;updateConnection();}
}
function paint(){
  frame=0;card.style.transform=swipeTransform(dx,window.innerHeight);
  const bubble=$('bubble'),action=dx<0?'share':'read',progress=Math.min(Math.abs(dx)/threshold,1);
  if(bubble.dataset.action!==action){bubble.replaceChildren($(action).querySelector('svg').cloneNode(true));bubble.dataset.action=action;}
  bubble.style.left=dx<0?'auto':'16px';bubble.style.right=dx<0?'16px':'auto';bubble.style.opacity=String(progress);
  bubble.style.transform=`scale(${.55+progress*.45})`;bubble.classList.toggle('ready',progress===1);highlightAction(progress>0?action:null,progress===1);
}
function resetDrag(){dragging=false;dx=0;card.classList.remove('dragging');card.style.transition='transform 180ms ease-out';paint();}
bindSwipe(card,{
  canStart:()=>!busy&&stories.length>0,
  onStart:({y})=>{if(frame){cancelAnimationFrame(frame);frame=0;}dx=0;card.style.transition='none';card.style.transform=swipeTransform(0,window.innerHeight);setPivot(y);},
  onMove:value=>{dragging=true;card.classList.add('dragging');dx=value;if(!frame)frame=requestAnimationFrame(paint);},
  onCancel:resetDrag,onRelease:act
});
$('read').onclick=()=>act('read');$('share').onclick=()=>act('share');
picker.onchange=()=>{selected=picker.value;const scope=[...menu.folders,...menu.feeds].find(f=>f.value===selected);scopeFeeds=scope?.feeds||[];version++;stories=[];prepared.clear();window.scrollTo(0,0);if(demo)loadSamples();else{render();sync();}};
$('account').onclick=async()=>{
  if(auth.hasSession()){
    version++;let message='Disconnected. Local NewsBlur access was cleared.';
    try{await auth.disconnect();}catch(error){message=error.message;}
    startDemo();status.textContent=message;
  }else{$('settings').close();$('clientId').value=auth.getClientId();$('loginError').textContent='';$('login').showModal();}
};
$('closeLogin').onclick=()=>$('login').close();
$('loginForm').onsubmit=async event=>{event.preventDefault();const button=event.currentTarget.querySelector('button');button.disabled=true;try{auth.setClientId($('clientId').value);location.assign(await auth.begin());}catch(error){$('loginError').textContent=error.message;button.disabled=false;}};
$('returnForm').onsubmit=async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button');button.disabled=true;const value=$('pastedCode').value;$('pastedCode').value='';
  try{await auth.finish(value);demo=false;version++;consumed.clear();stories=[];selected='all';render();await sync();$('login').close();}catch(error){$('loginError').textContent=error.message;}finally{button.disabled=false;}
};
function startDemo(){
  version++;demo=true;issue='';lastSync=0;selected='all';scopeFeeds=[];consumed.clear();prepared.clear();
  feeds={'1':{feed_title:'The Everyday',nt:2},'2':{feed_title:'Common Ground',nt:1}};rawFolders=[{Life:[1]},{Design:[2]}];loadSamples();status.textContent='Sample stories · connect in Settings';updateConnection();
}
if(auth.hasSession()){demo=false;render();updateConnection();sync();}else startDemo();
// iOS suspends PWAs. Refresh when active again; no promise of OS background jobs.
function foreground(){if(document.visibilityState!=='hidden'&&auth.hasSession()&&!demo&&Date.now()-lastSync>15000)sync();}
document.addEventListener('visibilitychange',foreground);
window.addEventListener('pageshow',event=>{if(event.persisted)foreground();});
window.addEventListener('online',()=>{if(auth.hasSession()&&!demo)sync();});
window.addEventListener('offline',()=>{if(auth.hasSession()){issue='Offline · unread sync will retry when the connection returns.';updateConnection();}});
setInterval(()=>{if(document.visibilityState!=='hidden'&&auth.hasSession()&&!demo)sync();},120000);
