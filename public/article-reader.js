import {requestSignal} from './auth.js';
import {Readability} from './vendor/Readability.js';
import {JSDOMParser} from './vendor/JSDOMParser.js';
const MAX_HTML=2*1024*1024;
export function articleSource(value){
  const url=new URL(value),host=url.hostname.toLowerCase();
  if(url.protocol!=='https:'||url.username||url.password||host==='localhost'||!host.includes('.')||host.endsWith('.local')||host.endsWith('.internal')||/^\d+\.\d+\.\d+\.\d+$/.test(host)||host.includes(':'))throw new Error('Article fetching requires a public HTTPS page.');
  return url.href;
}
export function extractArticle(html,url){
  if(typeof html!=='string'||!html.trim()||new TextEncoder().encode(html).length>MAX_HTML)throw new Error('This page exceeds the 2 MB offline limit.');
  const source=articleSource(url),parser=new JSDOMParser();
  parser.error=()=>{};
  const doc=parser.parse(html);doc.documentURI=source;
  // Ignore page-controlled base URLs. Link/image resolution belongs to the saved source.
  for(const base of [...doc.getElementsByTagName('base')])base.parentNode.removeChild(base);
  const article=new Readability(doc,{charThreshold:120,maxElemsToParse:20000,disableJSONLD:true}).parse();
  if(!article?.content||article.textContent.trim().length<80)throw new Error('No readable article was found in this HTML page.');
  // Readability is extraction, not sanitization. The reader's existing allowlist
  // must sanitize this HTML before display. This parser never executes page code.
  return {content:article.content,title:article.title||'',byline:article.byline||'',length:article.length};
}
export async function fetchArticle(url,{fetchImpl=fetch,signal}={}){
  const source=articleSource(url);let response;
  try{response=await fetchImpl(source,{method:'GET',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',signal:requestSignal(signal,AbortSignal.timeout(15000))});}
  catch{throw new Error('This site could not be fetched directly. It may block browser access. Open in browser to read.');}
  if(!response.ok)throw new Error('The publisher returned HTTP '+response.status+'. Open in browser to read.');
  if(!/text\/html|application\/xhtml\+xml/i.test(response.headers.get('content-type')||''))throw new Error('This link is not an HTML article. Open the original to read it.');
  if(Number(response.headers.get('content-length'))>MAX_HTML)throw new Error('This page is too large to save offline (2 MB maximum).');
  let html='';
  if(response.body?.getReader){
    const reader=response.body.getReader(),decoder=new TextDecoder();let bytes=0;
    try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>MAX_HTML)throw new Error('This page is too large to save offline (2 MB maximum).');html+=decoder.decode(value,{stream:true});}html+=decoder.decode();}
    catch(error){await reader.cancel().catch(()=>{});throw error;}
  }else html=await response.text();
  return {...extractArticle(html,source),source:'publisher'};
}
export function raindropStory(bookmark,collections=[]){
  const escape=value=>String(value||'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  return {source:'raindrop',raindropId:bookmark.id,collectionId:bookmark.collectionId,story_hash:'raindrop:'+bookmark.id,story_feed_id:'raindrop:'+bookmark.collectionId,story_title:bookmark.title,story_permalink:bookmark.link,
    story_content:'<p>'+escape(bookmark.excerpt)+'</p>',body:bookmark.article?.content,story_authors:bookmark.article?.byline||'',story_timestamp:Date.parse(bookmark.created)/1000,read_status:0,
    publisher:collections.find(row=>Number(row.id)===Number(bookmark.collectionId))?.title||'Raindrop',articleReady:Boolean(bookmark.article?.content),textFailed:Boolean(bookmark.articleFailed)};
}
