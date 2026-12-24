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
import * as imageViewer from '../public/image-viewer.js';
import * as training from '../public/training.js';
import * as resume from '../public/resume.js';
import * as undo from '../public/undo.js';
import * as offlineModule from '../public/offline.js';
import * as raindrop from '../public/raindrop-settings.js';
import * as instapaper from '../public/instapaper-settings.js';
import * as articleReader from '../public/article-reader.js';

class Element{
  constructor(tag='div'){
    this.tagName=tag;this.children=[];this.dataset={};this.style={};this.attributes={};this.value='';this.offsetHeight=320;
    const names=new Set();
    this.classList={
      toggle:(name,on)=>on?names.add(name):names.delete(name),
      add:(...values)=>values.forEach(name=>names.add(name)),
      remove:(...values)=>values.forEach(name=>names.delete(name)),
      contains:name=>names.has(name)
    };
  }
  set textContent(text){this.text=String(text);this.children=[];}
  get textContent(){return (this.text||'')+this.children.map(child=>child.textContent||'').join('');}
  append(...children){this.children.push(...children);}
  prepend(...children){this.children.unshift(...children);}
  replaceChildren(...children){this.text='';this.children=children;}
  add(child){this.append(child);}
  contains(node){return this===node||this.children.some(child=>child===node||child.contains?.(node));}
  focus(){}
  close(){this.open=false;}
  hasAttribute(name){return Object.hasOwn(this.attributes,name);}
  get selectedOptions(){return [];}
  setAttribute(name,value){this.attributes[name]=value;}
  addEventListener(name,handler){(this.handlers ||= {})[name]=handler;}
  getBoundingClientRect(){return {top:100,left:20,width:350,height:320,bottom:420};}
  querySelector(){return new Element('svg');}
  querySelectorAll(){return this.layers||[];}
  cloneNode(){return new Element(this.tagName);}
  removeAttribute(name){delete this.attributes[name];}
}

async function createViewportHarness(){
  const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);};
  get('undoToast').hidden=true;
  get('stage').layers=Array.from({length:3},()=>new Element());

  const styleWrites=[];
  const rootStyle={
    values:{},
    setProperty(name,value){
      this.values[name]=value;
      styleWrites.push({name,value});
    }
  };
  const scrollingElement={clientHeight:852,scrollHeight:2400,scrollTop:0};
  const visualViewport=Object.assign(new EventTarget(),{height:852,width:390,scale:1,offsetTop:0});
  const page=Object.assign(new EventTarget(),{
    innerHeight:852,innerWidth:390,scrollY:0,visualViewport,
    scrollTo:(x,y)=>{page.scrollY=y;}
  });

  const documentHandlers={};
  const doc={
    visibilityState:'visible',
    documentElement:{style:rootStyle,dataset:{}},
    scrollingElement,
    getElementById:get,
    querySelector:selector=>get(selector),
    createElement:tag=>new Element(tag),
    createElementNS:(_ns,tag)=>new Element(tag),
    createTextNode:text=>({textContent:text}),
    createDocumentFragment:()=>new Element(),
    addEventListener:(name,fn)=>{
      const before=documentHandlers[name];
      documentHandlers[name]=before?event=>{before(event);fn(event);}:fn;
    }
  };

  let nextTimerId=1;
  const timers=new Map();
  const setTimeoutStub=(fn,delay=0)=>{
    const id=nextTimerId++;
    timers.set(id,{id,fn,delay});
    return id;
  };
  const clearTimeoutStub=id=>{timers.delete(id);};
  const runTimersByDelay=maxDelay=>{
    const due=[...timers.values()].filter(entry=>entry.delay<=maxDelay);
    for(const entry of due){
      if(!timers.has(entry.id))continue;
      timers.delete(entry.id);
      entry.fn();
    }
  };

  const storage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
  const context=vm.createContext({
    ...logic,...library,...visibility,...deck,...motion,...gestures,...imageViewer,...training,...resume,...undo,...offlineModule,...raindrop,...instapaper,...articleReader,
    api:()=>new Promise(()=>{}),
    configureAuth:()=>{},
    createAuth:()=>({hasSession:()=>false}),
    initSettings:()=>({arrowDirection:()=>'swipe',favoriteFolder:()=>'',updateFavoriteFolders:()=>{},connection:()=>{}}),
    window:page,
    document:doc,
    navigator:{onLine:true},
    location:{href:'https://reader.example/',assign:()=>{}},
    localStorage:storage,
    sessionStorage:storage,
    Option:class extends Element{constructor(text,value){super('option');this.textContent=text;this.value=value;}},
    Image:class{},
    DOMParser:class{parseFromString(){return {body:{childNodes:[]}};}},
    URL,URLSearchParams,Event,Date,AbortController,DOMException,
    matchMedia:()=>({matches:true}),
    requestAnimationFrame:fn=>{fn();return 1;},
    cancelAnimationFrame:()=>{},
    setTimeout:setTimeoutStub,
    clearTimeout:clearTimeoutStub,
    setInterval:()=>{},
    queueMicrotask
  });

  const source=(await readFile(new URL('../public/app.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'');
  vm.runInContext('"use strict";\n'+source,context);

  return {page,doc,visualViewport,scrollingElement,rootStyle,styleWrites,timers,runTimersByDelay,documentHandlers};
}

test('delayed viewport shrink after returning from in-app Safari sets --reader-viewport-gap without resize',async()=>{
  const h=await createViewportHarness();

  // Simulate returning from Safari: visibilitychange fires before iOS settles the shorter visualViewport.
  h.doc.visibilityState='hidden';
  h.documentHandlers.visibilitychange?.(new Event('visibilitychange'));
  h.doc.visibilityState='visible';
  h.documentHandlers.visibilitychange?.(new Event('visibilitychange'));
  assert.equal(h.rootStyle.values['--reader-viewport-gap'],'0px');

  // After the Safari sheet dismisses (~150ms-450ms), visualViewport is 212px shorter with no resize event.
  h.visualViewport.height=640;
  h.runTimersByDelay(150);
  assert.equal(h.rootStyle.values['--reader-viewport-gap'],'212px');

  // When Safari later restores full viewport height, the 450ms check clears the gap back to 0px.
  h.visualViewport.height=852;
  h.runTimersByDelay(450);
  assert.equal(h.rootStyle.values['--reader-viewport-gap'],'0px');
});

test('viewport gap tolerates tiny iOS scale drift and ignores transient offsetTop during rubber-banding',async()=>{
  const h=await createViewportHarness();

  h.visualViewport.height=640.4;
  h.visualViewport.scale=1.000001;
  h.visualViewport.offsetTop=90;
  h.visualViewport.dispatchEvent(new Event('scroll'));

  // Math.ceil(852 - 640.4) === 212px, unaffected by offsetTop or tiny scale drift.
  assert.equal(h.rootStyle.values['--reader-viewport-gap'],'212px');

  // Genuine pinch-zoom disables the gap.
  h.visualViewport.scale=1.5;
  h.visualViewport.dispatchEvent(new Event('resize'));
  assert.equal(h.rootStyle.values['--reader-viewport-gap'],'0px');
});

test('window scroll recovers viewport gap if iOS settles after return timers, and normal scroll avoids redundant writes',async()=>{
  const h=await createViewportHarness();

  // Initial scroll with normal viewport writes 0px once and does not rewrite on subsequent scrolls.
  h.page.dispatchEvent(new Event('scroll'));
  const writesAfterFirst=h.styleWrites.length;
  h.page.dispatchEvent(new Event('scroll'));
  h.visualViewport.dispatchEvent(new Event('scroll'));
  assert.equal(h.styleWrites.length,writesAfterFirst);

  // If iOS clips the viewport later without emitting resize, scrolling immediately applies the gap.
  h.visualViewport.height=652;
  h.page.dispatchEvent(new Event('scroll'));
  assert.equal(h.rootStyle.values['--reader-viewport-gap'],'200px');
});

test('hiding the page cancels pending return viewport timers',async()=>{
  const h=await createViewportHarness();

  h.page.dispatchEvent(new Event('focus'));
  const returnTimerCount=[...h.timers.values()].filter(t=>t.delay===150||t.delay===450).length;
  assert.equal(returnTimerCount,2);

  h.doc.visibilityState='hidden';
  h.documentHandlers.visibilitychange?.(new Event('visibilitychange'));
  const remaining=[...h.timers.values()].filter(t=>t.delay===150||t.delay===450).length;
  assert.equal(remaining,0);
});

test('standalone screen clamping computes gap when layout and visualViewport expand past physical screen height and checks again at 1000ms',async()=>{
  const h=await createViewportHarness();
  h.page.screen={width:390,height:844};
  h.page.innerHeight=980;
  h.scrollingElement.clientHeight=980;
  h.visualViewport.height=980;

  h.page.dispatchEvent(new Event('focus'));
  assert.equal(h.rootStyle.values['--reader-viewport-gap'],'136px');
  assert.equal([...h.timers.values()].some(t=>t.delay===1000),true);

  h.page.innerHeight=990;
  h.scrollingElement.clientHeight=990;
  h.visualViewport.height=990;
  h.runTimersByDelay(1000);
  assert.equal(h.rootStyle.values['--reader-viewport-gap'],'146px');
});
