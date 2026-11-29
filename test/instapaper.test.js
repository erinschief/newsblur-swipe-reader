import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createApp} from '../server.js';
import {createInstapaperBackend,encryptedStore} from '../server/instapaper.js';
import {createInstapaperAuth,parseInstapaperReturn} from '../public/instapaper-auth.js';
import {bindInstapaper} from '../public/instapaper.js';
const origin='https://reader.example';
const storage=()=>{const values=new Map();return {values,getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};};
async function fixture(run){
  const directory=await mkdtemp(join(tmpdir(),'ondeck-instapaper-')),path=join(directory,'private.enc');
  const key=randomBytes(32).toString('base64'),calls=[];let handler,clock=Date.now();
  const server=createApp({instapaper:(...args)=>handler(...args)});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const backend='http://localhost:'+server.address().port;
  const env={INSTAPAPER_CLIENT_ID:'client-id',INSTAPAPER_CLIENT_SECRET:'client-secret',INSTAPAPER_BACKEND_ORIGIN:backend,INSTAPAPER_APP_URL:origin+'/reader/',INSTAPAPER_STORE_KEY:key,INSTAPAPER_STORE_PATH:path};
  let providerError=0;
  const fetchImpl=async(url,options)=>{
    calls.push({url,options});
    assert.equal(new URL(url).origin,'https://www.instapaper.com');
    assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');
    if(url.endsWith('/oauth2/token'))return Response.json({access_token:'provider-secret-token',token_type:'Bearer',user:{username:'owner@example.com'}});
    assert.equal(options.headers.Authorization,'Bearer provider-secret-token');
    return providerError?new Response('sensitive-provider-error',{status:providerError}):Response.json({bookmarks:[{title:'First bookmark',url:'https://example.com/article',private:'never expose'}],total:1});
  };
  const configure=()=>handler=createInstapaperBackend({env,fetchImpl,now:()=>clock});configure();
  const request=(route,options={})=>fetch(backend+'/api/instapaper/'+route,{...options,headers:{Origin:origin,...options.headers},redirect:'manual'});
  const clientStorage=storage(),client=createInstapaperAuth({storage:clientStorage,backendOrigin:backend,fetchImpl:(url,options)=>fetch(url,{...options,headers:{Origin:origin,...options.headers}}),now:()=>clock});
  const callback=async authorize=>request('callback?'+new URLSearchParams({state:new URL(authorize).searchParams.get('state'),code:'provider-code'}));
  try{await run({client,clientStorage,request,backend,env,calls,callback,path,key,configure,advance:ms=>clock+=ms,providerError:value=>providerError=value});}
  finally{await new Promise(resolve=>server.close(resolve));await rm(directory,{recursive:true,force:true});}
}

test('external sign-in, callback, device-bound exchange and bookmark pull survive backend restart',async()=>fixture(async f=>{
  const destination=await f.client.begin(),url=new URL(destination);
  assert.equal(url.origin,'https://www.instapaper.com');assert.equal(url.pathname,'/oauth2/authorize');
  assert.equal(url.searchParams.get('redirect_uri'),f.backend+'/api/instapaper/callback');
  assert.equal(url.searchParams.has('client_secret'),false);assert.equal(f.client.hasSession(),false);
  const callback=await f.callback(destination);assert.equal(callback.status,303);
  const location=callback.headers.get('location');assert.equal(new URL(location).origin,origin);assert.equal(new URL(location).pathname,'/reader/instapaper-callback.html');
  assert.doesNotMatch(location,/provider-secret|client-secret|provider-code/);
  const tokenRequest=f.calls[0].options.body;
  assert.equal(tokenRequest.get('client_secret'),'client-secret');assert.equal(tokenRequest.get('code'),'provider-code');
  assert.equal(tokenRequest.get('redirect_uri'),url.searchParams.get('redirect_uri'));
  f.configure();await f.client.finish(location);assert.equal(f.client.hasSession(),true);
  const stored=[...f.clientStorage.values.values()].join('');assert.doesNotMatch(stored,/provider-secret|client-secret/);
  f.configure();assert.deepEqual(await f.client.bookmarks(),{username:'owner@example.com',total:1,bookmarks:[{title:'First bookmark',url:'https://example.com/article'}]});
  const bytes=await readFile(f.path);assert.equal(bytes.includes(Buffer.from('provider-secret-token')),false);
  assert.equal(bytes.includes(Buffer.from('owner@example.com')),false);
  await f.client.disconnect();assert.equal(f.client.hasSession(),false);
}));

test('callback state is single-use and an attacker cannot redeem another device return code',async()=>fixture(async f=>{
  const destination=await f.client.begin(),response=await f.callback(destination),location=response.headers.get('location');
  assert.equal((await f.callback(destination)).status,400);
  const code=parseInstapaperReturn(location).code;
  const wrong=await f.request('exchange',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,verifier:'a'.repeat(43)})});
  assert.equal(wrong.status,400);
  await f.client.finish(location);await assert.rejects(f.client.finish(location),/where you started/);
  const stolen=storage();const other=createInstapaperAuth({storage:stolen,backendOrigin:f.backend});
  await assert.rejects(other.finish(location),/where you started/);
}));

test('expired, cancelled and malformed returns cannot establish a session',async()=>fixture(async f=>{
  const destination=await f.client.begin(),state=new URL(destination).searchParams.get('state');
  assert.equal((await f.request('callback?state=wrong&code=x')).status,400);assert.equal(f.calls.length,0);
  const cancelled=await f.request('callback?'+new URLSearchParams({state,error:'access_denied'}));
  await assert.rejects(f.client.finish(cancelled.headers.get('location')),/cancelled/);
  const next=await f.client.begin();f.advance(600001);assert.equal((await f.callback(next)).status,400);
}));

test('only the configured app origin may start, exchange, or disconnect; sessions are required to pull',async()=>fixture(async f=>{
  const forbidden=await f.request('start',{method:'POST',headers:{Origin:'https://evil.example','Content-Type':'application/json'},body:'{}'});
  assert.equal(forbidden.status,403);assert.equal(forbidden.headers.has('access-control-allow-origin'),false);
  assert.equal((await f.request('bookmarks')).status,401);
  const preflight=await f.request('exchange',{method:'OPTIONS'});assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get('access-control-allow-origin'),origin);assert.equal(preflight.headers.has('access-control-allow-credentials'),false);
  assert.equal((await f.request('start',{method:'GET'})).status,404);
  const start=await f.request('start',{method:'POST',headers:{'Content-Type':'text/plain'},body:'{}'});assert.equal(start.status,415);
  const destination=await f.client.begin(),callback=await f.callback(destination);await f.client.finish(callback.headers.get('location'));
  const session=JSON.parse(f.clientStorage.getItem('fieldnotes.instapaper.session')).session;
  await f.client.disconnect();assert.equal((await f.request('bookmarks',{headers:{Authorization:'Bearer '+session}})).status,401);
}));

test('provider authorization failure clears local and backend sessions without exposing response bodies',async()=>fixture(async f=>{
  const destination=await f.client.begin(),callback=await f.callback(destination);await f.client.finish(callback.headers.get('location'));
  f.providerError(401);await assert.rejects(f.client.bookmarks(),/Reconnect/);assert.equal(f.client.hasSession(),false);
}));

test('backend outage and blocked storage do not claim a successful connection',async()=>{
  const s=storage(),backendOrigin='https://backend.example';
  const client=createInstapaperAuth({storage:s,backendOrigin,fetchImpl:async()=>{throw Error('private-error');}});
  await assert.rejects(client.begin(),/connection service/);assert.equal(client.hasSession(),false);
  const blocked=createInstapaperAuth({backendOrigin,storage:{getItem:()=>null,setItem:()=>{throw Error();}},fetchImpl:()=>assert.fail('network called')});
  await assert.rejects(blocked.begin(),/local website storage/);
  const unconfigured=createInstapaperAuth({storage:s});await assert.rejects(unconfigured.begin(),/hosting/);
  for(const backendOrigin of ['https://evil.example/path','http://evil.example','https://user:pass@evil.example'])assert.throws(()=>createInstapaperAuth({storage:s,backendOrigin}),/origin/);
});

test('corrupt encrypted storage fails closed and key validation is explicit',async()=>{
  assert.throws(()=>encryptedStore('/tmp/unused','short'),/32-byte/);
  await fixture(async f=>{
    await f.client.begin();
    const wrong=encryptedStore(f.path,randomBytes(32).toString('base64'));await assert.rejects(wrong(()=>{}));
    // The original key still reads the unchanged encrypted file.
    assert.ok(await encryptedStore(f.path,f.key)(rows=>Object.keys(rows).length));
  });
});

test('return parser refuses tokens, duplicate fields and query callbacks',()=>{
  const state='a'.repeat(43),code='b'.repeat(43);
  assert.deepEqual(parseInstapaperReturn('code='+code+'&state='+state),{code,state});
  for(const value of ['https://reader.example/callback?code=x','code='+code+'&state='+state+'&state='+state,'access_token=secret&state='+state,'session=secret&state='+state])assert.throws(()=>parseInstapaperReturn(value));
});

test('connection view shows pulled titles as text and clears them when disconnected',async()=>{
  const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',children:[],replaceChildren(){this.children=[];},append(node){this.children.push(node);}});return nodes.get(id);};
  let connected=false;
  const document={getElementById:get,createElement:()=>({})};
  const auth={hasSession:()=>connected,configured:()=>true,username:()=>'owner',begin:async()=>'https://www.instapaper.com/oauth2/authorize',finish:async()=>connected=true,disconnect:async()=>connected=false,bookmarks:async()=>({total:1,bookmarks:[{title:'<script>private title</script>'}]})};
  let destination;bindInstapaper({document,storage:storage(),navigate:url=>destination=url,auth});
  await get('instapaperAccount').onclick();assert.equal(destination,'https://www.instapaper.com/oauth2/authorize');
  get('instapaperPastedCode').value='return-code';await get('instapaperReturnForm').onsubmit({preventDefault(){}});
  assert.equal(get('instapaperPastedCode').value,'');assert.match(get('instapaperStatus').textContent,/Connected/);
  assert.equal(get('instapaperBookmarks').children[0].textContent,'<script>private title</script>');
  await get('instapaperAccount').onclick();assert.equal(get('instapaperBookmarks').children.length,0);assert.equal(connected,false);
});

test('disconnect while finishing sign-in cannot restore a device session',async()=>{
  const s=storage(),state='a'.repeat(43),backendOrigin='https://backend.example';let complete;
  s.setItem('fieldnotes.instapaper.pending',JSON.stringify({backend:backendOrigin,state,verifier:'v'.repeat(43),createdAt:Date.now()}));
  const client=createInstapaperAuth({storage:s,backendOrigin,fetchImpl:()=>new Promise(resolve=>complete=resolve)});
  const finishing=client.finish('state='+state+'&code='+'c'.repeat(43));
  await client.disconnect();complete(Response.json({session:'s'.repeat(43),username:'owner'}));
  await assert.rejects(finishing,/cancelled/);assert.equal(client.hasSession(),false);
});

test('client follows only the fixed Instapaper sign-in destination',async()=>{
  for(const destination of ['https://evil.example/oauth2/authorize','https://www.instapaper.com/other','https://user:secret@www.instapaper.com/oauth2/authorize']){
    const client=createInstapaperAuth({storage:storage(),backendOrigin:'https://backend.example',fetchImpl:async()=>Response.json({authorizeUrl:destination})});
    await assert.rejects(client.begin(),/destination/);
  }
});

test('static server serves callback assets and an unconfigured backend fails closed',async()=>{
  const server=createApp();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const base='http://127.0.0.1:'+server.address().port;
    for(const asset of ['instapaper.js','instapaper-auth.js','instapaper-config.js','instapaper-callback.js','instapaper-callback.html'])assert.equal((await fetch(base+'/'+asset)).status,200);
    const response=await fetch(base+'/api/instapaper/start',{method:'POST'});assert.equal(response.status,503);assert.match((await response.json()).error,/configuration/);
    assert.equal((await fetch(base+'/.instapaper-data/private.enc')).status,404);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
