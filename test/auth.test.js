import {test} from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {createAuth,parseReturn,requestSignal} from '../public/auth.js';
const baseUrl='https://erinschief.github.io/newsblur-swipe-reader/public/';
function setup(){
  const data=new Map(),requests=[];let time=1000000,handler=async()=>new Response(JSON.stringify({access_token:'device-access',refresh_token:'device-refresh',token_type:'Bearer',expires_in:3600}),{status:200});
  const storage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
  const auth=createAuth({storage,baseUrl,cryptoImpl:webcrypto,now:()=>time,fetchImpl:async(url,options)=>{requests.push({url,options});return handler(url,options);}});
  return {auth,data,requests,setHandler:h=>handler=h,tick:ms=>time+=ms};
}
async function login(s){s.auth.setClientId('public-client');const url=new URL(await s.auth.begin());await s.auth.finish('#'+new URLSearchParams({code:'one-time-code',state:url.searchParams.get('state')}));return url;}
test('authorization uses S256, random state, public client and fragment callback',async()=>{
  const s=setup();s.auth.setClientId('public-client');const u=new URL(await s.auth.begin());
  assert.equal(u.origin,'https://www.newsblur.com');assert.equal(u.pathname,'/oauth/authorize');assert.equal(u.searchParams.get('response_mode'),'fragment');assert.equal(u.searchParams.get('code_challenge_method'),'S256');assert.equal(u.searchParams.get('redirect_uri'),baseUrl+'oauth-callback.html');assert.equal(u.searchParams.get('scope'),'read write');
  const pending=JSON.parse(s.data.get('fieldnotes.oauth.pending'));
  const expected=Buffer.from(await webcrypto.subtle.digest('SHA-256',new TextEncoder().encode(pending.verifier))).toString('base64url');
  assert.equal(u.searchParams.get('code_challenge'),expected);assert.equal(u.searchParams.has('code_verifier'),false);assert.equal(u.searchParams.has('client_secret'),false);
  const u2=new URL(await s.auth.begin());assert.notEqual(u.searchParams.get('state'),u2.searchParams.get('state'));
});
test('invalid state and expired returns cannot exchange a code',async()=>{
  const s=setup();s.auth.setClientId('public-client');const u=new URL(await s.auth.begin());
  await assert.rejects(s.auth.finish('code=foo&state=wrong'),/does not match/);s.tick(600001);
  await assert.rejects(s.auth.finish('code=foo&state='+u.searchParams.get('state')),/does not match/);assert.equal(s.requests.length,0);
});
test('token exchange stores tokens locally and sends verifier only to NewsBlur POST body',async()=>{
  const s=setup();await login(s);assert.equal(s.auth.hasSession(),true);assert.equal(s.auth.hasPending(),false);
  const {url,options}=s.requests[0];assert.equal(url,'https://www.newsblur.com/oauth/token');assert.equal(options.credentials,'omit');assert.equal(options.body.get('grant_type'),'authorization_code');assert.ok(options.body.get('code_verifier'));assert.equal(options.body.has('client_secret'),false);assert.equal(options.cache,'no-store');
  s.setHandler(async()=>new Response('{}'));await s.auth.request('https://www.newsblur.com/reader/feeds');const req=s.requests.at(-1);assert.equal(req.options.headers.Authorization,'Bearer device-access');assert.equal(req.options.credentials,'omit');
  await assert.rejects(s.auth.request('https://evil.example/steal'),/Refusing/);
});
test('refresh runs once for concurrent expired requests and rotates local tokens',async()=>{
  const s=setup();await login(s);s.tick(3600000);
  s.setHandler(async(url)=>url.endsWith('/oauth/token')?new Response(JSON.stringify({access_token:'rotated',refresh_token:'rotated-refresh',token_type:'Bearer',expires_in:3600})):new Response('{}'));
  await Promise.all([s.auth.request('https://www.newsblur.com/reader/feeds'),s.auth.request('https://www.newsblur.com/reader/feed/1')]);
  const refresh=s.requests.filter(r=>r.options.body?.get('grant_type')==='refresh_token');assert.equal(refresh.length,1);assert.equal(refresh[0].options.body.get('refresh_token'),'device-refresh');assert.equal(JSON.parse(s.data.get('fieldnotes.oauth.tokens')).refreshToken,'rotated-refresh');
});
test('401 refreshes and retries once; 403 never creates a refresh loop',async()=>{
  const s=setup();await login(s);let apiCalls=0;
  s.setHandler(async url=>url.endsWith('/oauth/token')?new Response(JSON.stringify({access_token:'new',token_type:'Bearer',expires_in:3600})):new Response('{}',{status:++apiCalls===1?401:403}));
  const r=await s.auth.request('https://www.newsblur.com/reader/feeds');assert.equal(r.status,403);assert.equal(apiCalls,2);
});
test('disconnect clears local secrets even if NewsBlur cannot revoke',async()=>{
  const s=setup();await login(s);s.setHandler(async()=>{throw Error('offline');});await assert.rejects(s.auth.disconnect(),/Local sign-in was cleared/);assert.equal(s.auth.hasSession(),false);assert.equal(s.auth.hasPending(),false);assert.equal(s.auth.getClientId(),'public-client');
});
test('a refresh finishing after disconnect cannot restore local login',async()=>{
  const s=setup();await login(s);s.tick(3600000);let finish;
  s.setHandler(async url=>url.endsWith('/oauth/token')?new Promise(resolve=>finish=resolve):new Response('{}'));
  const request=s.auth.request('https://www.newsblur.com/reader/feeds');await Promise.resolve();await s.auth.disconnect();finish(new Response(JSON.stringify({access_token:'late',token_type:'Bearer',expires_in:3600})));await assert.rejects(request,/cancelled/);assert.equal(s.auth.hasSession(),false);
});
test('portable return accepts fragments and rejects query-only or implicit tokens',()=>{
  assert.deepEqual(parseReturn(baseUrl+'oauth-callback.html#code=one&state=two'),{code:'one',state:'two'});assert.deepEqual(parseReturn('code=one&state=two'),{code:'one',state:'two'});
  assert.throws(()=>parseReturn(baseUrl+'oauth-callback.html?code=one&state=two'),/fragment/);assert.throws(()=>parseReturn('#access_token=secret&state=x'),/Unexpected token/);assert.throws(()=>parseReturn('#error=access_denied'),/cancelled/);
});
test('storage failure prevents authorization redirect',async()=>{
  const auth=createAuth({storage:{getItem:()=>null,removeItem:()=>{},setItem:()=>{throw Error('blocked');}},cryptoImpl:webcrypto,baseUrl});assert.throws(()=>auth.setClientId('public-client'),/local website storage/);await assert.rejects(auth.begin(),/client ID/);
});
test('expired authorization grants clear pending secrets and do not save tokens',async()=>{
  const s=setup();s.auth.setClientId('public-client');const u=new URL(await s.auth.begin());s.setHandler(async()=>new Response('{"error":"invalid_grant"}',{status:400}));await assert.rejects(s.auth.finish('code=expired&state='+u.searchParams.get('state')),/expired/);assert.equal(s.auth.hasSession(),false);assert.equal(s.auth.hasPending(),false);
});
test('disconnect revokes both tokens only at NewsBlur using form POSTs',async()=>{
  const s=setup();await login(s);s.setHandler(async()=>new Response(''));await s.auth.disconnect();const revoke=s.requests.filter(r=>r.url.includes('revoke_token'));
  assert.equal(revoke.length,2);for(const {url,options}of revoke){assert.equal(new URL(url).origin,'https://www.newsblur.com');assert.equal(options.method,'POST');assert.equal(options.credentials,'omit');assert.equal(options.body.get('client_id'),'public-client');assert.equal(options.body.has('client_secret'),false);}assert.equal(s.auth.hasSession(),false);
});
test('a Safari callback can detect an unrelated local sign-in and offer handoff',async()=>{
  const s=setup();s.auth.setClientId('public-client');const u=new URL(await s.auth.begin());assert.equal(s.auth.hasPending(u.searchParams.get('state')),true);assert.equal(s.auth.hasPending('another-installed-app-state'),false);
  assert.throws(()=>parseReturn('code=a&code=b&state=c'),/valid/);
});


test('article cancellation composes with the request deadline and works without native AbortSignal.any',()=>{
  const caller=new AbortController(),deadline=new AbortController(),signal=requestSignal(caller.signal,deadline.signal);caller.abort();assert.equal(signal.aborted,true);
  const any=AbortSignal.any;try{AbortSignal.any=undefined;for(const source of ['caller','deadline']){const caller=new AbortController(),deadline=new AbortController(),signal=requestSignal(caller.signal,deadline.signal);({caller,deadline})[source].abort();assert.equal(signal.aborted,true);}}finally{AbortSignal.any=any;}
});


test('authorized NewsBlur reads retain caller cancellation and reject pre-cancelled requests without fetching',async()=>{
  const s=setup();await login(s);let started;const ready=new Promise(resolve=>started=resolve);
  s.setHandler((url,options)=>new Promise((resolve,reject)=>{started();options.signal.addEventListener('abort',()=>reject(options.signal.reason),{once:true});}));
  const controller=new AbortController(),pending=s.auth.request('https://www.newsblur.com/reader/feeds',{signal:controller.signal});await ready;controller.abort();await assert.rejects(pending,{name:'AbortError'});const count=s.requests.length;await assert.rejects(s.auth.request('https://www.newsblur.com/reader/feeds',{signal:controller.signal}),{name:'AbortError'});assert.equal(s.requests.length,count);
});
