// A device-local release receipt survives update reloads until About is opened.
const aboutButton=document.getElementById('aboutButton'),releaseVersion=(document.getElementById('versionNote')?.textContent||'').match(/^v[\d.]+/)?.[0]||'';
let installedUnseen=false,aboutLabel='About Fieldnotes';
try{
  const previous=JSON.parse(localStorage.getItem('fieldnotes.releaseNotice')||'null');
  installedUnseen=Boolean(releaseVersion&&(previous?.version?previous.version!==releaseVersion||previous.unseen===true:navigator.serviceWorker?.controller));
}catch{/* Storage restrictions must not interrupt reading or update installation. */}
function saveReleaseReceipt(){try{if(releaseVersion)localStorage.setItem('fieldnotes.releaseNotice',JSON.stringify({version:releaseVersion,unseen:installedUnseen}));}catch{}}
function labelAbout(label=aboutLabel){aboutLabel=label;aboutButton.classList.toggle('has-installed-update',installedUnseen);aboutButton.setAttribute('aria-label',label+(installedUnseen?' · new version installed':''));}
saveReleaseReceipt();labelAbout();
window.addEventListener('fieldnotes:about-open',()=>{installedUnseen=false;saveReleaseReceipt();labelAbout();});
function publishUpdate(phase){
  const message=phase==='downloading'?'Updating app · downloading the new version…':phase==='ready'?'App update ready · waiting to finish safely…':phase==='installing'?'Updating app · installing the new version…':'';
  if(window.fieldnotesUpdate?.phase===phase)return;
  window.fieldnotesUpdate={active:phase!=='idle',phase,message};
  window.dispatchEvent(new CustomEvent('fieldnotes:update-state',{detail:window.fieldnotesUpdate}));
}
publishUpdate('idle');
const check=document.getElementById('checkUpdates'),checkStatus=document.getElementById('updateStatus');
check.disabled=true;
if(!('serviceWorker'in navigator)||!isSecureContext){
  checkStatus.textContent='App updates need a secure connection and service-worker support.';
}else{
  let requested=false,reloaded=false;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(requested&&!reloaded){reloaded=true;location.reload();}});
  navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).then(reg=>{
    function applyUpdate(){
      const waiting=reg.waiting;if(requested||!waiting||!reg.active)return false;
      const gate={defer:false};window.dispatchEvent(new CustomEvent('fieldnotes:before-update',{detail:gate}));
      if(gate.defer){checkStatus.textContent='Update ready. It will install automatically when the reader is ready.';return false;}
      window.dispatchEvent(new Event('fieldnotes:save-update'));
      requested=true;publishUpdate('installing');checkStatus.textContent='Installing the new version automatically…';waiting.postMessage('ACTIVATE_UPDATE');return true;
    }
    function offer(){
      const available=Boolean(reg.waiting&&reg.active&&reg.waiting.state!=='redundant');
      const downloading=Boolean(reg.active&&reg.installing&&!['redundant','activated'].includes(reg.installing.state));
      publishUpdate(requested?'installing':available?'ready':downloading?'downloading':'idle');
      if(available)applyUpdate();
      const updating=requested||available||downloading,about=document.getElementById('aboutButton');
      about.classList.toggle('is-updating',updating);
      about.setAttribute('aria-busy',String(updating));
      labelAbout(requested?'About Fieldnotes · installing app update':available?'About Fieldnotes · app update ready; waiting for reader':downloading?'About Fieldnotes · downloading app update':'About Fieldnotes');
      if(downloading&&!available&&!requested)checkStatus.textContent='Downloading an app update…';
    }
    async function checkForUpdates(){
      if(!navigator.onLine){checkStatus.textContent='Offline. Reconnect to check for app updates.';return;}
      check.disabled=true;checkStatus.textContent='Checking for app updates…';
      try{
        await reg.update();offer();
        if(!reg.waiting&&!requested)checkStatus.textContent=reg.installing?'Downloading an app update…':reg.active?'You’re up to date.':'Saving the app for offline use…';
      }catch{checkStatus.textContent='Could not check for updates. Check your connection and try again.';}
      finally{check.disabled=false;}
    }
    check.disabled=false;check.onclick=checkForUpdates;offer();
    const observe=worker=>{
      if(!worker)return;
      const changed=()=>{
        if(worker.state==='redundant'){requested=false;offer();checkStatus.textContent='The update could not be installed. Check again to retry.';}
        else offer();
      };
      worker.addEventListener('statechange',changed);changed();
    };
    observe(reg.installing);reg.addEventListener('updatefound',()=>observe(reg.installing));
    navigator.serviceWorker.addEventListener('controllerchange',offer);
    navigator.serviceWorker.ready.then(offer);
    window.addEventListener('fieldnotes:idle',offer);
    window.addEventListener('online',checkForUpdates);
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='hidden')checkForUpdates();});
    if(navigator.onLine)reg.update().catch(()=>{});
  }).catch(()=>{checkStatus.textContent='App update checks are unavailable until installation succeeds.';});
}
