// Remember the last release so the installed banner appears once per version.
const receiptKey='fieldnotes.releaseNotice';
const releaseNote=document.getElementById('versionNote')?.textContent.trim()||'';
const releaseVersion=releaseNote.match(/^v[\d.]+/)?.[0]||'';
let installedThisLaunch=false,appliedTimer=null,installedAt='';
try{
  const previous=JSON.parse(localStorage.getItem(receiptKey)||'null');
  installedThisLaunch=Boolean(releaseVersion&&previous?.version&&previous.version!==releaseVersion);
  if(releaseVersion&&previous?.version===releaseVersion&&typeof previous.installedAt==='string'&&!Number.isNaN(Date.parse(previous.installedAt))){
    installedAt=previous.installedAt;
  }
}catch{/* Storage restrictions must not interrupt reading or update installation. */}
if(!installedAt)installedAt=new Date().toISOString();
try{if(releaseVersion)localStorage.setItem(receiptKey,JSON.stringify({version:releaseVersion,installedAt}));}catch{}
const lastUpdatedTime=document.getElementById('lastUpdatedTime');
if(lastUpdatedTime){
  lastUpdatedTime.dateTime=installedAt;
  lastUpdatedTime.setAttribute?.('datetime',installedAt);
  lastUpdatedTime.textContent=new Date(installedAt).toLocaleDateString(undefined,{month:'long',day:'numeric',year:'numeric'});
}
function publishUpdate(phase){
  if(phase==='idle'&&appliedTimer!==null&&window.fieldnotesUpdate?.phase==='applied')return;
  const message=phase==='downloading'?'Updating app · downloading the new version…':phase==='ready'?'App update ready · waiting to finish safely…':phase==='installing'?'Updating app · installing the new version…':phase==='applied'?'App updated · '+releaseNote:'';
  if(window.fieldnotesUpdate?.phase===phase)return;
  window.fieldnotesUpdate={active:phase!=='idle'&&phase!=='applied',phase,message};
  window.dispatchEvent(new CustomEvent('fieldnotes:update-state',{detail:window.fieldnotesUpdate}));
}
function showAppliedUpdate(){
  if(!installedThisLaunch||document.visibilityState==='hidden')return;
  installedThisLaunch=false;
  publishUpdate('applied');
  appliedTimer=setTimeout(()=>{
    appliedTimer=null;
    if(window.fieldnotesUpdate?.phase==='applied')publishUpdate('idle');
  },5000);
}
publishUpdate('idle');
showAppliedUpdate();
if(installedThisLaunch)document.addEventListener('visibilitychange',showAppliedUpdate);
if('serviceWorker'in navigator&&isSecureContext){
  let requested=false,reloaded=false;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(requested&&!reloaded){reloaded=true;location.reload();}});
  navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).then(reg=>{
    function applyUpdate(){
      const waiting=reg.waiting;if(requested||!waiting||!reg.active)return false;
      const gate={defer:false};window.dispatchEvent(new CustomEvent('fieldnotes:before-update',{detail:gate}));
      if(gate.defer)return false;
      window.dispatchEvent(new Event('fieldnotes:save-update'));
      requested=true;publishUpdate('installing');waiting.postMessage('ACTIVATE_UPDATE');return true;
    }
    function offer(){
      const available=Boolean(reg.waiting&&reg.active&&reg.waiting.state!=='redundant');
      const downloading=Boolean(reg.active&&reg.installing&&!['redundant','activated'].includes(reg.installing.state));
      publishUpdate(requested?'installing':available?'ready':downloading?'downloading':'idle');
      if(available)applyUpdate();
    }
    function checkForUpdates(){
      if(navigator.onLine)reg.update().then(offer).catch(()=>{/* Try again when the app returns to the foreground. */});
    }
    offer();
    const observe=worker=>{
      if(!worker)return;
      const changed=()=>{
        if(worker.state==='redundant')requested=false;
        offer();
      };
      worker.addEventListener('statechange',changed);changed();
    };
    observe(reg.installing);reg.addEventListener('updatefound',()=>observe(reg.installing));
    navigator.serviceWorker.addEventListener('controllerchange',offer);
    navigator.serviceWorker.ready.then(offer);
    window.addEventListener('fieldnotes:idle',offer);
    window.addEventListener('online',checkForUpdates);
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='hidden')checkForUpdates();});
    checkForUpdates();
  }).catch(()=>{/* A failed service-worker registration must leave the reader usable online. */});
}
