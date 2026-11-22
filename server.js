import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const sessions = new Map();
const root = fileURLToPath(new URL('./public/', import.meta.url));
const origin = 'https://www.newsblur.com';
async function upstream(path, cookie, fields) {
  const r = await fetch(origin + path, {method: fields ? 'POST':'GET', headers:{...(cookie?{cookie}:{}),...(fields?{'Content-Type':'application/x-www-form-urlencoded'}:{})}, body:fields ? new URLSearchParams(fields):undefined, signal:AbortSignal.timeout(20000), redirect:'error'});
  if(!r.ok) throw Object.assign(new Error('NewsBlur request failed'),{status:r.status===403?401:502});
  return {data:await r.json(),cookies:r.headers.getSetCookie()};
}
export function createApp(){return http.createServer(async(req,res)=>{
  const url = new URL(req.url,'http://localhost');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' https: data:; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  const json=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
  try {
    if(url.pathname.startsWith('/api/')){
      if(req.method==='POST' && (req.headers['sec-fetch-site']==='cross-site' || (req.headers.origin && new URL(req.headers.origin).host!==req.headers.host))) return json(403,{error:'Invalid origin'});
      let body={};
      if(req.method==='POST'){let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>16000)return json(413,{error:'Request too large'});}body=JSON.parse(raw||'{}');}
      const sid=req.headers.cookie?.match(/(?:^|; )reader=([a-f0-9]+)/)?.[1];
      let session=sessions.get(sid);
      if(session && session.expires<Date.now()){sessions.delete(sid);session=null;}
      if(url.pathname==='/api/login' && req.method==='POST'){
        const {data,cookies}=await upstream('/api/login',null,{username:body.username||'',password:body.password||''});
        if(data.code!==1) return json(401,{error:'NewsBlur login failed. Check your credentials.'});
        const id=randomBytes(32).toString('hex');
        sessions.set(id,{cookie:cookies.map(c=>c.split(';')[0]).join('; '),expires:Date.now()+86400000});
        res.setHeader('Set-Cookie',`reader=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400${process.env.COOKIE_SECURE==='true'?'; Secure':''}`);
        return json(200,{ok:true});
      }
      if(url.pathname==='/api/logout' && req.method==='POST'){sessions.delete(sid);res.setHeader('Set-Cookie','reader=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');return json(200,{ok:true});}
      if(!session)return json(401,{error:'Connect your NewsBlur account.'});
      let result;
      if(url.pathname==='/api/feeds' && req.method==='GET')result=await upstream('/reader/feeds',session.cookie);
      else if(url.pathname==='/api/stories' && req.method==='GET'){
        const q=new URLSearchParams({read_filter:'unread',order:'oldest',include_hidden:'true',page:url.searchParams.get('page')||'1'});
        const feeds=url.searchParams.getAll('feed');
        if(feeds.length===1) result=await upstream('/reader/feed/'+encodeURIComponent(feeds[0])+'?'+q,session.cookie);
        else {feeds.forEach(f=>q.append('feeds',f));result=await upstream('/reader/river_stories?'+q,session.cookie);}
      }else if(url.pathname==='/api/text' && req.method==='GET') result=await upstream('/rss_feeds/original_text?'+new URLSearchParams({story_hash:url.searchParams.get('hash')||''}),session.cookie);
      else if(url.pathname==='/api/read' && req.method==='POST') result=await upstream('/reader/mark_story_hashes_as_read',session.cookie,{story_hash:body.hash});
      else return json(404,{error:'Unknown API route'});
      if(result.data.code<0) return json(502,{error:'NewsBlur rejected the request.'});
      return json(200,result.data);
    }
    if(req.method!=='GET')return json(405,{error:'Method not allowed'});
    const files={'/':'index.html','/app.js':'app.js','/logic.js':'logic.js','/styles.css':'styles.css','/manifest.webmanifest':'manifest.webmanifest','/icon.svg':'icon.svg','/sw.js':'sw.js'};
    const name=files[url.pathname];if(!name)return json(404,{error:'Not found'});
    const types={html:'text/html',js:'text/javascript',css:'text/css',webmanifest:'application/manifest+json',svg:'image/svg+xml'};
    res.writeHead(200,{'Content-Type':types[name.split('.').pop()],'Cache-Control':'no-cache'});res.end(await readFile(root+name));
  }catch(e){json(e.status||502,{error:e.status===401?'Session expired. Reconnect to NewsBlur.':'Request failed. Please retry.'});}
});}
if(process.argv[1]===fileURLToPath(import.meta.url))createApp().listen(Number(process.env.PORT)||3000,process.env.HOST||'127.0.0.1',()=>console.log('Reader listening on port '+(process.env.PORT||3000)));
