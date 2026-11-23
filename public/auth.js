// Compose caller cancellation with the request deadline, including older Safari.
export function requestSignal(caller,deadline){
  if(!caller)return deadline;
  if(AbortSignal.any)return AbortSignal.any([caller,deadline]);
  const controller=new AbortController(),signals=[caller,deadline];
  const abort=()=>{controller.abort(signals.find(signal=>signal.aborted)?.reason);for(const signal of signals)signal.removeEventListener('abort',abort);};
  for(const signal of signals){if(signal.aborted){abort();break;}signal.addEventListener('abort',abort,{once:true});}
  return controller.signal;
}
const NB='https://www.newsblur.com';
const KEYS={client:'fieldnotes.oauth.client',pending:'fieldnotes.oauth.pending',tokens:'fieldnotes.oauth.tokens'};
export const registrationUrl='https://www.newsblur.com/api';
export function parseReturn(value){
  const raw=value.trim();
  const fragment=raw.includes('#')?raw.slice(raw.indexOf('#')+1):raw;
  if(raw.startsWith('https:')&&!raw.includes('#'))throw new Error('The return URL must contain a fragment, not a query. Restart sign-in.');
  const p=new URLSearchParams(fragment);
  if(p.has('access_token')||p.has('refresh_token'))throw new Error('Unexpected token response. This reader requires authorization code with PKCE.');
  if(p.get('error'))throw new Error(p.get('error')==='access_denied'?'NewsBlur permission was cancelled.':'NewsBlur could not authorize this request.');
  const code=p.get('code'),state=p.get('state');
  if(p.getAll('code').length!==1||p.getAll('state').length!==1||!code||!state||code.length>4096||state.length>256)throw new Error('No valid NewsBlur return code was found.');
  return {code,state};
}
function encode(bytes){return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
export function createAuth({storage,fetchImpl=fetch,cryptoImpl=crypto,baseUrl,now=Date.now}){
  const redirectUri=new URL('oauth-callback.html',baseUrl).href;
  let refreshing=null,generation=0;
  function read(key){try{return JSON.parse(storage.getItem(key)||'null');}catch{return null;}}
  function write(key,value){try{storage.setItem(key,JSON.stringify(value));}catch{throw new Error('Allow local website storage on this device before connecting.');}}
  const clear=()=>{generation++;storage.removeItem(KEYS.tokens);storage.removeItem(KEYS.pending);};
  const getClientId=()=>read(KEYS.client)||'';
  const hasSession=()=>Boolean(read(KEYS.tokens)?.accessToken);
  async function token(fields,previous){
    const started=generation;
    let r;try{r=await fetchImpl(NB+'/oauth/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(fields),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(20000)});}catch{throw new Error('Could not reach NewsBlur’s token endpoint. Check your connection and retry.');}
    if(started!==generation)throw new Error('Sign-in was cancelled on this device.');
    if(!r.ok){if(r.status===400||r.status===401){clear();throw new Error('NewsBlur authorization expired or the public OAuth client is not configured correctly. Start sign-in again.');}throw new Error('NewsBlur token request failed. Please retry.');}
    const data=await r.json();
    if(typeof data.access_token!=='string'||!data.access_token||data.token_type?.toLowerCase()!=='bearer'||!Number.isFinite(Number(data.expires_in))||Number(data.expires_in)<=0)throw new Error('NewsBlur returned an unsupported token response.');
    if(started!==generation)throw new Error('Sign-in was cancelled on this device.');
    const tokens={accessToken:data.access_token,refreshToken:data.refresh_token||previous?.refreshToken||null,expiresAt:now()+Number(data.expires_in)*1000,clientId:fields.client_id};
    write(KEYS.tokens,tokens);return tokens;
  }
  async function refresh(){
    if(refreshing)return refreshing;
    const old=read(KEYS.tokens);
    if(!old?.refreshToken){clear();throw new Error('Please reconnect to NewsBlur.');}
    refreshing=token({grant_type:'refresh_token',refresh_token:old.refreshToken,client_id:old.clientId},old).finally(()=>refreshing=null);
    return refreshing;
  }
  async function accessToken(){const saved=read(KEYS.tokens);if(!saved?.accessToken)throw new Error('Connect your NewsBlur account first.');return saved.expiresAt>now()+60000?saved.accessToken:(await refresh()).accessToken;}
  return {
    redirectUri,getClientId,hasSession,
    hasPending:state=>{const p=read(KEYS.pending);return Boolean(p&&(!state||p.state===state)&&now()-p.createdAt<=600000&&p.createdAt<=now());},
    setClientId(id){id=id.trim();if(!id||id.length>512||/[\s<>]/.test(id))throw new Error('Enter the public client ID registered for this reader.');if(id!==getClientId())clear();write(KEYS.client,id);},
    async begin(){
      const clientId=getClientId();if(!clientId)throw new Error('A registered NewsBlur public OAuth client ID is required first.');
      const verifier=encode(cryptoImpl.getRandomValues(new Uint8Array(32))),state=encode(cryptoImpl.getRandomValues(new Uint8Array(32)));
      const challenge=encode(new Uint8Array(await cryptoImpl.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
      write(KEYS.pending,{verifier,state,clientId,redirectUri,createdAt:now()});
      const q=new URLSearchParams({client_id:clientId,response_type:'code',response_mode:'fragment',redirect_uri:redirectUri,scope:'read write',state,code_challenge:challenge,code_challenge_method:'S256'});
      return NB+'/oauth/authorize?'+q;
    },
    async finish(value){
      const response=parseReturn(value),pending=read(KEYS.pending);
      if(!pending||pending.state!==response.state||pending.redirectUri!==redirectUri||now()-pending.createdAt>10*60*1000||pending.createdAt>now()){throw new Error('This return code does not match a recent sign-in on this device. Return to the app where you started or start again.');}
      await token({grant_type:'authorization_code',code:response.code,client_id:pending.clientId,redirect_uri:pending.redirectUri,code_verifier:pending.verifier});
      storage.removeItem(KEYS.pending);
    },
    async request(url,options={}){
      if(new URL(url).origin!==NB)throw new Error('Refusing to send NewsBlur authorization to another origin.');
      if(options.signal?.aborted)throw new DOMException('Article request cancelled.','AbortError');
      const send=async bearer=>fetchImpl(url,{...options,headers:{...options.headers,Authorization:'Bearer '+bearer},credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',signal:requestSignal(options.signal,AbortSignal.timeout(20000))});
      let r=await send(await accessToken());
      if(r.status===401){if(options.signal?.aborted)throw new DOMException('Article request cancelled.','AbortError');const renewed=await refresh();r=await send(renewed.accessToken);if(r.status===401){clear();throw new Error('NewsBlur authorization expired. Please reconnect.');}}
      return r;
    },
    async disconnect(){
      const tokens=read(KEYS.tokens);clear();
      if(!tokens)return;
      // Clear local access even when offline. Revocation is best-effort, never a proxy.
      const results=await Promise.allSettled([tokens.refreshToken,tokens.accessToken].filter(Boolean).map(value=>fetchImpl(NB+'/account/revoke_token/',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token:value,client_id:tokens.clientId}),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(10000)})));
      if(results.some(r=>r.status==='rejected'||!r.value.ok))throw new Error('Local sign-in was cleared. NewsBlur revocation could not be confirmed; revoke this app in your NewsBlur account settings.');
    }
  };
}
