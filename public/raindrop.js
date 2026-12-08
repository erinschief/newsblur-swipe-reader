import {requestSignal} from './auth.js';
import {fetchArticle,ARTICLE_PARSER,ARTICLE_PARSER_VERSION} from './article-reader.js';
const API='https://api.raindrop.io/rest/v1',KEY='fieldnotes.raindrop.connection';
const validId=id=>Number.isSafeInteger(Number(id))&&(Number(id)>0||String(id)==='-1');
const tokenValue=value=>{const token=value.trim();if(!token||token.length>4096||/[^\x21-\x7e]/.test(token))throw new Error('Enter the Raindrop Test token only, without “Bearer” or spaces.');return token;};
export function bookmarkUrl(value){try{const url=new URL(value);return ['https:','http:'].includes(url.protocol)&&!url.username&&!url.password?url.href:'';}catch{return '';}}
export function collectionOptions(roots,children){
  const all=new Map([...roots,...children].filter(row=>Number.isSafeInteger(row?._id)&&row._id>0&&row.access?.level!==3).map(row=>[row._id,row]));
  const path=(row,visited=new Set())=>{
    if(visited.has(row._id))return String(row.title||'Untitled collection');
    visited.add(row._id);const parent=all.get(row.parent?.$id);
    return (parent&&!visited.has(parent._id)?path(parent,visited)+' / ':'')+String(row.title||'Untitled collection');
  };
  return [{id:-1,title:'Unsorted'},...[...all.values()].map(row=>({id:row._id,title:path(row),label:String(row.title||'Untitled collection'),parentId:row.parent?.$id||null})).sort((a,b)=>a.title.localeCompare(b.title))];
}
export function archiveCollections(collections,collectionId,nested){
  const all=new Map(collections.map(row=>[String(row.id),row])),selected=all.get(String(collectionId));
  return collections.filter(row=>{
    if(row.id<=0||String(row.id)===String(collectionId))return false;
    if(!nested)return true;
    const visited=new Set();let ancestor=row;
    while(ancestor?.parentId&&!visited.has(String(ancestor.id))){
      visited.add(String(ancestor.id));
      if(String(ancestor.parentId)===String(collectionId))return false;
      ancestor=all.get(String(ancestor.parentId));
    }
    // Stored collection lists from earlier versions do not yet contain parent IDs.
    return !(row.parentId===undefined&&selected&&row.title.startsWith(selected.title+' / '));
  });
}
export function createRaindropClient(token,{fetchImpl=fetch}={}){
  token=tokenValue(token);
  async function get(path,signal,body){
    let response;
    try{response=await fetchImpl(API+path,{method:body?'PUT':'GET',headers:{Accept:'application/json',Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',signal:requestSignal(signal,AbortSignal.timeout(20000))});}
    catch{if(signal?.aborted)throw new Error('Raindrop sync stopped.');throw new Error('Could not reach Raindrop. Check your connection and retry.');}
    if(!response.ok){
      const messages={401:'Raindrop token expired or was revoked. Reconnect with a new Test token.',403:'Raindrop denied access to this collection.',404:'This Raindrop collection is no longer available.',429:'Raindrop is rate limiting requests. Wait a minute, then retry.'};
      throw Object.assign(new Error(messages[response.status]||`Raindrop returned HTTP ${response.status}. Try again later.`),{status:response.status});
    }
    let data;try{data=await response.json();}catch{throw new Error('Raindrop returned an unreadable response.');}
    if(data?.result!==true)throw new Error('Raindrop could not confirm this request.');
    if(signal?.aborted)throw new Error('Raindrop sync stopped.');return data;
  }
  return {
    async account(signal){const data=await get('/user',signal);if(!Number.isSafeInteger(data.user?._id)||data.user._id<=0)throw new Error('Unexpected Raindrop account response.');return {id:data.user._id,name:String(data.user.fullName||data.user.email||'Raindrop account')};},
    async collections(signal){
      const [root,child]=await Promise.all([get('/collections',signal),get('/collections/childrens',signal)]);
      if(!Array.isArray(root.items)||!Array.isArray(child.items))throw new Error('Unexpected Raindrop collection response.');
      return collectionOptions(root.items,child.items);
    },
    async move(id,collectionId,signal){
      if(!Number.isSafeInteger(Number(id))||Number(id)<=0||!(validId(collectionId)||String(collectionId)==='-99'))throw new Error('Invalid bookmark or destination collection.');
      const data=await get('/raindrop/'+Number(id),signal,{collection:{$id:Number(collectionId)}});
      if(Number(data.item?._id)!==Number(id)||Number(data.item?.collection?.$id)!==Number(collectionId))throw new Error('Raindrop did not confirm the bookmark move. Sync before retrying.');
      return data.item;
    },
    async page(id,nested,page,signal){
      if(!validId(id)||!Number.isSafeInteger(page)||page<0)throw new Error('Select a Raindrop collection first.');
      const query=new URLSearchParams({sort:'created',perpage:'50',page:String(page),nested:String(Boolean(nested))});
      const data=await get('/raindrops/'+Number(id)+'?'+query,signal);
      if(!Array.isArray(data.items))throw new Error('Unexpected Raindrop bookmark response.');return data.items;
    }
  };
}

export function createRaindropCache(indexedDBImpl=globalThis.indexedDB){
  let opening;
  async function database(){
    if(!indexedDBImpl)throw new Error('Bookmark storage is unavailable on this device.');
    if(!opening)opening=new Promise((resolve,reject)=>{
      const request=indexedDBImpl.open('ondeck-raindrop',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('library');
      request.onsuccess=()=>{request.result.onversionchange=()=>{request.result.close();opening=null;};resolve(request.result);};
      request.onerror=()=>{opening=null;reject(new Error('Could not open Raindrop bookmark storage.'));};
    });return opening;
  }
  async function operation(mode,action){
    const db=await database();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('library',mode),request=action(tx.objectStore('library'));
      tx.oncomplete=()=>resolve(request?.result||null);
      tx.onerror=tx.onabort=()=>reject(new Error('Could not save or clear Raindrop bookmarks. Check device storage.'));
    });
  }
  return {read:()=>operation('readonly',store=>store.get('selected')),write:value=>operation('readwrite',store=>store.put(value,'selected')),clear:()=>operation('readwrite',store=>store.clear())};
}
const wait=(ms,signal)=>new Promise((resolve,reject)=>{
  if(signal.aborted){reject(new Error('Raindrop sync stopped.'));return;}
  const aborted=()=>{clearTimeout(timer);reject(new Error('Raindrop sync stopped.'));};
  const timer=setTimeout(()=>{signal.removeEventListener('abort',aborted);resolve();},ms);
  signal.addEventListener('abort',aborted,{once:true});
});
export function createRaindropSync({storage,cache=createRaindropCache(),fetchImpl=fetch,now=Date.now,pause=wait}={}){
  let saved=null,snapshot=null,generation=0,active=null,articleWrites=Promise.resolve(),downloadJob=null;
  const articleRequests=new Map();
  try{
    const value=JSON.parse(storage.getItem(KEY)||'null');
    if(value?.user?.id>0&&Array.isArray(value.collections)&&typeof value.token==='string'){
      tokenValue(value.token);saved={...value,collectionId:validId(value.collectionId)?String(value.collectionId):'',nested:value.nested===true,archiveId:value.archiveId===''?'':validId(value.archiveId)||String(value.archiveId)==='-99'?String(value.archiveId):'-99'};
    }
  }catch{/* Invalid or blocked storage starts disconnected. */}
  const state=()=>({connected:Boolean(saved),user:saved?.user,collections:saved?.collections||[],collectionId:saved?.collectionId||'',nested:saved?.nested===true,archiveId:saved?.archiveId||'',snapshot,downloading:Boolean(downloadJob)});
  const cancel=()=>{generation++;active?.abort();active=null;downloadJob?.controller.abort();downloadJob=null;for(const request of articleRequests.values())request.controller.abort();articleRequests.clear();};
  const check=version=>{if(version!==generation)throw new Error('Raindrop sync stopped.');};
  const write=value=>{try{storage.setItem(KEY,JSON.stringify(value));}catch{throw new Error('Allow local website storage to remember your Raindrop connection.');}saved=value;};
  const client=()=>createRaindropClient(saved.token,{fetchImpl});
  async function invalidate(error){
    if(error.status===401){cancel();saved=null;snapshot=null;try{storage.removeItem(KEY);}catch{}try{await cache.clear();}catch{}}
    throw error;
  }
  function archiveAllowed(id){return String(id)==='-99'||archiveCollections(saved?.collections||[],saved?.collectionId,saved?.nested).some(row=>String(row.id)===String(id));}
  function commitArticle(id,patch,version){
    const task=articleWrites.catch(()=>{}).then(async()=>{
      check(version);
      if(!snapshot?.items.some(row=>row.id===id))throw new Error('This bookmark is no longer in the selected collection.');
      const next={...snapshot,items:snapshot.items.map(row=>row.id===id?{...row,...patch}:row)};
      await cache.write(next);check(version);snapshot=next;return patch.article;
    });articleWrites=task;return task;
  }
  async function article(id,{retry=false,refresh=false}={}){
    if(!saved||!snapshot)throw new Error('Sync the collection before downloading article text.');
    const item=snapshot.items.find(row=>row.id===id),version=generation;
    if(!item)throw new Error('This bookmark is no longer available.');
    if(item.article&&!refresh)return item.article;
    if(item.articleFailed&&!retry)throw new Error('Could not be saved offline. Open in browser to read.');
    const existing=articleRequests.get(id);if(existing)return existing.task;
    const controller=new AbortController(),request={controller,task:null};
    request.task=(async()=>{
      try{
        const result=await fetchArticle(item.link,{fetchImpl,signal:controller.signal});check(version);
        return await commitArticle(id,{article:{...result,savedAt:now()},articleFailed:false},version);
      }catch(error){
        if(version!==generation||controller.signal.aborted)throw new DOMException('Article download cancelled.','AbortError');
        await commitArticle(id,{articleFailed:true},version);throw error;
      }finally{if(articleRequests.get(id)===request)articleRequests.delete(id);}
    })();articleRequests.set(id,request);return request.task;
  }
  function downloadArticles(onProgress=()=>{}){
    if(downloadJob)return downloadJob.task;
    if(!saved||!snapshot)return Promise.resolve(state());
    const version=generation,controller=new AbortController(),job={controller,task:null};downloadJob=job;
    const pending=snapshot.items.filter(item=>(!item.article||item.article.parser!==ARTICLE_PARSER||item.article.parserVersion!==ARTICLE_PARSER_VERSION)&&!item.articleFailed),progress={total:pending.length,finished:0,saved:0,failed:0};let cursor=0;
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
    });return job.task;
  }
  return {
    state,cancel,article,downloadArticles,
    async setArchiveCollection(id){
      if(!saved||id!==''&&!archiveAllowed(id))throw new Error('Choose an Archive collection outside the synced folder tree.');
      write({...saved,archiveId:String(id)});return state();
    },
    async archive(id){
      if(!saved||!archiveAllowed(saved.archiveId))throw new Error('Choose an Archive destination in Raindrop settings before marking read.');
      const item=snapshot?.items.find(row=>row.id===id);if(!item)throw new Error('This bookmark is no longer in the synced collection.');
      cancel();const version=generation,controller=new AbortController();active=controller;
      const record={item,account:saved.user.id,destination:Number(saved.archiveId),collectionId:saved.collectionId,nested:saved.nested};
      try{
        await client().move(id,record.destination,controller.signal);check(version);await articleWrites.catch(()=>{});check(version);
        const next={...snapshot,items:snapshot.items.filter(row=>row.id!==id)};
        await cache.write(next);check(version);snapshot=next;return record;
      }catch(error){check(version);return invalidate(error);}
      finally{if(version===generation)active=null;}
    },
    async unarchive(record){
      if(!saved||record.account!==saved.user.id||record.collectionId!==saved.collectionId||record.nested!==saved.nested)throw new Error('This Raindrop account or reading collection has changed.');
      cancel();const version=generation,controller=new AbortController();active=controller;
      try{
        await client().move(record.item.id,record.item.collectionId,controller.signal);check(version);
        const items=[record.item,...(snapshot?.items||[]).filter(row=>row.id!==record.item.id)].sort((a,b)=>(Date.parse(a.created)||0)-(Date.parse(b.created)||0)||a.id-b.id);
        const next={...snapshot,items};await cache.write(next);check(version);snapshot=next;return state();
      }catch(error){check(version);return invalidate(error);}
      finally{if(version===generation)active=null;}
    },
    async restore(){
      const version=generation,data=await cache.read();check(version);
      if(saved&&data?.account===saved.user.id&&data.collectionId===saved.collectionId&&data.nested===saved.nested&&Array.isArray(data.items))snapshot=data;
      return state();
    },
    async connect(value){
      const token=tokenValue(value);cancel();const version=generation,controller=new AbortController();active=controller;
      const api=createRaindropClient(token,{fetchImpl});
      try{
        const user=await api.account(controller.signal),collections=await api.collections(controller.signal);check(version);
        await cache.clear();check(version);
        write({token,user,collections,collectionId:'',nested:false,archiveId:'-99'});snapshot=null;return state();
      }finally{if(version===generation)active=null;}
    },
    async select(collectionId,nested=false){
      if(!saved)throw new Error('Connect Raindrop first.');
      if(collectionId!==''&&!saved.collections.some(row=>String(row.id)===String(collectionId)))throw new Error('Select an available Raindrop collection.');
      cancel();const version=generation;
      write({...saved,collectionId:String(collectionId),nested:Boolean(nested)});if(saved.archiveId&&!archiveAllowed(saved.archiveId))write({...saved,archiveId:''});snapshot=null;
      await cache.clear();check(version);return state();
    },
    async refreshCollections(){
      if(!saved)throw new Error('Connect Raindrop first.');
      cancel();const version=generation,controller=new AbortController();active=controller;
      try{
        const collections=await client().collections(controller.signal);check(version);
        write({...saved,collections});if(saved.archiveId&&!archiveAllowed(saved.archiveId))write({...saved,archiveId:''});
        if(saved.collectionId&&!collections.some(row=>String(row.id)===saved.collectionId)){
          write({...saved,collectionId:''});snapshot=null;await cache.clear();check(version);
        }
        return state();
      }catch(error){check(version);return invalidate(error);}
      finally{if(version===generation)active=null;}
    },
    async sync(onProgress=()=>{}){
      if(!saved?.collectionId)throw new Error('Select a Raindrop collection first.');
      cancel();const version=generation,controller=new AbortController();active=controller;
      const api=client(),selection={account:saved.user.id,collectionId:saved.collectionId,nested:saved.nested},items=new Map();
      const previousById=new Map((snapshot?.items||[]).map(item=>[item.id,item]));
      try{
        for(let page=0;page<1000;page++){
          if(page)await pause(550,controller.signal);
          const rows=await api.page(selection.collectionId,selection.nested,page,controller.signal);check(version);
          for(const row of rows){
            if(!Number.isSafeInteger(row?._id)||row._id<=0)throw new Error('Raindrop returned a bookmark without a valid ID.');
            if(!selection.nested&&String(row.collection?.$id)!==selection.collectionId)throw new Error('Raindrop returned a bookmark outside the selected collection.');
            const link=bookmarkUrl(row.link),found=previousById.get(row._id),previous=found?.link===link?found:null;
            items.set(row._id,{...(previous?.article?{article:previous.article}:{}),id:row._id,title:String(row.title||'Untitled'),link,excerpt:String(row.excerpt||''),tags:Array.isArray(row.tags)?row.tags.filter(tag=>typeof tag==='string'):[],created:typeof row.created==='string'?row.created:'',collectionId:row.collection?.$id});
          }
          onProgress(items.size);check(version);
          if(rows.length<50){
            const next={...selection,syncedAt:now(),items:[...items.values()]};
            await cache.write(next);check(version);snapshot=next;return state();
          }
        }
        throw new Error('This collection is too large to sync in one pass. Choose a smaller collection.');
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
