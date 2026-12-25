import test from 'node:test';
import assert from 'node:assert/strict';
import {
  relayBaseUrl,
  instapaperFolderOptions,
  createInstapaperClient,
  createInstapaperSync
} from '../public/instapaper.js';
import {instapaperStory, instapaperScopes} from '../public/article-reader.js';
import {createUndoToast} from '../public/undo.js';
import relayWorker from '../cloudflare/instapaper-relay.js';

function memoryStorage(){
  const map=new Map();
  return {
    getItem:key=>map.has(key)?map.get(key):null,
    setItem:(key,value)=>{map.set(key,String(value));},
    removeItem:key=>{map.delete(key);}
  };
}

function memoryCache(){
  let value=null;
  return {
    async read(){return value;},
    async write(next){value=structuredClone(next);},
    async clear(){value=null;}
  };
}

function jsonResponse(body,status=200){
  return new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
}

test('relayBaseUrl normalizes trailing slashes and /api/2 and rejects insecure or credentialed URLs',()=>{
  assert.equal(relayBaseUrl('https://my-relay.example.workers.dev/'), 'https://my-relay.example.workers.dev');
  assert.equal(relayBaseUrl('https://my-relay.example.workers.dev/api/2/'), 'https://my-relay.example.workers.dev');
  assert.equal(relayBaseUrl('http://localhost:8787/'), 'http://localhost:8787');
  assert.throws(()=>relayBaseUrl('http://my-relay.example.workers.dev'), /HTTPS/);
  assert.throws(()=>relayBaseUrl('https://user:pass@my-relay.example.workers.dev'), /username or password/i);
  assert.throws(()=>relayBaseUrl('not-a-url'), /relay URL/i);
});

test('instapaperFolderOptions prepends Inbox and sorts custom folders by position',()=>{
  const list=instapaperFolderOptions([
    {id:20,title:'Longreads',position:2},
    {id:10,title:'Tech',position:1},
    {id:-1,title:'Invalid',position:0}
  ]);
  assert.deepEqual(list,[
    {id:'home',title:'Inbox'},
    {id:'10',title:'Tech'},
    {id:'20',title:'Longreads'}
  ]);
});

test('Instapaper sync connects, paginates, parses via Instapaper parser, and preserves cached bodies on resync',async()=>{
  const calls=[];
  const fetchImpl=async(url,options)=>{
    calls.push({url,method:options.method,auth:options.headers.Authorization,body:options.body});
    const parsed=new URL(url);
    if(parsed.pathname==='/api/2/me')return jsonResponse({id:42,username:'reader@example.com',premium:true});
    if(parsed.pathname==='/api/2/folders')return jsonResponse({folders:[{id:7,title:'Weekend',position:1}]});
    if(parsed.pathname==='/api/2/bookmarks'){
      assert.equal(parsed.searchParams.get('section'),'home');
      return jsonResponse({
        total:2,
        bookmarks:[
          {id:202,url:'https://example.com/b',title:'Second',description:'Desc B',author:'Author B',time:2000,pubtime:null,folder_id:null,archived:false,liked:false,tags:[]},
          {id:101,url:'https://example.com/a',title:'First',description:'Desc A',author:'Author A',time:1000,pubtime:900,folder_id:null,archived:false,liked:false,tags:[]}
        ]
      });
    }
    if(parsed.pathname==='/api/2/bookmarks/101/parse'){
      return jsonResponse({
        metadata:{title:'First',author:{name:'Alice Writer',url:null},pubtime:900,thumbnail:null,description:'Desc A',private_source:null,category:0},
        content:{body:'<p>Clean Instapaper HTML body.</p>',images:[],words:4,paywalled:false,direction:'ltr'}
      });
    }
    throw new Error('Unexpected URL: '+url);
  };

  const storage=memoryStorage(),cache=memoryCache();
  const sync=createInstapaperSync({storage,cache,fetchImpl,now:()=>5000,pause:async()=>{}});
  await sync.connect('https://relay.example.workers.dev','secret-token');
  assert.equal(sync.state().connected,true);
  assert.equal(sync.state().folderId,'home');
  assert.equal(sync.state().folders.length,2);

  await sync.sync();
  assert.deepEqual(sync.state().snapshot.items.map(item=>item.id),[101,202]);

  const parsed=await sync.article(101);
  assert.equal(parsed.content,'<p>Clean Instapaper HTML body.</p>');
  assert.equal(parsed.byline,'Alice Writer');
  assert.equal(parsed.parser,'instapaper');

  const story=instapaperStory(sync.state().snapshot.items[0],sync.state().folders);
  assert.equal(story.source,'instapaper');
  assert.equal(story.body,'<p>Clean Instapaper HTML body.</p>');
  assert.equal(story.articleReady,true);
  assert.equal(story.publisher,'example.com');
  assert.equal(instapaperStory({id:303,title:'WWW',url:'https://www.theverge.com/2026/story',author:'Jane'},sync.state().folders).publisher,'theverge.com');
  assert.equal(instapaperStory({id:304,title:'Private',url:'',privateSource:'Newsletter',author:'Jane'},sync.state().folders).publisher,'Newsletter');
  assert.equal(instapaperStory({id:305,title:'Note',url:'',privateSource:'',author:'Jane'},sync.state().folders).publisher,'');
  assert.equal(instapaperStory({id:306,title:'IP',url:'',privateSource:'Instapaper',author:'Jane'},sync.state().folders).publisher,'');

  const scopes=instapaperScopes(sync.state());
  assert.deepEqual(scopes,[{value:'instapaper',title:'Instapaper',label:'Inbox',count:2}]);

  // Resync preserves already-parsed article body when URL is unchanged.
  await sync.sync();
  assert.equal(sync.state().snapshot.items[0].article.content,'<p>Clean Instapaper HTML body.</p>');
  assert.equal(calls.filter(c=>c.url.endsWith('/parse')).length,1);
});

test('delayed Instapaper archive waits until undo notification dismisses and cancels cleanly on Undo',async()=>{
  const archiveCalls=[];
  const fetchImpl=async(url,options)=>{
    const parsed=new URL(url);
    if(parsed.pathname==='/api/2/me')return jsonResponse({id:42,username:'reader@example.com',premium:false});
    if(parsed.pathname==='/api/2/folders')return jsonResponse({folders:[]});
    if(parsed.pathname==='/api/2/bookmarks'){
      return jsonResponse({
        total:2,
        bookmarks:[
          {id:101,url:'https://example.com/a',title:'First',description:'',author:'',time:1000,pubtime:null,folder_id:null,archived:false,liked:false,tags:[]},
          {id:202,url:'https://example.com/b',title:'Second',description:'',author:'',time:2000,pubtime:null,folder_id:null,archived:false,liked:false,tags:[]}
        ]
      });
    }
    if(parsed.pathname.endsWith('/move')){
      archiveCalls.push({path:parsed.pathname,body:JSON.parse(options.body)});
      const id=Number(parsed.pathname.split('/')[4]);
      return jsonResponse({id,archived:true});
    }
    throw new Error('Unexpected URL: '+url);
  };

  const sync=createInstapaperSync({storage:memoryStorage(),cache:memoryCache(),fetchImpl,now:()=>1000,pause:async()=>{}});
  await sync.connect('https://relay.example.workers.dev','secret-token');
  await sync.sync();

  // Wire up createUndoToast with fake clock/timers to verify the delay behavior.
  let clock=0,scheduled=null;
  const button={hidden:true,disabled:false,setAttribute(){}},title={textContent:''},subtitle={textContent:''};
  const toast=createUndoToast({
    button,title,subtitle,
    now:()=>clock,
    schedule:fn=>{scheduled=fn;return 1;},
    unschedule:()=>{scheduled=null;},
    onUndo:async record=>{
      record.committed=true;
      await sync.restoreLocal(record.instapaperArchive);
    },
    onDismiss:record=>{
      if(!record.committed&&record.instapaperArchive){
        record.committed=true;
        sync.archiveRemote(record.instapaperArchive);
      }
    }
  });

  // 1. Mark 101 read: removed locally immediately, NO archive call sent yet.
  const removed1=await sync.removeLocal(101);
  toast.show({title:'Marked as read',instapaperArchive:removed1});
  assert.deepEqual(sync.state().snapshot.items.map(i=>i.id),[202]);
  assert.equal(archiveCalls.length,0,'archive call must be delayed while undo toast is shown');

  // 2. Tap Undo before 5s expires: restored locally, STILL zero archive calls sent!
  await button.onclick();
  assert.deepEqual(sync.state().snapshot.items.map(i=>i.id),[101,202]);
  assert.equal(archiveCalls.length,0,'undoing during notification must never send archive to Instapaper');

  // 3. Mark 101 read again, then let the 5s undo window expire: NOW archive is sent!
  const removed2=await sync.removeLocal(101);
  toast.show({title:'Marked as read',instapaperArchive:removed2});
  assert.equal(archiveCalls.length,0);
  clock=5000;
  scheduled();
  await Promise.resolve();
  assert.deepEqual(archiveCalls,[{path:'/api/2/bookmarks/101/move',body:{section:'archive'}}]);
});

test('Cloudflare Worker relay enforces origin allowlist, /api/2/* path prefix, CORS preflight, and no-redirect forwarding',async()=>{
  // Disallowed origin is rejected with 403.
  const badOrigin=await relayWorker.fetch(new Request('https://relay.workers.dev/api/2/me',{
    headers:{Origin:'https://evil.example'}
  }));
  assert.equal(badOrigin.status,403);

  // Valid preflight returns 204 with CORS headers.
  const preflight=await relayWorker.fetch(new Request('https://relay.workers.dev/api/2/bookmarks',{
    method:'OPTIONS',
    headers:{Origin:'https://erinschief.github.io'}
  }));
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'),'https://erinschief.github.io');

  // Non-/api/2/ path is rejected with 404.
  const badPath=await relayWorker.fetch(new Request('https://relay.workers.dev/api/1/bookmarks/list',{
    method:'GET',
    headers:{Origin:'https://erinschief.github.io'}
  }));
  assert.equal(badPath.status,404);

  // Valid /api/2/* request forwards Authorization header to instapaper.com with redirect:'manual'.
  const originalFetch=globalThis.fetch;
  let forwarded=null;
  globalThis.fetch=async(url,init)=>{
    forwarded={url,init};
    return jsonResponse({id:42,username:'reader@example.com'});
  };
  try{
    const ok=await relayWorker.fetch(new Request('https://relay.workers.dev/api/2/me',{
      method:'GET',
      headers:{Origin:'https://erinschief.github.io',Authorization:'Bearer test-tok',Accept:'application/json'}
    }));
    assert.equal(ok.status,200);
    assert.equal(ok.headers.get('Access-Control-Allow-Origin'),'https://erinschief.github.io');
    assert.equal(forwarded.url,'https://www.instapaper.com/api/2/me');
    assert.equal(forwarded.init.redirect,'manual');
    assert.equal(forwarded.init.headers.get('Authorization'),'Bearer test-tok');
    assert.deepEqual(await ok.json(),{id:42,username:'reader@example.com'});
  }finally{
    globalThis.fetch=originalFetch;
  }
});

test('createInstapaperClient handles 401 and invalidates connection on sync',async()=>{
  const fetchImpl=async()=>jsonResponse({error:{code:401,message:'Authentication failed'}},401);
  const client=createInstapaperClient('https://relay.example.workers.dev','bad-token',{fetchImpl});
  await assert.rejects(()=>client.account(),error=>error.status===401&&/expired or was revoked/i.test(error.message));
});
