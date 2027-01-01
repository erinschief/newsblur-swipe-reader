import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import * as logic from '../public/logic.js';
import {direction,releaseAction,commitAction,folderOptions,excerpt,readingTimeLabel,readingTimeMinutes,readingProgressLabel,isNewsletter,articleAuthor,articleUrl,feedHomepage,articleImageKey,inlineEmojiText,isGeneratedArticleImage,isAuthorPortraitImage,decodeHtmlEntities,articleImageCandidates,closingReadingPrompt,flickrImage,isXkcdComicImage,newsletterImageSource,shortPostKind,untitledPostHeading} from '../public/logic.js';
import * as library from '../public/library.js';
import * as visibility from '../public/visibility.js';
import * as deck from '../public/deck.js';
import * as motion from '../public/motion.js';
import * as gestures from '../public/gestures.js';
import * as imageViewer from '../public/image-viewer.js';
import * as training from '../public/training.js';
import * as resume from '../public/resume.js';
import * as undo from '../public/undo.js';
import * as offlineModule from '../public/offline.js';
import * as raindrop from '../public/raindrop-settings.js';
import * as instapaper from '../public/instapaper-settings.js';
import * as articleReader from '../public/article-reader.js';
import {parseDocument} from '../public/vendor/defuddle.js';

test('publisher emoji images become inline Unicode characters without converting ordinary images',()=>{
  const hand='👋🏽';
  assert.equal(inlineEmojiText({className:'emoji',alt:hand,src:'https://s.w.org/images/core/emoji/16.0.1/svg/1f44b-1f3fd.svg'}),hand);
  assert.equal(inlineEmojiText({className:'',alt:hand,src:'https://twemoji.maxcdn.com/v/latest/svg/1f44b.svg'}),hand);
  assert.equal(inlineEmojiText({className:'emoji',alt:'newsletter logo',src:'https://example.com/logo.png'}),null);
  assert.equal(inlineEmojiText({className:'publisher-avatar',alt:hand,src:'https://example.com/avatar.png'}),null);
});

test('Flickr feed photos match across CDN sizes and original-image secrets',()=>{
  const feed='https://live.staticflickr.com/65535/55682365356_b79b5fc0b8_m.jpg';
  const large=feed.replace('_m.jpg','_b.jpg');
  const original='https://live.staticflickr.com/65535/55682365356_61ce52e30d_o.jpg';
  assert.equal(articleImageKey(feed),articleImageKey(large));
  assert.equal(articleImageKey(feed),articleImageKey(original));
  assert.ok(flickrImage(feed).size<flickrImage(large).size);
  assert.ok(flickrImage(large).size<flickrImage(original).size);
  assert.notEqual(articleImageKey(feed),articleImageKey(feed.replace('55682365356','55682365355')));
  assert.equal(flickrImage(feed.replace('live.staticflickr.com','staticflickr.com.example.org')),null);
});
import {api,configureAuth,requestFor} from '../public/newsblur.js';
import {createApp} from '../server.js';
test('direction lock protects native scrolling and threshold requires release distance',()=>{assert.equal(direction(4,2),null);assert.equal(direction(20,80),'vertical');assert.equal(direction(80,20),'horizontal');assert.equal(releaseAction(107,'horizontal'),null);assert.equal(releaseAction(-108,'horizontal'),'share');assert.equal(releaseAction(108,'horizontal'),'read');assert.equal(releaseAction(180,'vertical'),null);});
test('share cancellation and failure never mark or advance',async()=>{for(const name of ['AbortError','NotAllowedError']){let calls=[];await assert.rejects(commitAction('share',{share:async()=>{throw Object.assign(new Error('failed'),{name});},mark:async()=>calls.push('mark'),advance:()=>calls.push('advance')}));assert.deepEqual(calls,[]);}});
test('successful handoff precedes read, which precedes advancing',async()=>{let calls=[];await commitAction('share',{share:async()=>calls.push('share'),mark:async()=>calls.push('mark'),advance:()=>calls.push('advance')});assert.deepEqual(calls,['share','mark','advance']);});
test('read failure preserves current story',async()=>{let advanced=false;await assert.rejects(commitAction('read',{mark:async()=>{throw Error('offline');},advance:()=>advanced=true}));assert.equal(advanced,false);});
test('article image matching recognizes resize variants without merging distinct pictures',()=>{
  const tumblr='0123456789abcdef/post-id-b1';
  assert.equal(articleImageKey(`https://64.media.tumblr.com/${tumblr}/s540x810/small.jpg`),
    articleImageKey(`https://66.media.tumblr.com/${tumblr}/s1280x1920/full.jpg`));
  assert.notEqual(articleImageKey(`https://64.media.tumblr.com/${tumblr}/s540x810/small.jpg`),
    articleImageKey('https://64.media.tumblr.com/abcdef0123456789/post-id-b1/s540x810/other.jpg'));
  assert.equal(articleImageKey('https://site.example/comic-320x400.png?width=320&id=9'),articleImageKey('https://site.example/comic.png?id=9'));
  assert.notEqual(articleImageKey('https://site.example/comic.png?id=9'),articleImageKey('https://site.example/comic.png?id=10'));
  assert.equal(isXkcdComicImage('//imgs.xkcd.com/comics/sample.png','https://xkcd.com/123/'),true);
  assert.equal(isXkcdComicImage('https://imgs.xkcd.com.example/comics/sample.png'),false);
});
test('article image matching unwraps Substack and NewsBlur renditions without conflating different originals',()=>{
  const original='https://substack-post-media.s3.amazonaws.com/public/images/photo_1600x900.jpg?asset=5';
  const thumbnail='https://substackcdn.com/image/fetch/w_192,c_fill,f_auto/'+encodeURIComponent(original);
  const inline='https://cdn.substack.com/image/fetch/w_1200,c_limit,f_auto/'+original;
  const wrapped='https://imageproxy.newsblur.com/192,sc,s'+'A'.repeat(43)+'=/'+thumbnail;
  for(const rendition of [thumbnail,inline,wrapped])assert.equal(articleImageKey(rendition),articleImageKey(original));
  assert.notEqual(articleImageKey(thumbnail.replace('asset%3D5','asset%3D6')),articleImageKey(original));
  assert.notEqual(articleImageKey(thumbnail.replace('photo_','another_')),articleImageKey(original));
  const otherHost=thumbnail.replace('substackcdn.com','substackcdn.com.example');
  assert.notEqual(articleImageKey(otherHost),articleImageKey(original));
});

test('newsletter images can use inline raster data and real NewsBlur attachment URLs',()=>{
  const base='https://www.newsblur.com/newsletters/story/1:example';
  const raster='data:image/png;base64,iVBORw0KGgo=';
  const attachment='https://images.example/puzzle.png';
  const original='http://images.example/header.png';
  assert.equal(newsletterImageSource(raster,base),raster);
  assert.equal(newsletterImageSource('data:image/svg+xml;base64,abcd',base),'');
  assert.equal(newsletterImageSource('cid:puzzle',base,{'http://cid:puzzle':attachment}),attachment);
  assert.equal(newsletterImageSource('http://cid:puzzle',base,{'http://cid:puzzle':'https://imageproxy.newsblur.com/signed/http://cid:puzzle'}),'');
  assert.equal(newsletterImageSource(original,base,{[original]:attachment}),attachment);
  assert.equal(newsletterImageSource('/img/header.png',base),'https://www.newsblur.com/img/header.png');
});
test('folders include descendants and short complete articles stay in feed format',()=>{assert.deepEqual(folderOptions([{Design:[1,{Cities:[2]}]}]),[{label:'Design',feeds:['1','2']},{label:'Design / Cities',feeds:['2']}]);assert.equal(excerpt({story_content:'<p>A short complete article.</p>'}),false);});
test('closing reading cues identify long excerpts despite markup, spacing, and a short footer',()=>{
  const paragraphs='<p>'+('A feed excerpt. '.repeat(60))+'</p>';
  const story=story_content=>({story_content});
  assert.equal(excerpt(story(paragraphs+'<p><strong>Continue</strong>&nbsp;<span>reading</span> →</p><p>Published by Example</p>')),true);
  assert.equal(excerpt(story(paragraphs+'<a>Read the full report</a>')),true);
  assert.equal(excerpt(story(paragraphs+'<a>Read full article</a>')),true);
  assert.equal(excerpt(story('<p>Continue reading to learn more.</p>'+paragraphs)),false);
});

test('static server rejects all former authentication routes',async()=>{const server=createApp();await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;try{assert.equal((await fetch(base+'/api/feeds')).status,410);assert.equal((await fetch(base+'/.env')).status,404);assert.equal((await fetch(base+'/api/login',{method:'POST',headers:{Origin:'https://evil.example'},body:'{}'})).status,410);const home=await fetch(base);assert.equal(home.status,200);assert.equal((await fetch(base+'/index.html')).status,200);for(const name of ['library.js','image-viewer.js','training.js','training-rules.js'])assert.equal((await fetch(base+'/'+name)).status,200,name);assert.match(home.headers.get('content-security-policy'),/frame-ancestors 'none'/);assert.match(await home.text(),/On Deck/);}finally{await new Promise(r=>server.close(r));}});

test('protected request routes exclude password login and never rely on cross-site cookies',()=>{
  for(const [path,body] of [['feeds'],['probe'],['stories?feed=1&feed=2'],['text?hash=1%3Aabc'],['story?hash=1%3Aabc'],['read',{hash:'1:abc'}]]){
    const {url,options}=requestFor(path,body);
    assert.equal(new URL(url).origin,'https://www.newsblur.com');assert.equal(options.credentials,'omit');assert.equal(options.cache,'no-store');assert.equal(options.headers?.Cookie,undefined);
  }
  assert.throws(()=>requestFor('login',{username:'test',password:'secret'}),/Unsupported/);
  assert.throws(()=>requestFor('logout',{}),/Unsupported/);
  assert.throws(()=>requestFor('https://evil.example/steal'),/Unsupported/);
});

test('short posts use verified feed and permalink formats',()=>{
  const quick={story_permalink:'https://www.theverge.com/games/123/dispatch',id:'https://www.theverge.com/?post_type=vm_quickpost&p=123'};
  assert.equal(shortPostKind(quick),'verge-quick');
  assert.equal(shortPostKind({...quick,id:''},{feed_address:'https://www.theverge.com/rss/quickposts/'}),'verge-quick');
  assert.equal(shortPostKind({...quick,id:''},{feed_address:'https://www.theverge.com/rss/index.xml'}),'');
  assert.equal(shortPostKind({...quick,story_permalink:'https://theverge.com.example/news/123'}),'');
  assert.equal(shortPostKind({story_permalink:'https://bsky.app/profile/did:plc:author/post/abc'}),'bluesky-post');
  assert.equal(shortPostKind({story_permalink:'https://bsky.app/profile/publisher.example'}),'bluesky-profile');
});

test('untitled posts use a standalone opening line or the first sentence',()=>{
  assert.equal(untitledPostHeading('First sentence. Still the heading.\n\nBody text.'),'First sentence. Still the heading.');
  assert.equal(untitledPostHeading('First sentence. Second sentence.\nThird sentence.'),'First sentence.');
  assert.equal(untitledPostHeading('First line\ncontinues here. Then a new sentence.'),'First line continues here.');
  assert.equal(untitledPostHeading('  '),'');
});

test('new subscriptions send a cleaned website or RSS URL directly to NewsBlur',()=>{
  const request=requestFor('add-feed',{url:' example.com/rss#top '});
  assert.equal(request.url,'https://www.newsblur.com/reader/add_url');
  assert.equal(request.options.method,'POST');
  assert.equal(request.options.credentials,'omit');
  assert.equal(request.options.body.get('url'),'https://example.com/rss');
  assert.equal(request.options.body.has('folder_path'),false);
  const nested=requestFor('add-feed',{url:'example.com',folder:['Work','News']});
  assert.equal(nested.options.body.get('folder_path'),'["Work","News"]');
  assert.throws(()=>requestFor('add-feed',{url:'example.com',folder:['Work',42]}),/folder/);
  for(const url of ['javascript:alert(1)','ftp://example.com/rss','https://name:secret@example.com/rss','/rss',''])assert.throws(()=>requestFor('add-feed',{url}),/address/);
});

test('adding a post looks for a section or homepage feed and keeps the selected folder',async()=>{
  const post='https://example.com/journal/2026/11/post/?from=share';
  const responses=[
    {code:-1,message:'This address does not point to an RSS feed or a website with an RSS feed.'},
    {code:-1,message:'No feed found for this URL.'},
    {code:1,feed:{feed_title:'Example Publishing'}}
  ];
  const requests=[];
  configureAuth({async request(url,options){
    assert.equal(url,'https://www.newsblur.com/reader/add_url');
    requests.push(options.body);
    return Response.json(responses.shift());
  }});
  try{
    const result=await api('add-feed',{url:post,folder:['News','Journal']});
    assert.equal(result.feed.feed_title,'Example Publishing');
    assert.deepEqual(requests.map(body=>body.get('url')),[post,'https://example.com/journal/','https://example.com/']);
    assert.ok(requests.every(body=>body.get('folder_path')==='["News","Journal"]'));
  }finally{configureAuth(undefined);}
});

test('feed discovery stops after success, explicit feed failures, or other provider errors',async()=>{
  const post='https://example.com/journal/post';
  const missing={code:-1,message:'No feed found for this URL.'};
  const cases=[
    {url:post,result:{code:1,feed:{feed_title:'Journal'}},code:1},
    {url:'https://example.com/journal/rss.xml',result:missing,error:/No feed found/},
    {url:'https://example.com/?feed=rss2',result:missing,error:/No feed found/},
    {url:post,result:{code:-1,message:'The selected folder does not exist.'},error:/selected folder/},
    {url:post,result:{...missing,authenticated:false},error:/No feed found for this URL/},
    {url:post,status:403,error:/denied access/},
    {url:post,failure:new DOMException('Timed out','TimeoutError'),error:{name:'TimeoutError'}}
  ];
  try{
    for(const {url,result,status,failure,code,error} of cases){
      const requests=[];
      configureAuth({async request(_endpoint,options){
        requests.push(options.body.get('url'));
        if(failure)throw failure;
        return Response.json(result??{},{status});
      }});
      if(error)await assert.rejects(api('add-feed',{url}),error);
      else assert.equal((await api('add-feed',{url})).code,code);
      assert.deepEqual(requests,[url]);
    }
  }finally{configureAuth(undefined);}
});

test('feed moves use full folder paths, including an empty path for the root',()=>{
  const {url,options}=requestFor('move-feed',{feed:42,from:[['Work','News'],['Home','News'],[]],to:[]});
  assert.equal(url,'https://www.newsblur.com/reader/move_feed_to_folders');
  assert.equal(options.method,'POST');
  assert.equal(options.credentials,'omit');
  assert.equal(options.body.get('feed_id'),'42');
  assert.deepEqual(JSON.parse(options.body.get('in_folder_paths')),[['Work','News'],['Home','News'],[]]);
  assert.deepEqual(JSON.parse(options.body.get('to_folder_paths')),[[]]);
  assert.throws(()=>requestFor('move-feed',{feed:'folder',from:[[]],to:[]}),/valid/);
  assert.throws(()=>requestFor('move-feed',{feed:42,from:[[]],to:['']}),/valid/);
});

test('renaming a feed posts its id and editable title to NewsBlur',()=>{
  const {url,options}=requestFor('rename-feed',{feed:'42',title:'  Puzzle Digest 📧  '});
  assert.equal(url,'https://www.newsblur.com/reader/rename_feed');
  assert.equal(options.method,'POST');
  assert.equal(options.body.get('feed_id'),'42');
  assert.equal(options.body.get('feed_title'),'Puzzle Digest 📧');
  assert.throws(()=>requestFor('rename-feed',{feed:'sample',title:'Name'}),/valid feed title/);
  assert.throws(()=>requestFor('rename-feed',{feed:'42',title:'  '}),/valid feed title/);
});

test('only extraction retries request a fresh NewsBlur parse',()=>{
  const normal=new URL(requestFor('text?hash=1%3Aabc').url);
  const retry=new URL(requestFor('text?hash=1%3Aabc&force=true').url);
  assert.equal(normal.searchParams.has('force'),false);
  assert.equal(retry.searchParams.get('story_hash'),'1:abc');
  assert.equal(retry.searchParams.get('force'),'true');
});

test('the article-page fallback loads archived HTML for the same story through NewsBlur',async()=>{
  const archived='<article><p>Archived story body</p></article>';
  configureAuth({async request(url,options){
    assert.equal(url,'https://www.newsblur.com/rss_feeds/original_story?story_hash=1%3Aabc');
    assert.equal(options.method,'GET');
    assert.equal(options.credentials,'omit');
    return new Response(archived,{headers:{'Content-Type':'text/html'}});
  }});
  try{assert.equal(await api('article-page?hash=1%3Aabc'),archived);}
  finally{configureAuth(undefined);}
});

test('reading estimates use 225 words per minute, round up and omit empty bodies',()=>{
  assert.equal(readingTimeLabel(''), '');assert.equal(readingTimeLabel(' \n\t '), '');
  assert.equal(readingTimeLabel('A short article.'), '1 min read');
  assert.equal(readingTimeLabel('word '.repeat(225)), '1 min read');
  assert.equal(readingTimeLabel('word '.repeat(226)), '2 min read');
  assert.equal(readingTimeLabel('word\n'.repeat(1125)), '5 min read');
  assert.equal(readingTimeMinutes('word '.repeat(225*13)), 13);
  assert.equal(readingProgressLabel(0, 0.5), '');
  assert.equal(readingProgressLabel(1, 0), '1 min left');
  assert.equal(readingProgressLabel(1, 1), '0 mins left');
  assert.equal(readingProgressLabel(13, 5/13), '8 mins left');
  assert.equal(readingProgressLabel(13, 1.4), '0 mins left');
});

test('newsletter detection uses NewsBlur feed metadata and permalinks, and excludes sender bylines',()=>{
  for(const feed of [{is_newsletter:true},{feed_address:'newsletter:123:sender@example.test'},{feed_address:'http://newsletter:123:sender@example.test'}]){assert.equal(isNewsletter({},feed),true);assert.equal(articleAuthor({story_authors:'Sender <sender@example.test>'},feed),'');}
  const story={story_permalink:'https://www.newsblur.com/newsletters/story/123:abcdef/',story_authors:'Sender'};assert.equal(isNewsletter(story),true);assert.equal(articleAuthor(story),'');assert.equal(articleUrl(story),story.story_permalink);
  assert.equal(articleUrl({story_hash:'123:abcdef',story_permalink:'https://publisher.example.test/landing'}, {is_newsletter:true}),'https://www.newsblur.com/newsletters/story/123%3Aabcdef/');
  assert.equal(isNewsletter({story_permalink:'https://newsblur.com.evil.test/newsletters/story/123:x/'}),false);
});
test('bylines omit author names contained as full phrases in feed titles, ignoring case and punctuation',()=>{
  for(const title of ["John Smith’s Blog",'Notes by JOHN SMITH','John Smith'])assert.equal(articleAuthor({story_authors:' John Smith '},{feed_title:title}),'');
  assert.equal(articleAuthor({story_authors:'Ann'},{feed_title:'Annual Review'}),'Ann');
  assert.equal(articleAuthor({story_authors:'Another Writer'},{feed_title:'John Smith'}),'Another Writer');
  assert.equal(articleAuthor({story_authors:''},{feed_title:'John Smith'}),'');
});
test('feed article links accept only web URLs and never construct an auth URL',()=>{
  assert.equal(articleUrl({story_permalink:'https://example.test/article'}),'https://example.test/article');
  for(const story_permalink of ['javascript:alert(1)','data:text/html,test','file:///etc/passwd','invalid'])assert.equal(articleUrl({story_permalink}),'');
  assert.equal(articleUrl({story_hash:'invalid',is_newsletter:true}),'');
});

test('feed homepages use only a supplied web homepage, without guessing from feed addresses',()=>{
  assert.equal(feedHomepage({feed_link:'https://publisher.example.test/'}),'https://publisher.example.test/');
  for(const feed of [{},{feed_address:'https://publisher.example.test/rss'},{feed_link:'javascript:alert(1)'},{feed_link:'mailto:person@example.test'}])assert.equal(feedHomepage(feed),'');
});

test('GitHub generated logos/avatars are excluded while issue post images are kept',()=>{
  assert.equal(isGeneratedArticleImage('https://opengraph.githubassets.com/abc/owner/repo/issues/1'),true);
  assert.equal(isGeneratedArticleImage('https://github.githubassets.com/images/modules/logos_page/GitHub-Mark.png'),true);
  assert.equal(isGeneratedArticleImage('https://github.com/fluidicon.png'),true);
  assert.equal(isAuthorPortraitImage({src:'https://avatars.githubusercontent.com/u/12345?v=4'}),true);
  assert.equal(isGeneratedArticleImage('https://github.com/user-attachments/assets/abc-real-screenshot.png'),false);
  assert.equal(isAuthorPortraitImage({src:'https://github.com/user-attachments/assets/abc-real-screenshot.png'}),false);
});

test('author HTML entities decode cleanly and articleImageCandidates resolves HTTPS/proxy fallbacks',()=>{
  assert.equal(decodeHtmlEntities('Elizabeth O&#039;Gorek &amp; Co.'),"Elizabeth O'Gorek & Co.");
  assert.equal(articleAuthor({story_authors:'Elizabeth O&#039;Gorek'},{feed_title:'HillRag'}),"Elizabeth O'Gorek");
  const base='https://www.hillrag.com/2026/12/10/post/';
  assert.deepEqual(
    articleImageCandidates('http://www.hillrag.com/wp-content/uploads/photo.jpg',base,{'http://www.hillrag.com/wp-content/uploads/photo.jpg':'https://imageproxy.newsblur.com/signed/photo.jpg'}),
    ['https://imageproxy.newsblur.com/signed/photo.jpg','https://www.hillrag.com/wp-content/uploads/photo.jpg']
  );
  assert.deepEqual(
    articleImageCandidates('https://www.hillrag.com/wp-content/uploads/photo.jpg',base,{'https://www.hillrag.com/wp-content/uploads/photo.jpg':'https://imageproxy.newsblur.com/signed/photo.jpg'}),
    ['https://www.hillrag.com/wp-content/uploads/photo.jpg','https://imageproxy.newsblur.com/signed/photo.jpg']
  );
  assert.deepEqual(articleImageCandidates('data:image/gif;base64,R0lGODlh',base,{}),[]);
});

test('closingReadingPrompt ignores ordinary prose containing read more',()=>{
  const prose='<p>'+'Context. '.repeat(80)+'</p><p>People read more than ten books a year when articles stay engaging and well formatted.</p>';
  assert.equal(closingReadingPrompt(prose),false);
  assert.equal(excerpt({story_content:prose}),false);
});

test('unfollow delete-feed requests encode feed_id and in_folder safely',()=>{
  const {url,options}=requestFor('delete-feed',{feed:'42',folder:'Work'});
  assert.equal(url,'https://www.newsblur.com/reader/delete_feed');
  assert.equal(options.method,'POST');
  assert.equal(options.body.get('feed_id'),'42');
  assert.equal(options.body.get('in_folder'),'Work');
  assert.throws(()=>requestFor('delete-feed',{feed:'bad'}),/valid NewsBlur feed/);
});

async function createReaderCleanContext(){
  const liveDoc=parseDocument('<!doctype html><html><body></body></html>','https://reader.example/');
  const nodes=new Map();
  const get=id=>{
    if(!nodes.has(id)){
      const el=liveDoc.createElement('div');
      el.id=id;
      el.showModal=()=>{el.open=true;};
      el.close=()=>{el.open=false;};
      if(id==='picker'){el.selectedOptions=[];el.add=child=>el.append(child);}
      nodes.set(id,el);
    }
    return nodes.get(id);
  };
  get('undoToast').hidden=true;
  const page=new EventTarget();
  Object.assign(page,{innerHeight:800,innerWidth:390,scrollY:0,scrollTo:(x,y)=>{page.scrollY=y;}});
  const storage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
  const docProxy=new Proxy(liveDoc,{
    get(target,prop){
      if(prop==='getElementById')return get;
      if(prop==='querySelector')return selector=>get(selector);
      if(prop==='visibilityState')return 'visible';
      const val=Reflect.get(target,prop,target);
      return typeof val==='function'?val.bind(target):val;
    }
  });
  const navigations=[];
  const context=vm.createContext({
    ...logic,...library,...visibility,...deck,...motion,...gestures,...imageViewer,...training,...resume,...undo,...offlineModule,...raindrop,...instapaper,...articleReader,
    api:()=>new Promise(()=>{}),
    configureAuth:()=>{},
    createAuth:()=>({hasSession:()=>false}),
    initSettings:()=>({arrowDirection:()=>'swipe',expandSocialEmbed:()=>true,linkPeekKey:()=>'',favoriteFolder:()=>'',updateFavoriteFolders:()=>{},connection:()=>{}}),
    window:page,
    document:docProxy,
    navigator:{onLine:true},
    location:{href:'https://reader.example/',assign:url=>{navigations.push(url);}},
    localStorage:storage,
    sessionStorage:storage,
    Option:function(text,value){const opt=liveDoc.createElement('option');opt.textContent=text;opt.value=value;return opt;},
    Image:class{},
    DOMParser:class{parseFromString(html){return parseDocument('<!doctype html><html><body>'+(html||'')+'</body></html>','https://reader.example/');}},
    CSS:{supports:()=>true},
    NodeFilter:{SHOW_ELEMENT:1,SHOW_TEXT:4},
    URL,URLSearchParams,Event,Date,AbortController,DOMException,
    matchMedia:()=>({matches:true}),
    requestAnimationFrame:fn=>{fn();return 1;},
    cancelAnimationFrame:()=>{},
    setTimeout:()=>1,
    clearTimeout:()=>{},
    setInterval:()=>{},
    queueMicrotask
  });
  const source=(await readFile(new URL('../public/app.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'');
  vm.runInContext('"use strict";\n'+source,context);
  get('imageViewer').showModal=()=>{get('imageViewer').open=true;};
  get('imageViewer').close=()=>{get('imageViewer').open=false;};
  return {
    navigations,
    imageViewer:get('imageViewer'),
    clean(html,base='https://publisher.example/post',{newsletter,secureImages,feedUrls=[],newsletterLinks=false}={}){
      const out=liveDoc.createElement('div');
      context.__tHtml=html;context.__tBase=base;context.__tNews=newsletter;context.__tSec=secureImages;context.__tFeeds=feedUrls;context.__tLinks=newsletterLinks;
      const frag=vm.runInContext('clean(__tHtml,__tBase,undefined,undefined,__tNews,__tSec,undefined,undefined,[],__tFeeds,__tLinks)',context);
      out.append(frag);
      return out;
    },
    renderStory(story,feedMap={}){
      context.__rStory=story;context.__rFeeds=feedMap;
      return vm.runInContext(`(()=>{
        feeds={...feeds,...__rFeeds};
        const content=document.getElementById('cardContent');
        const body=document.createElement('div');
        body.className='body';
        content.replaceChildren(body);
        renderStoryBody(body,__rStory);
        return body;
      })()`,context);
    },
    activateTap(target){
      const resolved=target.closest?.('button.image-link-button[data-image-link-url]')||target.closest?.('img[data-viewer-image]')||target.closest?.('a');
      context.__tapTarget=resolved;
      return vm.runInContext('activateArticleTarget(__tapTarget)',context);
    },
    resetNavigation(){
      vm.runInContext('navigationInProgress=false;',context);
      get('imageViewer').open=false;
    }
  };
}

test('reader cleanup handles code blocks, section dividers, podcast promos, and same-site syndication footers',async()=>{
  const r=await createReaderCleanContext();

  // Item 6 + Item 8a + Item 9
  const article=r.clean(`
    <pre><code>const x = 1234567890;</code></pre>
    <p>Opening paragraph.</p>
    <div style="border-top: 1px solid #ccc"></div>
    <p>Middle section.</p>
    <hr>
    <p><strong>People were interested in these podcasts</strong></p>
    <hr>
    <div class="divider"></div>
    <p>Closing paragraph.</p>
  `,'https://www.washingtontimes.com/news/2026/dec/14/story/');
  assert.equal(article.querySelector('pre')?.dataset.swipeIgnore,'true');
  assert.doesNotMatch(article.textContent,/People were interested in these podcasts/);
  assert.equal(article.querySelectorAll('hr').length,1,'keeps structural divider without promo block');
  assert.match(article.textContent,/Opening paragraph\.[\s\S]*Middle section\.[\s\S]*Closing paragraph\./);

  // Item 10: Washingtonian same-site footer removed (with missing space before first), cross-site kept
  const sameSite=r.clean(`
    <p>Restaurant review body.</p>
    <p>The post <a href="https://washingtonian.com/2026/12/14/chef/">Chef Opens Restaurant Yet</a>first appeared on <a href="https://washingtonian.com/">Washingtonian</a>.</p>
  `,'https://washingtonian.com/2026/12/14/chef/',{feedUrls:[new URL('https://www.washingtonian.com/feed/')]});
  assert.doesNotMatch(sameSite.textContent,/first appeared on/);

  const syndicated=r.clean(`
    <p>Reporting body.</p>
    <p>The post <a href="https://otherpaper.example/story/">Source Story</a> first appeared on <a href="https://otherpaper.example/">Other Paper</a>.</p>
  `,'https://aggregator.example/repost/',{feedUrls:[new URL('https://aggregator.example/feed/')]});
  assert.match(syndicated.textContent,/first appeared on Other Paper/);
});

test('reader promotes lazy article images with referrerPolicy and falls back on error before hiding',async()=>{
  const r=await createReaderCleanContext();
  const out=r.clean(
    '<p><img src="data:image/gif;base64,R0lGODlh" data-src="https://www.hillrag.com/uploads/real.jpg" alt="Cafe 8"></p>',
    'https://www.hillrag.com/2026/12/10/cafe-8/',
    {secureImages:{'https://www.hillrag.com/uploads/real.jpg':'https://imageproxy.newsblur.com/signed/real.jpg'}}
  );
  const img=out.querySelector('img');
  assert.equal(img?.getAttribute('src'),'https://www.hillrag.com/uploads/real.jpg');
  assert.equal(img?.referrerPolicy,'no-referrer');
  const fireError=()=>{const ev=img.ownerDocument.createEvent('Event');ev.initEvent('error',false,false);img.dispatchEvent(ev);};
  fireError();
  assert.equal(img.src,'https://imageproxy.newsblur.com/signed/real.jpg');
  assert.equal(img.hidden,false);
  fireError();
  assert.equal(img.hidden,true);
});

test('HTML newsletters scroll data tables horizontally and show corner link buttons on linked images while keeping image viewer support',async()=>{
  const r=await createReaderCleanContext();
  const out=r.clean(`
    <table width="100%"><tr><td><p>Intro text</p></td></tr></table>
    <table width="100%">
      <thead><tr><th>Option</th><th>Share</th><th>Chart</th></tr></thead>
      <tbody>
        <tr><td>Choice A</td><td>21.9%</td><td><table width="44%" bgcolor="#3b82f6"><tr><td> </td></tr></table></td></tr>
        <tr><td>Choice B</td><td>78.1%</td><td><table width="78%" bgcolor="#ef4444"><tr><td> </td></tr></table></td></tr>
      </tbody>
    </table>
    <a href="https://newsletter.example/promo"><img src="https://img.example/banner.png" width="600" height="200" alt="Banner"></a>
    <img src="https://img.example/chart.png" width="600" height="400" alt="Standalone chart">
  `,'https://www.newsblur.com/newsletters/story/1:abc',{newsletter:'html'});

  const scrollers=[...out.querySelectorAll('.newsletter-table-scroll')];
  assert.equal(scrollers.length,1,'only data/chart table is wrapped in scroller');
  assert.equal(scrollers[0].dataset.swipeIgnore,'true');
  const dataTable=scrollers[0].querySelector('table');
  assert.ok(parseInt(dataTable.style.minWidth,10)>=460);
  const shareCell=[...dataTable.querySelectorAll('td')].find(td=>td.textContent.trim()==='21.9%');
  assert.equal(shareCell?.classList.contains('newsletter-cell-nowrap'),true);

  const imgs=[...out.querySelectorAll('img')];
  assert.equal(imgs.length,2);
  assert.equal(imgs[0].hasAttribute('data-viewer-image'),true,'linked newsletter image opens viewer on image tap');
  const bannerBtn=imgs[0].closest('.image-overlay-frame')?.querySelector('button.image-link-button');
  assert.equal(bannerBtn?.dataset.imageLinkUrl,'https://newsletter.example/promo');
  assert.equal(imgs[1].hasAttribute('data-viewer-image'),true,'unlinked newsletter image opens viewer');
  assert.equal(imgs[1].closest('.image-overlay-frame'),null,'unlinked newsletter image has no link button');
});

test('newsletter and RSS linked images open image viewer on image tap and navigate via the bottom-right link button',async()=>{
  const r=await createReaderCleanContext();

  // 1) Beehiiv RSS custom domain with tracking redirect + direct image self-link
  const beehiivBody=r.renderStory({
    story_hash:'10:1',
    story_feed_id:'10',
    story_permalink:'https://news.customdomain.example/p/issue-42',
    image_urls:['https://media.beehiiv.com/cdn-cgi/image/hero.jpg'],
    story_content:`
      <p><a href="https://link.mail.beehiiv.com/ss/c/abc123/sponsor"><img src="https://media.beehiiv.com/uploads/sponsor-banner.png" width="600" height="300" alt="Sponsor"></a></p>
      <p><a href="https://media.beehiiv.com/uploads/chart-full.png"><img src="https://media.beehiiv.com/uploads/chart-full.png" width="600" height="400" alt="Chart"></a></p>
      <p>Closing newsletter text.</p>
    `
  },{10:{feed_title:'Morning Brief',feed_address:'https://rss.beehiiv.com/feeds/xyz.xml'}});
  const sponsorImg=beehiivBody.querySelector('img[alt="Sponsor"]');
  const sponsorBtn=sponsorImg.closest('.image-overlay-frame')?.querySelector('button.image-link-button');
  const directChartImg=beehiivBody.querySelector('img[alt="Chart"]');
  assert.equal(sponsorImg.hasAttribute('data-viewer-image'),true);
  assert.equal(sponsorBtn?.dataset.imageLinkUrl,'https://link.mail.beehiiv.com/ss/c/abc123/sponsor');
  assert.equal(directChartImg.hasAttribute('data-viewer-image'),true);
  assert.equal(directChartImg.closest('.image-overlay-frame'),null);

  assert.equal(r.activateTap(sponsorImg),true);
  assert.equal(r.imageViewer.open,true,'tapping linked newsletter image opens image viewer');
  assert.deepEqual(r.navigations,[]);

  r.resetNavigation();
  assert.equal(r.activateTap(sponsorBtn),true);
  assert.deepEqual(r.navigations,['https://link.mail.beehiiv.com/ss/c/abc123/sponsor']);
  assert.equal(Boolean(r.imageViewer.open),false);

  r.resetNavigation();
  assert.equal(r.activateTap(directChartImg),true);
  assert.equal(r.imageViewer.open,true,'direct image self-link opens image viewer');

  // 2) Emoji-tagged RSS newsletter + Substackcdn image self-link vs Substack redirect link
  r.resetNavigation();
  r.navigations.length=0;
  const emojiFeedBody=r.renderStory({
    story_hash:'11:1',
    story_feed_id:'11',
    story_permalink:'https://newsletter.example/editions/1',
    story_content:`
      <p><a href="https://substack.com/redirect/2/eyJ..."><img src="https://substackcdn.com/image/fetch/hero.jpg" width="600" height="300" alt="Read promo"></a></p>
      <p><a href="https://substackcdn.com/image/fetch/w_1456/diagram.png"><img src="https://substackcdn.com/image/fetch/w_800/diagram.png" width="600" height="350" alt="Diagram"></a></p>
      <p>Closing newsletter text.</p>
    `
  },{11:{feed_title:'Design Notes 📧'}});
  const promoImg=emojiFeedBody.querySelector('img[alt="Read promo"]');
  const promoBtn=promoImg.closest('.image-overlay-frame')?.querySelector('button.image-link-button');
  const substackCdnImg=emojiFeedBody.querySelector('img[alt="Diagram"]');
  assert.equal(promoImg.hasAttribute('data-viewer-image'),true);
  assert.equal(promoBtn?.dataset.imageLinkUrl,'https://substack.com/redirect/2/eyJ...');
  assert.equal(substackCdnImg.hasAttribute('data-viewer-image'),true);
  assert.equal(substackCdnImg.closest('.image-overlay-frame'),null);

  assert.equal(r.activateTap(promoBtn),true);
  assert.deepEqual(r.navigations,['https://substack.com/redirect/2/eyJ...']);
  assert.equal(Boolean(r.imageViewer.open),false);

  // 3) Regular non-newsletter article opens image viewer on image tap and navigates via corner link button
  r.resetNavigation();
  r.navigations.length=0;
  const regularBody=r.renderStory({
    story_hash:'12:1',
    story_feed_id:'12',
    story_permalink:'https://blog.example/post-1',
    story_content:`
      <p><a href="https://clicks.sender.example/ls/click?upn=abc"><img src="https://blog.example/redirect-ad.jpg" width="600" height="250" alt="Tracked link"></a></p>
      <p><a href="https://blog.example/gallery/photo-1"><img src="https://blog.example/photo-1.jpg" width="600" height="400" alt="Gallery"></a></p>
      <p>Closing article text.</p>
    `
  },{12:{feed_title:'Tech Blog'}});
  const trackedImg=regularBody.querySelector('img[alt="Tracked link"]');
  const trackedBtn=trackedImg.closest('.image-overlay-frame')?.querySelector('button.image-link-button');
  const galleryImg=regularBody.querySelector('img[alt="Gallery"]');
  const galleryBtn=galleryImg.closest('.image-overlay-frame')?.querySelector('button.image-link-button');
  assert.equal(trackedImg.hasAttribute('data-viewer-image'),true);
  assert.equal(trackedBtn?.dataset.imageLinkUrl,'https://clicks.sender.example/ls/click?upn=abc');
  assert.equal(galleryImg.hasAttribute('data-viewer-image'),true);
  assert.equal(galleryBtn?.dataset.imageLinkUrl,'https://blog.example/gallery/photo-1');
  assert.equal(r.activateTap(trackedBtn),true);
  assert.deepEqual(r.navigations,['https://clicks.sender.example/ls/click?upn=abc']);
});

test('tracking pixels, broken images, and tiny images never leave floating overlay controls outside cards',async()=>{
  const r=await createReaderCleanContext();

  // 1) Static cleanup strips Sailthru open GIFs, LiveIntent linked beacons, and 2x6 pixels + empty wrappers
  const atlanticBody=r.renderStory({
    story_hash:'13:1',
    story_feed_id:'13',
    story_permalink:'https://www.theatlantic.com/newsletters/ordinary-extraordinary',
    story_content:`
      <p><img src="https://link.theatlantic.com/img/67890abc/1234abcd.gif" alt=""></p>
      <p><a href="https://li.theatlantic.com/click?s=1"><img src="https://li.theatlantic.com/imp?s=1" alt=""></a></p>
      <p><a href="https://li.theatlantic.com/click?s=2"><img src="https://tracker.example/ad-beacon.png" width="2" height="6" alt=""></a></p>
      <p><a href="https://www.theatlantic.com/courses"><img src="https://cdn.theatlantic.com/media/banner.png" width="600" height="200" alt="Ordinary Extraordinary"></a></p>
      <p>Welcome to Ordinary Extraordinary.</p>
    `
  },{13:{feed_title:'The Atlantic - Ordinary Extraordinary 📧'}});
  const atlanticImgs=[...atlanticBody.querySelectorAll('img')];
  assert.equal(atlanticImgs.length,1,'tracking pixels are stripped before rendering');
  assert.equal(atlanticImgs[0].alt,'Ordinary Extraordinary');
  assert.equal(atlanticImgs[0].classList.contains('article-image-preview'),true,'wrapped standalone image still gets article-image-preview');
  assert.equal(atlanticBody.querySelectorAll('.image-overlay-frame').length,1,'only the real linked banner has an overlay frame');
  assert.equal(atlanticBody.firstElementChild?.querySelector?.('img')?.alt,'Ordinary Extraordinary','leading empty tracking paragraphs are trimmed');

  // 2) Runtime error and 1x1 load collapse both the overlay frame and empty paragraph wrapper; only large loaded images enable controls
  const runtimeBody=r.renderStory({
    story_hash:'13:2',
    story_feed_id:'13',
    story_permalink:'https://newsletter.example/issue-2',
    story_content:`
      <p><a href="https://partner.example/broken"><img src="https://cdn.example/broken.gif" alt=""></a></p>
      <p><a href="https://partner.example/pixel"><img src="https://cdn.example/opaque-beacon.png" alt=""></a></p>
      <p><a href="https://partner.example/small"><img src="https://cdn.example/tiny-badge.png" alt="Badge"></a></p>
      <p><a href="https://partner.example/hero"><img src="https://cdn.example/hero-photo.jpg" alt="Hero"></a></p>
      <p>Article text follows.</p>
    `
  },{13:{feed_title:'The Atlantic - Ordinary Extraordinary 📧'}});

  const [brokenImg,pixelImg,smallImg,heroImg]=[...runtimeBody.querySelectorAll('img')];
  const brokenFrame=brokenImg.closest('.image-overlay-frame');
  const pixelFrame=pixelImg.closest('.image-overlay-frame');
  const smallFrame=smallImg.closest('.image-overlay-frame');
  const heroFrame=heroImg.closest('.image-overlay-frame');

  const fire=(node,type)=>{const ev=node.ownerDocument.createEvent('Event');ev.initEvent(type,false,false);node.dispatchEvent(ev);};

  // Before images load, overlay controls stay hidden (no data-overlay-ready)
  assert.equal(heroFrame.dataset.overlayReady,undefined);

  // Broken GIF/linked image collapses its img, overlay frame, and empty paragraph
  fire(brokenImg,'error');
  assert.equal(brokenImg.hidden,true);
  assert.equal(brokenFrame.hidden,true);
  assert.equal(brokenFrame.closest('p').hidden,true);

  // Unattributed 1x1 tracking pixel collapses on load
  Object.defineProperty(pixelImg,'naturalWidth',{value:1,configurable:true});
  Object.defineProperty(pixelImg,'naturalHeight',{value:1,configurable:true});
  fire(pixelImg,'load');
  assert.equal(pixelImg.hidden,true);
  assert.equal(pixelFrame.hidden,true);
  assert.equal(pixelFrame.closest('p').hidden,true);

  // Small 32x32 image stays visible, but keeps overlay controls hidden so buttons cannot overflow
  Object.defineProperty(smallImg,'naturalWidth',{value:32,configurable:true});
  Object.defineProperty(smallImg,'naturalHeight',{value:32,configurable:true});
  fire(smallImg,'load');
  assert.equal(Boolean(smallImg.hidden),false);
  assert.equal(Boolean(smallFrame.hidden),false);
  assert.equal(smallFrame.dataset.overlayReady,undefined);

  // Real 600x300 hero image enables overlay controls inside its bounds
  Object.defineProperty(heroImg,'naturalWidth',{value:600,configurable:true});
  Object.defineProperty(heroImg,'naturalHeight',{value:300,configurable:true});
  fire(heroImg,'load');
  assert.equal(Boolean(heroFrame.hidden),false);
  assert.equal(heroFrame.dataset.overlayReady,'true');
});

