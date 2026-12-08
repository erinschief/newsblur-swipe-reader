import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

test('project-path installation precaches every shipped asset and relaunches offline',async()=>{
  const handlers={},stored=new Map();let networkCalls=0,skipped=false;
  const scope='https://erinschief.github.io/newsblur-swipe-reader/public/';
  const cache={
    async addAll(requests){for(const r of requests){assert.equal(r.credentials,'omit');assert.ok(r.url.startsWith(scope));const relative=new URL(r.url).pathname.slice(new URL(scope).pathname.length)||'index.html';const data=await readFile(new URL('../public/'+relative,import.meta.url));stored.set(r.url,new Response(data));}},
    async match(request){return stored.get(request.url)?.clone();}
  };
  const context={URL,Request,Response,Set,Promise,caches:{open:async()=>cache,keys:async()=>['fieldnotes-shell-v0','unrelated-cache'],delete:async key=>{assert.equal(key,'fieldnotes-shell-v0');}},fetch:async()=>{networkCalls++;throw Error('offline');},self:{location:{href:scope+'sw.js'},clients:{claim:async()=>{}},skipWaiting:()=>{skipped=true;},addEventListener:(type,fn)=>handlers[type]=fn}};
  vm.runInNewContext(await readFile(new URL('../public/sw.js',import.meta.url),'utf8'),context);
  let install;handlers.install({waitUntil:promise=>install=promise});await install;
  assert.equal(skipped,false,'updates must wait for the reader to accept');
  let activate;handlers.activate({waitUntil:promise=>activate=promise});await activate;
  for(const path of ['', 'app.js','pwa.js','newsblur.js','raindrop.js','raindrop-settings.js','styles.css','manifest.webmanifest','on-deck.svg','on-deck-180.png','on-deck-192.png','on-deck-512.png']){
    let result;const request=new Request(scope+path);if(/\.(png|svg)$/.test(path))Object.defineProperty(request,'destination',{value:'image'});handlers.fetch({request,respondWith:promise=>result=promise});assert.ok(result,path+' must be intercepted');assert.equal((await result).status,200);
  }
  const feedLaunch=new Request(scope+'?url=https%3A%2F%2Fexample.com%2Frss');
  Object.defineProperty(feedLaunch,'mode',{value:'navigate'});
  let feedShell;handlers.fetch({request:feedLaunch,respondWith:promise=>feedShell=promise});
  assert.match(await (await feedShell).text(),/id="addFeedForm"/);
  assert.equal(networkCalls,0);
  for(const [url,method]of [['https://www.newsblur.com/api/login','POST'],['https://www.newsblur.com/reader/feeds','GET'],[scope+'api/login','POST'],['https://api.raindrop.io/rest/v1/user','GET'],['https://api.raindrop.io/rest/v1/raindrops/12','GET'],[scope+'?password=secret','GET'],['https://erinschief.github.io/other-site/','GET'],['https://publisher.example/image.png','GET']]){
    let intercepted=false;handlers.fetch({request:new Request(url,{method}),respondWith:()=>intercepted=true});assert.equal(intercepted,false,url);
  }
  handlers.message({data:'ACTIVATE_UPDATE'});assert.equal(skipped,true);
});
test('manifest and HTML keep installation within the project site',async()=>{
  const manifest=JSON.parse(await readFile(new URL('../public/manifest.webmanifest',import.meta.url),'utf8'));
  assert.equal(manifest.id,'./');assert.equal(manifest.scope,'./');assert.equal(manifest.start_url,'./');
  assert.equal(manifest.name,'On Deck');assert.equal(manifest.short_name,'On Deck');
  assert.deepEqual(manifest.icons.map(icon=>icon.src),['./on-deck-192.png','./on-deck-512.png']);
  const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
  assert.doesNotMatch(html,/(?:src|href)="\//);assert.match(html,/rel="apple-touch-icon" href="\.\/on-deck-180\.png"/);
  assert.match(html,/name="apple-mobile-web-app-title" content="On Deck"/);
  assert.match(html,/rel="icon" href="\.\/on-deck\.svg"/);
  assert.match(html,/<svg class="mark"[^>]*fill="none" stroke="currentColor"[^>]*aria-hidden="true"/);
  assert.match(html,/Content-Security-Policy/);
  const shareSvg=html.match(/<button id="share"[\s\S]*?(<svg[\s\S]*?<\/svg>)/)?.[1];
  const retrySvg=html.match(/<button id="shareRetry"[\s\S]*?(<svg[\s\S]*?<\/svg>)/)?.[1];
  assert.ok(shareSvg&&retrySvg,'share and shareRetry buttons must both include share SVGs');
  assert.equal(retrySvg,shareSvg,'shareRetry must use the exact same rounded U share icon as #share');
  assert.match(shareSvg,/M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8/);
  assert.doesNotMatch(html,/M6 11H4v10h16V11h-2/);
});

test('only approved article images are cached offline, without credentials, and removed after eviction',async()=>{
 const scope='https://reader.example/public/',stores=new Map(),handlers={};let calls=0,offline=false,ack=false;
 const open=async name=>{if(!stores.has(name))stores.set(name,new Map());const stored=stores.get(name),key=request=>typeof request==='string'?request:request.url;return {match:async request=>stored.get(key(request))?.clone(),put:async(request,response)=>stored.set(key(request),response.clone()),keys:async()=>[...stored.keys()].map(url=>new Request(url)),delete:async request=>stored.delete(key(request))};};
 const context={URL,Request,Response,Set,Promise,caches:{open},fetch:async request=>{calls++;if(offline)throw Error('Offline');assert.equal(request.credentials,'omit');assert.equal(request.headers.has('Authorization'),false);return new Response('image bytes');},self:{location:{href:scope+'sw.js'},addEventListener:(type,fn)=>handlers[type]=fn}};
 vm.runInNewContext(await readFile(new URL('../public/sw.js',import.meta.url),'utf8'),context);
 async function approve(urls){let pending;handlers.message({data:{type:'ARTICLE_IMAGES',urls},ports:[{postMessage:()=>ack=true}],waitUntil:promise=>pending=promise});await pending;}
 async function image(url){const request=new Request(url,{credentials:'omit'});Object.defineProperty(request,'destination',{value:'image'});let result;handlers.fetch({request,respondWith:promise=>result=promise});return result;}
 await approve(['https://publisher.example/a.jpg','http://excluded.example/a.jpg']);assert.equal(ack,true);assert.equal(await (await image('https://publisher.example/a.jpg')).text(),'image bytes');assert.equal(calls,1);offline=true;assert.equal(await (await image('https://publisher.example/a.jpg')).text(),'image bytes');assert.equal(calls,1);
 vm.runInNewContext(await readFile(new URL('../public/sw.js',import.meta.url),'utf8'),{...context,self:{...context.self}});assert.equal(await (await image('https://publisher.example/a.jpg')).text(),'image bytes');assert.equal(calls,1,'approved images must survive a service-worker restart');
 await approve([]);await assert.rejects(image('https://publisher.example/a.jpg'),/Offline/);assert.equal(stores.get('fieldnotes-article-images-v1').has('https://publisher.example/a.jpg'),false);
});
