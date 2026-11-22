// All authenticated traffic goes directly to NewsBlur. No app-host proxy,
// localStorage tokens, password persistence, or session access from JavaScript.
const origin='https://www.newsblur.com';
export const cookieMessage='NewsBlur could not confirm a session on this device. Safari may block cross-site cookies. No server proxy is used. Try signing in directly at newsblur.com; if this continues, this browser cannot connect under the device-only session policy.';
export function requestFor(path,body){
  const local=new URL(path,'https://local.invalid/');
  const operation=local.pathname.slice(1);
  let remote,fields;
  if(operation==='login'){remote='/api/login';fields={username:body.username,password:body.password};}
  else if(operation==='logout'){remote='/api/logout';fields={};}
  else if(operation==='feeds')remote='/reader/feeds';
  else if(operation==='probe')remote='/reader/feeds?flat=true&update_counts=false';
  else if(operation==='stories'){
    const feeds=local.searchParams.getAll('feed');
    const q=new URLSearchParams({read_filter:'unread',order:'oldest',include_hidden:'true',page:'1'});
    if(feeds.length===1)remote='/reader/feed/'+encodeURIComponent(feeds[0])+'?'+q;
    else{feeds.forEach(f=>q.append('feeds',f));remote='/reader/river_stories?'+q;}
  }else if(operation==='text')remote='/rss_feeds/original_text?'+new URLSearchParams({story_hash:local.searchParams.get('hash')||''});
  else if(operation==='read'){remote='/reader/mark_story_hashes_as_read';fields={story_hash:body.hash};}
  else throw new Error('Unsupported NewsBlur operation');
  return {url:origin+remote,options:{method:fields?'POST':'GET',credentials:'include',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',...(fields?{headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(fields)}:{})}};
}
async function send(path,body){
  const {url,options}=requestFor(path,body);
  let r;try{r=await fetch(url,{...options,signal:AbortSignal.timeout(12000)});}catch{throw new Error('Cannot reach NewsBlur directly. Check your connection and browser cross-site cookie policy. No credentials were sent to this site’s server.');}
  if(r.status===401||r.status===403)throw new Error(cookieMessage);
  if(!r.ok)throw new Error('NewsBlur request failed. Please retry.');
  const data=await r.json();
  if(data.code<0||data.authenticated===false)throw new Error(path==='login'?'NewsBlur login failed. Check your credentials.':'NewsBlur rejected the request.');
  return data;
}
export async function api(path,body){
  // Normal /reader/feeds can silently return demo feeds to anonymous clients.
  // The flat variant requires authentication, so probe it first.
  if(path==='feeds')await send('probe');
  return send(path,body);
}
