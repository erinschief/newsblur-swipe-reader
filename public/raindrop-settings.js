import {createRaindropSync,bookmarkUrl,archiveCollections} from './raindrop.js';

export function bindRaindrop({document,storage,onIdle=()=>{},onChange=()=>{},onOpen=()=>{},canDownload=()=>true,canSync=()=>true,page=globalThis.window,now=Date.now,sync=createRaindropSync({storage})}){
  const $=id=>document.getElementById(id),field=$('raindropToken'),status=$('raindropStatus'),list=$('raindropBookmarks'),picker=$('raindropCollection');
  let job='',version=0,shown=50,lastRefresh=0,hasError=false;
  function updateConnection(state){
    const section=$('raindropSettings');
    const connection=!state.connected?'disconnected':hasError?'error':job||state.downloading?'syncing':!state.collectionId||!state.snapshot?'issue':'connected';
    if(section?.dataset)section.dataset.connection=connection;
    const label=$('raindropStatusText');
    if(label)label.textContent=connection==='disconnected'?'Not connected':connection==='error'?'Sync failed':connection==='syncing'?(state.downloading&&!job?'Saving offline…':'Syncing…'):connection==='issue'?(!state.collectionId?'Choose collection':'Not synced'):'Up to date';
  }
  function render(){
    const state=sync.state(),snapshot=state.snapshot;
    if(snapshot?.syncedAt)lastRefresh=snapshot.syncedAt;
    updateConnection(state);
    $('raindropLoginStatus').textContent=state.connected?'Connected as '+state.user.name:'Not connected';
    $('raindropConnectForm').hidden=state.connected;$('raindropControls').hidden=!state.connected;
    $('raindropConnect').disabled=Boolean(job);$('raindropRefreshCollections').disabled=Boolean(job);
    $('raindropSync').disabled=Boolean(job)||!state.collectionId;$('raindropStop').hidden=job!=='sync'&&!state.downloading;
    picker.replaceChildren();
    for(const row of [{id:'',title:'Choose a collection…'},...state.collections]){
      const option=document.createElement('option');option.value=String(row.id);option.textContent=row.title;picker.append(option);
    }
    picker.value=state.collectionId;picker.disabled=Boolean(job);$('raindropNested').checked=state.nested;$('raindropNested').disabled=Boolean(job);
    const archive=$('raindropArchive');archive.replaceChildren();
    for(const row of [{id:'',title:'Choose a destination…'},{id:-99,title:'Trash (Raindrop)'},...archiveCollections(state.collections,state.collectionId,state.nested)]){const option=document.createElement('option');option.value=String(row.id);option.textContent=row.title;archive.append(option);}
    archive.value=state.archiveId||'';archive.disabled=Boolean(job);$('raindropRead').disabled=Boolean(job)||!snapshot?.items.length;
    renderSaved(state);
    list.replaceChildren();
    for(const bookmark of (snapshot?.items||[]).slice(0,shown)){
      const item=document.createElement('li'),link=bookmarkUrl(bookmark.link),title=document.createElement(link?'a':'span');
      title.textContent=bookmark.title;
      if(link){title.href=link;title.rel='noopener noreferrer';title.addEventListener('click',event=>{event.preventDefault();onOpen(bookmark.id);});}
      item.append(title);
      if(bookmark.excerpt){const excerpt=document.createElement('p');excerpt.textContent=bookmark.excerpt;item.append(excerpt);}
      if(bookmark.tags?.length){const tags=document.createElement('p');tags.className='raindrop-tags';tags.textContent=bookmark.tags.join(' · ');item.append(tags);}
      list.append(item);
    }
    $('raindropMore').hidden=!snapshot||snapshot.items.length<=shown;
    $('raindropLibrary').hidden=!snapshot;
    if(snapshot)$('raindropLibraryTitle').textContent='Saved bookmarks ('+snapshot.items.length+')';
  }
  function renderSaved(state){
    const snapshot=state.snapshot;
    const offlineCount=snapshot?.items.filter(item=>item.article?.content).length||0;
    $('raindropSaved').textContent=snapshot?`${snapshot.items.length} bookmark${snapshot.items.length===1?'':'s'} · ${offlineCount} article${offlineCount===1?'':'s'} saved offline${state.downloading?' · Saving articles…':''} · ${new Date(snapshot.syncedAt).toLocaleString()}`:'No collection synced on this device yet.';
    $('raindropStop').hidden=job!=='sync'&&!state.downloading;
    updateConnection(state);
  }
  const isOnline=()=>(page?.navigator||globalThis.navigator)?.onLine!==false;
  function download(){
    if(!canDownload()||document.visibilityState==='hidden'||!isOnline()||!sync.downloadArticles)return Promise.resolve();
    return sync.downloadArticles(state=>{renderSaved(state);onChange(state,{articles:true});}).catch(()=>{}).finally(()=>onIdle());
  }
  async function run(name,work,success){
    const started=++version;job=name;hasError=false;status.textContent='';
    try{const task=work(count=>{if(started===version)status.textContent=`Downloading bookmarks… ${count} received`;});render();if(name==='sync')onChange(sync.state());await task;if(started===version)status.textContent=typeof success==='function'?success():success;return started===version;}
    catch(error){if(started===version){hasError=true;status.textContent=error.message;}return false;}
    finally{if(started===version){job='';render();onChange(sync.state());if(name==='sync')download();onIdle();}}
  }
  $('raindropConnectForm').addEventListener('submit',event=>{
    event.preventDefault();if(job)return;
    const token=field.value;field.value='';
    return run('connect',()=>sync.connect(token),'Connected. Choose a collection to sync.');
  });
  $('raindropDisconnect').addEventListener('click',()=>run('disconnect',()=>sync.disconnect(),'Disconnected. The saved token and bookmarks were removed from this device.'));
  const select=()=>{
    const collectionId=picker.value,nested=$('raindropNested').checked;
    shown=50;return run('select',()=>sync.select(collectionId,nested),'Selection saved. Choose Sync collection to download its bookmarks.');
  };
  $('raindropArchive').addEventListener('change',()=>{const id=$('raindropArchive').value;return run('archive-setting',()=>sync.setArchiveCollection(id),'Read destination saved. Marking read will move the bookmark there.');});
  $('raindropRead').addEventListener('click',()=>onOpen());
  picker.addEventListener('change',select);$('raindropNested').addEventListener('change',select);
  $('raindropRefreshCollections').addEventListener('click',()=>run('collections',()=>sync.refreshCollections(),'Collections refreshed.'));
  async function syncCollection(progress){
    await sync.refreshCollections();
    if(sync.state().collectionId)await sync.sync(progress);
  }
  async function includeSubcollections(){
    if(job||!canSync()||!canDownload()||!isOnline())return false;
    const state=sync.state();if(!state.connected||!state.collectionId)return false;
    return run('sync',async progress=>{await sync.select(state.collectionId,true);await syncCollection(progress);},syncedMessage);
  }
  const syncedMessage=()=>sync.state().snapshot?.items.length?'Collection synced. Saving article text in the background where sites allow access.':'Collection synced. This collection is empty.';
  function refreshConnection({force=false}={}){
    const state=sync.state();
    if(job||!canSync()||!canDownload()||!state.connected||!state.collectionId||document.visibilityState==='hidden'||!isOnline())return Promise.resolve(false);
    if(!force&&now()-lastRefresh<=15000){download();return Promise.resolve(false);}
    return run('sync',syncCollection,syncedMessage);
  }
  $('raindropSync').addEventListener('click',()=>{if(job)return;shown=50;return run('sync',syncCollection,syncedMessage);});
  $('raindropStop').addEventListener('click',()=>{version++;sync.cancel();job='';status.textContent='Stopped. Bookmarks and article text already saved were kept.';render();onChange(sync.state());onIdle();});
  $('raindropMore').addEventListener('click',()=>{shown+=50;render();});
  $('settings').addEventListener('close',()=>{field.value='';});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')field.value='';else refreshConnection();});
  page?.addEventListener('pageshow',event=>{if(event.persisted)refreshConnection();});
  page?.addEventListener('online',()=>refreshConnection({force:true}));
  page?.addEventListener('fieldnotes:update-state',()=>{if(canDownload())refreshConnection();});
  page?.setInterval?.(()=>refreshConnection({force:true}),120000);
  render();
  if(sync.state().connected)run('restore',()=>sync.restore(),'Showing the last saved collection.').then(()=>refreshConnection({force:true})).then(download);
  return {service:sync,refresh:render,download,includeSubcollections,get working(){return Boolean(job);},get syncing(){return Boolean(job)||sync.state().downloading;}};
}
