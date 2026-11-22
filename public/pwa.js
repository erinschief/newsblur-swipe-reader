const note=document.getElementById('installStatus');
const update=document.getElementById('updateApp');
const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
function ready(){note.textContent=standalone()?'Saved on this device · samples work offline':'Ready for offline use · Safari: Share → Add to Home Screen';}
if(!('serviceWorker'in navigator)||!isSecureContext){
  note.textContent='Open the HTTPS install page in Safari to save this app on your iPhone.';
}else{
  let requested=false;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(requested)location.reload();});
  navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).then(reg=>{
    const offer=()=>{
      const waiting=reg.waiting,available=Boolean(waiting&&reg.active);
      update.hidden=!available;
      const about=document.getElementById('aboutButton');
      about.classList.toggle('update-available',available);
      about.setAttribute('aria-label',available?'About Fieldnotes · update available':'About Fieldnotes');
      if(available)update.onclick=()=>{requested=true;waiting.postMessage('ACTIVATE_UPDATE');};
    };
    offer();
    const observe=worker=>{
      if(!worker)return;
      const changed=()=>{if(worker.state==='installed'||worker.state==='activated')offer();if(worker.state==='redundant'&&!reg.active)note.textContent='Could not save for offline use. Reconnect and reload to retry.';};
      worker.addEventListener('statechange',changed);changed();
    };
    observe(reg.installing);reg.addEventListener('updatefound',()=>observe(reg.installing));
    navigator.serviceWorker.addEventListener('controllerchange',offer);
    navigator.serviceWorker.ready.then(()=>{ready();offer();});
    // Check for a new shipped version without reloading a story or share sheet.
    if(navigator.onLine)reg.update().catch(()=>{});
  }).catch(()=>{note.textContent='Could not save for offline use. Stay online and reload to retry.';});
}
