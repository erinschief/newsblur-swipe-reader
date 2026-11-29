import {createRaindropSync,bookmarkUrl,archiveCollections} from './raindrop.js';

export function bindRaindrop({document,storage,onIdle=()=>{},onChange=()=>{},onOpen=()=>{},sync=createRaindropSync({storage})}){
  const $=id=>document.getElementById(id),field=$('raindropToken'),status=$('raindropStatus'),list=$('raindropBookmarks'),picker=$('raindropCollection');
  let job='',version=0,shown=50;
  function render(){
    const state=sync.state(),snapshot=state.snapshot;
    $('raindropLoginStatus').textContent=state.connected?'Connected as '+state.user.name:'Not connected';
    $('raindropConnectForm').hidden=state.connected;$('raindropControls').hidden=!state.connected;
    $('raindropConnect').disabled=Boolean(job);$('raindropRefreshCollections').disabled=Boolean(job);
    $('raindropSync').disabled=Boolean(job)||!state.collectionId;$('raindropStop').hidden=job!=='sync';
    picker.replaceChildren();
    for(const row of [{id:'',title:'Choose a collection…'},...state.collections]){
      const option=document.createElement('option');option.value=String(row.id);option.textContent=row.title;picker.append(option);
    }
    picker.value=state.collectionId;picker.disabled=Boolean(job);$('raindropNested').checked=state.nested;$('raindropNested').disabled=Boolean(job);
    const archive=$('raindropArchive');archive.replaceChildren();
    for(const row of [{id:'',title:'Choose a destination…'},{id:-99,title:'Trash (Raindrop)'},...archiveCollections(state.collections,state.collectionId,state.nested)]){const option=document.createElement('option');option.value=String(row.id);option.textContent=row.title;archive.append(option);}
    archive.value=state.archiveId||'';archive.disabled=Boolean(job);$('raindropRead').disabled=Boolean(job)||!snapshot?.items.length;
    $('raindropSaved').textContent=snapshot?`${snapshot.items.length} bookmark${snapshot.items.length===1?'':'s'} saved on this device · ${new Date(snapshot.syncedAt).toLocaleString()}`:'No collection synced on this device yet.';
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
  async function run(name,work,success){
    const started=++version;job=name;status.textContent='';
    try{const task=work(count=>{if(started===version)status.textContent=`Downloading bookmarks… ${count} received`;});render();await task;if(started===version)status.textContent=typeof success==='function'?success():success;}
    catch(error){if(started===version)status.textContent=error.message;}
    finally{if(started===version){job='';render();onChange(sync.state());onIdle();}}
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
  $('raindropSync').addEventListener('click',()=>{if(job)return;shown=50;return run('sync',progress=>sync.sync(progress),()=>sync.state().snapshot?.items.length?'Collection synced. Saved bookmarks are available below, including offline.':'Collection synced. This collection is empty.');});
  $('raindropStop').addEventListener('click',()=>{version++;sync.cancel();job='';status.textContent='Sync stopped. The last completed download was kept.';render();onIdle();});
  $('raindropMore').addEventListener('click',()=>{shown+=50;render();});
  $('settings').addEventListener('close',()=>{field.value='';});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')field.value='';});
  render();
  if(sync.state().connected)run('restore',()=>sync.restore(),'Showing the last saved collection. Choose Sync collection to check for changes.');
  return {service:sync,refresh:render,get syncing(){return Boolean(job);}};
}
