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
import * as selLink from '../public/selection-link.js';
import {parseDocument} from '../public/vendor/defuddle.js';

async function createVideoTestApp({inlineVideos=true}={}){
  const liveDoc=parseDocument('<!doctype html><html><body></body></html>','https://reader.example/');
  const nodes=new Map();
  const get=id=>{
    if(!nodes.has(id)){
      const el=liveDoc.createElement('div');
      el.id=id;
      nodes.set(id,el);
    }
    return nodes.get(id);
  };
  get('undoToast').hidden=true;
  const page=new EventTarget();
  Object.assign(page,{innerHeight:800,innerWidth:390,scrollY:0,scrollTo:()=>{},setInterval:()=>0,clearInterval:()=>{}});
  const storage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
  const docProxy=new Proxy(liveDoc,{
    get(target,prop){
      if(prop==='getElementById')return get;
      if(prop==='querySelector')return selector=>get(selector);
      if(prop==='visibilityState')return 'visible';
      const val=Reflect.get(target,prop,target);
      return typeof val==='function'?val.bind(target):val;
    }
  });
  const context=vm.createContext({
    ...logic,...library,...visibility,...deck,...motion,...gestures,...imageViewer,...training,...resume,...undo,...offlineModule,...raindrop,...instapaper,...articleReader,...selLink,
    api:()=>new Promise(()=>{}),
    configureAuth:()=>{},
    createAuth:()=>({hasSession:()=>false}),
    initSettings:()=>({arrowDirection:()=>'swipe',inlineVideos:()=>inlineVideos,expandSocialEmbed:()=>true,linkPeekKey:()=>'',spotifyCredentials:()=>({clientId:'',clientSecret:''}),favoriteFolder:()=>'',updateFavoriteFolders:()=>{},connection:()=>{}}),
    window:page,document:docProxy,navigator:{onLine:true},location:{href:'https://reader.example/',assign:()=>{}},
    localStorage:storage,sessionStorage:storage,matchMedia:()=>({matches:false,addEventListener:()=>{}}),
    DOMParser:class{parseFromString(m){return parseDocument('<!doctype html><html><body>'+(m||'')+'</body></html>','https://reader.example/');}},
    URL,URLSearchParams,AbortController,AbortSignal,Event,CustomEvent,fetch:async()=>{throw Error('unexpected');},
    setTimeout,clearTimeout,setInterval:()=>0,clearInterval:()=>{},
    requestAnimationFrame:fn=>{fn();return 1;},cancelAnimationFrame:()=>{},queueMicrotask,performance:{now:()=>Date.now()},console
  });
  const src=(await readFile(new URL('../public/app.js',import.meta.url),'utf8'))
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\r?\n/gm,'')
    .replace(/\nif\(auth\.hasSession\(\)\)[\s\S]*$/,'');
  vm.runInContext(src,context);
  return {context,liveDoc};
}

test('embedded <video> renders inline without unsupported fallback text and loads lazily only when activated',async()=>{
  const {context}=await createVideoTestApp({inlineVideos:true});
  context.__html=`<p>Brand reel:</p><video poster="https://cdn.example/poster.jpg" loop muted><source src="https://cdn.example/aws.mp4" type="video/mp4">Your browser does not support the video tag.</video>`;
  const body=vm.runInContext(`(()=>{
    const n=document.createElement('div');n.className='body';
    n.append(clean(__html,'https://www.underconsideration.com/brandnew/archives/test.php'));
    return n;
  })()`,context);
  assert.ok(!body.textContent.includes('does not support the video tag'));
  const vid=body.querySelector('video.article-video');
  assert.ok(vid);
  assert.equal(vid.getAttribute('src'),null,'src stays unloaded until card is top or 1 away');
  assert.equal(vid.dataset.videoSrc,'https://cdn.example/aws.mp4');
  assert.equal(vid.poster,'https://cdn.example/poster.jpg');
  assert.equal(vid.preload,'none');

  // Activate (simulating top card or 1 card away)
  context.activateInlineVideos(body);
  assert.equal(vid.getAttribute('src'),'https://cdn.example/aws.mp4');
  assert.equal(vid.preload,'metadata');

  // Deactivate (simulating card leaving active/next slot)
  let paused=false,reloaded=false;
  vid.pause=()=>{paused=true;};
  vid.load=()=>{reloaded=true;};
  context.deactivateInlineVideos(body);
  assert.equal(paused,true);
  assert.equal(reloaded,true);
  assert.equal(vid.getAttribute('src'),null);
  assert.equal(vid.preload,'none');
});

test('when Render inline videos setting is off, embedded <video> becomes a View embedded video link',async()=>{
  const {context}=await createVideoTestApp({inlineVideos:false});
  context.__html=`<p>Brand reel:</p><video><source src="https://cdn.example/aws.mp4" type="video/mp4">Unsupported</video>`;
  const body=vm.runInContext(`(()=>{
    const n=document.createElement('div');n.className='body';
    n.append(clean(__html,'https://www.underconsideration.com/brandnew/archives/test.php'));
    return n;
  })()`,context);
  assert.equal(body.querySelector('video'),null);
  const link=body.querySelector('a.article-video-link');
  assert.ok(link);
  assert.equal(link.textContent,'View embedded video');
  assert.equal(link.href,'https://cdn.example/aws.mp4');
});

test('CSP in public/index.html and server.js allows HTTPS media-src for inline videos',async()=>{
  const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
  const server=await readFile(new URL('../server.js',import.meta.url),'utf8');
  assert.match(html,/media-src 'self' https:/);
  assert.match(server,/media-src 'self' https:/);
});
