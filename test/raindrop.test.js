import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {bookmarkUrl,collectionOptions,createRaindropClient,createRaindropSync} from '../public/raindrop.js';
import {bindRaindrop} from '../public/raindrop-settings.js';
import {createApp} from '../server.js';
const savedStorage=()=>{const values=new Map();return {values,getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};};
function fixture({failure,fetchImpl}={}){
  const storage=savedStorage();let saved=null,rows=[];const calls=[];
  const cache={read:async()=>saved,write:async value=>{if(failure?.write)throw Error('Storage full');saved=structuredClone(value);},clear:async()=>{saved=null;}};
  const request=fetchImpl||(async(url,options)=>{
    calls.push({url,options});if(failure?.status)return new Response('do not show private response',{status:failure.status});
    const path=new URL(url).pathname;
    if(options.method==='PUT'){const id=Number(path.split('/').at(-1)),collectionId=JSON.parse(options.body).collection.$id;return Response.json({result:true,item:{_id:id,collection:{$id:collectionId}}});}
    if(path.endsWith('/user'))return Response.json({result:true,user:{_id:42,fullName:'Reader'}});
    if(path.endsWith('/collections'))return Response.json({result:true,items:[{_id:12,title:'Reading'},{_id:20,title:'Other'}]});
    if(path.endsWith('/collections/childrens'))return Response.json({result:true,items:[{_id:13,title:'Essays',parent:{$id:12}}]});
    if(path.endsWith('/raindrops/12')||path.endsWith('/raindrops/13')){
      const page=Number(new URL(url).searchParams.get('page'));
      return Response.json({result:true,items:rows.slice(page*50,page*50+50)});
    }
    assert.fail('Unexpected request '+url);
  });
  const options={storage,cache,fetchImpl:request,pause:async()=>{},now:()=>123456789};
  return {storage,cache,calls,options,sync:createRaindropSync(options),setRows:value=>rows=value,get saved(){return saved;}};
}
const bookmark=(id,collectionId=12)=>({_id:id,title:'Article '+id,link:'https://example.com/'+id,excerpt:'Description',tags:['Reading'],created:'2026-01-01T00:00:00Z',collection:{$id:collectionId},token:'never cache extra fields'});

test('Raindrop requests are read-only, direct, private, and constrained to fixed API routes',async()=>{
  const f=fixture();await f.sync.connect(' mock-token ');await f.sync.select('12');f.setRows([bookmark(1)]);await f.sync.sync();
  for(const {url,options} of f.calls){
    assert.equal(new URL(url).origin,'https://api.raindrop.io');assert.equal(options.method,'GET');
    assert.equal(options.headers.Authorization,'Bearer mock-token');assert.equal(options.credentials,'omit');
    assert.equal(options.cache,'no-store');assert.equal(options.redirect,'error');assert.equal(options.referrerPolicy,'no-referrer');
    assert.ok(options.signal);assert.doesNotMatch(url,/mock-token/);
  }
  const query=new URL(f.calls.at(-1).url).searchParams;assert.equal(query.get('sort'),'created');assert.equal(query.get('nested'),'false');assert.equal(query.get('perpage'),'50');
  assert.equal(f.sync.state().user.id,42);assert.equal(f.saved.items[0].token,undefined);
  assert.equal(JSON.stringify(f.saved).includes('mock-token'),false);
  assert.equal(Object.hasOwn(f.sync.state(),'token'),false);
});

test('invalid tokens and invalid collection paths never call the network',async()=>{
  for(const token of ['', 'Bearer a','a\nb','a'.repeat(4097),'é'])assert.throws(()=>createRaindropClient(token),/Test token/);
  const api=createRaindropClient('token',{fetchImpl:()=>assert.fail('network')});
  for(const id of ['https://evil.example','../user',0,-99,''])await assert.rejects(api.page(id,false,0),/collection/);
});

test('collection options include nested paths, Unsorted, orphaned folders and tolerate cycles',()=>{
  const options=collectionOptions([{_id:12,title:'Reading'},{_id:2,title:'Zebra'},{_id:9,title:'Write only',access:{level:3}}],[{_id:13,title:'Essays',parent:{$id:12}},{_id:14,title:'Orphan',parent:{$id:999}},{_id:21,title:'Cycle1',parent:{$id:22}},{_id:22,title:'Cycle2',parent:{$id:21}}]);
  assert.equal(options[0].id,-1);assert.equal(options.find(row=>row.id===13).title,'Reading / Essays');assert.equal(options.some(row=>row.id===9),false);assert.ok(options.find(row=>row.id===21));assert.equal(options.some(row=>row.id===0||row.id===-99),false);
});

test('sync paginates, deduplicates, reconciles updates/deletions and persists an offline snapshot',async()=>{
  const f=fixture();await f.sync.connect('token');await f.sync.select('12');
  f.setRows([...Array.from({length:50},(_,i)=>bookmark(i+1)),bookmark(1),bookmark(51)]);
  const progress=[];await f.sync.sync(count=>progress.push(count));assert.deepEqual(progress,[50,51]);assert.equal(f.saved.items.length,51);
  const restored=createRaindropSync({...f.options,fetchImpl:()=>assert.fail('offline must not request')});await restored.restore();assert.equal(restored.state().snapshot.items.length,51);assert.equal(restored.state().collectionId,'12');
  f.setRows([{...bookmark(2),title:'Updated'}]);await f.sync.sync();assert.equal(f.saved.items.length,1);assert.equal(f.saved.items[0].title,'Updated');
  f.setRows([]);await f.sync.sync();assert.deepEqual(f.saved.items,[]);
});

test('selection, subcollection setting, and account changes cannot expose a previous snapshot',async()=>{
  const f=fixture();await f.sync.connect('token');await f.sync.select('12');f.setRows([bookmark(1)]);await f.sync.sync();
  await f.sync.select('13',true);assert.equal(f.saved,null);assert.equal(f.sync.state().snapshot,null);
  f.setRows([bookmark(2,13),bookmark(3,99)]);await f.sync.sync();assert.equal(f.saved.nested,true);
  await f.sync.connect('different-token');assert.equal(f.sync.state().collectionId,'');assert.equal(f.saved,null);assert.equal(f.sync.state().snapshot,null);
});

test('switching selection during pagination cancels and never publishes the old collection',async()=>{
  const f=fixture();await f.sync.connect('token');await f.sync.select('12');f.setRows(Array.from({length:50},(_,i)=>bookmark(i+1)));
  await assert.rejects(f.sync.sync(()=>{f.sync.select('13');}),/stopped/);
  assert.equal(f.sync.state().collectionId,'13');assert.equal(f.sync.state().snapshot,null);assert.equal(f.saved,null);
});

test('disconnect stops in-flight authentication and cannot be undone by a late response',async()=>{
  let resolve;const f=fixture({fetchImpl:()=>new Promise(done=>resolve=done)});
  const connecting=f.sync.connect('secret');await f.sync.disconnect();resolve(Response.json({result:true,user:{_id:42,fullName:'Reader'}}));
  await assert.rejects(connecting,/stopped/);assert.equal(f.sync.state().connected,false);assert.equal(f.storage.values.size,0);assert.equal(f.saved,null);
});

test('authentication failures remove local credentials and data, rate limits preserve the saved snapshot',async()=>{
  const failure={},f=fixture({failure});await f.sync.connect('secret');await f.sync.select('12');f.setRows([bookmark(1)]);await f.sync.sync();
  failure.status=429;await assert.rejects(f.sync.sync(),/rate limiting/);assert.equal(f.saved.items.length,1);assert.equal(f.sync.state().connected,true);
  failure.status=401;await assert.rejects(f.sync.sync(),/revoked/);assert.equal(f.sync.state().connected,false);assert.equal(f.saved,null);assert.equal(f.storage.values.size,0);
});

test('network, storage, and malformed data failures do not replace the last successful snapshot',async()=>{
  const failure={},f=fixture({failure});await f.sync.connect('token');await f.sync.select('12');f.setRows([bookmark(1)]);await f.sync.sync();
  f.setRows([bookmark(2)]);failure.write=true;await assert.rejects(f.sync.sync(),/Storage full/);assert.equal(f.sync.state().snapshot.items[0].id,1);assert.equal(f.saved.items[0].id,1);
  failure.write=false;f.setRows([bookmark(3,20)]);await assert.rejects(f.sync.sync(),/outside/);assert.equal(f.saved.items[0].id,1);
  for(const response of [new Response('not json'),Response.json({result:true,items:null}),Response.json({result:false,errorMessage:'private-provider-error'})]){
    const client=createRaindropClient('token',{fetchImpl:async()=>response});await assert.rejects(client.page(12,false,0),/response|confirm/);
  }
  await assert.rejects(createRaindropClient('token',{fetchImpl:async()=>{throw Error('secret');}}).account(),/connection/);
});

test('blocked credential storage does not leave a connected session',async()=>{
  const f=fixture();f.storage.setItem=()=>{throw Error('blocked');};
  await assert.rejects(f.sync.connect('secret'),/local website storage/);assert.equal(f.sync.state().connected,false);
});

test('rendered bookmark URLs permit only ordinary HTTP links without credentials',()=>{
  for(const value of ['javascript:alert(1)','data:text/html,test','https://user:secret@example.com','not a url'])assert.equal(bookmarkUrl(value),'');
  assert.equal(bookmarkUrl('https://example.com/a'),'https://example.com/a');
});

function view(sync,options={}){
  const nodes=new Map();
  const create=()=>({textContent:'',value:'',checked:false,hidden:false,disabled:false,dataset:{},children:[],handlers:{},replaceChildren(){this.children=[];},append(node){this.children.push(node);},addEventListener(name,fn){this.handlers[name]=fn;}});
  const get=id=>{if(!nodes.has(id))nodes.set(id,create());return nodes.get(id);};
  const document={getElementById:get,createElement:create,addEventListener(name,fn){this[name]=fn;}};
  const binding=bindRaindrop({document,storage:savedStorage(),sync,...options});
  return {get,document,binding};
}

test('settings connects, remembers the selected collection, syncs collections and disconnects',async()=>{
  const f=fixture(),v=view(f.sync);
  assert.equal(v.get('raindropSettings').dataset.connection,'disconnected');
  assert.equal(v.get('raindropStatusText').textContent,'Not connected');
  v.get('raindropToken').value='secret';await v.get('raindropConnectForm').handlers.submit({preventDefault(){}});
  assert.equal(v.get('raindropToken').value,'');assert.equal(v.get('raindropConnectForm').hidden,true);
  assert.equal(v.get('raindropSettings').dataset.connection,'issue');
  assert.equal(v.get('raindropStatusText').textContent,'Choose collection');
  assert.equal(v.get('raindropSync').disabled,false);
  await v.get('raindropSync').handlers.click();
  assert.equal(v.get('raindropStatus').textContent,'Collections refreshed.');
  v.get('raindropCollection').value='12';await v.get('raindropCollection').handlers.change();assert.equal(f.sync.state().collectionId,'12');
  f.setRows([{...bookmark(1),title:'Title',excerpt:'Summary',link:'https://example.com/post'}]);
  await v.get('raindropSync').handlers.click();
  assert.equal(v.get('raindropSettings').dataset.connection,'syncing');
  assert.equal(v.get('raindropStatusText').textContent,'Saving offline…');
  await v.binding.download();
  assert.equal(v.get('raindropSettings').dataset.connection,'connected');
  assert.equal(v.get('raindropStatusText').textContent,'Up to date');
  assert.equal(v.get('raindropStatus').textContent,'');
  assert.equal(f.sync.state().snapshot.items.length,1);
  await v.get('raindropDisconnect').handlers.click();assert.equal(v.get('raindropControls').hidden,true);assert.equal(f.sync.state().connected,false);
  assert.equal(v.get('raindropSettings').dataset.connection,'disconnected');
  assert.equal(v.get('raindropStatusText').textContent,'Not connected');
});

test('static host serves Raindrop assets, excludes Instapaper, and permits credential-free publisher fetching',async()=>{
  const server=createApp();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const base='http://127.0.0.1:'+server.address().port,response=await fetch(base);
    const html=await response.text();assert.match(html,/id="raindropCollection"/);assert.match(html,/id="instapaperFolder"/);
    assert.match(response.headers.get('content-security-policy'),/connect-src 'self' https:/);assert.match(html,/connect-src 'self' https:/);
    for(const file of ['raindrop.js','raindrop-settings.js','article-reader.js','vendor/defuddle.js','vendor/defuddle-LICENSE.txt'])assert.equal((await fetch(base+'/'+file)).status,200);
    assert.equal((await fetch(base+'/instapaper.js')).status,200);
    assert.equal((await fetch(base+'/instapaper-settings.js')).status,200);
    const sw=await readFile(new URL('../public/sw.js',import.meta.url),'utf8');assert.match(sw,/'raindrop.js','raindrop-settings.js'/);assert.match(sw,/'instapaper.js','instapaper-settings.js'/);
  }finally{await new Promise(resolve=>server.close(resolve));}
});

test('mark read moves to the chosen Archive collection and Undo restores the exact original folder',async()=>{
  const f=fixture();await f.sync.connect('token');await f.sync.select('12',true);await f.sync.setArchiveCollection('20');
  f.setRows([bookmark(1,13),bookmark(2)]);await f.sync.sync();
  const record=await f.sync.archive(1),request=f.calls.at(-1);
  assert.equal(request.options.method,'PUT');assert.equal(request.url,'https://api.raindrop.io/rest/v1/raindrop/1');
  assert.deepEqual(JSON.parse(request.options.body),{collection:{$id:20}});assert.equal(f.sync.state().snapshot.items.some(row=>row.id===1),false);
  await f.sync.unarchive(record);assert.deepEqual(JSON.parse(f.calls.at(-1).options.body),{collection:{$id:13}});
  assert.equal(f.sync.state().snapshot.items.some(row=>row.id===1),true);
});

test('archive requires an explicit destination outside the reading tree and preserves the bookmark on failure',async()=>{
  const failure={},f=fixture({failure});await f.sync.connect('token');await f.sync.select('12',true);f.setRows([bookmark(1)]);await f.sync.sync();await f.sync.setArchiveCollection('');
  await assert.rejects(f.sync.archive(1),/Archive destination/);
  await assert.rejects(f.sync.setArchiveCollection('13'),/outside/);await assert.rejects(f.sync.setArchiveCollection('12'),/outside/);
  await f.sync.setArchiveCollection('20');failure.status=429;await assert.rejects(f.sync.archive(1),/rate limiting/);assert.equal(f.saved.items.length,1);
  failure.status=0;const record=await f.sync.archive(1);await f.sync.select('13');await assert.rejects(f.sync.unarchive(record),/changed/);
});

const articleHTML='<html><head><title>Downloaded article</title></head><body><article>'+('<p>A full paragraph downloaded directly from the publisher. It contains enough readable content to extract with Defuddle and retain offline.</p>'.repeat(8))+'</article></body></html>';
const publisherResponse=()=>new Response(articleHTML,{headers:{'Content-Type':'text/html'}});
function publishers(f,handler){const fetchImpl=async(url,options)=>new URL(url).hostname==='example.com'?handler(url,options):f.options.fetchImpl(url,options);return createRaindropSync({...f.options,fetchImpl});}

test('background downloads save the entire collection, retain failures, and restore bodies offline',async()=>{
  const f=fixture();await f.sync.connect('token');await f.sync.select('12');f.setRows([bookmark(1),bookmark(2),bookmark(3)]);await f.sync.sync();
  const calls=[],sync=publishers(f,async(url,options)=>{calls.push({url,options});if(url.endsWith('/2'))throw Error('CORS');return publisherResponse();});await sync.restore();
  const progress=[];await sync.downloadArticles((state,value)=>progress.push(value));
  assert.equal(calls.length,3);assert.equal(f.saved.items.filter(row=>row.article).length,2);assert.equal(f.saved.items[1].articleFailed,true);
  assert.equal(progress.at(-1).saved,2);assert.equal(progress.at(-1).failed,1);assert.equal(sync.state().downloading,false);
  for(const {options} of calls){assert.equal(options.credentials,'omit');assert.equal(options.headers,undefined);}
  const restored=createRaindropSync({...f.options,fetchImpl:()=>assert.fail('offline must not request')});await restored.restore();assert.match((await restored.article(1)).content,/full paragraph/);await assert.rejects(restored.article(2),/Could not be saved offline/);
  await sync.sync();assert.match(f.saved.items[0].article.content,/full paragraph/);const before=calls.length;await sync.downloadArticles();assert.equal(calls.length,before+1);
});

test('background downloads use two workers and share requests with the visible reader',async()=>{
  const f=fixture();await f.sync.connect('token');await f.sync.select('12');f.setRows([bookmark(1),bookmark(2),bookmark(3)]);await f.sync.sync();
  const pending=[];let active=0,max=0,calls=0;
  const sync=publishers(f,()=>new Promise(resolve=>{active++;calls++;max=Math.max(max,active);pending.push(()=>{active--;resolve(publisherResponse());});}));await sync.restore();
  const download=sync.downloadArticles();await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,2);
  const front=sync.article(1);assert.equal(calls,2);pending.shift()();await front;await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,3);
  while(pending.length)pending.shift()();await download;assert.equal(max,2);assert.equal(f.saved.items.every(row=>row.article),true);
});

test('disconnect aborts publisher downloads and late responses cannot resurrect bookmarks',async()=>{
  const f=fixture();await f.sync.connect('token');await f.sync.select('12');f.setRows([bookmark(1)]);await f.sync.sync();
  let finish,signal;const sync=publishers(f,(url,options)=>{signal=options.signal;return new Promise(resolve=>finish=resolve);});await sync.restore();
  const task=sync.downloadArticles();const rejected=assert.rejects(task,/cancelled|stopped/);await new Promise(resolve=>setImmediate(resolve));await sync.disconnect();assert.equal(signal.aborted,true);finish(publisherResponse());await rejected;assert.equal(f.saved,null);assert.equal(sync.state().snapshot,null);
});

 test('mark read defaults to Raindrop Trash and Undo restores the original nested folder',async()=>{
  const f=fixture();await f.sync.connect('token');await f.sync.select('12',true);f.setRows([bookmark(1,13)]);await f.sync.sync();
  assert.equal(f.sync.state().archiveId,'-99');const record=await f.sync.archive(1);
  assert.deepEqual(JSON.parse(f.calls.at(-1).options.body),{collection:{$id:-99}});assert.equal(f.saved.items.length,0);
  await f.sync.unarchive(record);assert.deepEqual(JSON.parse(f.calls.at(-1).options.body),{collection:{$id:13}});assert.equal(f.saved.items.length,1);
});

test('existing connections migrate to Trash without losing their selected collection',async()=>{
  const f=fixture();await f.sync.connect('token');await f.sync.select('12',true);f.setRows([bookmark(1,13)]);await f.sync.sync();
  const key='fieldnotes.raindrop.connection',saved=JSON.parse(f.storage.getItem(key));delete saved.archiveId;f.storage.setItem(key,JSON.stringify(saved));
  const upgraded=createRaindropSync(f.options);await upgraded.restore();assert.equal(upgraded.state().archiveId,'-99');assert.equal(upgraded.state().collectionId,'12');assert.equal(upgraded.state().snapshot.items.length,1);
});

test('Settings starts article downloads automatically after sync and finishes with connection up to date',async()=>{
  const f=fixture();await f.sync.connect('token');await f.sync.select('12');
  const sync=publishers(f,async url=>{if(url.endsWith('/2'))throw Error('CORS');return publisherResponse();}),v=view(sync);
  await new Promise(resolve=>setImmediate(resolve));f.setRows([bookmark(1),bookmark(2),bookmark(3)]);await v.get('raindropSync').handlers.click();await v.binding.download();
  assert.equal(f.saved.items.filter(row=>row.article).length,2);assert.equal(v.get('raindropStatusText').textContent,'Up to date');assert.equal(v.get('raindropStop').hidden,true);assert.equal(f.saved.items[1].articleFailed,true);
});

function scheduledView({paused=false,online=true,updating=false}={}){
  let time=100000,allowed=!paused,hold=null,appUpdating=updating;
  const calls=[],intervals=[],page=new EventTarget();page.navigator={onLine:online};page.setInterval=(callback,delay)=>intervals.push({callback,delay});
  const state={connected:true,user:{id:42,name:'Reader'},collections:[{id:12,title:'Reading'}],collectionId:'12',nested:true,archiveId:'-99',snapshot:null,downloading:false};
  const service={state:()=>state,restore:async()=>{calls.push('restore');state.snapshot={items:[],syncedAt:1};},refreshCollections:async()=>{calls.push('collections');},sync:async()=>{calls.push('sync');if(hold)await hold;state.snapshot={items:[],syncedAt:time};},cancel:()=>{}};
  const v=view(service,{page,now:()=>time,canSync:()=>allowed,canDownload:()=>!appUpdating});
  return {...v,state,calls,page,intervals,time:value=>time=value,allow:value=>allowed=value,updating:value=>appUpdating=value,hold:promise=>hold=promise};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
test('Raindrop syncs on launch, visible returns after 15 seconds, every two minutes, and reconnection',async()=>{
  const v=scheduledView();await settle();assert.deepEqual(v.calls,['restore','collections','sync']);
  v.time(114999);v.document.visibilitychange();await settle();assert.equal(v.calls.filter(value=>value==='sync').length,1);
  v.time(115001);v.document.visibilitychange();await settle();assert.equal(v.calls.filter(value=>value==='sync').length,2);
  assert.equal(v.intervals.length,1);assert.equal(v.intervals[0].delay,120000);v.intervals[0].callback();await settle();assert.equal(v.calls.filter(value=>value==='sync').length,3);
  v.page.dispatchEvent(new Event('online'));await settle();assert.equal(v.calls.filter(value=>value==='sync').length,4);
  v.time(131000);const event=new Event('pageshow');event.persisted=true;v.page.dispatchEvent(event);await settle();assert.equal(v.calls.filter(value=>value==='sync').length,5);
});
test('automatic Raindrop refresh skips hidden, busy and duplicate work without touching the cached selection',async()=>{
  const v=scheduledView({paused:true});await settle();assert.equal(v.calls.includes('sync'),false);assert.ok(v.state.snapshot);
  v.allow(true);v.document.visibilityState='hidden';v.intervals[0].callback();await settle();assert.equal(v.calls.includes('sync'),false);
  v.document.visibilityState='visible';let release;v.hold(new Promise(resolve=>release=resolve));v.intervals[0].callback();await settle();
  v.page.dispatchEvent(new Event('online'));v.document.visibilitychange();await settle();assert.equal(v.calls.filter(value=>value==='sync').length,1);release();await settle();assert.equal(v.binding.working,false);
});

test('Raindrop launch keeps cached data offline and resumes account sync after reconnect or an app update',async()=>{
  const offline=scheduledView({online:false});await settle();assert.deepEqual(offline.calls,['restore']);assert.ok(offline.state.snapshot);
  offline.page.navigator.onLine=true;offline.page.dispatchEvent(new Event('online'));await settle();assert.deepEqual(offline.calls,['restore','collections','sync']);
  const updating=scheduledView({updating:true});await settle();assert.deepEqual(updating.calls,['restore']);updating.updating(false);updating.page.dispatchEvent(new Event('fieldnotes:update-state'));await settle();assert.deepEqual(updating.calls,['restore','collections','sync']);
  updating.state.collectionId='';updating.page.dispatchEvent(new Event('online'));await settle();assert.equal(updating.calls.filter(value=>value==='sync').length,1);
});
test('choosing an unsynced nested view enables subcollections and downloads the tree',async()=>{
  const f=fixture();await f.sync.connect('token');await f.sync.select('12');
  const sync=publishers(f,async()=>publisherResponse()),v=view(sync);await settle();f.setRows([bookmark(1,13)]);
  assert.equal(await v.binding.includeSubcollections(),true);assert.equal(sync.state().nested,true);assert.equal(sync.state().snapshot.items[0].collectionId,13);await v.binding.download();
});

test('Defuddle refreshes old parser articles in the background without discarding readable offline copies',async()=>{
  const f=fixture();await f.sync.connect('token');await f.sync.select('12');f.setRows([bookmark(1)]);await f.sync.sync();
  const old={content:'<p>Previously saved offline article.</p>',source:'publisher'};
  await f.cache.write({...f.saved,items:f.saved.items.map(item=>({...item,article:old}))});
  const sync=publishers(f,async()=>publisherResponse());await sync.restore();assert.equal((await sync.article(1)).content,old.content);
  await sync.downloadArticles();assert.equal(f.saved.items[0].article.parser,'defuddle');assert.equal(f.saved.items[0].article.parserVersion,'0.19.13');assert.match(f.saved.items[0].article.content,/full paragraph/);
  await f.cache.write({...f.saved,items:f.saved.items.map(item=>({...item,article:old}))});
  const blocked=publishers(f,async()=>{throw Error('CORS');});await blocked.restore();await blocked.downloadArticles();assert.equal(f.saved.items[0].article.content,old.content);assert.equal(f.saved.items[0].articleFailed,true);
});
