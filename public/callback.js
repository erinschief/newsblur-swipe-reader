import {createAuth,parseReturn} from './auth.js';
import {bindFocusInput} from './gestures.js';
bindFocusInput(document);
const fragment=location.hash,query=location.search;
// Remove callback data from the visible URL/history before any asynchronous work.
history.replaceState(null,'',location.pathname);
const status=document.getElementById('callbackStatus');
try{
  if(query)throw new Error('NewsBlur returned a query callback instead of the requested fragment. No token was exchanged. Ask NewsBlur to enable fragment response mode for this public client.');
  const response=parseReturn(fragment),auth=createAuth({storage:localStorage,baseUrl:new URL('./',location.href).href});
  if(auth.hasPending(response.state)){
    await auth.finish(fragment);location.replace('./');
  }else{
    document.getElementById('returnCode').value=new URLSearchParams(response).toString();
    document.getElementById('handoff').hidden=false;status.textContent='Complete sign-in in the app where you started.';
    document.getElementById('copyCode').onclick=async()=>{try{await navigator.clipboard.writeText(document.getElementById('returnCode').value);status.textContent='Copied. Return to the installed On Deck app.';}catch{status.textContent='Select and copy the return code, then return to On Deck.';}};
  }
}catch(error){status.textContent=error.message;}
