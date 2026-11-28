import {trainingFields} from './training-rules.js';

// Bearer tokens are attached only by the device-local OAuth manager.
const origin='https://www.newsblur.com';
let auth;
export function configureAuth(manager){auth=manager;}
export function requestFor(path,body){
  const local=new URL(path,'https://local.invalid/'),operation=local.pathname.slice(1);
  let remote,fields;
  if(operation==='feeds')remote='/reader/feeds';
  else if(operation==='probe')remote='/reader/feeds?flat=true&update_counts=false';
  else if(operation==='stories'){
    const feeds=local.searchParams.getAll('feed'),page=Number(local.searchParams.get('page'));
    const q=new URLSearchParams({read_filter:'unread',order:'oldest',include_hidden:'false',page:String(Number.isSafeInteger(page)&&page>0?page:1),limit:'100'});
    if(feeds.length===1)remote='/reader/feed/'+encodeURIComponent(feeds[0])+'?'+q;
    else{feeds.forEach(f=>q.append('feeds',f));remote='/reader/river_stories?'+q;}
  }else if(operation==='text'){
    const query=new URLSearchParams({story_hash:local.searchParams.get('hash')||''});
    if(local.searchParams.get('force')==='true')query.set('force','true');
    remote='/rss_feeds/original_text?'+query;
  }else if(operation==='story')remote='/reader/river_stories?'+new URLSearchParams({h:local.searchParams.get('hash')||'',read_filter:'unread',include_hidden:'false',order:'oldest'});
  else if(operation==='classifiers'){
    const feed=local.searchParams.get('feed')||'';
    if(!/^[1-9]\d*$/.test(feed))throw new Error('This feed cannot be trained.');
    remote='/classifier/'+feed;
  }else if(operation==='save-classifiers'){
    remote='/classifier/save';
    fields=trainingFields(body?.feed,body?.changes);
  }
  else if(operation==='add-feed'){
    const address=typeof body?.url==='string'?body.url.trim():'';
    const web=/^https?:\/\//i.test(address);
    const otherScheme=/^[a-z][a-z0-9+.-]*:(?!\d+(?:[/?#]|$))/i.test(address);
    let url;
    if(address&&!/^[/?#]/.test(address)&&(web||!otherScheme)){
      try{url=new URL(web?address:'https://'+address);}catch{}
    }
    if(!url||url.username||url.password){
      throw new Error('Enter a website or RSS feed address.');
    }
    url.hash='';
    remote='/reader/add_url';
    fields={url:url.href};
  }
  else if(operation==='move-feed'){
    const feed=String(body?.feed??''),validPath=path=>Array.isArray(path)&&path.every(part=>typeof part==='string'&&part.length);
    if(!/^[1-9]\d*$/.test(feed)||!Array.isArray(body.from)||!body.from.every(validPath)||!validPath(body.to)){
      throw new Error('Choose a valid NewsBlur folder.');
    }
    remote='/reader/move_feed_to_folders';
    fields={feed_id:feed,in_folder_paths:JSON.stringify(body.from),to_folder_paths:JSON.stringify([body.to])};
  }
  else if(operation==='read'){remote='/reader/mark_story_hashes_as_read';fields={story_hash:body.hash};}
  else if(operation==='unread'){remote='/reader/mark_story_hash_as_unread';fields={story_hash:body.hash};}
  else throw new Error('Unsupported NewsBlur operation');
  return {url:origin+remote,options:{method:fields?'POST':'GET',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',...(fields?{headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(fields)}:{})}};
}
async function send(path,body,requestOptions={}){
  if(!auth)throw new Error('Connect your NewsBlur account first.');
  const {url,options}=requestFor(path,body),r=await auth.request(url,{...options,...requestOptions});
  if(!r.ok)throw new Error(r.status===403?'NewsBlur denied access. Confirm this OAuth app has read and write permission.':'NewsBlur request failed. Please retry.');
  const data=await r.json();if(data.code<0||data.authenticated===false)throw new Error((path==='unread'||path==='add-feed'||path==='move-feed'||path==='save-classifiers'||path.startsWith('classifiers?'))&&data.message?String(data.message).slice(0,500):'NewsBlur rejected the request.');return data;
}
export async function api(path,body,requestOptions){if(path==='feeds')await send('probe',undefined,requestOptions);return send(path,body,requestOptions);}
