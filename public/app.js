import {api,configureAuth} from './newsblur.js';
import {createAuth} from './auth.js';
const deviceStorage={getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value),removeItem:key=>localStorage.removeItem(key)};
const auth=createAuth({storage:deviceStorage,baseUrl:new URL('./',location.href).href});
configureAuth(auth);
import {swipeAway} from './motion.js';
import {bindSwipe} from './gestures.js';
import {threshold,excerpt,folderOptions,commitAction} from './logic.js';
const $=id=>document.getElementById(id), card=$('card'), picker=$('picker'), status=$('status');
let demo=true, stories=[], feeds={}, folders=[], page=1, ended=false,busy=false,loading=false,version=0;
const prepared=new Map();let dx=0,frame=0;
const sample=[['The quiet pleasure of taking the long way home','Maya Chen','The Everyday','Life'],['What a city can learn from its trees','Oliver Reed','Common Ground','Design'],['A small observatory, a very big sky','Nora Ellis','The Everyday','Life']].map(([title,author,publisher,folder],i)=>({story_hash:'sample:'+i,story_feed_id:String(i%2+1),story_title:title,story_authors:author,publisher,folder,story_date:'2026-11-20T09:00:00Z',story_permalink:'https://example.com/?story='+i,story_content:`<p>There is a different kind of attention that comes with slowing down. On an ordinary morning, the familiar can become something worth looking at again.</p><h2>Room to notice</h2>${Array.from({length:7},(_,j)=>`<p>${['A walk without a destination makes space for small discoveries: light moving across a wall, the rhythm of a neighborhood, a garden just beyond the pavement.','The best ideas often begin with a simple question. What would change if we made a little more room for curiosity in the everyday?','These quiet observations add up. Over time, they become a way of understanding the places we share and the people who make them feel like home.'][j%3]}</p>`).join('')}`}));
// Rebuild remote HTML using a small allowlist; never attach remote nodes or attributes.
function clean(html){const doc=new DOMParser().parseFromString(html||'','text/html');const out=document.createDocumentFragment();const allowed=new Set(['P','BR','H2','H3','H4','BLOCKQUOTE','UL','OL','LI','STRONG','B','EM','I','A','IMG','FIGURE','FIGCAPTION','PRE','CODE','HR']);function copy(n,parent){if(n.nodeType===3){parent.append(document.createTextNode(n.textContent));return;}if(n.nodeType!==1||['SCRIPT','STYLE','IFRAME','OBJECT','FORM','SVG','MATH'].includes(n.tagName))return;let el=parent;if(allowed.has(n.tagName)){el=document.createElement(n.tagName);if(n.tagName==='A'||n.tagName==='IMG'){try{const u=new URL(n.getAttribute(n.tagName==='A'?'href':'src'),stories[0]?.story_permalink||location.href);if(u.protocol==='https:'||u.protocol==='http:'){if(n.tagName==='A'){el.href=u.href;el.target='_blank';el.rel='noopener noreferrer';}else{el.src=u.href;el.loading='lazy';el.alt=n.getAttribute('alt')||'';}}}catch{}}parent.append(el);}for(const child of n.childNodes)copy(child,el);}for(const node of doc.body.childNodes)copy(node,out);return out;}
function options(){picker.replaceChildren(new Option('All Unread','all'));for(const [i,f]of folders.entries())picker.add(new Option(f.label,'folder:'+i));for(const [id,f]of Object.entries(feeds))picker.add(new Option(f.feed_title,'feed:'+id));}
function selectedFeeds(){return picker.value.startsWith('feed:')?[picker.value.slice(5)]:picker.value.startsWith('folder:')?folders[+picker.value.slice(7)].feeds:Object.keys(feeds);}
function filteredSamples(){const ids=selectedFeeds();return sample.filter(s=>!ids.length||ids.includes(s.story_feed_id)).map(s=>({...s}));}
function prepare(s){if(!s)return Promise.resolve();if(!prepared.has(s.story_hash))prepared.set(s.story_hash,(async()=>{let body=s.story_content||'';if(!demo&&excerpt(s)){try{const data=await api('text?hash='+encodeURIComponent(s.story_hash));body=data.original_text||data.story_content||body;}catch{/* Feed remains usable; offer an explicit retry in the article. */s.textFailed=true;}}s.body=body;const image=s.image_urls?.[0];if(image&&/^https?:/.test(image)){const img=new Image();img.src=image;}return s;})());return prepared.get(s.story_hash);}
function render(){card.replaceChildren();dx=0;paint();$('read').disabled=$('share').disabled=busy||!stories.length;picker.disabled=busy||loading;$('account').disabled=busy;
$('count').textContent=demo?'SAMPLE EDITION':stories.length+' STORIES READY';
if(!stories.length){const h=document.createElement('h1');h.textContent=ended?'All caught up.':'Finding your next story…';card.append(h);if(ended){const b=document.createElement('button');b.textContent=demo?'Read samples again':'Refresh unread';b.onclick=()=>load(true);card.append(b);}return;}
const s=stories[0],h=document.createElement('h1');h.textContent=s.story_title;card.append(h);
const m=document.createElement('div');m.className='meta';const date=new Date(s.story_date||Number(s.story_timestamp)*1000);m.textContent=[s.story_authors||'Unknown author',s.publisher||feeds[s.story_feed_id]?.feed_title||'NewsBlur',Number.isNaN(+date)?'':date.toLocaleDateString(undefined,{month:'long',day:'numeric',year:'numeric'})].filter(Boolean).join(' · ');card.append(m);
if(/^https?:/.test(s.image_urls?.[0])){const img=document.createElement('img');img.className='thumbnail';img.src=s.image_urls[0];img.alt='';card.append(img);}
const body=document.createElement('div');body.className='body';body.append(clean(s.body??s.story_content));card.append(body);
if(s.textFailed){const b=document.createElement('button');b.textContent='Retry full text';b.onclick=async()=>{prepared.delete(s.story_hash);s.textFailed=false;await prepare(s);render();};card.append(b);}
prepare(stories[1]);}
async function load(reset=false){if(loading)return;loading=true;picker.disabled=true;const wasEmpty=reset||stories.length===0;const v=version;try{if(reset){stories=[];page=1;ended=false;prepared.clear();render();}if(demo){stories=filteredSamples();ended=true;}else{const q=new URLSearchParams({page:'1'});selectedFeeds().forEach(f=>q.append('feed',f));const data=await api('stories?'+q);if(v!==version)return;const incoming=data.stories||[];const seen=new Set(stories.map(s=>s.story_hash));stories.push(...incoming.filter(s=>!seen.has(s.story_hash)));ended=incoming.length===0;page++;}await Promise.all(stories.slice(0,2).map(prepare));if(v===version&&wasEmpty)render();}catch(e){status.textContent=e.message;const b=document.createElement('button');b.textContent='Retry loading';b.onclick=()=>load();card.append(b);}finally{loading=false;picker.disabled=busy;}}
function highlightAction(action,ready=false){
  for(const name of ['read','share']){
    $(name).classList.toggle('is-active',name===action);
    $(name).classList.toggle('is-ready',name===action&&ready);
  }
}
async function act(action,releaseDx=0){
  if(busy||!stories.length)return;
  busy=true;const s=stories[0];
  if(frame){cancelAnimationFrame(frame);frame=0;}
  dx=releaseDx;paint();highlightAction(action,true);
  $('read').disabled=$('share').disabled=picker.disabled=$('account').disabled=true;
  const departure=swipeAway(card,action,releaseDx,{width:window.innerWidth,reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches});
  try{
    await commitAction(action,{
      // No await before this call: retain the release's user activation on iOS.
      share:()=>{if(!navigator.share)throw new Error('Native sharing needs Safari on HTTPS. Your article is still unread.');return navigator.share({url:s.story_permalink});},
      mark:()=>demo?Promise.resolve():api('read',{hash:s.story_hash}),
      advance:async()=>{
        await departure.finished;departure.cancel();stories.shift();window.scrollTo(0,0);
        status.textContent=action==='share'?'Shared and marked read.':'Marked read.';
      }
    });
    render();if(stories.length<3&&!ended)load();
  }catch(e){status.textContent=e.name==='AbortError'?'Share cancelled. Kept unread.':e.message||'Sharing failed. Kept unread.';}
  finally{
    departure.cancel();busy=false;resetDrag();
    $('read').disabled=$('share').disabled=!stories.length;picker.disabled=$('account').disabled=false;
  }
}
function paint(){
  frame=0;card.style.transform=`translate3d(${dx}px,0,0) rotate(${dx/65}deg)`;
  const b=$('bubble'),action=dx<0?'share':'read',progress=Math.min(Math.abs(dx)/threshold,1);
  if(b.dataset.action!==action){b.replaceChildren($(action).querySelector('svg').cloneNode(true));b.dataset.action=action;}
  b.style.left=dx<0?'auto':'16px';b.style.right=dx<0?'16px':'auto';b.style.opacity=String(progress);
  b.style.transform=`scale(${.55+progress*.45})`;b.classList.toggle('ready',progress===1);
  highlightAction(progress>0?action:null,progress===1);
}
function resetDrag(){dx=0;card.classList.remove('dragging');card.style.transition='transform 180ms ease-out';paint();}
bindSwipe(card,{
  canStart:()=>!busy&&stories.length>0,
  onStart:()=>{card.style.transition='none';},
  onMove:value=>{card.classList.add('dragging');dx=value;if(!frame)frame=requestAnimationFrame(paint);},
  onCancel:resetDrag,
  onRelease:act
});
$('read').onclick=()=>act('read');$('share').onclick=()=>act('share');picker.onchange=()=>{version++;load(true);};
$('account').onclick=async()=>{
  if(!demo){let message='Disconnected. Local NewsBlur access was cleared.';try{await auth.disconnect();}catch(e){message=e.message;}startDemo();status.textContent=message;}
  else{$('clientId').value=auth.getClientId();$('loginError').textContent='';$('login').showModal();}
};
$('closeLogin').onclick=()=>$('login').close();
$('loginForm').onsubmit=async e=>{
  e.preventDefault();const button=e.currentTarget.querySelector('button');button.disabled=true;
  try{auth.setClientId($('clientId').value);location.assign(await auth.begin());}
  catch(e){$('loginError').textContent=e.message;button.disabled=false;}
};
$('returnForm').onsubmit=async e=>{
  e.preventDefault();const button=e.currentTarget.querySelector('button');button.disabled=true;
  const value=$('pastedCode').value;$('pastedCode').value='';
  try{await auth.finish(value);await connect();$('login').close();}
  catch(e){$('loginError').textContent=e.message;}
  finally{button.disabled=false;}
};
async function connect(){const data=await api('feeds');demo=false;feeds=data.feeds;folders=folderOptions(data.folders);options();$('account').textContent='Disconnect';await load(true);}
function startDemo(){version++;demo=true;feeds={'1':{feed_title:'The Everyday'},'2':{feed_title:'Common Ground'}};folders=[{label:'Life',feeds:['1']},{label:'Design',feeds:['2']}];options();$('account').textContent='Connect account';status.textContent='Sample stories · connect to read your NewsBlur feeds';load(true);}
// Render samples immediately, including on an offline launch.
startDemo();
if(navigator.onLine&&auth.hasSession()){try{await connect();}catch(e){status.textContent=e.message;}}
