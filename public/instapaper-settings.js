import {createInstapaperSync} from './instapaper.js';

export function bindInstapaper({
  document,
  storage,
  onIdle=()=>{},
  onChange=()=>{},
  onBeforeSync=async()=>{},
  onDisconnect=()=>{},
  canDownload=()=>true,
  canSync=()=>true,
  hasPendingArchive=()=>false,
  hasArchiveError=()=>false,
  page=globalThis.window,
  now=Date.now,
  sync=createInstapaperSync({storage})
}){
  const $=id=>document.getElementById(id);
  const relayField=$('instapaperRelay'),tokenField=$('instapaperToken'),status=$('instapaperStatus'),picker=$('instapaperFolder');
  if(!relayField||!tokenField||!status||!picker){
    return {service:sync,refresh(){},download:()=>Promise.resolve(),get working(){return false;},get syncing(){return false;}};
  }
  let job='',version=0,lastRefresh=0,hasError=false;
  function updateConnection(state){
    const section=$('instapaperSettings');
    const connection=!state.connected?'disconnected':(hasError||hasArchiveError())?'error':(job||state.downloading||hasPendingArchive())?'syncing':!state.snapshot?'issue':'connected';
    if(section?.dataset)section.dataset.connection=connection;
    const label=$('instapaperStatusText');
    if(label){
      label.textContent=connection==='disconnected'?'Not connected':
        connection==='error'?(hasArchiveError()?'Archive failed':'Sync failed'):
        connection==='syncing'?(hasPendingArchive()&&!job?'Archiving…':state.downloading&&!job?'Saving offline…':'Syncing…'):
        connection==='issue'?'Not synced':'Up to date';
    }
  }
  function render(){
    const state=sync.state(),snapshot=state.snapshot;
    if(snapshot?.syncedAt)lastRefresh=snapshot.syncedAt;
    updateConnection(state);
    $('instapaperLoginStatus').textContent=state.connected?'Connected as '+state.user.name:'Not connected';
    $('instapaperConnectForm').hidden=state.connected;
    $('instapaperControls').hidden=!state.connected;
    $('instapaperConnect').disabled=Boolean(job);
    $('instapaperSync').disabled=Boolean(job);
    $('instapaperStop').hidden=job!=='sync'&&job!=='connect'&&!state.downloading;
    picker.replaceChildren();
    for(const row of state.folders){
      const option=document.createElement('option');
      option.value=String(row.id);
      option.textContent=row.title;
      picker.append(option);
    }
    picker.value=state.folderId||'home';
    picker.disabled=Boolean(job);
    renderSaved(state);
  }
  function renderSaved(state){
    $('instapaperStop').hidden=job!=='sync'&&job!=='connect'&&!state.downloading;
    const summary=$('instapaperOfflineCount');
    if(summary){
      const items=Array.isArray(state.snapshot?.items)?state.snapshot.items:[];
      if(!state.connected||!state.snapshot){
        summary.hidden=true;
        summary.textContent='';
      }else{
        let saved=0,failed=0;
        for(const item of items){
          if(item?.article)saved++;
          else if(item?.articleFailed)failed++;
        }
        const pending=Math.max(0,items.length-saved-failed);
        const parts=[`${saved} of ${items.length} parsed offline`];
        if(pending>0)parts.push(`${pending} pending`);
        if(failed>0)parts.push(`${failed} failed`);
        summary.textContent=parts.join(' · ');
        summary.hidden=false;
      }
    }
    updateConnection(state);
  }
  const isOnline=()=>(page?.navigator||globalThis.navigator)?.onLine!==false;
  function download(){
    if(!canDownload()||document.visibilityState==='hidden'||!isOnline()||!sync.downloadArticles)return Promise.resolve();
    return sync.downloadArticles(state=>{renderSaved(state);onChange(state,{articles:true});}).catch(()=>{}).finally(()=>onIdle());
  }
  async function run(name,work,success){
    const started=++version;job=name;hasError=false;status.textContent='';
    try{
      const task=work(count=>{if(started===version)status.textContent=`Downloading bookmarks… ${count} received`;});
      render();
      if(name==='sync')onChange(sync.state());
      await task;
      if(started===version)status.textContent=typeof success==='function'?success():success;
      return started===version;
    }catch(error){
      if(started===version){hasError=true;status.textContent=error.message;}
      return false;
    }finally{
      if(started===version){
        job='';render();onChange(sync.state());
        if(name==='sync'||name==='connect')download();
        onIdle();
      }
    }
  }
  $('instapaperConnectForm').addEventListener('submit',event=>{
    event.preventDefault();if(job)return;
    const relayUrl=relayField.value,token=tokenField.value;
    tokenField.value='';
    return run('connect',async progress=>{
      await sync.connect(relayUrl,token);
      await sync.sync(progress);
    },'Connected and synced Inbox.');
  });
  $('instapaperDisconnect').addEventListener('click',()=>run('disconnect',async()=>{
    onDisconnect();
    await sync.disconnect();
  },'Disconnected. The saved token, relay URL, and bookmarks were removed from this device.'));
  picker.addEventListener('change',()=>{
    const folderId=picker.value;
    return run('sync',async progress=>{
      await onBeforeSync();
      await sync.select(folderId);
      await sync.sync(progress);
    },'');
  });
  async function syncFolder(progress){
    await onBeforeSync();
    await sync.refreshFolders();
    if(sync.state().folderId)await sync.sync(progress);
  }
  const syncedMessage=()=>'';
  function refreshConnection({force=false}={}){
    const state=sync.state();
    if(job||!canSync()||!canDownload()||!state.connected||!state.folderId||document.visibilityState==='hidden'||!isOnline())return Promise.resolve(false);
    if(!force&&now()-lastRefresh<=15000){download();return Promise.resolve(false);}
    return run('sync',syncFolder,syncedMessage);
  }
  $('instapaperSync').addEventListener('click',()=>{
    if(job)return;
    return run('sync',syncFolder,syncedMessage);
  });
  $('instapaperStop').addEventListener('click',()=>{
    version++;sync.cancel();job='';
    status.textContent='Stopped. Bookmarks and parsed articles already saved were kept.';
    render();onChange(sync.state());onIdle();
  });
  $('settings').addEventListener('close',()=>{tokenField.value='';});
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='hidden')tokenField.value='';
    else refreshConnection();
  });
  page?.addEventListener('pageshow',event=>{if(event.persisted)refreshConnection();});
  page?.addEventListener('online',()=>refreshConnection({force:true}));
  page?.addEventListener('fieldnotes:update-state',()=>{if(canDownload())refreshConnection();});
  page?.setInterval?.(()=>refreshConnection({force:true}),120000);
  render();
  if(sync.state().connected){
    run('restore',()=>sync.restore(),'Showing the last saved folder.')
      .then(()=>refreshConnection({force:true}))
      .then(download);
  }
  return {
    service:sync,
    refresh:render,
    download,
    exportBackup:()=>sync.exportBackup?.()||null,
    restoreBackup(data){
      if(!data?.relayUrl||!data?.token)return Promise.resolve(false);
      relayField.value=data.relayUrl;
      tokenField.value=data.token;
      if(job||!isOnline())return Promise.resolve(false);
      return run('connect',async progress=>{
        await sync.connect(data.relayUrl,data.token);
        if(data.folderId&&data.folderId!=='home'&&sync.state().folders.some(row=>String(row.id)===String(data.folderId))){
          await sync.select(data.folderId);
        }
        await sync.sync(progress);
      },'Connected and synced from backup.');
    },
    get working(){return Boolean(job);},
    get syncing(){return Boolean(job)||sync.state().downloading;}
  };
}
