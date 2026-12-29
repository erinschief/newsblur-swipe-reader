export const threshold=108;
export function emptyFeedState({refreshing=false,checked=false,error='',unread=0}={}){
  if(refreshing||(!checked&&!error))return {kind:'refreshing',title:'Refreshing feed…',detail:'Fetching your unread stories.'};
  if(error)return {kind:'error',title:'Unable to refresh feed.',detail:error};
  if(unread>0)return {kind:'waiting',title:'No stories available yet.',detail:'NewsBlur still reports unread stories. Refresh to check again.'};
  return {kind:'empty',title:'All caught up.',detail:'No unread stories in this selection.'};
}
export function direction(dx,dy,horizontalDistance=9,horizontalBias=1.25){
  const distance=Math.hypot(dx,dy);
  if(distance<9)return null;
  if(distance>=horizontalDistance&&Math.abs(dx)>Math.abs(dy)*horizontalBias)return 'horizontal';
  if(Math.abs(dy)>Math.abs(dx)*1.25||distance>24)return 'vertical';
  return null;
}
export function releaseAction(dx,axis){return axis==='horizontal'&&Math.abs(dx)>=threshold?(dx<0?'share':'read'):null;}
export function feedText(html=''){
  return html.replace(/<[^>]*>/g,' ').replace(/&(?:nbsp|ensp|emsp|thinsp|#0*160|#x0*a0);/gi,' ')
    .replace(/\s+/g,' ').trim();
}
export function closingReadingPrompt(text){
  return /\b(?:continue reading|read (?:more(?!\s+(?:than|into|about|of|books?|papers?|carefully|closely|slowly|widely)\b)|(?:the )?(?:full|entire) (?:article|story|post|review|piece|report|interview)))\b/i.test(text.slice(-360));
}
export function excerpt(story){
  const html=story.story_content||'',text=feedText(html);
  return (!text&&!/<img\b/i.test(html))||closingReadingPrompt(text)||/\[(?:\.{3}|…)\]\s*$/.test(text);
}
export function folderOptions(folders,prefix='') {return (folders||[]).flatMap(item=>{if(typeof item!=='object')return [];return Object.entries(item).flatMap(([name,children])=>{const collect=xs=>xs.flatMap(x=>typeof x==='object'?Object.values(x).flatMap(collect):[String(x)]);const label=prefix+name;return [{label,feeds:collect(children)},...folderOptions(children,label+' / ')];});});}
export async function commitAction(action,{share,mark,advance,defer}){if(action==='defer'){await defer();return;}if(action==='share')await share();await mark();await advance();}

// Approximate prose reading pace; callers pass sanitized article text only.
export function readingTimeMinutes(text){
  const words=(text||'').match(/\S+/gu)?.length||0;
  return words?Math.max(1,Math.ceil(words/225)):0;
}
export function readingTimeLabel(text){
  const minutes=readingTimeMinutes(text);
  return minutes?minutes+' min read':'';
}
export function readingProgressLabel(totalMinutes,progress){
  if(!totalMinutes||totalMinutes<1)return '';
  const ratio=Math.max(0,Math.min(1,Number.isFinite(progress)?progress:0));
  const read=Math.min(totalMinutes,Math.round(ratio*totalMinutes));
  return `${read}/${totalMinutes} ${totalMinutes===1?'min':'mins'} read`;
}

const namedHtmlEntities={quot:'"',amp:'&',lt:'<',gt:'>',apos:"'",nbsp:' ',hellip:'…',ndash:'–',mdash:'—',lsquo:'‘',rsquo:'’',ldquo:'“',rdquo:'”',eacute:'é',egrave:'è',ecirc:'ê',aacute:'á',agrave:'à',acirc:'â',oacute:'ó',uacute:'ú',ntilde:'ñ',ccedil:'ç',copy:'©',reg:'®',trade:'™'};
export function decodeHtmlEntities(value='',document=globalThis.document){
  let text=typeof value==='string'?value:'';
  for(let pass=0;pass<3&&text.includes('&');pass++){
    const next=text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z][a-z0-9]*));/gi,(match,hex,dec,name)=>{
      if(name)return namedHtmlEntities[name]??namedHtmlEntities[name.toLowerCase()]??match;
      const code=hex?parseInt(hex,16):parseInt(dec,10);
      try{return Number.isFinite(code)&&code>0&&code<=0x10ffff?String.fromCodePoint(code):match;}catch{return match;}
    });
    if(next===text)break;
    text=next;
  }
  if(document?.createElement&&/&(?:#[xX][\da-fA-F]+|#\d+|[a-zA-Z][\da-zA-Z]+);/.test(text)){
    const textarea=document.createElement('textarea');
    // Decode HTML references as text while preserving literal angle brackets.
    textarea.innerHTML=text.replace(/</g,'&lt;');
    text=textarea.value;
  }
  return text;
}
function knownAuthor(value){const author=decodeHtmlEntities(typeof value==='string'?value:'').trim();return /^unknown(?: author)?$/i.test(author)?'':author;}
function normalizeName(value){return String(value||'').normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();}

export function decodeStoryTitle(title='',document=globalThis.document){
  return decodeHtmlEntities(title,document);
}

function proxiedArticleImage(url){
  let source;
  if(url.hostname==='substackcdn.com'||url.hostname==='cdn.substack.com'){
    source=url.pathname.match(/^\/image\/fetch\/[^/]+\/(.+)$/)?.[1];
  }else if(url.hostname==='imageproxy.newsblur.com'){
    source=url.pathname.match(/^\/(?:[^/]+,)?sc,s[\w-]{43}(?:=|%3D)\/(.+)$/i)?.[1];
  }else if(/^\/_next\/image\/?$/i.test(url.pathname)&&url.searchParams.get('url')){
    source=url.searchParams.get('url');
  }else if(/^\/_image\/?$/i.test(url.pathname)&&url.searchParams.get('href')){
    source=url.searchParams.get('href');
  }
  if(!source)return null;
  try{
    // An unescaped target carries its query in the outer URL.
    const decoded=/^https?:\/\//i.test(source)?source+url.search:decodeURIComponent(source);
    const original=new URL(decoded,url.origin);
    return ['http:','https:'].includes(original.protocol)&&!original.username&&!original.password?original:null;
  }catch{return null;}
}

function articleImageSource(value){
  let url=new URL(value);
  if(!['http:','https:'].includes(url.protocol))return null;
  for(let depth=0;depth<3;depth++){
    const original=proxiedArticleImage(url);
    if(!original)break;
    url=original;
  }
  return url;
}

export function isGeneratedArticleImage(value){
  try{
    const url=articleImageSource(value);
    if(!url)return false;
    // Lex on Tech renders a title and excerpt into numbered social cards.
    if(/^(?:www\.)?lexontech\.org$/.test(url.hostname)&&/^\/img\/og\/\d+\.(?:png|jpe?g)$/i.test(url.pathname))return true;
    // GitHub issues/repos attach opengraph summary cards, brand assets, or identicons rather than post images.
    if(url.hostname==='opengraph.githubassets.com'||url.hostname==='github.githubassets.com')return true;
    if(/^(?:www\.)?github\.com$/i.test(url.hostname)&&
      /^\/(?:fluidicon\.png|apple-touch-icon[^/]*\.png|identicons\/|images\/modules\/logos_page\/)/i.test(url.pathname))return true;
    if(/^(?:www\.)?github\.blog$/i.test(url.hostname)&&/generic-invertocat-logo/i.test(url.pathname))return true;
    return false;
  }catch{return false;}
}

export function isAuthorPortraitImage({src='',alt='',title='',context='',authors=[]}={}){
  const source=String(src||'');
  let path=source,host='';
  try{
    const url=articleImageSource(source);
    host=url?.hostname||'';
    path=url?decodeURIComponent(url.pathname+' '+url.search):decodeURIComponent(source);
  }catch{try{path=decodeURIComponent(source);}catch{}}
  if(host&&/^avatars\d*\.githubusercontent\.com$/i.test(host))return true;
  const marker=/(?:^|[\\/._\s-])(?:authors?|byline|profile|avatar|headshot|contributors?|writers?)(?=$|[\\/._\s-])|(?:^|[\\/._\s-])(?:author|writer|contributor)(?:photo|image|picture|avatar|portrait|headshot|profile)/i;
  const description=[alt,title].filter(Boolean).join(' ');
  const explicit=/\b(?:author|writer|contributor|headshot|avatar)\b.{0,35}\b(?:portrait|photo|image|picture|headshot|avatar)?\b|\b(?:portrait|headshot|avatar)\b.{0,35}\b(?:author|writer|contributor)\b/i;
  if(marker.test(path)||explicit.test(description))return true;
  const metadata=String(context||'');
  if(marker.test(metadata))return true;
  const candidate=normalizeName(description);
  if(!candidate)return false;
  return (Array.isArray(authors)?authors:[authors]).filter(Boolean).some(author=>{
    const name=normalizeName(author);
    if(!name)return false;
    return candidate===('photo of '+name)||candidate===('portrait of '+name)||
      candidate===('headshot of '+name)||candidate===('profile photo of '+name)||
      candidate===('profile picture of '+name)||candidate===('avatar of '+name);
  });
}

const flickrSizes={s:75,q:150,t:100,m:240,n:320,w:400,'':500,z:640,c:800,b:1024,h:1600,k:2048,
  '3k':3072,'4k':4096,'5k':5120,'6k':6144,o:Infinity};
function flickrRendition(url){
  if(!url||!/(?:^|\.)static(?:flickr|\.flickr)\.com$/i.test(url.hostname))return null;
  const match=url.pathname.match(/^\/\d+\/(\d+)_[a-f\d]+(?:_([a-z\d]+))?\.(?:jpe?g|png|gif|webp)$/i);
  if(!match)return null;
  return {key:'flickr:'+match[1],size:flickrSizes[match[2]?.toLowerCase()||'']??0};
}
export function flickrImage(value){
  try{return flickrRendition(articleImageSource(value));}catch{return null;}
}

export function inlineEmojiText({className='',alt='',src=''}={}){
  const text=String(alt||'').trim();
  const hasEmoji=/[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(text);
  if(!hasEmoji)return null;
  const marked=String(className).split(/\s+/).some(name=>/^(?:emoji|wp-smiley|emojione)$/i.test(name));
  const source=String(src).toLowerCase();
  const emojiAsset=['twemoji','emojione','/images/core/emoji/','/emoji/','/emojis/'].some(part=>source.includes(part));
  return marked||emojiAsset?text:null;
}

export function articleImageKey(value){
  try{
    const url=articleImageSource(value);
    if(!url)return '';
    const flickr=flickrRendition(url);
    if(flickr)return flickr.key;
    if(/(?:^|\.)media\.tumblr\.com$/.test(url.hostname)){
      const modern=url.pathname.match(/^(\/[a-f\d]{16,}\/[^/]+)\/s\d+x\d+(?:_[^/]*)?\/[^/]+$/i);
      if(modern)return 'tumblr:'+modern[1];
      const legacy=url.pathname.match(/^\/(?:[^/]+\/)*(tumblr_[a-z\d]+(?:_r\d+)?)_\d+(\.[a-z\d]+)$/i);
      if(legacy)return 'tumblr:'+legacy[1]+legacy[2];
    }
    // Unwrap Jetpack / WordPress.com proxy i0.wp.com/<host>/<path>.
    let host=url.host.toLowerCase().replace(/^www\./,'');
    let pathname=url.pathname;
    if(/^i[0-3]\.wp\.com$/i.test(host)){
      const unwrapped=pathname.match(/^\/([^/]+)(\/.*)$/);
      if(unwrapped){
        host=unwrapped[1].toLowerCase().replace(/^www\./,'');
        pathname=unwrapped[2];
      }
    }
    // Match resized renditions while keeping IDs and other distinguishing query parameters.
    for(const name of ['w','h','width','height','resize','fit','quality','q']){
      if(/^\d{1,5}(?:[x,]\d{1,5})?$/i.test(url.searchParams.get(name)||''))url.searchParams.delete(name);
    }
    if(/^\d{2,5}w$/i.test(url.searchParams.get('format')||''))url.searchParams.delete('format');
    if(url.searchParams.get('ssl')==='1')url.searchParams.delete('ssl');
    url.searchParams.sort();
    pathname=pathname
      .replace(/\.(avif|gif|jpe?g|png)\.webp$/i,'.$1')
      .replace(/(?:-\d{2,5}x\d{2,5}|-scaled)(?=\.(?:avif|gif|jpe?g|png|webp)$)/i,'');
    return host+pathname+url.search;
  }catch{return '';}
}

export function feedAddress(value){
  const address=typeof value==='string'?value.trim():'';
  const web=/^https?:\/\//i.test(address);
  const otherScheme=/^[a-z][a-z0-9+.-]*:(?!\d+(?:[/?#]|$))/i.test(address);
  if(!address||/^[/?#]/.test(address)||(!web&&otherScheme))return '';
  try{
    const url=new URL(web?address:'https://'+address);
    if(url.username||url.password)return '';
    url.hash='';
    return url.href;
  }catch{return '';}
}

export function isExplicitFeedUrl(value){
  const address=feedAddress(value);
  if(!address)return false;
  try{
    const url=new URL(address);
    const host=url.hostname.toLowerCase();
    const path=url.pathname.replace(/\/+$/,'').toLowerCase();
    if(/^(?:feeds?|rss)\./.test(host))return true;
    if(/\.(?:xml|rss|atom|rdf|json)$/i.test(path))return true;
    if(/(?:^|\/)(?:feed|feeds|rss|rss2|atom|syndication)(?:\.php)?(?:\/|$)/i.test(path))return true;
    if(url.searchParams.has('feed'))return true;
    const fmt=url.searchParams.get('format')||url.searchParams.get('alt')||url.searchParams.get('output')||url.searchParams.get('type')||'';
    if(/^(?:rss|rss2|atom|xml|feed)$/i.test(fmt))return true;
    return false;
  }catch{return false;}
}

export function shortFeedUrl(value){
  const address=feedAddress(value);
  if(!address)return '';
  try{
    const url=new URL(address);
    const host=url.hostname.replace(/^www\./i,'');
    const path=url.pathname.replace(/\/+$/,'');
    return host+path+(url.search||'');
  }catch{return address;}
}

export function formatFolderBreadcrumb(path){
  return Array.isArray(path)&&path.length?path.join('^'):'Top Level';
}

export function newsletterImageSource(value,base,secureImages){
  const source=typeof value==='string'?value.trim():'';
  if(!source)return '';
  const raster=/^data:image\/(?:png|jpe?g|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon);base64,[a-z\d+/\s]+={0,2}$/i;
  if(/^data:/i.test(source))return source.length<=12_000_000&&raster.test(source)?source.replace(/\s/g,''):'';
  const web=value=>{
    try{
      const url=new URL(value,base);
      return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password?url:null;
    }catch{return null;}
  };
  const direct=web(source);
  if(direct?.protocol==='https:')return direct.href;
  const cid=/^(?:https?:\/\/)?cid:(.+)$/i.exec(source)?.[1];
  const keys=cid?[source,'cid:'+cid,'http://cid:'+cid]:[source,direct?.href];
  for(const key of keys){
    if(!key||!secureImages||!Object.hasOwn(secureImages,key))continue;
    const resolved=secureImages[key];
    if(typeof resolved!=='string')continue;
    const proxy=web(resolved);
    // NewsBlur can return a signed proxy URL whose upstream is still a CID.
    // The proxy cannot load that reference without an actual attachment URL.
    if(proxy?.protocol==='https:'&&!/\bcid(?::|%3a)/i.test(proxy.pathname))return proxy.href;
  }
  return direct?.href||'';
}

export function articleImageCandidates(value,base,secureImages){
  const source=typeof value==='string'?value.trim():'';
  if(!source||/^data:/i.test(source))return [];
  const web=raw=>{
    try{
      const url=new URL(raw,base);
      return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password?url:null;
    }catch{return null;}
  };
  const direct=web(source);
  if(!direct)return [];
  const altScheme=direct.protocol==='https:'?'http://'+direct.href.slice('https://'.length):'https://'+direct.href.slice('http://'.length);
  let proxyHref='';
  for(const key of [source,direct.href,altScheme]){
    if(!key||!secureImages||!Object.hasOwn(secureImages,key))continue;
    const resolved=secureImages[key];
    if(typeof resolved!=='string')continue;
    const proxy=web(resolved);
    if(proxy?.protocol==='https:'&&!/\bcid(?::|%3a)/i.test(proxy.pathname)){proxyHref=proxy.href;break;}
  }
  const list=direct.protocol==='https:'?[direct.href,proxyHref]:[proxyHref,'https://'+direct.href.slice('http://'.length)];
  return [...new Set(list.filter(Boolean))];
}

export function blueskyDestination(url){
  if(!url||url.username||url.password||!['https:','http:'].includes(url.protocol)||!['bsky.app','www.bsky.app'].includes(url.hostname))return '';
  let pathname=url.pathname;
  try{pathname=decodeURIComponent(pathname);}catch{}
  const path=pathname.match(/^\/profile\/([a-z0-9.:_-]+)(?:\/post\/([a-z0-9_-]+))?\/?$/i);
  return path?(path[2]?'post':'profile'):'';
}

export function shortPostKind(story,feed={}){
  try{
    const url=new URL(story.story_permalink);
    const bluesky=blueskyDestination(url);
    if(bluesky)return 'bluesky-'+bluesky;
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password||
       !['theverge.com','www.theverge.com'].includes(url.hostname))return '';
    for(const value of [feed.feed_address,story.id]){
      try{
        const source=new URL(value);
        if(['theverge.com','www.theverge.com'].includes(source.hostname)&&
           (/^\/rss\/quickposts(?:\/index\.xml)?\/?$/i.test(source.pathname)||source.searchParams.get('post_type')==='vm_quickpost'))return 'verge-quick';
      }catch{}
    }
  }catch{}
  return '';
}

const sentenceSegmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'sentence'}):null;
export function untitledPostHeading(text){
  const [first,following]=text.trim().split(/\r?\n[ \t]*\r?\n/,2);
  if(!first)return '';
  if(following&&!first.includes('\n'))return first.trim();
  const line=first.replace(/\s+/g,' ').trim();
  if(sentenceSegmenter){
    for(const {segment} of sentenceSegmenter.segment(line))return segment.trim()||line;
  }
  return line.split(/(?<=[.!?])\s+/,1)[0];
}

export function isXkcdComicImage(value,base){
  try{
    const url=new URL(value,base);
    return ['http:','https:'].includes(url.protocol)&&url.hostname==='imgs.xkcd.com'&&/^\/comics\/[^/]+$/.test(url.pathname);
  }catch{return false;}
}

export function isNewsletter(story={},feed={}){
  if(story.is_newsletter===true||feed.is_newsletter===true||feed.is_newsletter===1||/^(?:https?:\/\/)?newsletter:/i.test(feed.feed_address||''))return true;
  try{const url=new URL(story.story_permalink);return ['newsblur.com','www.newsblur.com'].includes(url.hostname)&&/^\/newsletters\/story\//.test(url.pathname);}catch{return false;}
}
export function articleAuthor(story,feed={}){
  if(isNewsletter(story,feed))return '';
  const author=knownAuthor(story.story_authors),title=feed.feed_title||story.publisher||'';
  const name=normalizeName(author);
  return name&&(' '+normalizeName(title)+' ').includes(' '+name+' ')?'':author;
}
export function articleUrl(story,feed={}){
  if(isNewsletter(story,feed)){
    try{const url=new URL(story.story_permalink);if(['newsblur.com','www.newsblur.com'].includes(url.hostname)&&url.protocol==='https:'&&/^\/newsletters\/story\//.test(url.pathname))return url.href;}catch{}
    return /^\d+:[\w-]+$/.test(story.story_hash||'')?'https://www.newsblur.com/newsletters/story/'+encodeURIComponent(story.story_hash)+'/':'';
  }
  try{const url=new URL(story.story_permalink);return ['https:','http:'].includes(url.protocol)?url.href:'';}catch{return '';}
}
export function archiveArticleUrl(rawUrl){
  try{
    const url=new URL(rawUrl);
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password)return '';
    return 'https://archive.ph/newest/'+url.origin+url.pathname;
  }catch{return '';}
}

export function feedHomepage(feed={}){try{const url=new URL(feed.feed_link);return ['https:','http:'].includes(url.protocol)?url.href:'';}catch{return '';}}
export function newsletterSenderAddress(story={},feed={}){
  if(!isNewsletter(story,feed))return '';
  const emailRe=/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+/i;
  for(const raw of [feed.feed_address,story.story_authors,feed.feed_link]){
    if(typeof raw!=='string'||!raw.trim())continue;
    const stripped=raw.trim().replace(/^(?:https?:\/\/)?newsletter:/i,'').replace(/^mailto:/i,'');
    const match=stripped.match(emailRe);
    if(match)return match[0];
  }
  return '';
}
