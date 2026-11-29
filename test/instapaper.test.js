import {test} from 'node:test';
import assert from 'node:assert/strict';
import {testInstapaperConnection,bindInstapaperTest} from '../public/instapaper.js';
import {createApp} from '../server.js';

test('v2 test sends only a read-only request to Instapaper and returns only a count',async()=>{
  const result=await testInstapaperConnection(' test-token ',{fetchImpl:async(url,options)=>{
    assert.equal(url,'https://www.instapaper.com/api/2/bookmarks?section=home&limit=1');
    assert.equal(options.method,'GET');assert.equal(options.headers.Authorization,'Bearer test-token');
    for(const [key,value] of Object.entries({credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'}))assert.equal(options[key],value);
    return Response.json({bookmarks:[{title:'Private article'}],total:12});
  }});
  assert.deepEqual(result,{total:12});
  assert.deepEqual(await testInstapaperConnection('token',{fetchImpl:async()=>Response.json({bookmarks:[],total:0})}),{total:0});
});
test('invalid tokens never leave the device',async()=>{
  for(const token of ['', 'Bearer token', 'a\nb', 'a'.repeat(4097),'é'])await assert.rejects(testInstapaperConnection(token,{fetchImpl:()=>assert.fail('network called')}),/Enter the access token/);
});
test('HTTP errors are actionable and never expose provider bodies or credentials',async()=>{
  for(const [status,message] of [[401,/Token rejected/],[403,/Access denied/],[429,/rate limiting/],[503,/HTTP 503/]]){
    await assert.rejects(testInstapaperConnection('secret',{fetchImpl:async()=>new Response('secret',{status})}),message);
  }
  await assert.rejects(testInstapaperConnection('secret',{fetchImpl:async()=>{throw Error('secret');}}),/CORS/);
  for(const body of ['not json','{}','{"bookmarks":[],"total":-1}'])await assert.rejects(testInstapaperConnection('secret',{fetchImpl:async()=>new Response(body)}),/response/);
});
function view(fetchImpl,timeoutMs){
  const nodes=new Map();
  const get=id=>{if(!nodes.has(id))nodes.set(id,{value:'',disabled:false,textContent:'',listeners:{},attributes:{},addEventListener(name,fn){this.listeners[name]=fn;},setAttribute(name,value){this.attributes[name]=value;},removeAttribute(name){delete this.attributes[name];}});return nodes.get(id);};
  const document={getElementById:get,addEventListener(name,fn){this[name]=fn;}};
  bindInstapaperTest({document,fetchImpl,timeoutMs});
  const submit=()=>get('instapaperTestForm').listeners.submit({preventDefault(){}});
  return {get,submit,document};
}
test('view prevents duplicate submissions, clears the token and supports retry',async()=>{
  let complete,calls=0;
  const v=view(()=>{calls++;return new Promise(resolve=>complete=resolve);});
  v.get('instapaperToken').value='secret';const pending=v.submit();
  await v.submit();assert.equal(calls,1);assert.equal(v.get('instapaperTest').disabled,true);
  complete(Response.json({bookmarks:[],total:0}));await pending;
  assert.match(v.get('instapaperStatus').textContent,/Test passed/);assert.equal(v.get('instapaperToken').value,'');assert.equal(v.get('instapaperTest').disabled,false);
  v.get('instapaperToken').value='secret';const next=v.submit();complete(new Response('',{status:401}));await next;
  assert.match(v.get('instapaperStatus').textContent,/Token rejected/);assert.equal(v.get('instapaperToken').value,'');
});
test('clear, closing Settings, and hiding the app cancel requests and ignore late results',async()=>{
  for(const action of ['clear','close','hide']){
    let complete,signal;
    const v=view(async(url,options)=>{signal=options.signal;return new Promise(resolve=>complete=resolve);});
    v.get('instapaperToken').value='secret';const pending=v.submit();
    if(action==='clear')v.get('instapaperClear').listeners.click();
    if(action==='close')v.get('settings').listeners.close();
    if(action==='hide'){v.document.visibilityState='hidden';v.document.visibilitychange();}
    assert.equal(signal.aborted,true);assert.equal(v.get('instapaperToken').value,'');
    complete(Response.json({bookmarks:[],total:1}));await pending;
    assert.doesNotMatch(v.get('instapaperStatus').textContent,/Test passed/);
  }
});
test('timeout clears credentials and lets the user retry',async()=>{
  const v=view(async(url,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason))),5);
  v.get('instapaperToken').value='secret';await v.submit();
  assert.match(v.get('instapaperStatus').textContent,/timed out/);assert.equal(v.get('instapaperToken').value,'');assert.equal(v.get('instapaperTest').disabled,false);
});
test('static hosting serves the module and permits the fixed Instapaper origin',async()=>{
  const server=createApp();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const base='http://127.0.0.1:'+server.address().port;
    const response=await fetch(base+'/instapaper.js');assert.equal(response.status,200);
    assert.match(response.headers.get('content-security-policy'),/connect-src [^;]*https:\/\/www.instapaper.com/);
    const html=await (await fetch(base)).text();assert.match(html,/id="instapaperTestForm"/);assert.match(html,/connect-src [^;]*https:\/\/www.instapaper.com/);
    assert.match(await (await fetch(base+'/sw.js')).text(),/'instapaper.js'/);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
