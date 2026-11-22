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
  for(const path of ['', 'app.js','pwa.js','newsblur.js','styles.css','manifest.webmanifest','icon-180.png']){
    let result;handlers.fetch({request:new Request(scope+path),respondWith:promise=>result=promise});assert.ok(result,path+' must be intercepted');assert.equal((await result).status,200);
  }
  assert.equal(networkCalls,0);
  for(const [url,method]of [['https://www.newsblur.com/api/login','POST'],['https://www.newsblur.com/reader/feeds','GET'],[scope+'api/login','POST'],[scope+'?password=secret','GET'],['https://erinschief.github.io/other-site/','GET'],['https://publisher.example/image.png','GET']]){
    let intercepted=false;handlers.fetch({request:new Request(url,{method}),respondWith:()=>intercepted=true});assert.equal(intercepted,false,url);
  }
  handlers.message({data:'ACTIVATE_UPDATE'});assert.equal(skipped,true);
});
test('manifest and HTML keep installation within the project site',async()=>{
  const manifest=JSON.parse(await readFile(new URL('../public/manifest.webmanifest',import.meta.url),'utf8'));
  assert.equal(manifest.scope,'./');assert.equal(manifest.start_url,'./');
  const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
  assert.doesNotMatch(html,/(?:src|href)="\//);assert.match(html,/apple-touch-icon/);
  assert.match(html,/Content-Security-Policy/);
});
