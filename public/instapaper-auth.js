const keys={pending:'fieldnotes.instapaper.pending',session:'fieldnotes.instapaper.session'};
const encode=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
export function parseInstapaperReturn(value){
  const raw=value.trim();
  if(raw.startsWith('https:')&&!raw.includes('#'))throw new Error('Paste the return code from the Instapaper return page.');
  const params=new URLSearchParams(raw.includes('#')?raw.slice(raw.indexOf('#')+1):raw);
  const state=params.get('state'),code=params.get('code'),error=params.get('error');
  if(params.has('access_token')||params.has('session')||params.getAll('state').length!==1||!/^[\w-]{43}$/.test(state||''))throw new Error('Invalid Instapaper return code.');
  if(error){if(params.getAll('error').length!==1||code)throw new Error('Invalid Instapaper return code.');return {state,error};}
  if(params.getAll('code').length!==1||!/^[\w-]{43}$/.test(code||''))throw new Error('Invalid Instapaper return code.');
  return {state,code};
}
export function createInstapaperAuth({storage,backendOrigin='',fetchImpl=fetch,cryptoImpl=crypto,now=Date.now}){
  if(backendOrigin){const url=new URL(backendOrigin);if(url.origin!==backendOrigin||url.protocol!=='https:'&&!(url.protocol==='http:'&&url.hostname==='localhost'))throw new Error('Invalid Instapaper backend origin.');}
  let generation=0;
  const read=key=>{try{return JSON.parse(storage.getItem(key)||'null');}catch{return null;}};
  const write=(key,data)=>{try{storage.setItem(key,JSON.stringify(data));}catch{throw new Error('Allow local website storage before connecting Instapaper.');}};
  const saved=()=>{const value=read(keys.session);return value?.backend===backendOrigin&&typeof value.session==='string'?value:null;};
  const pending=()=>{const value=read(keys.pending);return value?.backend===backendOrigin&&value.createdAt<=now()&&now()-value.createdAt<=600000?value:null;};
  async function request(path,{body,session}={}){
    if(!backendOrigin)throw new Error('Instapaper backend hosting is not configured yet.');
    let response;
    try{response=await fetchImpl(backendOrigin+'/api/instapaper/'+path,{method:body?'POST':'GET',headers:{Accept:'application/json',...(body?{'Content-Type':'application/json'}:{}),...(session?{Authorization:'Bearer '+session}:{})},...(body?{body:JSON.stringify(body)}:{}),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(25000)});}
    catch{throw new Error('Could not reach the Instapaper connection service. Check your connection and retry.');}
    let data;try{data=await response.json();}catch{throw new Error('The Instapaper connection service returned an unreadable response.');}
    if(!response.ok){if(response.status===401&&session&&saved()?.session===session)storage.removeItem(keys.session);throw new Error(typeof data.error==='string'?data.error:'Instapaper connection failed.');}
    return data;
  }
  return {
    configured:()=>Boolean(backendOrigin),hasSession:()=>Boolean(saved()),username:()=>saved()?.username||'Instapaper',
    hasPending:state=>Boolean(pending()&&(!state||pending().state===state)),
    async begin(){
      if(!backendOrigin)throw new Error('Instapaper backend hosting is not configured yet.');
      const started=generation,verifier=encode(cryptoImpl.getRandomValues(new Uint8Array(32))),state=encode(cryptoImpl.getRandomValues(new Uint8Array(32)));
      const challenge=encode(new Uint8Array(await cryptoImpl.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
      write(keys.pending,{backend:backendOrigin,verifier,state,createdAt:now()});
      const data=await request('start',{body:{state,challenge}});
      if(started!==generation)throw new Error('Instapaper sign-in was cancelled.');
      const destination=new URL(data.authorizeUrl);
      if(destination.origin!=='https://www.instapaper.com'||destination.pathname!=='/oauth2/authorize'||destination.username||destination.password)throw new Error('Invalid Instapaper sign-in destination.');
      return destination.href;
    },
    async finish(value){
      const response=parseInstapaperReturn(value),started=generation,p=pending();
      if(!p||p.state!==response.state)throw new Error('Return to the app where you started sign-in, or start again.');
      if(response.error){storage.removeItem(keys.pending);throw new Error(response.error==='access_denied'?'Instapaper sign-in was cancelled.':'Instapaper could not complete sign-in. Check the backend application credentials and callback URL, then start again.');}
      const data=await request('exchange',{body:{code:response.code,verifier:p.verifier}});
      if(started!==generation)throw new Error('Instapaper sign-in was cancelled.');
      if(typeof data.session!=='string'||!/^[\w-]{43}$/.test(data.session)||typeof data.username!=='string')throw new Error('Invalid Instapaper session response.');
      write(keys.session,{backend:backendOrigin,session:data.session,username:data.username});storage.removeItem(keys.pending);
    },
    async bookmarks(){const session=saved();if(!session)throw new Error('Connect Instapaper first.');return request('bookmarks',{session:session.session});},
    async disconnect(){
      const session=saved();generation++;storage.removeItem(keys.session);storage.removeItem(keys.pending);
      if(session)try{await request('disconnect',{session:session.session,body:{}});}catch{throw new Error('Disconnected on this device. The backend session could not be removed; reconnect to retry, or revoke the application in Instapaper.');}
    }
  };
}
