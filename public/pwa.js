const note=document.getElementById('installStatus');
const check=document.getElementById('checkUpdates'),checkStatus=document.getElementById('updateStatus');
const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
function ready(){note.textContent=standalone()?'Saved on this device · samples work offline':'Ready for offline use · Safari: Share → Add to Home Screen';}
check.disabled=true;
if(!('serviceWorker'in navigator)||!isSecureContext){
  note.textContent='Open the HTTPS install page in Safari to save this app on your iPhone.';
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
      requested=true;checkStatus.textContent='Installing the new version automatically…';waiting.postMessage('ACTIVATE_UPDATE');return true;
    }
    function offer(){
      const available=Boolean(reg.waiting&&reg.active);
      const about=document.getElementById('aboutButton');about.classList.toggle('update-available',available);
      about.setAttribute('aria-label',available?'About Fieldnotes · app update ready':'About Fieldnotes');
      if(available)applyUpdate();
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
        if(worker.state==='installed'||worker.state==='activated')offer();
        if(worker.state==='redundant'){if(!reg.active)note.textContent='Could not save for offline use. Reconnect and reload to retry.';checkStatus.textContent='The update could not be installed. Check again to retry.';}
      };
      worker.addEventListener('statechange',changed);changed();
    };
    observe(reg.installing);reg.addEventListener('updatefound',()=>observe(reg.installing));
    navigator.serviceWorker.addEventListener('controllerchange',offer);
    navigator.serviceWorker.ready.then(()=>{ready();offer();});
    window.addEventListener('fieldnotes:idle',offer);
    window.addEventListener('online',checkForUpdates);
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='hidden')checkForUpdates();});
    if(navigator.onLine)reg.update().catch(()=>{});
  }).catch(()=>{note.textContent='Could not save for offline use. Stay online and reload to retry.';checkStatus.textContent='App update checks are unavailable until installation succeeds.';});
}
