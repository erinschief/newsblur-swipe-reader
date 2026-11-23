import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import * as logic from '../public/logic.js';
import * as library from '../public/library.js';
import * as visibility from '../public/visibility.js';
import * as deck from '../public/deck.js';
import * as motion from '../public/motion.js';
import * as gestures from '../public/gestures.js';
import * as resume from '../public/resume.js';

class Element{
  constructor(tag='div'){this.tagName=tag;this.children=[];this.dataset={};this.style={};this.attributes={};this.value='';this.offsetHeight=320;const names=new Set();this.classList={toggle:(name,on)=>on?names.add(name):names.delete(name),add:name=>names.add(name),remove:name=>names.delete(name),contains:name=>names.has(name)};}
  set textContent(text){this.text=String(text);this.children=[];}
  get textContent(){return (this.text||'')+this.children.map(child=>child.textContent||'').join('');}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.text='';this.children=children;}
  add(child){this.append(child);}
  get selectedOptions(){return [];}
  setAttribute(name,value){this.attributes[name]=value;}
  addEventListener(){}
  querySelector(){return new Element('svg');}
  querySelectorAll(){return this.layers||[];}
  cloneNode(){return new Element(this.tagName);}
  removeAttribute(name){delete this.attributes[name];}
}
const metadata=count=>({feeds:{1:{feed_title:'Fixture feed',active:true,nt:count}},folders:[{Fixture:[1]}]});
const story=hash=>({story_hash:hash,story_feed_id:'1',story_title:'Story '+hash,story_timestamp:100,read_status:0,story_content:'<p>'+'Test article. '.repeat(100)+'</p>'});
const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve();};
async function reader(){
  const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);};
  get('stage').layers=Array.from({length:3},()=>new Element());
  const requests=[],timers=[];let retry;
  const api=path=>new Promise((resolve,reject)=>requests.push({path,resolve,reject}));
  const page=new EventTarget();Object.assign(page,{innerHeight:800,innerWidth:390,scrollY:0,scrollTo:()=>{}});
  const storage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
  const context=vm.createContext({...logic,...library,...visibility,...deck,...motion,...gestures,...resume,api,configureAuth:()=>{},createAuth:()=>({hasSession:()=>true}),initSettings:({onRetry})=>{retry=onRetry;return {connection:()=>{}};},window:page,document:{getElementById:get,createElement:tag=>new Element(tag),createTextNode:text=>({textContent:text}),createDocumentFragment:()=>new Element(),addEventListener:()=>{}},navigator:{onLine:true},location:{href:'https://reader.example/'},localStorage:storage,sessionStorage:storage,Option:class extends Element{constructor(text,value){super('option');this.textContent=text;this.value=value;}},Image:class{},DOMParser:class{parseFromString(){return {body:{childNodes:[]}};}},URL,URLSearchParams,Event,Date,matchMedia:()=>({matches:true}),requestAnimationFrame:()=>1,cancelAnimationFrame:()=>{},setTimeout:fn=>timers.push(fn),setInterval:()=>{},queueMicrotask});
  const source=(await readFile(new URL('../public/app.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'');
  vm.runInContext(source,context);
  return {get,requests,timers,retry:()=>retry(),navigator:context.navigator,title:()=>get('cardContent').children.find(child=>child.tagName==='h1')?.textContent};
}

test('empty-feed copy distinguishes refresh, failure, stale positive counts, and confirmed completion',()=>{
  assert.equal(logic.emptyFeedState().title,'Refreshing feed…');
  assert.equal(logic.emptyFeedState({checked:true,refreshing:true}).kind,'refreshing');
  assert.equal(logic.emptyFeedState({checked:true,error:'Offline'}).kind,'error');
  assert.equal(logic.emptyFeedState({checked:true,unread:290}).kind,'waiting');
  assert.equal(logic.emptyFeedState({checked:true,unread:0}).title,'All caught up.');
});

test('initial and repeated empty refreshes replace caught-up copy immediately and stop when confirmed empty',async()=>{
  const r=await reader();assert.equal(r.title(),'Refreshing feed…');assert.equal(r.get('stage').attributes['aria-busy'],'true');assert.equal(r.get('stage').dataset.depth,'4');assert.equal(r.get('stage').classList.contains('shuffling'),true);
  r.requests[0].resolve(metadata(0));await flush();assert.equal(r.title(),'All caught up.');assert.equal(r.get('stage').classList.contains('refreshing'),false);assert.equal(r.get('stage').classList.contains('shuffling'),false);
  const pending=r.retry();assert.equal(r.title(),'Refreshing feed…');assert.equal(r.get('count').textContent,'Refreshing…');assert.equal(r.get('cardContent').children.some(child=>child.tagName==='button'),false);
  r.requests[1].resolve(metadata(0));await pending;assert.equal(r.title(),'All caught up.');assert.equal(r.get('stage').attributes['aria-busy'],'false');
});

test('refresh stays visible through story fetching and background refresh preserves article DOM',async()=>{
  const r=await reader();r.requests[0].resolve(metadata(2));await flush();assert.match(r.requests[1].path,/^stories\?/);assert.equal(r.title(),'Refreshing feed…');
  r.requests[1].resolve({stories:[story('A')],has_more:false});await flush();assert.equal(r.title(),'Story A');
  const article=r.get('cardContent').children[0],pending=r.retry();assert.equal(r.get('stage').classList.contains('refreshing'),true);assert.equal(r.get('stage').classList.contains('shuffling'),false);assert.equal(r.get('cardContent').children[0],article);
  r.requests[2].resolve(metadata(2));await flush();r.requests[3].resolve({stories:[story('A'),story('B')],has_more:false});await pending;
  assert.equal(r.get('cardContent').children[0],article);assert.equal(r.get('stage').classList.contains('refreshing'),false);assert.equal(r.get('stage').classList.contains('shuffling'),false);assert.equal(r.get('count').textContent,'2 stories ready');
});

test('failed and offline refreshes stop shuffling and never claim all caught up',async()=>{
  const r=await reader();r.requests[0].reject(new Error('NewsBlur unavailable'));await flush();assert.equal(r.title(),'Unable to refresh feed.');assert.equal(r.get('stage').classList.contains('refreshing'),false);
  r.navigator.onLine=false;await r.retry();assert.equal(r.title(),'Unable to refresh feed.');assert.match(r.get('cardContent').textContent,/Offline/);assert.equal(r.get('stage').attributes['aria-busy'],'false');
});

test('positive provider counts with an exhausted empty response do not falsely claim completion',async()=>{
  const r=await reader();r.requests[0].resolve(metadata(290));await flush();r.requests[1].resolve({stories:[],has_more:false});await flush();assert.equal(r.title(),'No stories available yet.');assert.equal(r.get('stage').classList.contains('refreshing'),false);
});

test('sparse-page continuation keeps the shuffle and refreshing copy between requests',async()=>{
  const r=await reader();r.requests[0].resolve(metadata(10));await flush();
  for(let page=1;page<=16;page++){r.requests[page].resolve({stories:[],has_more:true});await flush();}
  assert.equal(r.timers.length,1);assert.equal(r.title(),'Refreshing feed…');assert.equal(r.get('stage').classList.contains('refreshing'),true);
  r.timers[0]();await flush();assert.equal(r.title(),'Refreshing feed…');r.requests[17].reject(new Error('Retry needed'));await flush();assert.equal(r.title(),'Unable to refresh feed.');assert.equal(r.get('stage').classList.contains('refreshing'),false);
});
