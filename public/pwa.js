const note=document.getElementById('installStatus');
const update=document.getElementById('updateApp');
const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
function ready(){note.textContent=standalone()?'Saved on this device · samples work offline · v4.1 · OAuth setup':'Ready for offline use · v4.1 · OAuth setup · Safari: Share → Add to Home Screen';}
if(!('serviceWorker'in navigator)||!isSecureContext){
  note.textContent='Open the HTTPS install page in Safari to save this app on your iPhone.';
}else{
  let requested=false;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(requested)location.reload();});
  navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).then(reg=>{
    const offer=()=>{if(reg.waiting){update.hidden=false;update.onclick=()=>{requested=true;reg.waiting?.postMessage('ACTIVATE_UPDATE');};}};
    offer();
    reg.addEventListener('updatefound',()=>{const worker=reg.installing;worker?.addEventListener('statechange',()=>{if(worker.state==='installed')offer();});});
    navigator.serviceWorker.ready.then(ready);
    // Check for a new shipped version without reloading a story or share sheet.
    if(navigator.onLine)reg.update().catch(()=>{});
  }).catch(()=>{note.textContent='Could not save for offline use. Stay online and reload to retry.';});
}
