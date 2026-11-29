import {createInstapaperAuth} from './instapaper-auth.js';
import {instapaperBackendOrigin} from './instapaper-config.js';

export function bindInstapaper({document,storage,navigate,backendOrigin=instapaperBackendOrigin,auth=createInstapaperAuth({storage,backendOrigin})}){
  const $=id=>document.getElementById(id),account=$('instapaperAccount'),refresh=$('instapaperRefresh'),status=$('instapaperStatus'),list=$('instapaperBookmarks'),returnForm=$('instapaperReturnForm');
  let busy=false,generation=0;
  function render(){
    account.textContent=auth.hasSession()?'Disconnect Instapaper':'Connect Instapaper';
    account.disabled=busy||!auth.configured();refresh.disabled=busy;refresh.hidden=!auth.hasSession();
    $('instapaperReturnSubmit').disabled=busy;
    $('instapaperLoginStatus').textContent=auth.hasSession()?'Connected as '+auth.username():'Not connected';
    $('instapaperSetup').hidden=auth.configured();
  }
  async function pull(){
    if(busy)return;busy=true;render();const started=generation;
    status.textContent='Checking Instapaper and loading recent bookmarks…';
    try{
      const data=await auth.bookmarks();if(started!==generation)return;
      if(!Array.isArray(data.bookmarks)||!Number.isSafeInteger(data.total))throw new Error('Unexpected Instapaper bookmark response.');
      list.replaceChildren();
      for(const bookmark of data.bookmarks){const item=document.createElement('li');item.textContent=bookmark.title||'Untitled';list.append(item);}
      status.textContent=`Connected · ${data.total} bookmark${data.total===1?'':'s'} in Home. ${data.bookmarks.length?'Most recent titles are shown below.':'Your Home list is empty.'}`;
    }catch(error){if(started===generation){status.textContent=error.message;list.replaceChildren();}}
    finally{busy=false;render();}
  }
  account.onclick=async()=>{
    if(busy)return;busy=true;render();status.textContent='';
    try{
      if(auth.hasSession()){
        generation++;list.replaceChildren();await auth.disconnect();status.textContent='Disconnected. Instapaper access was removed from this device and its backend session.';
      }else{status.textContent='Opening Instapaper sign-in…';navigate(await auth.begin());}
    }catch(error){status.textContent=error.message;}
    finally{busy=false;render();}
  };
  refresh.onclick=pull;
  returnForm.onsubmit=async event=>{
    event.preventDefault();if(busy)return;busy=true;render();
    const field=$('instapaperPastedCode'),value=field.value;field.value='';
    try{await auth.finish(value);$('instapaperReturn').open=false;busy=false;await pull();}
    catch(error){status.textContent=error.message;}
    finally{busy=false;render();}
  };
  render();if(auth.hasSession())pull();
  return {pull};
}
