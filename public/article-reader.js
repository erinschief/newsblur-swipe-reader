import {requestSignal} from './auth.js';
import {parseDocument,extractDocument} from './vendor/defuddle.js';
export const ARTICLE_PARSER='defuddle',ARTICLE_PARSER_VERSION='0.19.13';
const MAX_HTML=2*1024*1024;
export function articleSource(value){
  const url=new URL(value),host=url.hostname.toLowerCase();
  if(url.protocol!=='https:'||url.username||url.password||host==='localhost'||!host.includes('.')||host.endsWith('.local')||host.endsWith('.internal')||/^\d+\.\d+\.\d+\.\d+$/.test(host)||host.includes(':'))throw new Error('Article fetching requires a public HTTPS page.');
  return url.href;
}
export function extractArticle(html,url){
  if(typeof html!=='string'||!html.trim()||new TextEncoder().encode(html).length>MAX_HTML)throw new Error('This page exceeds the 2 MB offline limit.');
  const source=articleSource(url),doc=parseDocument(html,source);
  if(doc.querySelectorAll('*').length>20000)throw new Error('This page is too complex to save offline.');
  const article=extractDocument(doc,source);
  const text=article?.content?parseDocument('<html><body>'+article.content+'</body></html>',source).body.textContent.trim():'';
  if(!article?.content||text.length<80)throw new Error('No readable article was found in this HTML page.');
  // Extraction is not sanitization. The reader's rendering allowlist sanitizes
  // this HTML before display. The inert DOM and synchronous parser never run scripts.
  return {content:article.content,title:article.title||'',byline:article.author||'',length:text.length,parser:ARTICLE_PARSER,parserVersion:ARTICLE_PARSER_VERSION};
}
export async function fetchArticle(url,{fetchImpl=fetch,signal}={}){
  const source=articleSource(url);let response;
  try{response=await fetchImpl(source,{method:'GET',credentials:'omit',referrerPolicy:'no-referrer',redirect:'follow',cache:'no-store',signal:requestSignal(signal,AbortSignal.timeout(15000))});}
  catch{throw new Error('This site could not be fetched directly. It may block browser access. Open in browser to read.');}
  const finalUrl=articleSource(response.url||source);
  if(!response.ok)throw new Error('The publisher returned HTTP '+response.status+'. Open in browser to read.');
  if(!/text\/html|application\/xhtml\+xml/i.test(response.headers.get('content-type')||''))throw new Error('This link is not an HTML article. Open the original to read it.');
  if(Number(response.headers.get('content-length'))>MAX_HTML)throw new Error('This page is too large to save offline (2 MB maximum).');
  let html='';
  if(response.body?.getReader){
    const reader=response.body.getReader(),decoder=new TextDecoder();let bytes=0;
    try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>MAX_HTML)throw new Error('This page is too large to save offline (2 MB maximum).');html+=decoder.decode(value,{stream:true});}html+=decoder.decode();}
    catch(error){await reader.cancel().catch(()=>{});throw error;}
  }else html=await response.text();
  return {...extractArticle(html,finalUrl),source:'publisher',url:finalUrl};
}
export function raindropStory(bookmark,collections=[]){
  const escape=value=>String(value||'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  return {source:'raindrop',raindropId:bookmark.id,collectionId:bookmark.collectionId,story_hash:'raindrop:'+bookmark.id,story_feed_id:'raindrop:'+bookmark.collectionId,story_title:bookmark.title,story_permalink:bookmark.link,
    story_content:'<p>'+escape(bookmark.excerpt)+'</p>',body:bookmark.article?.content,story_authors:bookmark.article?.byline||'',story_timestamp:Date.parse(bookmark.created)/1000,read_status:0,
    publisher:collections.find(row=>Number(row.id)===Number(bookmark.collectionId))?.title||'Raindrop',articleReady:Boolean(bookmark.article?.content),textFailed:Boolean(bookmark.articleFailed)};
}

export function raindropScopes(state){
  if(!state.connected||!state.collectionId)return [];
  const rows=state.collections||[],all=new Map(rows.map(row=>[String(row.id),row])),root=all.get(String(state.collectionId));
  if(!root)return [];
  function below(row,parent){
    if(String(row.id)===String(parent.id))return true;
    const visited=new Set();let current=row;
    while(current?.parentId&&!visited.has(String(current.id))){
      visited.add(String(current.id));if(String(current.parentId)===String(parent.id))return true;current=all.get(String(current.parentId));
    }
    return row.parentId===undefined&&row.title.startsWith(parent.title+' / ');
  }
  const folders=rows.filter(row=>below(row,root)).sort((a,b)=>a.title.localeCompare(b.title));
  return [root,...folders.filter(row=>row!==root)].map(row=>{
    const ids=new Set(folders.filter(child=>below(child,row)).map(child=>Number(child.id))),isRoot=row===root;
    let depth=0,current=row;const visited=new Set();
    while(!isRoot&&current?.parentId&&!visited.has(String(current.id))){visited.add(String(current.id));depth++;if(String(current.parentId)===String(root.id))break;current=all.get(String(current.parentId));}
    if(!isRoot&&!depth)depth=Math.max(1,row.title.slice(root.title.length+3).split(' / ').length);
    return {value:isRoot?'raindrop':'raindrop:'+row.id,title:row.title,label:isRoot?row.title:row.label||row.title.split(' / ').at(-1),depth,ids,
      count:isRoot?(state.snapshot?.items.length||0):state.nested?(state.snapshot?.items||[]).filter(item=>ids.has(Number(item.collectionId))).length:null};
  });
}

function instapaperPublisher(bookmark){
  const rawUrl=String(bookmark?.url||'').trim();
  if(rawUrl){
    try{
      const parsed=new URL(rawUrl);
      if(parsed.protocol==='https:'||parsed.protocol==='http:'){
        const host=parsed.hostname.replace(/^www\./i,'');
        if(host)return host;
      }
    }catch{}
  }
  const source=String(bookmark?.article?.privateSource||bookmark?.privateSource||'').trim();
  if(source&&!/^instapaper$/i.test(source))return source;
  return '';
}

export function instapaperStory(bookmark,folders=[]){
  const escape=value=>String(value||'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const folderId=bookmark.folderId||'home';
  return {
    source:'instapaper',
    instapaperId:bookmark.id,
    folderId,
    story_hash:'instapaper:'+bookmark.id,
    story_feed_id:'instapaper:'+folderId,
    story_title:bookmark.title,
    story_permalink:bookmark.url||'',
    story_content:bookmark.description?'<p>'+escape(bookmark.description)+'</p>':'',
    body:bookmark.article?.content,
    story_authors:bookmark.article?.byline||bookmark.author||'',
    story_timestamp:bookmark.pubtime||bookmark.time||0,
    read_status:0,
    publisher:instapaperPublisher(bookmark),
    articleReady:Boolean(bookmark.article?.content),
    textFailed:Boolean(bookmark.articleFailed)
  };
}

export function instapaperScopes(state){
  if(!state.connected||!state.folderId)return [];
  const folder=(state.folders||[]).find(row=>String(row.id)===String(state.folderId))||{id:'home',title:'Inbox'};
  return [{
    value:'instapaper',
    title:folder.title==='Inbox'?'Instapaper':folder.title,
    label:folder.title,
    count:state.snapshot?.items.length||0
  }];
}

