import {requestSignal} from './auth.js';
import {bookmarkUrl} from './raindrop.js';

export const INSTAPAPER_PARSER='instapaper',INSTAPAPER_PARSER_VERSION='v2';
const KEY='fieldnotes.instapaper.connection';
const PAGE_LIMIT=100;

export function validInstapaperFolderId(id){
  return id==='home'||(Number.isSafeInteger(Number(id))&&Number(id)>0);
}
export function relayBaseUrl(value){
  const raw=String(value||'').trim();
  let parsed;
  try{parsed=new URL(raw);}catch{throw new Error('Enter your full Cloudflare Worker relay URL (for example, https://your-worker.workers.dev).');}
  const host=parsed.hostname.toLowerCase();
  const local=host==='localhost'||host==='127.0.0.1';
  if(parsed.protocol!=='https:'&&!(parsed.protocol==='http:'&&local))throw new Error('The Instapaper relay URL must use HTTPS.');
  if(parsed.username||parsed.password)throw new Error('Remove any username or password from the relay URL.');
  const path=parsed.pathname.replace(/\/+$/,'').replace(/\/api\/2$/,'');
  return parsed.origin+path;
}
function tokenValue(value){
  const token=String(value||'').trim();
  if(!token||token.length>4096||/[^\x21-\x7e]/.test(token))throw new Error('Enter the Instapaper Personal Access Token only, without “Bearer” or spaces.');
  return token;
}
export function instapaperFolderOptions(folders){
  const list=(Array.isArray(folders)?folders:[])
    .filter(row=>Number.isSafeInteger(row?.id)&&row.id>0)
    .sort((a,b)=>(Number(a.position)||0)-(Number(b.position)||0)||String(a.title||'').localeCompare(String(b.title||'')))
    .map(row=>({id:String(row.id),title:String(row.title||'Untitled folder')}));
  return [{id:'home',title:'Inbox'},...list];
}

export function createInstapaperClient(relayUrl,token,{fetchImpl=fetch}={}){
  const base=relayBaseUrl(relayUrl);
  token=tokenValue(token);
  async function request(path,{method='GET',body,signal}={}){
    let response;
    try{
      response=await fetchImpl(base+'/api/2'+path,{
        method,
        headers:{
          Accept:'application/json',
          Authorization:'Bearer '+token,
          ...(body!==undefined?{'Content-Type':'application/json'}:{})
        },
        ...(body!==undefined?{body:JSON.stringify(body)}:{}),
        credentials:'omit',
        cache:'no-store',
        referrerPolicy:'no-referrer',
        redirect:'error',
        signal:requestSignal(signal,AbortSignal.timeout(20000))
      });
    }catch{
      if(signal?.aborted)throw new Error('Instapaper sync stopped.');
      throw new Error('Could not reach your Instapaper relay. Check the Worker URL and your connection.');
    }
    let data=null;
    try{data=await response.json();}catch{}
    if(!response.ok){
      const detail=typeof data?.error?.message==='string'?data.error.message:'';
      const messages={
        401:'Instapaper token expired or was revoked. Reconnect with a new Personal Access Token.',
        402:'Instapaper parser credits were exceeded.',
        403:detail||'Instapaper denied access. Confirm your relay origin and Personal Access Token.',
        404:'This Instapaper endpoint or folder is no longer available.',
        429:'Instapaper is rate limiting requests. Wait a minute, then retry.'
      };
      throw Object.assign(new Error(messages[response.status]||detail||`Instapaper returned HTTP ${response.status}. Try again later.`),{status:response.status});
    }
    if(data===null)throw new Error('Instapaper returned an unreadable response.');
    if(signal?.aborted)throw new Error('Instapaper sync stopped.');
    return data;
  }
  return {
    async account(signal){
      const data=await request('/me',{signal});
      if(!Number.isSafeInteger(data?.id)||data.id<=0)throw new Error('Unexpected Instapaper account response.');
      return {id:data.id,name:String(data.username||'Instapaper account')};
    },
    async folders(signal){
      const data=await request('/folders',{signal});
      if(!Array.isArray(data?.folders))throw new Error('Unexpected Instapaper folders response.');
      return instapaperFolderOptions(data.folders);
    },
    async page(folderId,offset=0,limit=PAGE_LIMIT,signal){
      if(!validInstapaperFolderId(folderId)||!Number.isSafeInteger(offset)||offset<0)throw new Error('Select an Instapaper folder first.');
      const query=new URLSearchParams({limit:String(limit),offset:String(offset)});
      if(folderId==='home')query.set('section','home');
      else{query.set('section','folder');query.set('folder_id',String(folderId));}
      const data=await request('/bookmarks?'+query,{signal});
      if(!Array.isArray(data?.bookmarks))throw new Error('Unexpected Instapaper bookmark response.');
      return {bookmarks:data.bookmarks,total:Number.isSafeInteger(data.total)?data.total:data.bookmarks.length};
    },
    async parse(bookmarkId,signal){
      if(!Number.isSafeInteger(Number(bookmarkId))||Number(bookmarkId)<=0)throw new Error('Invalid Instapaper bookmark ID.');
      const data=await request('/bookmarks/'+Number(bookmarkId)+'/parse',{signal});
      const body=typeof data?.content?.body==='string'?data.content.body.trim():'';
      if(!body)throw new Error('Instapaper could not parse this article. Open in browser to read.');
      return {
        content:body,
        title:String(data.metadata?.title||''),
        byline:String(data.metadata?.author?.name||''),
        privateSource:typeof data.metadata?.private_source==='string'?data.metadata.private_source.trim():'',
        words:Number.isFinite(data.content?.words)?data.content.words:null,
        paywalled:Boolean(data.content?.paywalled),
        parser:INSTAPAPER_PARSER,
        parserVersion:INSTAPAPER_PARSER_VERSION
      };
    },
    async archive(bookmarkId,signal){
      if(!Number.isSafeInteger(Number(bookmarkId))||Number(bookmarkId)<=0)throw new Error('Invalid Instapaper bookmark ID.');
      const data=await request('/bookmarks/'+Number(bookmarkId)+'/move',{method:'POST',body:{section:'archive'},signal});
      if(Number(data?.id)!==Number(bookmarkId))throw new Error('Instapaper did not confirm archiving this bookmark.');
      return data;
    },
    async unarchive(bookmarkId,folderId='home',signal){
      if(!Number.isSafeInteger(Number(bookmarkId))||Number(bookmarkId)<=0)throw new Error('Invalid Instapaper bookmark ID.');
      const section=folderId&&folderId!=='home'?String(folderId):'home';
      const data=await request('/bookmarks/'+Number(bookmarkId)+'/move',{method:'POST',body:{section},signal});
      if(Number(data?.id)!==Number(bookmarkId))throw new Error('Instapaper did not confirm restoring this bookmark.');
      return data;
    }
  };
}

export function createInstapaperCache(indexedDBImpl=globalThis.indexedDB){
  let opening;
  async function database(){
    if(!indexedDBImpl)throw new Error('Bookmark storage is unavailable on this device.');
    if(!opening)opening=new Promise((resolve,reject)=>{
      const request=indexedDBImpl.open('ondeck-instapaper',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('library');
      request.onsuccess=()=>{request.result.onversionchange=()=>{request.result.close();opening=null;};resolve(request.result);};
      request.onerror=()=>{opening=null;reject(new Error('Could not open Instapaper bookmark storage.'));};
    });
    return opening;
  }
  async function operation(mode,action){
    const db=await database();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('library',mode),request=action(tx.objectStore('library'));
      tx.oncomplete=()=>resolve(request?.result||null);
      tx.onerror=tx.onabort=()=>reject(new Error('Could not save or clear Instapaper bookmarks. Check device storage.'));
    });
  }
  return {
    read:()=>operation('readonly',store=>store.get('selected')),
    write:value=>operation('readwrite',store=>store.put(value,'selected')),
    clear:()=>operation('readwrite',store=>store.clear())
  };
}

const wait=(ms,signal)=>new Promise((resolve,reject)=>{
  if(signal.aborted){reject(new Error('Instapaper sync stopped.'));return;}
  const aborted=()=>{clearTimeout(timer);reject(new Error('Instapaper sync stopped.'));};
  const timer=setTimeout(()=>{signal.removeEventListener('abort',aborted);resolve();},ms);
  signal.addEventListener('abort',aborted,{once:true});
});

export function createInstapaperSync({storage,cache=createInstapaperCache(),fetchImpl=fetch,now=Date.now,pause=wait}={}){
  let saved=null,snapshot=null,generation=0,active=null,articleWrites=Promise.resolve(),downloadJob=null;
  const articleRequests=new Map();
  try{
    const value=JSON.parse(storage.getItem(KEY)||'null');
    if(value?.user?.id>0&&Array.isArray(value.folders)&&typeof value.token==='string'&&typeof value.relayUrl==='string'){
      relayBaseUrl(value.relayUrl);
      tokenValue(value.token);
      saved={...value,relayUrl:relayBaseUrl(value.relayUrl),folderId:validInstapaperFolderId(value.folderId)?String(value.folderId):'home'};
    }
  }catch{/* Invalid or blocked storage starts disconnected. */}

  const state=()=>({
    connected:Boolean(saved),
    relayUrl:saved?.relayUrl||'',
    user:saved?.user,
    folders:saved?.folders||[],
    folderId:saved?.folderId||'home',
    snapshot,
    downloading:Boolean(downloadJob)
  });
  const cancel=()=>{
    generation++;
    active?.abort();active=null;
    downloadJob?.controller.abort();downloadJob=null;
    for(const request of articleRequests.values())request.controller.abort();
    articleRequests.clear();
  };
  const check=version=>{if(version!==generation)throw new Error('Instapaper sync stopped.');};
  const write=value=>{
    try{storage.setItem(KEY,JSON.stringify(value));}
    catch{throw new Error('Allow local website storage to remember your Instapaper connection.');}
    saved=value;
  };
  const client=()=>createInstapaperClient(saved.relayUrl,saved.token,{fetchImpl});
  async function invalidate(error){
    if(error?.status===401){
      cancel();saved=null;snapshot=null;
      try{storage.removeItem(KEY);}catch{}
      try{await cache.clear();}catch{}
    }
    throw error;
  }
  function commitArticle(id,patch,version){
    const task=articleWrites.catch(()=>{}).then(async()=>{
      check(version);
      if(!snapshot?.items.some(row=>row.id===id))throw new Error('This bookmark is no longer in the selected folder.');
      const next={...snapshot,items:snapshot.items.map(row=>row.id===id?{...row,...patch}:row)};
      await cache.write(next);check(version);snapshot=next;return patch.article;
    });
    articleWrites=task;return task;
  }
  async function article(id,{retry=false,refresh=false}={}){
    if(!saved||!snapshot)throw new Error('Sync the folder before downloading article text.');
    const item=snapshot.items.find(row=>row.id===id),version=generation;
    if(!item)throw new Error('This bookmark is no longer available.');
    if(item.article&&!refresh)return item.article;
    if(item.articleFailed&&!retry)throw new Error('Could not be parsed by Instapaper. Open in browser to read.');
    const existing=articleRequests.get(id);if(existing)return existing.task;
    const controller=new AbortController(),request={controller,task:null};
    request.task=(async()=>{
      try{
        const result=await client().parse(id,controller.signal);check(version);
        return await commitArticle(id,{article:{...result,savedAt:now()},articleFailed:false},version);
      }catch(error){
        if(version!==generation||controller.signal.aborted)throw new DOMException('Article download cancelled.','AbortError');
        if(error?.status===401)return invalidate(error);
        await commitArticle(id,{articleFailed:true},version);
        throw error;
      }finally{
        if(articleRequests.get(id)===request)articleRequests.delete(id);
      }
    })();
    articleRequests.set(id,request);return request.task;
  }
  function downloadArticles(onProgress=()=>{}){
    if(downloadJob)return downloadJob.task;
    if(!saved||!snapshot)return Promise.resolve(state());
    const version=generation,controller=new AbortController(),job={controller,task:null};downloadJob=job;
    const pending=snapshot.items.filter(item=>(!item.article||item.article.parser!==INSTAPAPER_PARSER||item.article.parserVersion!==INSTAPAPER_PARSER_VERSION)&&!item.articleFailed);
    const progress={total:pending.length,finished:0,saved:0,failed:0};let cursor=0;
    const notify=()=>onProgress(state(),{...progress});
    job.task=Promise.resolve().then(async()=>{
      notify();
      async function worker(){
        while(cursor<pending.length){
          check(version);if(controller.signal.aborted)return;
          const item=pending[cursor++];
          try{await article(item.id,{retry:true,refresh:true});progress.saved++;}
          catch(error){if(version!==generation||controller.signal.aborted)throw error;progress.failed++;}
          check(version);progress.finished++;notify();
        }
      }
      try{await Promise.all([worker(),worker()]);return state();}
      finally{if(downloadJob===job){downloadJob=null;notify();}}
    });
    return job.task;
  }

  return {
    state,cancel,article,downloadArticles,
    exportBackup(){
      return saved?{relayUrl:saved.relayUrl,token:saved.token,folderId:saved.folderId||'home'}:null;
    },
    async removeLocal(id){
      if(!saved)throw new Error('Connect Instapaper first.');
      const item=snapshot?.items.find(row=>row.id===id);
      if(!item)throw new Error('This bookmark is no longer in the synced folder.');
      const version=generation;
      const record={item,account:saved.user.id,folderId:saved.folderId};
      const task=articleWrites.catch(()=>{}).then(async()=>{
        check(version);
        const next={...snapshot,items:(snapshot?.items||[]).filter(row=>row.id!==id)};
        await cache.write(next);check(version);snapshot=next;
      });
      articleWrites=task;await task;
      return record;
    },
    async restoreLocal(record){
      if(!saved||record.account!==saved.user.id||record.folderId!==saved.folderId)throw new Error('This Instapaper account or folder has changed.');
      const version=generation;
      const task=articleWrites.catch(()=>{}).then(async()=>{
        check(version);
        const items=[record.item,...(snapshot?.items||[]).filter(row=>row.id!==record.item.id)]
          .sort((a,b)=>(Number(a.time)||0)-(Number(b.time)||0)||a.id-b.id);
        const next={...snapshot,items};
        await cache.write(next);check(version);snapshot=next;
      });
      articleWrites=task;await task;
      return state();
    },
    async archiveRemote(record){
      if(!saved||record.account!==saved.user.id)return;
      const controller=new AbortController();
      try{await client().archive(record.item.id,controller.signal);}
      catch(error){return invalidate(error);}
    },
    async restore(){
      const version=generation,data=await cache.read();check(version);
      if(saved&&data?.account===saved.user.id&&data.folderId===saved.folderId&&Array.isArray(data.items))snapshot=data;
      return state();
    },
    async connect(relayUrl,value){
      const base=relayBaseUrl(relayUrl),token=tokenValue(value);
      cancel();const version=generation,controller=new AbortController();active=controller;
      const api=createInstapaperClient(base,token,{fetchImpl});
      try{
        const [user,folders]=await Promise.all([api.account(controller.signal),api.folders(controller.signal)]);check(version);
        await cache.clear();check(version);
        write({relayUrl:base,token,user,folders,folderId:'home'});snapshot=null;return state();
      }finally{if(version===generation)active=null;}
    },
    async select(folderId){
      if(!saved)throw new Error('Connect Instapaper first.');
      if(!saved.folders.some(row=>String(row.id)===String(folderId)))throw new Error('Select an available Instapaper folder.');
      cancel();const version=generation;
      write({...saved,folderId:String(folderId)});snapshot=null;
      await cache.clear();check(version);return state();
    },
    async refreshFolders(){
      if(!saved)throw new Error('Connect Instapaper first.');
      cancel();const version=generation,controller=new AbortController();active=controller;
      try{
        const folders=await client().folders(controller.signal);check(version);
        const folderId=folders.some(row=>String(row.id)===saved.folderId)?saved.folderId:'home';
        const changed=folderId!==saved.folderId;
        write({...saved,folders,folderId});
        if(changed){snapshot=null;await cache.clear();check(version);}
        return state();
      }catch(error){check(version);return invalidate(error);}
      finally{if(version===generation)active=null;}
    },
    async sync(onProgress=()=>{}){
      if(!saved?.folderId)throw new Error('Select an Instapaper folder first.');
      cancel();const version=generation,controller=new AbortController();active=controller;
      const api=client(),selection={account:saved.user.id,folderId:saved.folderId},items=new Map();
      const previousById=new Map((snapshot?.items||[]).map(item=>[item.id,item]));
      try{
        for(let page=0;page<200;page++){
          if(page)await pause(250,controller.signal);
          const offset=page*PAGE_LIMIT;
          const {bookmarks,total}=await api.page(selection.folderId,offset,PAGE_LIMIT,controller.signal);check(version);
          for(const row of bookmarks){
            if(!Number.isSafeInteger(row?.id)||row.id<=0)throw new Error('Instapaper returned a bookmark without a valid ID.');
            if(row.archived)continue;
            const url=bookmarkUrl(row.url||''),found=previousById.get(row.id),previous=found?.url===url?found:null;
            items.set(row.id,{
              ...(previous?.article?{article:previous.article}:{}),
              id:row.id,
              title:String(row.title||'Untitled'),
              url,
              description:String(row.description||''),
              author:typeof row.author==='string'?row.author:'',
              privateSource:typeof row.private_source==='string'?row.private_source.trim():'',
              time:Number.isFinite(row.time)?row.time:0,
              pubtime:Number.isFinite(row.pubtime)?row.pubtime:null,
              folderId:row.folder_id===null||row.folder_id===undefined?'home':String(row.folder_id)
            });
          }
          onProgress(items.size);check(version);
          if(bookmarks.length<PAGE_LIMIT||offset+bookmarks.length>=total){
            const sorted=[...items.values()].sort((a,b)=>(Number(a.time)||0)-(Number(b.time)||0)||a.id-b.id);
            const next={...selection,syncedAt:now(),items:sorted};
            await cache.write(next);check(version);snapshot=next;return state();
          }
        }
        throw new Error('This folder is too large to sync in one pass. Choose a smaller folder.');
      }catch(error){check(version);return invalidate(error);}
      finally{if(version===generation)active=null;}
    },
    async disconnect(){
      cancel();saved=null;snapshot=null;let failed=false;
      try{storage.removeItem(KEY);}catch{failed=true;}
      try{await cache.clear();}catch{throw new Error('Disconnected. Saved bookmarks could not be cleared; check device storage.');}
      if(failed)throw new Error('Disconnected for this session. Clear this site’s website data to remove the saved token.');
      return state();
    }
  };
}
