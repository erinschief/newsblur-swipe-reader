import {createInstapaperAuth,parseInstapaperReturn} from './instapaper-auth.js';
import {instapaperBackendOrigin} from './instapaper-config.js';
const fragment=location.hash,query=location.search;
history.replaceState(null,'',location.pathname);
const status=document.getElementById('instapaperCallbackStatus');
try{
  if(query)throw new Error('Unexpected query callback. Restart Instapaper sign-in from On Deck.');
  const response=parseInstapaperReturn(fragment),auth=createInstapaperAuth({storage:localStorage,backendOrigin:instapaperBackendOrigin});
  if(auth.hasPending(response.state)){
    await auth.finish(fragment);location.replace('./');
  }else{
    const field=document.getElementById('instapaperReturnCode');field.value=new URLSearchParams(response).toString();
    document.getElementById('instapaperHandoff').hidden=false;
    status.textContent='Return to the On Deck app where you started sign-in.';
    document.getElementById('copyInstapaperCode').onclick=async()=>{
      try{await navigator.clipboard.writeText(field.value);status.textContent='Copied. Open Settings → Connected Apps → Instapaper in On Deck.';}
      catch{status.textContent='Select and copy the return code, then return to On Deck.';}
    };
  }
}catch(error){status.textContent=error.message;}
