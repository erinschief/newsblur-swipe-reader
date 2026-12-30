import {feedAddress} from './logic.js';
import {trainingFields} from './training-rules.js';

// Bearer tokens are attached only by the device-local OAuth manager.
const origin='https://www.newsblur.com';
const validPath=path=>Array.isArray(path)&&path.every(part=>typeof part==='string'&&part.length);
const missingFeedMessage=/^(?:This address does not point to an RSS feed or a website with an RSS feed|No feed found(?: for this URL)?)\.?$/i;
class FeedNotFoundError extends Error{}
let auth;
export function configureAuth(manager){auth=manager;}
function checkedFeedAddress(value){
  const address=feedAddress(value);
  if(!address)throw new Error('Enter a post, website, or RSS feed address.');
  return address;
}
function feedLookupAddresses(value){
  const address=checkedFeedAddress(value),url=new URL(address);
  const path=url.pathname.replace(/\/+$/,'');
  if(url.searchParams.has('feed')||/(?:^|\/)(?:rss|atom|feed)(?:\.php)?$|\.(?:xml|rss|atom|rdf|json)$/i.test(path))return [address];

  // A section page can advertise a more specific feed than the site homepage.
  const section=path.split('/').filter(Boolean).slice(0,-1);
  while(/^\d{1,4}$/.test(section.at(-1)||''))section.pop();
  const candidates=[address];
  if(section.length)candidates.push(url.origin+'/'+section.join('/')+'/');
  candidates.push(url.origin+'/');
  return [...new Set(candidates)];
}
export function requestFor(path,body){
  const local=new URL(path,'https://local.invalid/'),operation=local.pathname.slice(1);
  let remote,fields;
  if(operation==='feeds')remote='/reader/feeds';
  else if(operation==='probe')remote='/reader/feeds?flat=true&update_counts=false';
  else if(operation==='stories'||operation==='newest-stories'){
    const feeds=local.searchParams.getAll('feed'),page=Number(local.searchParams.get('page'));
    const q=new URLSearchParams({read_filter:'unread',order:operation==='newest-stories'?'newest':'oldest',include_hidden:'false',page:String(Number.isSafeInteger(page)&&page>0?page:1),limit:'100'});
    if(feeds.length===1)remote='/reader/feed/'+encodeURIComponent(feeds[0])+'?'+q;
    else{feeds.forEach(f=>q.append('feeds',f));remote='/reader/river_stories?'+q;}
  }else if(operation==='text'||operation==='article-page'){
    const query=new URLSearchParams({story_hash:local.searchParams.get('hash')||''});
    if(operation==='text'&&local.searchParams.get('force')==='true')query.set('force','true');
    remote='/rss_feeds/'+(operation==='text'?'original_text':'original_story')+'?'+query;
  }else if(operation==='story'){
    const all=local.searchParams.get('include_read')==='true';
    remote='/reader/river_stories?'+new URLSearchParams({h:local.searchParams.get('hash')||'',read_filter:all?'all':'unread',include_hidden:all?'true':'false',order:'oldest'});
  }
  else if(operation==='classifiers'){
    const feed=local.searchParams.get('feed')||'';
    if(!/^[1-9]\d*$/.test(feed))throw new Error('This feed cannot be trained.');
    remote='/classifier/'+feed;
  }else if(operation==='feed-metadata'){
    const feed=local.searchParams.get('feed')||'';
    if(!/^[1-9]\d*$/.test(feed))throw new Error('This feed cannot be trained.');
    remote='/reader/feed/'+feed+'?limit=1&read_filter=all&include_hidden=true&include_story_content=false';
  }else if(operation==='save-classifiers'){
    remote='/classifier/save';
    fields=trainingFields(body?.feed,body?.changes);
  }
  else if(operation==='add-feed'){
    const url=checkedFeedAddress(body?.url),folder=body?.folder??[];
    if(!validPath(folder))throw new Error('Choose a valid NewsBlur folder.');
    remote='/reader/add_url';
    fields={url};
    if(folder.length)fields.folder_path=JSON.stringify(folder);
  }
  else if(operation==='move-feed'){
    const feed=String(body?.feed??'');
    if(!/^[1-9]\d*$/.test(feed)||!Array.isArray(body.from)||!body.from.every(validPath)||!validPath(body.to)){
      throw new Error('Choose a valid NewsBlur folder.');
    }
    remote='/reader/move_feed_to_folders';
    fields={feed_id:feed,in_folder_paths:JSON.stringify(body.from),to_folder_paths:JSON.stringify([body.to])};
  }
  else if(operation==='rename-feed'){
    const feed=String(body?.feed??''),title=typeof body?.title==='string'?body.title.trim():'';
    if(!/^[1-9]\d*$/.test(feed)||!title||title.length>255)throw new Error('Enter a valid feed title.');
    remote='/reader/rename_feed';
    fields={feed_id:feed,feed_title:title};
  }
  else if(operation==='delete-feed'){
    const feed=String(body?.feed??'');
    if(!/^[1-9]\d*$/.test(feed))throw new Error('Choose a valid NewsBlur feed.');
    remote='/reader/delete_feed';
    fields={feed_id:feed,in_folder:typeof body?.folder==='string'?body.folder:''};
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
  if(path.startsWith('article-page?'))return r.text();
  const data=await r.json();
  if(path==='add-feed'&&data.code===-1&&data.authenticated!==false&&missingFeedMessage.test(String(data.message).trim()))throw new FeedNotFoundError(data.message);
  if(data.code<0||data.authenticated===false)throw new Error((path==='unread'||path==='add-feed'||path==='move-feed'||path==='rename-feed'||path==='delete-feed'||path==='save-classifiers'||path.startsWith('classifiers?'))&&data.message?String(data.message).slice(0,500):'NewsBlur rejected the request.');
  return data;
}
export async function api(path,body,requestOptions){
  if(path==='feeds')await send('probe',undefined,requestOptions);
  if(path==='add-feed'){
    for(const url of feedLookupAddresses(body?.url)){
      try{return await send(path,{...body,url},requestOptions);}
      catch(error){if(!(error instanceof FeedNotFoundError))throw error;}
    }
    throw new Error('No feed found. Try pasting the publisher’s RSS feed URL.');
  }
  return send(path,body,requestOptions);
}
