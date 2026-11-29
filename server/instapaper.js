import {randomBytes,createHash,createCipheriv,createDecipheriv} from 'node:crypto';
import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {dirname} from 'node:path';

const prefix='/api/instapaper',provider='https://www.instapaper.com';
const random=()=>randomBytes(32).toString('base64url');
const hash=value=>createHash('sha256').update(value).digest('base64url');
const valid=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value);
const fail=(status,message)=>Object.assign(new Error(message),{status});

// A single Node process owns this encrypted store; mount a persistent private disk.
export function encryptedStore(path,key){
  const secret=Buffer.from(key,'base64');
  if(secret.length!==32)throw new Error('INSTAPAPER_STORE_KEY must be a base64-encoded 32-byte key.');
  let queue=Promise.resolve();
  return function transact(change){
    const work=queue.then(async()=>{
      let data={};
      try{
        const bytes=await readFile(path),iv=bytes.subarray(0,12),tag=bytes.subarray(12,28);
        const cipher=createDecipheriv('aes-256-gcm',secret,iv);cipher.setAuthTag(tag);
        data=JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]).toString());
      }catch(error){if(error.code!=='ENOENT')throw error;}
      const now=Date.now();for(const [id,row] of Object.entries(data))if(row.expires<=now)delete data[id];
      const result=await change(data);
      const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',secret,iv);
      const body=Buffer.concat([cipher.update(JSON.stringify(data)),cipher.final()]);
      await mkdir(dirname(path),{recursive:true,mode:0o700});
      const temporary=path+'.tmp';
      await writeFile(temporary,Buffer.concat([iv,cipher.getAuthTag(),body]),{mode:0o600});
      await rename(temporary,path);return result;
    });
    queue=work.catch(()=>{});return work;
  };
}

export function createInstapaperBackend({env=process.env,fetchImpl=fetch,store,now=Date.now}={}){
  const configured=Boolean(env.INSTAPAPER_CLIENT_ID&&env.INSTAPAPER_CLIENT_SECRET&&env.INSTAPAPER_BACKEND_ORIGIN&&env.INSTAPAPER_STORE_KEY&&env.INSTAPAPER_STORE_PATH);
  if(!configured)return async(req,res)=>{
    if(!req.url.startsWith(prefix+'/'))return false;
    res.writeHead(503,{'Content-Type':'application/json','Cache-Control':'no-store'});
    res.end(JSON.stringify({error:'Instapaper sign-in needs backend hosting and application configuration.'}));return true;
  };
  const backend=new URL(env.INSTAPAPER_BACKEND_ORIGIN),app=new URL(env.INSTAPAPER_APP_URL||'https://erinschief.github.io/newsblur-swipe-reader/public/');
  for(const url of [backend,app])if(url.username||url.password||url.search||url.hash||url.protocol!=='https:'&&!(url.protocol==='http:'&&url.hostname==='localhost'))throw new Error('Instapaper URLs must use HTTPS (HTTP localhost is allowed for development).');
  if(!app.pathname.endsWith('/'))throw new Error('INSTAPAPER_APP_URL must end in a slash.');
  if(backend.pathname!=='/')throw new Error('INSTAPAPER_BACKEND_ORIGIN must be an origin without a path.');
  const redirectUri=backend.origin+prefix+'/callback',returnUri=new URL('instapaper-callback.html',app).href;
  const transact=store||encryptedStore(env.INSTAPAPER_STORE_PATH,env.INSTAPAPER_STORE_KEY);
  const upstream=async(path,options)=>{
    let response;
    try{response=await fetchImpl(provider+path,{...options,redirect:'error',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(20000)});}
    catch{throw fail(502,'Could not reach Instapaper. Please retry.');}
    if(!response.ok)throw fail(response.status===401?401:response.status===429?429:502,response.status===401?'Instapaper authorization expired. Reconnect.':response.status===429?'Instapaper is rate limiting requests. Try later.':'Instapaper refused the request. Check application credentials and permissions.');
    try{return await response.json();}catch{throw fail(502,'Instapaper returned an unreadable response.');}
  };
  const take=(id,type)=>transact(rows=>{const row=rows[id];if(!row||row.type!==type||row.expires<=now())throw fail(400,'Sign-in expired or already used. Start again.');delete rows[id];return row;});
  async function input(req){
    if(!req.headers['content-type']?.startsWith('application/json'))throw fail(415,'Send JSON.');
    let raw='';for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>8192)throw fail(413,'Request too large.');}
    try{return JSON.parse(raw);}catch{throw fail(400,'Invalid JSON.');}
  }
  return async(req,res)=>{
    const url=new URL(req.url,backend);if(!url.pathname.startsWith(prefix+'/'))return false;
    res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
    res.setHeader('Vary','Origin');
    const json=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value));};
    const redirect=fields=>{res.writeHead(303,{Location:returnUri+'#'+new URLSearchParams(fields)});res.end();};
    try{
      const callback=url.pathname===prefix+'/callback';
      if(!callback){
        if(req.headers.origin!==app.origin&&!(req.method==='GET'&&!req.headers.origin))throw fail(403,'This origin is not allowed.');
        res.setHeader('Access-Control-Allow-Origin',app.origin);
        if(req.method==='OPTIONS'){
          res.writeHead(204,{'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Max-Age':'600'});res.end();return true;
        }
      }
      if(req.method==='POST'&&url.pathname===prefix+'/start'){
        const {state,challenge}=await input(req);if(!valid(state)||!valid(challenge))throw fail(400,'Invalid sign-in request.');
        const providerState=random();
        await transact(rows=>{
          if(Object.values(rows).filter(row=>row.type==='pending').length>=1000)throw fail(429,'Too many pending sign-ins. Try later.');
          rows[hash(providerState)]={type:'pending',state,challenge,expires:now()+600000};
        });
        const query=new URLSearchParams({client_id:env.INSTAPAPER_CLIENT_ID,redirect_uri:redirectUri,response_type:'code',state:providerState});
        json(200,{authorizeUrl:provider+'/oauth2/authorize?'+query});
      }else if(req.method==='GET'&&callback){
        const state=url.searchParams.get('state');if(!valid(state)||url.searchParams.getAll('state').length!==1)throw fail(400,'Invalid callback state. Start sign-in again.');
        const pending=await take(hash(state),'pending');
        if(url.searchParams.has('error')){redirect({state:pending.state,error:'access_denied'});return true;}
        const code=url.searchParams.get('code');
        if(!code||code.length>4096||url.searchParams.getAll('code').length!==1){redirect({state:pending.state,error:'invalid_callback'});return true;}
        try{
          const token=await upstream('/oauth2/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:env.INSTAPAPER_CLIENT_ID,client_secret:env.INSTAPAPER_CLIENT_SECRET,redirect_uri:redirectUri,code})});
          if(typeof token.access_token!=='string'||!token.access_token||token.token_type?.toLowerCase()!=='bearer')throw fail(502,'Invalid token response.');
          const handoff=random();
          await transact(rows=>{rows[hash(handoff)]={type:'handoff',challenge:pending.challenge,token:token.access_token,username:typeof token.user?.username==='string'?token.user.username:'Instapaper',expires:now()+600000};});
          redirect({code:handoff,state:pending.state});
        }catch{redirect({state:pending.state,error:'exchange_failed'});}
      }else if(req.method==='POST'&&url.pathname===prefix+'/exchange'){
        const {code,verifier}=await input(req);if(!valid(code)||!valid(verifier))throw fail(400,'Invalid return code.');
        const session=random();
        const username=await transact(rows=>{
          const id=hash(code),row=rows[id];
          if(!row||row.type!=='handoff'||row.expires<=now()||row.challenge!==hash(verifier))throw fail(400,'Return code expired, already used, or belongs to another device.');
          delete rows[id];rows[hash(session)]={type:'session',token:row.token,username:row.username,expires:now()+90*86400000};return row.username;
        });
        json(200,{session,username});
      }else if((req.method==='GET'&&url.pathname===prefix+'/bookmarks')||(req.method==='POST'&&url.pathname===prefix+'/disconnect')){
        const session=req.headers.authorization?.replace(/^Bearer /,'');if(!valid(session))throw fail(401,'Connect Instapaper first.');
        const id=hash(session),saved=await transact(rows=>{
          const row=rows[id];if(!row||row.type!=='session'||row.expires<=now())throw fail(401,'Reconnect Instapaper.');
          if(req.method==='POST')delete rows[id];return row;
        });
        if(req.method==='POST'){json(200,{disconnected:true});return true;}
        let data;
        try{data=await upstream('/api/2/bookmarks?section=home&limit=5',{headers:{Accept:'application/json',Authorization:'Bearer '+saved.token}});}
        catch(error){if(error.status===401)await transact(rows=>{delete rows[id];});throw error;}
        if(!Array.isArray(data?.bookmarks)||!Number.isSafeInteger(data.total)||data.total<0)throw fail(502,'Unexpected bookmark response.');
        json(200,{username:saved.username,total:data.total,bookmarks:data.bookmarks.slice(0,5).map(bookmark=>({title:typeof bookmark.title==='string'?bookmark.title:'Untitled',url:typeof bookmark.url==='string'?bookmark.url:null}))});
      }else json(404,{error:'Unknown Instapaper route or method.'});
    }catch(error){json(error.status||503,{error:error.status?error.message:'Instapaper storage is unavailable. Please retry.'});}
    return true;
  };
}
