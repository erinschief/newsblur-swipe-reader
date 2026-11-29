// Deliberately read-only and session-only: no token storage or NewsBlur access.
export async function testInstapaperConnection(token,{fetchImpl=fetch,signal}={}){
  token=token.trim();
  if(!token||token.length>4096||/\s|[^\x21-\x7e]/.test(token))throw new Error('Enter the access token only, without “Bearer” or spaces.');
  let response;
  try{
    response=await fetchImpl('https://www.instapaper.com/api/2/bookmarks?section=home&limit=1',{
      method:'GET',headers:{Accept:'application/json',Authorization:'Bearer '+token},
      credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',signal
    });
  }catch{
    if(signal?.aborted)throw new Error('Connection test stopped or timed out. Try again.');
    throw new Error('Could not reach Instapaper. Check your connection. Instapaper may block browser requests (CORS); a token cannot fix that restriction.');
  }
  if(!response.ok){
    const messages={401:'Token rejected. Generate a new access token in Instapaper Applications.',403:'Access denied. Check that your Instapaper application is active and permitted to access this account.',429:'Instapaper is rate limiting requests. Wait before testing again.'};
    // Never display provider response bodies: they can contain private data.
    throw new Error(messages[response.status]||`Instapaper returned HTTP ${response.status}. Try again later.`);
  }
  let data;
  try{data=await response.json();}catch{throw new Error('Instapaper returned an unreadable response.');}
  if(!Array.isArray(data?.bookmarks)||!Number.isSafeInteger(data.total)||data.total<0)throw new Error('Instapaper returned an unexpected API v2 response.');
  return {total:data.total};
}

export function bindInstapaperTest({document,fetchImpl=fetch,timeoutMs=20000}){
  const $=id=>document.getElementById(id);
  const form=$('instapaperTestForm'),field=$('instapaperToken'),button=$('instapaperTest'),clear=$('instapaperClear'),status=$('instapaperStatus');
  let current=null;
  function reset(message='Not tested. No Instapaper connection is saved.'){
    current?.abort();current=null;field.value='';button.disabled=false;field.disabled=false;
    status.textContent=message;form.removeAttribute('aria-busy');
  }
  clear.addEventListener('click',()=>reset('Token and test result cleared.'));
  $('settings').addEventListener('close',()=>reset());
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')reset();});
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(current)return;
    const controller=new AbortController();current=controller;
    button.disabled=true;field.disabled=true;form.setAttribute('aria-busy','true');
    status.textContent='Testing Instapaper API v2…';
    const deadline=setTimeout(()=>controller.abort(),timeoutMs);
    try{
      const {total}=await testInstapaperConnection(field.value,{fetchImpl,signal:controller.signal});
      if(current===controller&&!controller.signal.aborted)status.textContent=`Test passed · API v2 accepted your token. ${total} bookmark${total===1?'':'s'} in Home. Tested ${new Date().toLocaleTimeString()}.`;
    }catch(error){if(current===controller)status.textContent=error.message;}
    finally{
      clearTimeout(deadline);
      if(current===controller){current=null;field.value='';field.disabled=false;button.disabled=false;form.removeAttribute('aria-busy');}
    }
  });
}
