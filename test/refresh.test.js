import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import * as logic from '../public/logic.js';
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

class Element{
  constructor(tag='div'){this.tagName=tag;this.children=[];this.dataset={};this.style={};this.attributes={};this.value='';this.offsetHeight=320;const names=new Set();this.classList={toggle:(name,on)=>on?names.add(name):names.delete(name),add:(...values)=>values.forEach(name=>names.add(name)),remove:(...values)=>values.forEach(name=>names.delete(name)),contains:name=>names.has(name)};}
  set textContent(text){this.text=String(text);this.children=[];}
  get textContent(){return (this.text||'')+this.children.map(child=>child.textContent||'').join('');}
  append(...children){this.children.push(...children);}
  prepend(...children){this.children.unshift(...children);}
  replaceChildren(...children){this.text='';this.children=children;}
  add(child){this.append(child);}
  contains(node){return this===node||this.children.some(child=>child===node||child.contains?.(node));}
  focus(){}
  close(){this.open=false;}
  hasAttribute(name){return Object.hasOwn(this.attributes,name);}
  get selectedOptions(){return [];}
  setAttribute(name,value){this.attributes[name]=value;}
  addEventListener(name,handler){const before=(this.handlers ||= {})[name];this.handlers[name]=before?event=>{before(event);handler(event);}:handler;}
  getBoundingClientRect(){return {top:100,left:20,width:350,height:320,bottom:420};}
  querySelector(selector){if(selector==='.article-title a')return this.children.find(node=>node.className==='article-title')?.children.find(node=>node.tagName==='a')||null;return new Element('svg');}
  querySelectorAll(){return this.layers||[];}
  cloneNode(){return new Element(this.tagName);}
  removeAttribute(name){delete this.attributes[name];}
}
const metadata=count=>({feeds:{1:{feed_title:'Fixture feed',active:true,nt:count}},folders:[{Fixture:[1]}]});
const story=hash=>({story_hash:hash,story_feed_id:'1',story_title:'Story '+hash,story_timestamp:100,read_status:0,story_content:'<p>'+'Test article. '.repeat(100)+'</p>'});
const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve();};
async function reader({demo=false,share,updating=false,offlineBackend,online=true,deviceStorage:providedStorage,animateCount=false,raindropService,instapaperService,DOMParser:CustomDOMParser,favoriteFolder='',undoClock}={}){
  const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);};
  const trainingDialog=get('training');
  trainingDialog.showModal=()=>{trainingDialog.open=true;};
  trainingDialog.close=()=>{trainingDialog.open=false;};
  get('undoToast').hidden=true;get('stage').layers=Array.from({length:3},()=>new Element());
  const requests=[],timers=[],documentHandlers={};let retry,tidyOptions,applyDirections,arrowDirection='swipe';
  const api=(path,body,options={})=>new Promise((resolve,reject)=>{requests.push({path,body,resolve,reject,signal:options.signal});options.signal?.addEventListener('abort',()=>reject(Object.assign(Error('Cancelled for update'),{name:'AbortError'})),{once:true});});
  const page=new EventTarget();Object.assign(page,{innerHeight:800,innerWidth:390,scrollY:0,scrollTo:(x,y)=>{page.scrollY=y;}});
  if(updating)page.fieldnotesUpdate={active:true,phase:'downloading',message:'Updating app…'};
  const storage=providedStorage||{getItem:()=>null,setItem:()=>{},removeItem:()=>{}},sessionValues=new Map();
  const session={getItem:key=>sessionValues.get(key)||null,setItem:(key,value)=>sessionValues.set(key,value),removeItem:key=>sessionValues.delete(key)};
  const context=vm.createContext({...logic,...library,...visibility,...deck,...motion,...gestures,...imageViewer,...training,...resume,...undo,...(undoClock?{createUndoToast:options=>undo.createUndoToast({...options,...undoClock})}:{}),...offlineModule,...raindrop,...instapaper,...articleReader,bindRaindrop:args=>raindropService?{service:raindropService,refresh:()=>{},syncing:false}:raindrop.bindRaindrop(args),bindInstapaper:args=>instapaperService?{service:instapaperService,refresh:()=>{},syncing:false}:instapaper.bindInstapaper(args),bindReturnTidy:options=>{tidyOptions=options;return motion.bindReturnTidy(options);},createOfflineLibrary:options=>offlineModule.createOfflineLibrary({...options,...(offlineBackend?{backend:offlineBackend}:{}),schedule:fn=>timers.push(fn),unschedule:()=>{}}),api,configureAuth:()=>{},createAuth:()=>({hasSession:()=>!demo,disconnect:async()=>{}}),initSettings:({onRetry,onArrowDirectionChange})=>{retry=onRetry;applyDirections=onArrowDirectionChange;return {arrowDirection:()=>arrowDirection,favoriteFolder:()=>favoriteFolder,updateFavoriteFolders:()=>{},connection:()=>{}};},window:page,document:{getElementById:get,querySelector:selector=>get(selector),createElement:tag=>{const node=new Element(tag);if(tag==='a')node.click=()=>{page.opened?.push([node.href,node.target,node.rel]);};return node;},createElementNS:(namespace,tag)=>new Element(tag),createTextNode:text=>({textContent:text}),createDocumentFragment:()=>new Element(),addEventListener:(name,fn)=>{const before=documentHandlers[name];documentHandlers[name]=before?event=>{before(event);fn(event);}:fn;}},navigator:{onLine:online,share},location:{href:'https://reader.example/',assign:url=>{page.opened?.push([url,'_self']);}},localStorage:storage,sessionStorage:session,Option:class extends Element{constructor(text,value){super('option');this.textContent=text;this.value=value;}},Image:class{},DOMParser:CustomDOMParser||class{parseFromString(){return {body:{childNodes:[]}};}},URL,URLSearchParams,Event,Date,AbortController,DOMException,structuredClone,matchMedia:()=>({matches:true}),requestAnimationFrame:fn=>{fn();return 1;},cancelAnimationFrame:()=>{},setTimeout:(fn,delay)=>{fn.delay=delay;return timers.push(fn);},clearTimeout:()=>{},setInterval:()=>{},queueMicrotask});
  const countFrames=new Map();
  if(animateCount){
    let frame=0;
    context.document.defaultView={
      requestAnimationFrame(callback){countFrames.set(++frame,callback);return frame;},
      cancelAnimationFrame(id){countFrames.delete(id);}
    };
    context.bindStackCount=options=>motion.bindStackCount({...options,reducedMotion:()=>false});
  }
  const source=(await readFile(new URL('../public/app.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'');
  vm.runInContext('"use strict";\n'+source,context);
  return {get,requests,timers,documentHandlers,paintCount(timestamp){const queued=[...countFrames.values()];countFrames.clear();queued.forEach(callback=>callback(timestamp));},setArrowDirection(value){arrowDirection=value;applyDirections();},get tidyOptions(){return tidyOptions;},update(active,phase='downloading'){page.fieldnotesUpdate={active,phase,message:active?'Updating app · '+phase+'…':''};page.dispatchEvent(new Event('fieldnotes:update-state'));},retry:()=>retry(),navigator:context.navigator,run:source=>vm.runInContext(source,context),title:()=>get('cardContent').children.find(child=>child.tagName==='h1')?.textContent||(!get('feedRead').hidden?get('feedReadTitle').textContent:undefined)};
}

test('article cleanup keeps styled photos without dimensions and removes explicit tracking pixels',async()=>{
  const r=await reader({demo:true});
  const removed=r.run(`(()=>{
    const attrs=[
      {style:'display:block; max-width:100%; height:auto'},
      {width:'1',style:'display:block; height:auto'},
      {width:'1',height:'1'},
      {style:'width:1px; height:1px'}
    ];
    const images=attrs.map((attributes,index)=>({
      tagName:'IMG',getAttribute:name=>attributes[name]??null,
      hasAttribute:name=>Object.hasOwn(attributes,name),matches:()=>false,
      remove:()=>removed.push(index)
    }));
    const removed=[];
    cleanArticleControls({body:{querySelectorAll:selector=>selector.startsWith('[hidden]')?images:[]}},'https://example.test/',true);
    return removed.join(',');
  })()`);
  assert.equal(removed,'2,3');
});

test('author portrait detection requires author-specific evidence and preserves editorial portraits',()=>{
  const detect=logic.isAuthorPortraitImage;
  assert.equal(detect({src:'https://cdn.example/people/david-pierce-headshot.jpg'}),true);
  assert.equal(detect({alt:'Author portrait of David Pierce'}),true);
  assert.equal(detect({alt:'Portrait of David Pierce',authors:['David Pierce']}),true);
  assert.equal(detect({src:'https://cdn.example/photo.jpg',alt:'David Pierce',
    context:'DIV article-author-byline',authors:['David Pierce']}),true);
  assert.equal(detect({src:'https://cdn.example/photo.jpg',alt:'David Pierce',
    context:'FIGURE article-body',authors:['David Pierce']}),false);
  assert.equal(detect({src:'https://cdn.example/photos/city-street.jpg',alt:'A busy city street'}),false);
});

test('NewsBlur cover and offline image selection exclude portraits identified by page context',async()=>{
  const r=await reader({demo:true});
  const result=r.run(`(()=>{
    const portrait='https://cdn.example/images/portrait-01.jpg';
    const hero='https://cdn.example/images/installer-collage.jpg';
    const byline={tagName:'DIV',parentElement:null,getAttribute:name=>name==='class'?'article-author-byline':null};
    const image={tagName:'IMG',parentElement:byline,getAttribute:name=>({src:portrait,alt:'David Pierce'})[name]??null};
    DOMParser=class{parseFromString(){
      const body={querySelectorAll:selector=>selector==='img'?[image]:[],contains:()=>true};
      return {body,querySelectorAll:selector=>selector.includes('img')?[image]:[]};
    }};
    const story={story_permalink:'https://example.com/story',story_authors:'David Pierce',
      story_content:'<p>Article body</p>',image_urls:[portrait,hero],leadImage:portrait};
    return JSON.stringify([articleCover(story),storyBodyState(story).leadImage,offlineImageUrls(story)]);
  })()`);
  assert.equal(result,JSON.stringify(['https://cdn.example/images/installer-collage.jpg',null,['https://cdn.example/images/installer-collage.jpg']]));
});

test('author byline portrait containers are removed before article images are rendered',async()=>{
  const r=await reader({demo:true});
  const result=r.run(`(()=>{
    const removed=[];
    const body={querySelectorAll:selector=>selector==='img'?[image]:[],contains:()=>true};
    const byline={tagName:'DIV',parentElement:body,getAttribute:name=>name==='class'?'author-byline':null,
      remove:()=>removed.push('byline')};
    const image={tagName:'IMG',parentElement:byline,getAttribute:name=>({src:'https://cdn.example/photo.jpg',alt:'David Pierce'})[name]??null,
      remove:()=>removed.push('image')};
    cleanArticleControls({body,createElement:()=>({})},'https://example.com/story',undefined,['David Pierce']);
    return removed.join(',');
  })()`);
  assert.equal(result,'byline');
});

test('generated Lex on Tech covers are skipped while real feed photos remain eligible',async()=>{
  const r=await reader({demo:true});
  const result=r.run(`(()=>{
    const card='https://lexontech.org/img/og/324.png?1796070811';
    const proxy='https://imageproxy.newsblur.com/sc,s'+'x'.repeat(43)+'=/'+encodeURIComponent(card);
    const photo='https://lexontech.org/img/photo.png';
    const story={story_permalink:'https://lexontech.org/article',story_content:'<p>Story text.</p>',image_urls:[proxy,photo],leadImage:card};
    return JSON.stringify([isGeneratedArticleImage(card),isGeneratedArticleImage(proxy),
      isGeneratedArticleImage('https://lexontech.org/img/og/321.jpg?1796047241'),
      isGeneratedArticleImage('https://another.example/img/og/324.png'),
      articleCover(story),storyBodyState(story).leadImage,offlineImageUrls(story)]);
  })()`);
  assert.equal(result,'[true,true,true,false,"https://lexontech.org/img/photo.png",null,["https://lexontech.org/img/photo.png"]]');
});

test('Substack stories skip the separate feed cover on hosted and custom publication domains',async()=>{
  const r=await reader({demo:true});
  const covers=r.run(`(()=>{
    const photo='https://substackcdn.com/image/fetch/w_192/https%3A%2F%2Fimages.example%2Fpreview.jpg';
    return JSON.stringify([
      ['https://publisher.substack.com/p/story','https://images.example/cover.jpg'],
      ['https://substack.com/@publisher/posts/story',photo],
      ['https://publisher.example/p/story',photo],
      ['https://publisher.example/news/story',photo]
    ].map(([story_permalink,cover])=>{
      const story={story_title:'Title',story_permalink,story_content:'<p>Body</p>',image_urls:[cover]};
      const target=document.createElement('div');
      fillStory(target,story);
      return [target.children.some(node=>node.className==='thumbnail'),offlineImageUrls(story).includes(cover)];
    }));
  })()`);
  assert.equal(covers,'[[false,false],[false,false],[false,false],[true,true]]');
});

test('archivedLeadImage skips meta social cards and site header banners absent from article content, while keeping real hero photos',async()=>{
  const RealDOMParser=class{parseFromString(html){return parseDocument(html,'https://www.dgriffinjones.com/extraordinary/i-was-wrong-about-the-iphone-air.html');}};
  const r=await reader({demo:true,DOMParser:RealDOMParser});
  const results=r.run(`(()=>{
    const base='https://www.dgriffinjones.com/extraordinary/i-was-wrong-about-the-iphone-air.html';
    const blogCard='https://www.dgriffinjones.com/assets/extraordinary-card.png';
    const heroOg='https://cdn.example/photos/iphone-air-hero.jpg?w=1200';
    const heroInline='https://cdn.example/photos/iphone-air-hero.jpg?w=800';
    const metaOnlyHtml=\`<!doctype html><html><head>
      <meta property="og:image" content="\${blogCard}">
      <meta name="twitter:image" content="\${blogCard}">
    </head><body>
      <header><a href="/extraordinary/"><img src="\${blogCard}" alt="D. Griffin Jones - Extra Ordinary"></a></header>
      <main><article><h1>I Was Wrong About The iPhone Air</h1><p>It's not what you think! As anyone who has listened to any of my podcasts is aware, I formulate strong opinions very quickly.</p></article></main>
    </body></html>\`;
    const heroHtml=\`<!doctype html><html><head>
      <meta property="og:image" content="\${heroOg}">
    </head><body>
      <header><a href="/"><img src="\${blogCard}" alt="Site logo"></a></header>
      <main><article><figure><picture><source srcset="\${heroInline} 800w, \${heroOg} 1200w"><img src="\${heroInline}" alt="iPhone Air"></picture></figure><p>Real editorial article with a hero photo inside the story body.</p></article></main>
    </body></html>\`;
    const staleStory={story_permalink:base,story_content:'<p>Essay text.</p>',leadImage:blogCard};
    const verifiedStory={story_permalink:base,story_content:'<p>Essay text.</p>',leadImage:heroOg,leadImageVerified:true};
    return JSON.stringify([
      archivedLeadImage(metaOnlyHtml,base),
      archivedLeadImage(heroHtml,base),
      storyBodyState(staleStory).leadImage??null,
      storyBodyState(verifiedStory).leadImage??null,
      offlineImageUrls(staleStory),
      offlineImageUrls(verifiedStory)
    ]);
  })()`);
  assert.equal(results,JSON.stringify([
    '',
    'https://cdn.example/photos/iphone-air-hero.jpg?w=1200',
    null,
    'https://cdn.example/photos/iphone-air-hero.jpg?w=1200',
    [],
    ['https://cdn.example/photos/iphone-air-hero.jpg?w=1200']
  ]));
});

test('un-inlined feed covers absent from the archived article content or repeated across a feed are suppressed',async()=>{
  const RealDOMParser=class{parseFromString(html){return parseDocument(html,'https://www.dgriffinjones.com/extraordinary/i-was-wrong-about-the-iphone-air.html');}};
  const r=await reader({demo:false,DOMParser:RealDOMParser});
  await flush();
  const base='https://www.dgriffinjones.com/extraordinary/i-was-wrong-about-the-iphone-air.html';
  const banner='https://www.dgriffinjones.com/assets/extraordinary-card.png';
  r.requests[0].resolve(metadata(1));await flush();
  const feedReq=r.requests.find(req=>req.path.startsWith('stories'));
  feedReq.resolve({stories:[{
    story_hash:'1:dgj-1',story_feed_id:'1',story_title:'I Was Wrong About The iPhone Air',
    story_permalink:base,story_timestamp:100,read_status:0,
    story_content:'<p>It is not what you think! As anyone who has listened to any of my podcasts is aware, I formulate strong opinions very quickly. '.repeat(4)+'</p>',
    image_urls:[banner]
  }]});
  await flush();
  const pageReq=r.requests.find(req=>req.path.startsWith('article-page?hash=1%3Adgj-1'));
  assert.ok(pageReq,'un-inlined feed cover should be verified against archived article HTML');
  pageReq.resolve(`<!doctype html><html><head><meta property="og:image" content="${banner}"></head><body><header><a href="/extraordinary/"><img src="${banner}"></a></header><main><article><p>It is not what you think! As anyone who has listened to any of my podcasts is aware, I formulate strong opinions very quickly.</p></article></main></body></html>`);
  await flush();
  const checked=r.run(`(()=>{
    const thumb=Array.from(content.children).find(n=>n.className==='thumbnail');
    return JSON.stringify([Boolean(thumb?.hidden),articleCover(stories[0])??null,stories[0].coverVerified,stories[0].rejectedCovers]);
  })()`);
  assert.equal(checked,JSON.stringify([true,null,true,['dgriffinjones.com/assets/extraordinary-card.png']]));

  // Repeated non-inline cover across two stories in the same feed is suppressed synchronously.
  const repeated=r.run(`(()=>{
    const s1={story_hash:'2:a',story_feed_id:'2',story_permalink:'https://blog.example/a',story_content:'<p>Post A.</p>',image_urls:['https://blog.example/header.png']};
    const s2={story_hash:'2:b',story_feed_id:'2',story_permalink:'https://blog.example/b',story_content:'<p>Post B.</p>',image_urls:['https://blog.example/header.png']};
    stories=[s1,s2];
    return JSON.stringify([articleCover(s1)??null,articleCover(s2)??null]);
  })()`);
  assert.equal(repeated,'[null,null]');
});

test('article cleanup removes flattened follow cards and standalone related lists without losing neighboring content',async()=>{
  const r=await reader({demo:true});
  const remaining=r.run(`(()=>{
    const blocks=[
      ['p','The end of the article.'],
      ['h2','See More'],
      ['a','An unrelated story'],
      ['a','Another unrelated story'],
      ['p','Follow topics and authors from this story to see more like this in your personalized homepage feed and to receive email updates.'],
      ['p','Victoria Song'],['p','Senior Reviewer, Wearable Tech'],
      ['p','Posts from this author will be added to your daily email digest and your homepage feed.'],
      ['a','See All by Victoria Song'],
      ['p','Posts from this topic will be added to your daily email digest and your homepage feed.'],
      ['a','See All Science'],
      ['a','Unsubscribe'],
      ['h2','See More'],['p','A section of the story with its own prose.'],
      ['a','See More']
    ];
    const nodes=[];
    const body={contains:node=>nodes.includes(node),querySelectorAll:selector=>selector.startsWith('h1,')?nodes.filter(node=>node.tag!=='a'):[]};
    for(const [tag,textContent] of blocks){
      const node={tag,textContent,nodeType:1,parentElement:body,querySelector:()=>null,closest:()=>null,
        matches:selector=>tag==='a'&&selector==='a[href]',
        get nextSibling(){return nodes[nodes.indexOf(node)+1]||null;},
        remove(){nodes.splice(nodes.indexOf(node),1);}};
      nodes.push(node);
    }
    removeArticleRecommendations(body);
    return nodes.map(node=>node.textContent).join('|');
  })()`);
  assert.equal(remaining,'The end of the article.|Unsubscribe|See More|A section of the story with its own prose.|See More');
});

test('the feed paste button keeps the direct URL field hidden, rejects non-feed URLs, and reveals Add Feed for valid feed links',async()=>{
  const r=await reader();
  const button=r.get('pasteFeedUrl'),entry=r.get('addFeedUrlEntry'),input=r.get('addFeedUrl');
  assert.equal(entry.hidden,true);
  assert.equal(r.get('addFeedSubmit').hidden,true);
  assert.equal(r.get('addFeedSubmit').disabled,true);
  assert.equal(r.get('addFeedFolderGroup').dataset.dimmed,'true');
  r.navigator.clipboard={readText:async()=>{throw Error('Clipboard permission denied');}};
  await button.onclick();
  assert.equal(entry.hidden,true);
  assert.equal(input.value,'');
  assert.equal(r.get('addFeedStatusTitle').textContent,'Clipboard access needed');
  assert.match(r.get('addFeedStatusLine').textContent,/Paste feed link/);
  // Plain website link is rejected so only explicit feed URLs can be added.
  r.navigator.clipboard.readText=async()=> 'https://stratechery.com/articles/';
  await button.onclick();
  assert.equal(input.value,'');
  assert.equal(r.get('addFeedStatusTitle').textContent,'Not a feed link');
  assert.equal(r.get('addFeedSubmit').hidden,true);
  assert.equal(r.get('addFeedFolderGroup').dataset.dimmed,'true');
  // Explicit feed URL undims Folder and reveals Add Feed.
  r.navigator.clipboard.readText=async()=> '  example.com/feed  ';
  await button.onclick();
  assert.equal(entry.hidden,true);
  assert.equal(input.value,'https://example.com/feed');
  assert.equal(r.get('addFeedStatusTitle').textContent,'Feed link ready');
  assert.equal(r.get('addFeedStatusLine').textContent,'example.com/feed');
  assert.equal(r.get('addFeedFolderGroup').dataset.dimmed,'false');
  assert.equal(r.get('addFeedSubmit').hidden,false);
  assert.equal(r.get('addFeedSubmit').disabled,false);
  assert.equal(r.requests.length,1);
});

test('opening a shared feed link expands NewsBlur and Add Feed in Settings',async()=>{
  const r=await reader();
  let scrolled=false;
  r.get('settingsButton').onclick=()=>{r.get('settings').open=true;};
  r.get('addFeedSection').scrollIntoView=()=>{scrolled=true;};
  r.get('newsBlurSettings').open=false;
  r.get('addFeedSection').open=false;
  r.run(`location.href='https://reader.example/?url=https%3A%2F%2Fexample.com%2Ffeed';openFeedFromLink();`);
  assert.equal(r.get('settings').open,true);
  assert.equal(r.get('newsBlurSettings').open,true);
  assert.equal(r.get('addFeedSection').open,true);
  assert.equal(scrolled,true);
  assert.equal(r.get('addFeedUrl').value,'https://example.com/feed');
});

test('adding a feed shows banner status with nested folder, supports post-add move and rename with inline confirm and fail states',async()=>{
  const r=await reader(),form=r.get('addFeedForm'),input=r.get('addFeedUrl'),status=r.get('addFeedStatus'),folder=r.get('addFeedFolder');
  r.requests[0].resolve({...metadata(1),folders:[{Fixture:[1,{Nested:[]}]},{Empty:[]}]});await flush();
  r.requests[1].resolve({stories:[story('A')],has_more:false});await flush();
  assert.deepEqual(folder.children.map(option=>option.textContent),['Top Level','Empty','Fixture','\u00a0\u00a0\u00a0Nested']);
  const event={preventDefault(){}};
  input.value='example.com/feed';folder.value='["Fixture","Nested"]';
  const first=form.onsubmit(event);
  assert.equal(r.get('addFeedStatusTitle').textContent,'Adding feed…');
  assert.equal(r.get('addFeedStatusFolder').textContent,'Fixture^Nested');
  assert.equal(r.get('addFeedSubmit').textContent,'Adding…');
  await form.onsubmit(event);
  assert.equal(r.requests.length,3);
  assert.equal(r.requests[2].path,'add-feed');
  assert.equal(JSON.stringify(r.requests[2].body),'{"url":"example.com/feed","folder":["Fixture","Nested"]}');
  r.requests[2].reject(new Error('No feed found.'));await first;
  assert.equal(status.dataset.failed,'true');
  assert.equal(r.get('addFeedStatusTitle').textContent,'Could not add feed');
  assert.equal(r.get('addFeedStatusError').textContent,'No feed found.');
  assert.equal(input.value,'example.com/feed','leave the URL available after a failed attempt');
  const retry=form.onsubmit(event);
  r.requests[3].resolve({code:1,feed:{id:42,feed_title:'New publication'}});await retry;
  assert.equal(status.dataset.failed,'false');
  assert.equal(r.get('addFeedStatusTitle').textContent,'Feed added');
  assert.equal(r.get('addFeedStatusLine').textContent,'New publication');
  assert.equal(r.get('addFeedStatusFolder').textContent,'Fixture^Nested');
  assert.equal(input.value,'');
  assert.equal(r.get('addFeedSubmit').hidden,true);
  assert.equal(r.get('addFeedUrlEntry').hidden,true);
  assert.equal(r.requests[4].path,'feeds');
  // Post-add folder move confirm button only appears when folder changes, with fail state and clear on confirm.
  const moveBtn=r.get('moveAddedFeedSubmit');
  assert.equal(moveBtn.hidden,true);
  folder.value='["Empty"]';folder.onchange();
  assert.equal(moveBtn.hidden,false);
  assert.equal(moveBtn.disabled,false);
  const failedMove=moveBtn.onclick();
  r.requests[5].reject(new Error('Move failed'));await failedMove;
  assert.equal(status.dataset.failed,'true');
  assert.equal(r.get('addFeedStatusTitle').textContent,'Could not move folder');
  assert.equal(r.get('addFeedStatusFolder').textContent,'Fixture^Nested');
  assert.equal(moveBtn.hidden,false);
  const okMove=moveBtn.onclick();
  r.requests[6].resolve({folders:[{Fixture:[1,{Nested:[]}]},{Empty:[42]}]});await okMove;
  assert.equal(status.dataset.failed,'false');
  assert.equal(r.get('addFeedStatusTitle').textContent,'Folder updated');
  assert.equal(r.get('addFeedStatusFolder').textContent,'Empty');
  assert.equal(moveBtn.hidden,true);
  // Inline rename confirm button only appears when title changes, with fail state and clear on confirm.
  const rename=r.get('renameAddedFeedForm'),title=r.get('addedFeedTitle'),save=r.get('renameAddedFeedSubmit');
  assert.equal(rename.hidden,false);
  assert.equal(title.value,'New publication');
  assert.equal(save.hidden,true);
  assert.equal(save.disabled,true);
  title.value='My new publication';title.oninput();
  assert.equal(save.hidden,false);
  assert.equal(save.disabled,false);
  const failedRename=rename.onsubmit(event);
  await rename.onsubmit(event);
  const renameReq=r.requests.findLast(req=>req.path==='rename-feed');
  assert.equal(renameReq.path,'rename-feed');
  assert.equal(JSON.stringify(renameReq.body),'{"feed":"42","title":"My new publication"}');
  renameReq.reject(Error('Try again'));await failedRename;
  assert.equal(status.dataset.failed,'true');
  assert.equal(r.get('addFeedStatusTitle').textContent,'Could not save title');
  assert.equal(title.value,'My new publication');
  assert.equal(save.hidden,false);
  assert.equal(save.disabled,false);
  const saved=rename.onsubmit(event);
  r.requests.findLast(req=>req.path==='rename-feed').resolve({code:1});await saved;
  assert.equal(status.dataset.failed,'false');
  assert.equal(r.get('addFeedStatusTitle').textContent,'Title updated');
  assert.equal(r.get('addFeedStatusLine').textContent,'My new publication');
  assert.equal(r.get('addFeedStatusFolder').textContent,'Empty');
  assert.equal(save.hidden,true);
  assert.equal(save.disabled,true);
});

test('Move Feed includes empty nested folders and applies a confirmed root move without advancing All Unread',async()=>{
  const r=await reader(),dialog=r.get('moveFeed'),select=r.get('moveFeedFolder');
  dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;};
  const account={feeds:{1:{feed_title:'Fixture feed',active:true,nt:1}},folders:[{Work:[{News:[1]}]},{Home:[{News:[]}]}]};
  r.requests[0].resolve(account);await flush();
  r.requests[1].resolve({stories:[story('A')],has_more:false});await flush();
  const title=r.get('cardContent').children[0];
  r.run('window.scrollY=80;openMoveFeed(stories[0])');
  assert.equal(dialog.open,true);
  assert.equal(select.value,'["Work","News"]');
  assert.deepEqual(select.children.map(option=>option.value),['[]','["Home"]','["Home","News"]','["Work"]','["Work","News"]']);
  select.value='[]';const move=select.onchange();
  assert.equal(select.disabled,true);
  const save=r.requests.at(-1);
  assert.equal(save.path,'move-feed');
  assert.deepEqual(JSON.parse(JSON.stringify(save.body)),{feed:'1',from:[['Work','News']],to:[]});
  r.get('closeMoveFeed').onclick();assert.equal(dialog.open,true);
  save.resolve({code:1,folders:[1,{Work:[{News:[]}]},{Home:[{News:[]}]}]});
  await move;
  assert.equal(dialog.open,false);
  assert.equal(r.get('cardContent').children[0],title);
  assert.equal(r.run('window.scrollY'),80);
  assert.equal(r.run('JSON.stringify(feedFolderPaths(rawFolders,1))'),'[[]]');
});

test('the feed title editor appends the email marker and updates the current and next cards after a confirmed save',async()=>{
  const r=await reader(),dialog=r.get('editFeed'),input=r.get('editFeedTitle');
  dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;};
  input.setSelectionRange=(start,end)=>{input.selectionStart=start;input.selectionEnd=end;};
  r.requests[0].resolve(metadata(2));await flush();
  r.requests[1].resolve({stories:[story('A'),story('B')],has_more:false});await flush();
  const meta=id=>r.get(id).children.find(node=>node.className==='meta');
  const actions=meta('cardContent').children.find(node=>node.className==='train-story-control');
  assert.deepEqual(actions.children.map(node=>node.attributes['aria-label']||node.textContent),[' · ','Edit feed title',' · ','Move feed',' · ','Train from story',' · ','Fetch full text for this feed']);
  const pencil=actions.children[1];
  r.documentHandlers.click({target:{closest:selector=>selector==='button[data-edit-feed]'?pencil:null},button:0,detail:1});
  assert.equal(dialog.open,true);
  assert.equal(input.value,'Fixture feed');
  input.onfocus();assert.equal(input.selectionStart,input.value.length);
  r.get('appendFeedEmail').onclick();r.get('appendFeedEmail').onclick();
  assert.equal(input.value,'Fixture feed 📧');
  const title=r.get('cardContent').children[0],nextTitle=r.get('nextContent').children[0];
  r.run('window.scrollY=430');
  const save=r.get('editFeedForm').onsubmit({preventDefault(){}});
  await r.get('editFeedForm').onsubmit({preventDefault(){}});
  assert.equal(r.requests.length,3);
  assert.equal(r.requests[2].path,'rename-feed');
  assert.equal(JSON.stringify(r.requests[2].body),'{"feed":"1","title":"Fixture feed 📧"}');
  r.requests[2].resolve({code:1});await save;
  assert.equal(dialog.open,false);
  assert.equal(r.get('cardContent').children[0],title);
  assert.equal(r.get('nextContent').children[0],nextTitle);
  assert.equal(r.run('window.scrollY'),430);
  assert.equal(meta('cardContent').dataset.byline,'Fixture feed 📧');
  assert.equal(meta('nextContent').dataset.byline,'Fixture feed 📧');
  assert.match(r.get('picker').textContent,/Fixture feed 📧/);
});

test('empty-feed copy distinguishes refresh, failure, stale positive counts, and confirmed completion',()=>{
  assert.equal(logic.emptyFeedState().title,'Refreshing feed…');
  assert.equal(logic.emptyFeedState({checked:true,refreshing:true}).kind,'refreshing');
  assert.equal(logic.emptyFeedState({checked:true,error:'Offline'}).kind,'error');
  assert.equal(logic.emptyFeedState({checked:true,unread:290}).kind,'waiting');
  assert.equal(logic.emptyFeedState({checked:true,unread:0}).title,'All caught up.');
});

test('confirmed empty scopes show card-free completion while background checks continue',async()=>{
  const r=await reader();assert.equal(r.title(),'Refreshing feed…');assert.equal(r.get('stage').attributes['aria-busy'],'true');assert.equal(r.get('stage').dataset.depth,'4');assert.equal(r.get('stage').classList.contains('shuffling'),true);
  r.requests[0].resolve(metadata(0));await flush();assert.equal(r.title(),'Stack cleared');assert.equal(r.get('feedReadNote').textContent,'No more unread stories.');assert.equal(r.get('stackClearedArt').hidden,false);assert.equal(r.get('stage').classList.contains('refreshing'),false);assert.equal(r.get('stage').classList.contains('shuffling'),false);
  const pending=r.retry();assert.equal(r.title(),'Stack cleared');assert.equal(r.get('stage').hidden,true);assert.equal(r.get('count').textContent,'0');assert.equal(r.get('cardContent').children.some(child=>child.tagName==='button'),false);
  r.requests[1].resolve(metadata(0));await pending;assert.equal(r.title(),'Stack cleared');assert.equal(r.get('stage').attributes['aria-busy'],'false');
});

test('refresh stays visible through story fetching and background refresh preserves article DOM without shuffling',async()=>{
  const r=await reader();assert.equal(r.get('stage').classList.contains('shuffling'),true);r.requests[0].resolve(metadata(2));await flush();assert.match(r.requests[1].path,/^stories\?/);assert.equal(r.title(),'Refreshing feed…');
  r.requests[1].resolve({stories:[story('A')],has_more:false});await flush();assert.equal(r.title(),'Story A');
  const article=r.get('cardContent').children[0],pending=r.retry();assert.equal(r.get('stage').classList.contains('refreshing'),true);assert.equal(r.get('stage').classList.contains('shuffling'),false);assert.equal(r.get('stage').classList.contains('resume-shuffle'),false);assert.equal(r.get('cardContent').children[0],article);
  r.requests[2].resolve(metadata(2));await flush();r.requests[3].resolve({stories:[story('A'),story('B')],has_more:false});await pending;
  assert.equal(r.get('cardContent').children[0],article);assert.equal(r.get('stage').classList.contains('refreshing'),false);assert.equal(r.get('stage').classList.contains('shuffling'),false);assert.equal(r.get('stage').classList.contains('resume-shuffle'),false);assert.equal(r.get('count').textContent,'2');
});

test('a complete short newsletter keeps the delivered body and repairs a cached extract',async()=>{
  const r=await reader();
  const delivered='<p>A new puzzle is online. <a href="https://example.com/puzzle">Open puzzle</a></p>';
  const extract='<p>Notification settings.</p>';
  const newsletter={...story('A'),story_permalink:'https://www.newsblur.com/newsletters/story/1:abc',story_content:delivered,body:extract,offlineReady:true};
  r.requests[0].resolve(metadata(1));await flush();
  r.requests[1].resolve({stories:[newsletter],has_more:false});await flush();
  assert.equal(r.run('storyBodyHtml(stories[0])'),delivered);
  assert.equal(r.run('stories[0].body'),delivered);
  assert.ok(!r.requests.some(request=>request.path.startsWith('text?')));
  r.run(`navigator.onLine=false;stories[0].body=${JSON.stringify(extract)}`);
  assert.equal(r.run('storyBodyHtml(stories[0])'),delivered);
});

test('an uncached folder renders its first story before metadata or extracted text finishes',async()=>{
  const r=await reader();
  const account=metadata(5);
  account.feeds[2]={feed_title:'Second feed',active:true,nt:2};
  account.folders.push({Second:[2]});
  r.requests[0].resolve(account);await flush();
  r.requests[1].resolve({stories:['A','C','D','E'].map(story),has_more:true});await flush();
  r.get('picker').value='folder:["Second"]';r.get('picker').onchange();
  const page=r.requests[2],subscriptionRefresh=r.requests[3];
  assert.match(page.path,/^stories\?.*feed=2$/);
  assert.equal(subscriptionRefresh.path,'feeds');
  assert.equal(r.title(),'Refreshing feed…');
  const article={...story('B'),story_feed_id:'2',story_content:'<p>Short feed excerpt. Continue reading</p>'};
  page.resolve({stories:[article],has_more:false});await flush();
  assert.equal(r.title(),'Story B');
  const title=r.get('cardContent').children[0];
  assert.equal(r.requests[4].path,'text?hash=B');
  subscriptionRefresh.resolve(account);await flush();
  assert.equal(r.requests.length,5,'reuse the in-flight first page after the subscription refresh');
  r.requests[4].resolve({original_text:'<p>Extracted article.</p>'});await flush();
  assert.equal(r.get('cardContent').children[0],title);
  assert.equal(r.run('stories[0].body'),'<p>Extracted article.</p>');
  r.get('picker').value='all';r.get('picker').onchange();
  assert.equal(r.title(),'Story A');
  r.get('picker').value='folder:["Second"]';r.get('picker').onchange();
  assert.equal(r.title(),'Story B','a revisited folder can open from memory');
  assert.equal(r.run('stories[0].body'),'<p>Extracted article.</p>');
  assert.equal(r.requests[5].signal.aborted,true);
  assert.equal(r.requests[6].signal.aborted,true);
});

test('recent All Unread stories seed a folder while its background check removes stale articles',async()=>{
  const r=await reader({animateCount:true});
  const account=metadata(5);
  account.feeds[2]={feed_title:'Second feed',active:true,nt:2};
  account.folders.push({Second:[2]});
  r.requests[0].resolve(account);await flush();
  const older={...story('Old'),story_feed_id:'2'};
  const newer={...story('New'),story_feed_id:'2',story_timestamp:101};
  r.requests[1].resolve({stories:[story('A'),older,newer],has_more:false});await flush();
  const obsolete=r.retry();
  r.get('picker').value='folder:["Second"]';r.get('picker').onchange();
  assert.equal(r.title(),'Story Old');
  assert.equal(r.get('countDigits').textContent,'2','the picker establishes the new folder count');
  await obsolete;await flush();
  assert.equal(r.requests[2].signal.aborted,true);
  r.requests[3].resolve({stories:[newer],has_more:false});
  r.requests[4].resolve({...account,feeds:{...account.feeds,2:{...account.feeds[2],nt:1}}});await flush();
  assert.equal(r.title(),'Story New');
  assert.equal(r.get('count').textContent,'1');
  r.paintCount(0);r.paintCount(60);
  assert.match(r.get('countDigits').children[0].children[1].style.transform,/translateY\([\d.]+%\)/);
  assert.equal(r.run("stories.some(story=>story.story_hash==='Old')"),false);
  r.get('picker').value='all';r.get('picker').onchange();
  r.paintCount(120);assert.equal(r.get('countDigits').textContent,'6','changing stacks cancels the previous count roll');
  r.get('picker').value='folder:["Second"]';r.get('picker').onchange();
  assert.equal(r.title(),'Story New','the stale article is also removed from the All Unread cache');
});

test('marking a cached folder article read rolls the count before its background check finishes',async()=>{
  const r=await reader({animateCount:true});
  const article=story('A'),following={...story('B'),story_timestamp:101};
  r.requests[0].resolve(metadata(2));await flush();
  r.requests[1].resolve({stories:[article,following],has_more:false});await flush();
  assert.equal(r.get('countDigits').textContent,'2','the initial count establishes a baseline');
  r.get('picker').value='folder:["Fixture"]';r.get('picker').onchange();
  assert.equal(r.title(),'Story A');
  assert.equal(r.run('scopeChecked'),false);

  const action=r.get('read').onclick();
  assert.equal(r.requests.at(-1).path,'read');
  r.requests.at(-1).resolve({code:1});await action;
  assert.equal(r.title(),'Story B');
  assert.equal(r.get('count').textContent,'1');
  r.paintCount(0);r.paintCount(60);
  const [next,current]=r.get('countDigits').children[0].children;
  assert.equal(next.textContent,'1');assert.equal(current.textContent,'2');
  assert.match(current.style.transform,/translateY\([\d.]+%\)/);
  r.paintCount(300);
  assert.equal(r.get('countDigits').textContent,'1');
});

test('a new folder request is not held up by extraction for the old stack',async()=>{
  const r=await reader();
  const account=metadata(1);
  account.feeds[2]={feed_title:'Second feed',active:true,nt:1};
  account.folders.push({Second:[2]});
  r.requests[0].resolve(account);await flush();
  r.requests[1].resolve({stories:[{...story('A'),story_content:'Excerpt. Continue reading'}],has_more:false});await flush();
  const oldText=r.requests[2];
  assert.equal(oldText.path,'text?hash=A');
  r.get('picker').value='folder:["Second"]';r.get('picker').onchange();
  const page=r.requests[3];
  assert.match(page.path,/^stories\?.*feed=2$/);
  page.resolve({stories:[{...story('B'),story_feed_id:'2'}],has_more:false});await flush();
  assert.equal(r.title(),'Story B');
  oldText.resolve({original_text:'Previous article'});await flush();
  assert.equal(r.title(),'Story B');
  assert.equal(r.run('syncing'),true,'the superseded refresh does not end the new one');
  r.requests[4].resolve(account);await flush();
  assert.equal(r.run('syncing'),false);
});

test('failed and offline refreshes stop shuffling and never claim all caught up',async()=>{
  const r=await reader();r.requests[0].reject(new Error('NewsBlur unavailable'));await flush();assert.equal(r.title(),'Unable to refresh feed.');assert.equal(r.get('stage').classList.contains('refreshing'),false);
  r.navigator.onLine=false;await r.retry();assert.equal(r.title(),'Unable to refresh feed.');assert.match(r.get('cardContent').textContent,/Offline/);assert.equal(r.get('stage').attributes['aria-busy'],'false');
});

test('positive provider counts with an exhausted empty response do not falsely claim completion',async()=>{
  const r=await reader();r.requests[0].resolve(metadata(290));await flush();r.requests[1].resolve({stories:[],has_more:false});await flush();assert.equal(r.title(),'No stories available yet.');assert.equal(r.get('stage').classList.contains('refreshing'),false);
});

test('sparse-page continuation keeps the shuffle and refreshing copy between requests',async()=>{
  const r=await reader();r.requests[0].resolve(metadata(10));await flush();
  for(let page=1;page<=16;page++){r.requests[page].resolve({stories:[],has_more:true});await flush();}
  assert.equal(r.timers.length,1);assert.equal(r.title(),'Refreshing feed…');assert.equal(r.get('stage').classList.contains('refreshing'),true);
  r.timers[0]();await flush();assert.equal(r.title(),'Refreshing feed…');r.requests[17].reject(new Error('Retry needed'));await flush();assert.equal(r.title(),'Unable to refresh feed.');assert.equal(r.get('stage').classList.contains('refreshing'),false);
});


test('read swipe undo restores original nodes, count, and scroll before NewsBlur responds',async()=>{
  const r=await reader();r.requests[0].resolve(metadata(2));await flush();r.requests[1].resolve({stories:[story('A'),story('B')],has_more:false});await flush();
  const original=r.get('cardContent').children[0];r.run('window.scrollY=540;dragging=gestureActive=true;');const action=r.run("act('read',130)");
  r.requests[2].resolve({code:1});await action;assert.equal(r.title(),'Story B');assert.equal(r.get('undoToast').hidden,false);
  await r.get('undoToast').onclick();assert.equal(r.title(),'Story A');assert.equal(r.get('cardContent').children[0],original);assert.equal(r.run('window.scrollY'),540);assert.equal(r.get('undoToast').hidden,true);assert.equal(r.run('menu.total'),2);assert.equal(r.run('busy'),false);assert.equal(r.requests[4].path,'unread');
  r.requests[3].resolve(metadata(1));await flush();assert.equal(r.run('menu.total'),2,'stale metadata cannot undo optimistic counts');r.requests[4].resolve({code:1});await flush();assert.equal(r.requests[5].path,'feeds');r.requests[5].resolve(metadata(2));await flush();r.requests[6].resolve({stories:[story('A'),story('B')],has_more:false});await flush();
  assert.equal(r.get('cardContent').children[0],original);assert.equal(r.run('window.scrollY'),540);
});

test('failed background undo keeps the restored article and can retry from Settings',async()=>{
  const r=await reader();r.requests[0].resolve(metadata(2));await flush();r.requests[1].resolve({stories:[story('A'),story('B')],has_more:false});await flush();
  r.run('dragging=gestureActive=true;');const action=r.run("act('read',130)");r.requests[2].resolve({code:1});await action;
  await r.get('undoToast').onclick();const restored=r.get('cardContent').children[0];r.requests[4].reject(new Error('Story is too old to mark unread'));await flush();
  assert.equal(r.get('cardContent').children[0],restored);assert.equal(r.title(),'Story A');assert.equal(r.get('undoToast').hidden,true);assert.match(r.get('status').textContent,/too old/);assert.equal(r.run('unreadWrites.failed'),true);assert.equal(r.run('busy'),false);
  r.requests[3].resolve(metadata(1));await flush();const retry=r.retry();await flush();assert.equal(r.requests[5].path,'unread');r.requests[5].resolve({code:1});await flush();assert.equal(r.run('unreadWrites.active'),false);assert.equal(r.requests[6].path,'feeds');await retry;
  // Finish a metadata refresh queued after the stale pre-undo request completes.
  r.requests[6].resolve(metadata(2));await flush();const storiesRequest=r.requests.find((item,i)=>i>6&&item.path.startsWith('stories?'));storiesRequest?.resolve({stories:[story('A'),story('B')],has_more:false});await flush();
});

test('reading the restored story again serializes unread then read without blocking other browsing',async()=>{
  const r=await reader();r.requests[0].resolve(metadata(2));await flush();r.requests[1].resolve({stories:[story('A'),story('B')],has_more:false});await flush();
  r.run('dragging=gestureActive=true;');let action=r.run("act('read',130)");r.requests[2].resolve({code:1});await action;await r.get('undoToast').onclick();assert.equal(r.title(),'Story A');
  r.run('dragging=gestureActive=true;');action=r.run("act('read',130)");await flush();assert.equal(r.requests.length,5,'new read waits for same-story unread write');r.requests[4].resolve({code:1});await flush();assert.equal(r.requests[5].path,'read');r.requests[5].resolve({code:1});await action;assert.equal(r.title(),'Story B');assert.equal(r.run('menu.total'),1);
});

test('send-to-bottom undo restores the original card and queue without a network mutation',async()=>{
  const r=await reader({demo:true}),original=r.get('cardContent').children[0],title=r.title();r.run('dragging=gestureActive=true;');await r.run("act('defer',0,{axis:'down',dy:150})");assert.notEqual(r.title(),title);assert.equal(r.get('undoToast').hidden,false);
  await r.get('undoToast').onclick();assert.equal(r.title(),title);assert.equal(r.get('cardContent').children[0],original);assert.equal(r.run('menu.total'),3);assert.equal(r.run('deferred.size'),0);assert.equal(r.requests.length,0);
});

test('repeated rotations of a complete four-card folder never wait for the account unread total',async()=>{
  const r=await reader(),account=metadata(4);
  account.feeds[2]={feed_title:'Other feed',active:true,nt:80};
  account.folders.push({Other:[2]});
  const stories=['A','B','C','D'].map(story);
  r.requests[0].resolve(account);await flush();
  r.requests[1].resolve({stories,has_more:false});await flush();
  r.get('picker').value='folder:["Fixture"]';r.get('picker').onchange();
  r.requests[2].resolve({stories,has_more:false});r.requests[3].resolve(account);await flush();
  assert.equal(r.get('count').textContent,'4');
  for(const next of ['B','C','D','A','B','C','D','A','B','C','D','A']){
    const action=r.run("dragging=gestureActive=true;act('defer',0,{axis:'down',dy:150})");
    await flush();
    assert.equal(r.run('busy'),false,'the swipe completes from its local queue');
    assert.equal(r.title(),'Story '+next);
    await action;
  }
  assert.equal(r.requests.length,4,'fully loaded folders do not trigger a refresh on each move');
  assert.equal(r.get('count').textContent,'4');
  assert.equal(r.run('menu.total'),84);
  assert.equal(r.run('consumed.size'),0);
});

test('a short buffer refills once in the background while deferred cards keep cycling',async()=>{
  const r=await reader(),account=metadata(6),initial=['A','B','C','D'].map(story);
  r.requests[0].resolve(account);await flush();
  r.requests[1].resolve({stories:initial,has_more:true});await flush();
  for(const next of ['B','C','D','A','B']){
    const action=r.run("dragging=gestureActive=true;act('defer',0,{axis:'down',dy:150})");
    await flush();
    assert.equal(r.run('busy'),false);
    assert.equal(r.title(),'Story '+next);
    await action;
  }
  assert.equal(r.requests.length,3,'only one refresh is pending across repeated swipes');
  assert.equal(r.requests[2].path,'feeds');
  r.requests[2].resolve(account);await flush();
  r.requests[3].resolve({stories:[...initial,story('E'),story('F')],has_more:false});await flush();
  assert.equal(r.requests.length,4,'additional swipes did not queue another refresh');
  assert.equal(r.title(),'Story B');
  assert.equal(r.run("stories.slice(1,3).map(story=>story.story_hash).join('')"),'EF');
});

test('successful sharing can undo its read state without sharing twice; cancellation creates no toast',async()=>{
  let shares=0;const r=await reader({demo:true,share:async()=>{shares++;}}),first=r.title();r.run('dragging=gestureActive=true;');await r.run("act('share',-130)");await r.get('undoToast').onclick();assert.equal(r.title(),first);assert.equal(shares,1);assert.equal(r.run('menu.total'),3);
  const cancelled=await reader({demo:true,share:async()=>{throw Object.assign(new Error('Cancelled'),{name:'AbortError'});}}),before=cancelled.title();cancelled.run('dragging=gestureActive=true;');await cancelled.run("act('share',-130)");assert.equal(cancelled.title(),before);assert.equal(cancelled.get('undoToast').hidden,true);
});

test('a denied share swipe offers a tap and leaves the story unread until that tap shares successfully',async()=>{
  const attempts=[];
  let disabledAtShareCall=null;
  const r=await reader({demo:true,share:async data=>{
    disabledAtShareCall=r.get('share').disabled;
    attempts.push(data.url);
    if(attempts.length===1)throw new DOMException('Swipe has no activation','NotAllowedError');
  }});
  const initial=r.title(),card=r.get('card'),retry=r.get('shareRetry');
  const point=x=>({identifier:1,clientX:x,clientY:360});
  function gesture(type,x){
    const touch=point(x);
    card.handlers[type]({touches:type==='touchend'?[]:[touch],changedTouches:[touch],target:card,cancelable:true,preventDefault(){}});
  }
  gesture('touchstart',295);gesture('touchmove',145);gesture('touchend',145);
  assert.equal(disabledAtShareCall,false,'navigator.share must run synchronously before disabling controls');
  await flush();
  assert.equal(r.title(),initial);
  assert.equal(r.run('menu.total'),3);
  assert.equal(retry.hidden,false);
  assert.equal(retry.style.top,'360px');
  assert.equal(r.get('status').classList.contains('sr-only'),true);
  retry.onclick();await flush();
  assert.notEqual(r.title(),initial);
  assert.equal(r.run('menu.total'),2);
  assert.equal(retry.hidden,true);
  assert.deepEqual(attempts,['https://example.com/?story=0','https://example.com/?story=0']);
});

test('footer-button reads offer Undo and failed background NewsBlur reads allow Retry without blocking advancing',async()=>{
  const r=await reader({demo:true});await r.run("act('read')");assert.equal(r.get('undoToast').hidden,false);
  const failure=await reader();failure.requests[0].resolve(metadata(2));await flush();failure.requests[1].resolve({stories:[story('A'),story('B')],has_more:false});await flush();failure.run('dragging=gestureActive=true;');const action=failure.run("act('read',130)");await action;assert.equal(failure.title(),'Story B');assert.equal(failure.get('undoToast').hidden,false);
  failure.requests[2].reject(new Error('Offline'));await flush();assert.equal(failure.run('readWrites.failed'),true);assert.match(failure.get('status').textContent,/Marked read on this device, but NewsBlur has not saved it/);
  const retry=failure.retry();assert.equal(failure.requests[3].path,'read');failure.requests[3].resolve({code:1});await flush();assert.equal(failure.run('readWrites.active'),false);failure.requests[4]?.resolve(metadata(1));await flush();failure.requests[5]?.resolve({stories:[story('B')],has_more:false});await retry;
});


test('the next article is prebuilt under a drag and its original nodes become the active card',async()=>{
  const r=await reader({demo:true});await flush();const next=r.get('nextContent').children[0];assert.match(next.textContent,/city/);assert.equal(r.get('nextCard').hidden,false);assert.ok(r.get('nextContent').children.some(node=>node.className==='body'));
  r.run('gestureActive=dragging=true;dx=70;paint()');assert.equal(r.get('stage').classList.contains('engaged'),true);const original=r.title();r.run('resetDrag()');assert.equal(r.title(),original);assert.equal(r.get('stage').classList.contains('engaged'),false);assert.equal(r.run('consumed.size'),0);
  r.run('gestureActive=dragging=true;');await r.run("act('read',130)");assert.equal(r.get('cardContent').children[0],next);assert.match(r.get('nextContent').children[0].textContent,/observatory/);assert.equal(r.get('stage').classList.contains('engaged'),false);
  await r.run("act('read')");assert.equal(r.get('nextCard').hidden,true);assert.equal(r.get('nextContent').children.length,0);
});

test('share cancellation keeps the current and preloaded next card and original scroll position',async()=>{
  const r=await reader({demo:true,share:async()=>{throw Object.assign(Error('Cancel'),{name:'AbortError'});}});await flush();const active=r.get('cardContent').children[0],next=r.get('nextContent').children[0];r.run('window.scrollY=600;gestureActive=dragging=true;');await r.run("act('share',-130)");assert.equal(r.get('cardContent').children[0],active);assert.equal(r.get('nextContent').children[0],next);assert.equal(r.run('window.scrollY'),600);assert.equal(r.run('consumed.size'),0);
});

test('a long current story positions the next article beginning in view without changing native scroll',async()=>{
  const r=await reader({demo:true});await flush();r.get('card').getBoundingClientRect=()=>({top:-1000,height:2400,left:20,width:350});r.run('window.scrollY=1100;alignNext()');assert.equal(r.get('nextContent').style.transform,'translate3d(0,1016px,0)');assert.equal(r.run('window.scrollY'),1100);
});

test('a refresh during a drag cannot swap the article already revealed beneath the current card',async()=>{
  const r=await reader();r.requests[0].resolve(metadata(3));await flush();r.requests[1].resolve({stories:[story('A'),{...story('B'),story_timestamp:300}],has_more:false});await flush();
  const next=r.get('nextContent').children[0];r.run('gestureActive=dragging=true;');const sync=r.retry();r.requests[2].resolve(metadata(3));await flush();r.requests[3].resolve({stories:[{...story('C'),story_timestamp:200}],has_more:false});await sync;
  assert.equal(r.get('nextContent').children[0],next);assert.equal(r.run('stories[1].story_hash'),'B');
});

test('late extracted text for a quickly promoted preview is applied without losing its scroll',async()=>{
  const r=await reader();r.requests[0].resolve(metadata(2));await flush();r.requests[1].resolve({stories:[story('A'),{...story('B'),story_content:'<p>Brief excerpt. Continue reading</p>'}],has_more:false});await flush();assert.match(r.requests[2].path,/^text\?hash=B/);const preloaded=r.get('nextContent').children[0];
  r.run('gestureActive=dragging=true;');const action=r.run("act('read',130)");r.requests[3].resolve({code:1});await action;assert.equal(r.title(),'Story B');assert.equal(r.get('cardContent').children[0],preloaded);
  r.run('window.scrollY=120;gestureActive=true;');r.requests[2].resolve({original_text:'<p>Complete extracted article.</p>'});await flush();assert.ok(r.run('pendingBody'));r.run('resetDrag()');assert.equal(r.run('pendingBody'),null);assert.equal(r.run('window.scrollY'),120);assert.equal(r.title(),'Story B');
});


test('missing full text retries in place without a button and replaces the excerpt after success',async()=>{
  const r=await reader();
  r.requests[0].resolve(metadata(2));await flush();
  const article={...story('B'),story_content:'<p>Brief excerpt. Continue reading</p>'};
  r.requests[1].resolve({stories:[story('A'),article],has_more:false});await flush();
  const earlier=r.requests[2];assert.equal(earlier.path,'text?hash=B');
  earlier.resolve({original_text:'<p>Short error page</p>',failed:true});await flush();
  assert.equal(r.run('stories[1].body'),article.story_content);
  assert.equal(r.run('stories[1].offlineReady'),false);
  r.run('prepared.get("B").retryAt=Date.now()');r.timers[r.run('textRetryTimer')-1]();await flush();
  assert.equal(r.requests[3].path,'text?hash=B&force=true');
  r.requests[3].reject(new Error('Temporary connection error'));await flush();
  assert.equal(r.run('issue'),'','article extraction does not become a sync problem');
  const advance=r.run("act('read',150)");r.requests[4].resolve({code:1});await advance;await flush();
  assert.equal(r.title(),'Story B');
  assert.equal(r.get('cardContent').children.some(node=>node.textContent==='Retry full text'),false);
  const title=r.get('cardContent').children[0];r.run('window.scrollY=120');
  r.run('prepared.get("B").retryAt=Date.now()');r.timers[r.run('textRetryTimer')-1]();await flush();
  const finalAttempt=r.requests.at(-1);
  assert.equal(finalAttempt.path,'text?hash=B&force=true');
  finalAttempt.resolve({original_text:'<p>The complete article is now available.</p>'});await flush();
  assert.equal(r.run('stories[0].body'),'<p>The complete article is now available.</p>');
  assert.equal(r.run('stories[0].offlineReady'),true);
  assert.equal(r.get('cardContent').children[0],title);
  assert.equal(r.run('window.scrollY'),120);
  assert.equal(r.run('textRetryTimer'),null);
});

test('manual full text extends a summary and remembers the choice only for that feed',async()=>{
  const data=new Map();
  const storage={getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};
  const r=await reader({deviceStorage:storage});
  const account=metadata(1);account.feeds[2]={feed_title:'Second feed',active:true,nt:1};
  const summary={...story('A'),story_content:'<p>Short summary.</p>'};
  const other={...story('B'),story_feed_id:'2'};
  r.requests[0].resolve(account);await flush();
  r.requests[1].resolve({stories:[summary,other],has_more:false});await flush();
  const fullTextButton=reader=>reader.get('cardContent').children.find(node=>node.className==='meta')
    .children.find(node=>node.className==='train-story-control').children.at(-1);
  const button=fullTextButton(r);
  const clicked=button.onclick();
  assert.equal(button.disabled,true);
  assert.equal(button.attributes['aria-busy'],'true');
  assert.match(button.innerHTML,/stroke-dasharray="80 20"/);
  assert.equal(r.requests[2].path,'text?hash=A&force=true');
  assert.equal(r.run('storyBodyHtml(stories[0])'),summary.story_content);
  r.run('gestureActive=true');
  r.requests[2].resolve({original_text:'<p>Full text goes here, with details following the preview.</p>'});
  await clicked;
  assert.match(r.run('storyBodyHtml(stories[0])'),/Full text goes here/);
  assert.notEqual(button.dataset.fullTextState,'displayed');
  r.run('resetDrag()');
  assert.equal(button.attributes['aria-label'],'Show feed text');
  assert.match(button.innerHTML,/<path d="M14 18l2\.5 2\.5 5-5"\/>/);
  assert.equal(button.attributes['aria-busy'],'false');
  assert.equal(data.get('fieldnotes.fullTextFeeds'),'{"1":"full"}');
  data.delete('fieldnotes.readingPosition');
  const reopened=await reader({deviceStorage:storage});
  reopened.requests[0].resolve(account);await flush();
  reopened.requests[1].resolve({stories:[{...story('C'),story_timestamp:99,story_content:summary.story_content},other],has_more:false});await flush();
  const automatic=fullTextButton(reopened);
  assert.equal(automatic.dataset.fullTextState,'loading');
  assert.equal(reopened.requests[2].path,'text?hash=C');
  reopened.requests[2].resolve({original_text:'<p>Full text for another article in this feed.</p>'});await flush();
  assert.equal(reopened.requests.length,3);
  assert.equal(automatic.dataset.fullTextState,'displayed');
  await automatic.onclick();
  assert.equal(automatic.dataset.fullTextState,'available');
  assert.equal(reopened.run('storyBodyHtml(stories[0])'),summary.story_content);
  assert.equal(data.get('fieldnotes.fullTextFeeds'),'{"1":"feed"}');
  await automatic.onclick();
  assert.equal(automatic.dataset.fullTextState,'displayed');
  assert.equal(reopened.requests.length,3,'switching on again reuses the cached article');
  await automatic.onclick();
  data.delete('fieldnotes.readingPosition');
  const feedOnly=await reader({deviceStorage:storage});
  feedOnly.requests[0].resolve(account);await flush();
  feedOnly.requests[1].resolve({stories:[{...story('D'),story_content:'<p>Summary. Continue reading</p>'}],has_more:false});await flush();
  assert.equal(feedOnly.requests.length,2,'the saved feed-text choice also applies to explicit teasers');
  assert.equal(fullTextButton(feedOnly).dataset.fullTextState,'available');
});

test('a short NewsBlur feed body takes priority over older extracted text',async()=>{
  const r=await reader();
  const feed='<p>Some other puzzles I enjoyed this week:</p><ul><li><a href="https://example.test/puzzle">A puzzle</a></li></ul>';
  r.requests[0].resolve(metadata(1));await flush();
  r.requests[1].resolve({stories:[{...story('A'),story_content:feed,body:'<p>Older extract</p>',offlineReady:true}],has_more:false});await flush();
  assert.equal(r.run('storyBodyHtml(stories[0])'),feed);
  assert.equal(r.run('stories[0].body'),feed);
  assert.equal(r.requests.length,2);
});

test('a long excerpt with Continue reading opens immediately and replaces its body after extraction',async()=>{
  const r=await reader();
  const paragraphs='<p>'+('Original excerpt. '.repeat(55))+'</p>';
  const teaser=paragraphs+'<p><a href="https://example.test/article"><span>Continue</span>&nbsp;reading</a></p>';
  r.requests[0].resolve(metadata(1));await flush();
  r.requests[1].resolve({stories:[{...story('A'),story_content:teaser,story_permalink:'https://example.test/article'}],has_more:false});await flush();
  assert.equal(r.title(),'Story A','the article opens before the extraction responds');
  assert.equal(r.requests[2].path,'text?hash=A');
  r.requests[2].resolve({original_text:paragraphs+'<b>Continue reading</b>'});await flush();
  assert.equal(r.run('stories[0].body'),teaser,'a rewrapped excerpt is not considered full text');
  assert.equal(r.run('stories[0].textFailed'),true);
  r.run('prepared.get("A").retryAt=Date.now()');r.timers[r.run('textRetryTimer')-1]();await flush();
  assert.equal(r.requests[3].path,'text?hash=A&force=true');
  const full=paragraphs+'<p>Further details published in the original.</p>';
  r.requests[3].resolve({original_text:full});await flush();
  assert.equal(r.run('stories[0].body'),full);
  assert.equal(r.run('stories[0].textFailed'),false);
});

test('automatic extraction stops after its retry budget if NewsBlur keeps returning a blank result',async()=>{
  const r=await reader();
  r.requests[0].resolve(metadata(2));await flush();
  r.requests[1].resolve({stories:[story('A'),{...story('B'),story_content:'Short excerpt. Continue reading'}],has_more:false});await flush();
  for(const index of [2,3,4]){
    assert.ok(r.requests[index].path.startsWith('text?hash=B'));
    r.requests[index].resolve({original_text:'<p>&nbsp;</p>'});await flush();
    if(index<4){r.run('prepared.get("B").retryAt=Date.now()');r.timers[r.run('textRetryTimer')-1]();await flush();}
  }
  await r.run('prepare(stories[1])');
  assert.equal(r.requests.length,5);
  assert.equal(r.run('textRetryTimer'),null);
  assert.equal(r.run('stories[1].body'),'Short excerpt. Continue reading');
});

test('vertical drags follow the full thumb distance and retreat freely before release',async()=>{
  for(const [axis,sign,action] of [['down',1,'defer'],['up',-1,'read']]){
    const r=await reader({demo:true});await flush();const current=r.title(),surface=r.get('card');
    surface.getBoundingClientRect=()=>({top:100+r.run('dy'),height:320,left:20,width:350});
    r.get('articleEnd').getBoundingClientRect=()=>({top:600+r.run('dy'),bottom:680+r.run('dy')});
    const point=y=>({target:surface,pointerType:'mouse',isPrimary:true,button:0,pointerId:1,clientX:200,clientY:y,cancelable:true,preventDefault(){}});
    surface.handlers.pointerdown(point(400));
    for(const distance of [150,300,480,350,70]){
      surface.handlers.pointermove(point(400+sign*distance));r.run('paint()');assert.equal(r.run('dy'),sign*distance);assert.equal(surface.style.transform,`translate3d(0,${sign*distance}px,0) rotate(0deg)`);assert.equal(r.title(),current,'crossing the threshold must not commit');
    }
    surface.handlers.pointerup(point(400+sign*70));assert.equal(r.title(),current);assert.equal(r.run('consumed.size'),0);assert.equal(r.run('deferred.size'),0);assert.equal(r.run('dy'),0);
    surface.handlers.pointerdown(point(400));surface.handlers.pointermove(point(400+sign*480));r.run('paint()');surface.handlers.pointerup(point(400+sign*480));
    assert.equal(r.run('dy'),sign*480,'release must not jump back to the former 180-pixel cap');await flush();assert.notEqual(r.title(),current);assert.equal(r.run(action==='read'?'consumed.size':'deferred.size'),1);
  }
});


test('an update cancels an initial article fetch and replaces refreshing copy with an updating card',async()=>{
  const r=await reader();assert.equal(r.requests.length,1);const initial=r.requests[0];r.update(true);await flush();assert.equal(initial.signal.aborted,true);assert.equal(r.title(),'Updating app…');assert.equal(r.get('stage').classList.contains('shuffling'),false);assert.equal(r.run('syncing'),false);assert.equal(r.run('issue'),'');assert.equal(r.get('cardContent').children.some(node=>node.tagName==='button'),false);
  await r.retry();assert.equal(r.requests.length,1,'manual/background article refreshes are ignored during updates');
  r.update(false,'idle');await flush();assert.equal(r.requests[1].path,'feeds');assert.equal(r.title(),'Refreshing feed…');
});

test('updating a loaded reader shows an overlay banner without replacing article nodes or scroll',async()=>{
  const r=await reader();r.requests[0].resolve(metadata(2));await flush();r.requests[1].resolve({stories:[story('A'),story('B')],has_more:false});await flush();const original=r.get('cardContent').children[0];r.run('window.scrollY=470');
  const checking=r.retry();r.update(true,'downloading');await checking;await flush();assert.equal(r.get('appUpdateBanner').hidden,false);assert.match(r.get('appUpdateText').textContent,/Updating app/);assert.equal(r.get('cardContent').children[0],original);assert.equal(r.run('window.scrollY'),470);assert.equal(r.requests[2].signal.aborted,true);
  const before=r.requests.length;await r.retry();await r.run("prepare({...stories[1],story_hash:'new excerpt',story_content:'Brief'})");assert.equal(r.requests.length,before);
  r.update(true,'installing');assert.match(r.get('appUpdateText').textContent,/installing/);r.update(false,'idle');await flush();assert.equal(r.get('appUpdateBanner').hidden,true);assert.equal(r.requests.at(-1).path,'feeds');assert.equal(r.get('cardContent').children[0],original);
});

test('cancelled next-text extraction is retried after a failed app update, without a false API issue',async()=>{
  const r=await reader();r.requests[0].resolve(metadata(2));await flush();r.requests[1].resolve({stories:[story('A'),{...story('B'),story_content:'Brief excerpt. Continue reading'}],has_more:false});await flush();assert.match(r.requests[2].path,/text/);
  r.update(true);r.update(false,'idle');await flush();assert.equal(r.requests[2].signal.aborted,true);assert.equal(r.run('issue'),'');assert.equal(r.run('preparing'),1,'extraction restarts after the cancelled promise settles');assert.match(r.requests[3].path,/text/);r.requests[3].resolve({original_text:'Full article body'});await flush();assert.equal(r.run('stories[1].body'),'Full article body');
});

test('read writes finish during an app update while refills remain paused',async()=>{
  const r=await reader();r.requests[0].resolve(metadata(2));await flush();r.requests[1].resolve({stories:[story('A'),story('B')],has_more:false});await flush();r.run('gestureActive=dragging=true');const action=r.run("act('read',150)");assert.equal(r.requests[2].path,'read');assert.equal(r.requests[2].signal,undefined);r.update(true);r.requests[2].resolve({code:1});await action;assert.equal(r.title(),'Story B');assert.equal(r.requests.length,3);assert.equal(r.get('appUpdateBanner').hidden,false);
});


test('reader startup honors an update detected before its module loads',async()=>{
  const r=await reader({updating:true});assert.equal(r.requests.length,0);assert.equal(r.title(),'Updating app…');r.update(false,'idle');await flush();assert.equal(r.requests.length,1);assert.equal(r.requests[0].path,'feeds');
});

test('an update invalidates queued sparse-page continuation without starting another fetch',async()=>{
  const r=await reader();r.requests[0].resolve(metadata(10));await flush();for(let page=1;page<=16;page++){r.requests[page].resolve({stories:[],has_more:true});await flush();}assert.equal(r.timers.length,1);r.update(true);const count=r.requests.length;r.timers[0]();await flush();assert.equal(r.requests.length,count);assert.equal(r.title(),'Updating app…');assert.equal(r.run('scanningMore'),false);
});


function offlineBackendFor(stories){let saved={stories,feeds:metadata(stories.length).feeds,folders:[],holds:[],pending:[],verifiedAt:1,serial:0};return {load:async()=>structuredClone(saved),save:async value=>{saved=structuredClone(value);},clear:async()=>{saved=undefined;},get saved(){return saved;}};}

test('cold launch restores cached articles and removes an externally read story after authoritative sync',async()=>{
  const backend=offlineBackendFor([story('A'),story('B')].map(s=>({...s,body:s.story_content,offlineReady:true}))),r=await reader({offlineBackend:backend});await flush();assert.equal(r.title(),'Story A');assert.equal(r.requests[0].path,'feeds');
  r.requests[0].resolve(metadata(1));await flush();r.requests[1].resolve({stories:[story('B')],has_more:false});await flush();assert.equal(r.title(),'Story B');assert.equal(r.run('offline.count'),1);assert.equal(r.run('offline.list()[0].story_hash'),'B');await r.run('offline.commit()');assert.equal(backend.saved.stories[0].story_hash,'B');
});

test('offline reading persists the read before advancing, and undo restores it without any API request',async()=>{
  const backend=offlineBackendFor([story('A'),story('B')].map(s=>({...s,body:s.story_content,offlineReady:true}))),r=await reader({offlineBackend:backend,animateCount:true});await flush();r.update(true);await flush();r.navigator.onLine=false;r.update(false,'idle');await flush();const requests=r.requests.length;
  r.run('gestureActive=dragging=true;');await r.run("act('read',150)");assert.equal(r.title(),'Story B');assert.equal(backend.saved.pending[0].action,'read');assert.equal(backend.saved.stories.length,1);assert.equal(backend.saved.holds[0].story.story_hash,'A');
  r.paintCount(0);r.paintCount(60);
  assert.match(r.get('countDigits').children[0].children[1].style.transform,/translateY\([\d.]+%\)/);
  r.paintCount(300);
  await r.get('undoToast').onclick();await r.run('offline.commit()');assert.equal(r.title(),'Story A');assert.equal(backend.saved.pending.length,0);assert.equal(backend.saved.stories.length,2);assert.equal(r.requests.length,requests);
  r.paintCount(300);r.paintCount(360);
  assert.match(r.get('countDigits').children[0].children[0].style.transform,/translateY\(-[\d.]+%\)/);
  r.paintCount(600);
  assert.equal(r.get('countDigits').textContent,'2');
});

test('reads queued offline are saved when the connection returns even if a sync is hung',async()=>{
   const backend=offlineBackendFor([story('A'),story('B')].map(s=>({...s,body:s.story_content,offlineReady:true}))),r=await reader({offlineBackend:backend});await flush();r.update(true);await flush();r.navigator.onLine=false;r.update(false,'idle');await flush();
   r.run('gestureActive=dragging=true;');await r.run("act('read',150)");await r.run('offline.commit()');assert.equal(backend.saved.pending[0].action,'read');
   r.run("syncing=true;syncTask=new Promise(()=>{});");
   r.navigator.onLine=true;r.run("window.dispatchEvent(new Event('online'))");await flush();
   const send=r.requests.find(request=>request.path==='read');assert.ok(send,'queued read should be sent without waiting for the hung sync');
   send.resolve({});await flush();await r.run('offline.commit()');assert.equal(backend.saved.pending.length,0);
 });

 test('refill stores all unread articles and preloads their bodies in the background',async()=>{
  const backend=offlineBackendFor([]),r=await reader({offlineBackend:backend});await flush();r.requests[0].resolve(metadata(80));await flush();const incoming=Array.from({length:80},(_,i)=>({...story(String(i).padStart(2,'0')),story_timestamp:100+i}));r.requests[1].resolve({stories:incoming,has_more:false});await flush();await r.run('offline.commit()');assert.equal(r.run('offline.count'),80);assert.equal(backend.saved.stories.length,80);assert.equal(backend.saved.stories.at(-1).story_hash,'79');for(let i=0;i<5;i++)await flush();assert.equal(r.run('offline.ready'),80,'all saved unread bodies should be prepared, not just a capped subset');
});

test('All unread always downloads beyond the initial stack and shows Debug storage comparisons as applicable',async()=>{
  const backend=offlineBackendFor([]);
  const r=await reader({offlineBackend:backend});await flush();
  assert.equal(r.run('offline.limit'),Infinity);
  r.requests[0].resolve(metadata(125));await flush();
  const range=(start,end)=>Array.from({length:end-start},(_,i)=>({...story(String(start+i)),story_timestamp:100+start+i}));
  r.requests[1].resolve({stories:range(0,80),has_more:true});await flush();
  assert.equal(r.title(),'Story 0');
  assert.match(r.requests[2].path,/^stories\?page=2&/);
  assert.equal(r.run('offline.count'),80);
  r.requests[2].resolve({stories:range(80,125),has_more:false});
  for(let i=0;i<30;i++)await flush();
  assert.equal(r.run('offline.count'),125);
  assert.equal(r.run('offline.ready'),125);
  await r.run('offline.commit()');
  assert.equal(backend.saved.stories.length,125);
  r.run("document.getElementById('settings').open=true;updateOfflineStorage()");
  assert.equal(r.get('offlineStatus').textContent,'125 of 125 saved articles ready offline.');
  assert.match(r.get('offlineStorage').textContent,/Estimated article storage: .* KB/);
  assert.equal(r.get('offlineStorageBreakdown').hidden,false);
  assert.equal(r.get('offlineStorage50Row').hidden,false);
  assert.equal(r.get('offlineStorage100Row').hidden,false);
  assert.equal(r.get('offlineStorage1000Row').hidden,true,'hides Oldest 1,000 row below 1,000 articles');
  assert.notEqual(r.get('offlineStorage50').textContent,r.get('offlineStorage100').textContent);

  r.run("offline.reconcile(Array.from({length:1005},(_,i)=>({story_hash:'m:'+i,story_feed_id:'1',story_timestamp:1000+i,story_title:'T'+i,story_content:'B'+i,read_status:0})),{feeds,folders:[]});updateOfflineStorage();");
  assert.equal(r.get('offlineStorage1000Row').hidden,false,'shows Oldest 1,000 row once count reaches 1,000');
  assert.notEqual(r.get('offlineStorage100').textContent,r.get('offlineStorage1000').textContent);
});

test('disconnecting aborts an in-flight All unread scan without leaking late stories',async()=>{
  const backend=offlineBackendFor([]);
  const r=await reader({offlineBackend:backend});await flush();
  r.requests[0].resolve(metadata(120));await flush();
  const first=Array.from({length:100},(_,i)=>({...story(String(i)),story_timestamp:100+i}));
  r.requests[1].resolve({stories:first,has_more:true});await flush();
  const pending=r.requests[2];
  assert.match(pending.path,/^stories\?page=2&/);
  await r.get('account').onclick();await flush();
  assert.equal(pending.signal.aborted,true);
  pending.resolve({stories:[story('Late')],has_more:false});await flush();
  assert.equal(r.run('offline.count'),0);
  assert.equal(backend.saved?.stories?.length||0,0);
});

test('reading updates saved offline count immediately without redundant cap-refill timers above the low-deck threshold',async()=>{
 const backend=offlineBackendFor([]),r=await reader({offlineBackend:backend});await flush();r.requests[0].resolve(metadata(80));await flush();r.requests[1].resolve({stories:Array.from({length:80},(_,i)=>({...story(String(i).padStart(2,'0')),story_timestamp:100+i})),has_more:false});await flush();assert.equal(r.run('stories.length'),80);r.run('gestureActive=dragging=true;');const action=r.run("act('read',150)");assert.equal(r.requests[2].path,'read');r.requests[2].resolve({code:1});await action;assert.equal(r.run('offline.count'),79);assert.equal(r.requests.length,3,'no unnecessary refill when all unread are already stored and deck stays full');
});

test('startup sends durable read changes before requesting authoritative unread content',async()=>{
 const backend=offlineBackendFor([{...story('B'),body:'Body',offlineReady:true}]),saved=await backend.load();saved.pending=[{hash:'A',action:'read',id:1}];saved.serial=1;await backend.save(saved);const r=await reader({offlineBackend:backend});await flush();assert.equal(r.requests[0].path,'read');r.requests[0].resolve({code:1});await flush();assert.equal(r.requests[1].path,'feeds');assert.equal(backend.saved.pending.length,0);
});


test('a cold offline launch displays saved full article bodies without any NewsBlur requests',async()=>{
 const backend=offlineBackendFor([{...story('A'),body:'Saved complete text',offlineReady:true},{...story('B'),body:'Next saved text',offlineReady:true}]),r=await reader({offlineBackend:backend,online:false});await flush();assert.equal(r.title(),'Story A');assert.equal(r.requests.length,0);assert.equal(r.run('stories[0].body'),'Saved complete text');assert.equal(r.run('offline.ready'),2);assert.equal(r.get('nextCard').hidden,false);
});


test('reading the last story in a folder hides all cards and stays complete if its refill fails',async()=>{
 const r=await reader();r.requests[0].resolve(metadata(1));await flush();r.requests[1].resolve({stories:[story('A')],has_more:false});await flush();r.run("selected='folder:'+JSON.stringify(['Fixture']);scopeFeeds=['1'];options();gestureActive=dragging=true");const action=r.run("act('read',150)");r.requests[2].resolve({code:1});await action;
 assert.equal(r.title(),'Stack cleared');assert.equal(r.get('stage').hidden,true);assert.equal(r.get('feedRead').hidden,false);assert.equal(r.get('footer').hidden,true);assert.equal(r.get('nextFeedButton').hidden,true);r.requests[3].reject(Error('Load failed'));await flush();assert.equal(r.title(),'Stack cleared');assert.equal(r.get('stage').hidden,true);assert.equal(r.get('status').hidden,true);
 await r.get('undoToast').onclick();await flush();assert.equal(r.title(),'Story A');assert.equal(r.get('stage').hidden,false);assert.equal(r.get('feedRead').hidden,true);
});

test('completed-folder pull-up grows and fills its indicator, commits only on release, and opens the next folder',async()=>{
 const r=await reader({demo:true});await flush();r.run("selected='folder:'+JSON.stringify(['Design']);scopeFeeds=['2'];loadSamples()");r.run('gestureActive=dragging=true');await r.run("act('read',150)");assert.equal(r.title(),'Stack cleared');assert.equal(r.get('nextFeedButton').hidden,false);assert.match(r.get('nextFeedName').textContent,/Life/);
 const surface=r.get('feedRead'),point=(x,y)=>({target:surface,pointerType:'mouse',isPrimary:true,button:0,pointerId:4,clientX:x,clientY:y,cancelable:true,preventDefault(){}}),before=r.run('selected');
 surface.handlers.pointerdown(point(200,500));surface.handlers.pointermove(point(200,370));assert.equal(r.get('nextFeedButton').classList.contains('ready'),true);assert.equal(r.run('selected'),before);surface.handlers.pointermove(point(200,460));assert.equal(r.get('nextFeedButton').classList.contains('ready'),false);surface.handlers.pointerup(point(200,460));assert.equal(r.run('selected'),before);
 surface.handlers.pointerdown(point(200,500));surface.handlers.pointermove(point(350,500));surface.handlers.pointerup(point(350,500));assert.equal(r.run('selected'),before,'horizontal drags must not change feeds');
 surface.handlers.pointerdown(point(200,500));surface.handlers.pointermove(point(200,350));surface.handlers.pointerup(point(200,350));await flush();assert.equal(r.run('selected'),r.run("'folder:'+JSON.stringify(['Life'])"));assert.match(r.title(),/quiet pleasure/);assert.equal(r.run('consumed.size'),1,'navigation must not mark an additional article');assert.equal(r.get('feedRead').hidden,true);assert.equal(r.get('stage').hidden,false);
});

test('the completion indicator also supports a direct tap without changing unread counts',async()=>{
 const r=await reader({demo:true});r.run("selected='feed:2';scopeFeeds=['2'];loadSamples()");await r.run("act('read')");const count=r.run('menu.total');assert.equal(r.title(),'Stack cleared');r.get('nextFeedButton').onclick();assert.equal(r.run('selected'),'feed:1');assert.equal(r.run('menu.total'),count);assert.equal(r.get('stage').hidden,false);
});


test('next-folder cards track the upward pull, keep their content, and promote those nodes on release',async()=>{
 const r=await reader({demo:true});r.run("matchMedia=()=>({matches:false});selected='folder:'+JSON.stringify(['Design']);scopeFeeds=['2'];loadSamples()");await flush();r.run('gestureActive=dragging=true');await r.run("act('read',150)");await flush();assert.equal(r.title(),'Stack cleared');assert.equal(r.run('scopePreview.ready'),true);
 const previewTitle=r.get('scopePreviewContent').children[0],surface=r.get('feedRead'),point=y=>({target:surface,pointerType:'mouse',isPrimary:true,button:0,pointerId:1,clientX:200,clientY:y,cancelable:true,preventDefault(){}});
 surface.handlers.pointerdown(point(500));surface.handlers.pointermove(point(420));assert.equal(r.get('scopePreview').hidden,false);assert.equal(r.get('scopePreviewDeck').style.transform,'translate3d(0,720px,0)');assert.equal(r.run('selected'),r.run("'folder:'+JSON.stringify(['Design'])"));
 surface.handlers.pointermove(point(350));assert.equal(r.get('scopePreviewDeck').style.transform,'translate3d(0,650px,0)');surface.handlers.pointerup(point(350));await flush();assert.equal(r.run('selected'),r.run("'folder:'+JSON.stringify(['Life'])"));assert.equal(r.get('cardContent').children[0],previewTitle);assert.equal(r.get('scopePreview').hidden,true);assert.equal(r.run('consumed.size'),1);
});

test('a short next-stack pull slides its preview back without changing folder or unread state',async()=>{
 const r=await reader({demo:true});r.run("matchMedia=()=>({matches:false});selected='folder:'+JSON.stringify(['Design']);scopeFeeds=['2'];loadSamples()");await flush();await r.run("act('read')");await flush();const surface=r.get('feedRead'),point=y=>({target:surface,pointerType:'mouse',isPrimary:true,button:0,pointerId:1,clientX:200,clientY:y,cancelable:true,preventDefault(){}});
 surface.handlers.pointerdown(point(500));surface.handlers.pointermove(point(440));surface.handlers.pointerup(point(440));assert.equal(r.title(),'Stack cleared');assert.equal(r.run('consumed.size'),1);assert.equal(r.get('scopePreviewDeck').style.transform,'translate3d(0,800px,0)');assert.match(r.get('scopePreviewDeck').style.transition,/180ms/);
});


test('returning to samples clears the previous next-stack article preview and entrance state',async()=>{
 const r=await reader({demo:true});r.run("selected='folder:'+JSON.stringify(['Design']);scopeFeeds=['2'];loadSamples()");await flush();assert.ok(r.get('scopePreviewContent').children.length);r.run('startDemo()');assert.equal(r.get('scopePreviewContent').children.length,0);assert.equal(r.get('scopePreview').hidden,true);assert.equal(r.run('scopeEntryAnimation'),null);assert.equal(r.run('pendingScopeEnter'),null);
});

test('reading estimates refresh with extracted text on both the active and preloaded card',async()=>{
  const r=await reader();
  r.run("clean=html=>document.createTextNode((html||'').replace(/<[^>]*>/g,' '))");
  r.requests[0].resolve(metadata(3));await flush();
  r.requests[1].resolve({stories:[story('A'),{...story('B'),story_content:'<p>Short excerpt. Continue reading</p>'},{...story('C'),story_content:'<p>Another excerpt. Continue reading</p>'}],has_more:false});await flush();
  const badge=id=>r.get(id).children.find(node=>node.className==='meta').children.find(node=>node.className==='publication-row').children.find(node=>node.className==='reading-time');
  assert.equal(badge('cardContent').textContent,'1 min read');assert.equal(badge('nextContent').textContent,'1 min read');
  const action=r.run("act('read')");r.requests[3].resolve({code:1});await action;await flush();
  for(const request of r.requests.slice(2)){if(request.path.startsWith('text?'))request.resolve({original_text:'<p>'+('word '.repeat(request.path.includes('B')?900:675))+'</p>'});}
  await flush();assert.equal(badge('cardContent').textContent,'4 min read');assert.equal(badge('nextContent').textContent,'3 min read');assert.equal(r.title(),'Story B');
});

test('article details omit missing authors and share a row between publication date and reading time',async()=>{
  const r=await reader({demo:true});await flush();
  for(const author of [undefined,'','   ','Unknown author']){
    r.run(`fillStory(document.getElementById('detailsFixture'),{story_title:'Fixture',story_feed_id:'1',story_timestamp:100,story_authors:${JSON.stringify(author)||'undefined'},story_content:'Body'})`);
    const meta=r.get('detailsFixture').children.find(node=>node.className==='meta');
    const details=meta.children.find(node=>node.className==='publication-row');
    assert.equal(meta.dataset.byline,'The Everyday');assert.equal(details.children[0].tagName,'time');assert.equal(details.children[1].className,'reading-time');
    assert.doesNotMatch(meta.textContent,/Unknown author|~/);r.get('detailsFixture').replaceChildren();
  }
  r.run("fillStory(document.getElementById('detailsFixture'),{story_title:'Fixture',story_feed_id:'1',story_authors:' Writer ',story_content:'Body'})");
  const meta=r.get('detailsFixture').children.find(node=>node.className==='meta');assert.equal(meta.dataset.byline,'Writer · The Everyday');assert.deepEqual(meta.children.find(node=>node.className==='publication-row').children.map(node=>node.className),['reading-time'],'missing date leaves only the estimate');
});

test('both footer glows stay ready during a held swipe and clear on retreat or cancellation',async()=>{
  const r=await reader({demo:true});await flush();const title=r.title();
  for(const [distance,active,other]of [[140,'read','share'],[-140,'share','read']]){
    r.run(`gestureActive=dragging=true;dragAxis='horizontal';dx=${distance};paint()`);
    for(let i=0;i<4;i++){await flush();r.run('updateRefresh();applyDeck();paint()');assert.equal(r.get(active).classList.contains('is-ready'),true);assert.equal(r.get(other).classList.contains('is-ready'),false);assert.equal(r.title(),title);assert.equal(r.run('consumed.size'),0);}
    r.run(`dx=${distance/2};paint()`);assert.equal(r.get(active).classList.contains('is-ready'),false);
    r.run(`dx=${distance};paint();resetDrag()`);assert.equal(r.get(active).classList.contains('is-ready'),false);
  }
});

test('either inward edge swipe opens as its circle fills and preserves unread, scroll and queue',async()=>{
  for(const [edge,start,sign] of [['left',5,1],['right',385,-1]]){
    const r=await reader({demo:true});await flush();const title=r.title();
    r.get('gestureSafeArea').getBoundingClientRect=()=>({top:772,bottom:800});
    r.run('window.scrollY=240;window.opened=[];window.open=(...args)=>window.opened.push(args)');
    const fire=(type,distance=0,y=300)=>{
      const point={identifier:8,clientX:start+sign*distance,clientY:y};let prevented=false;
      const event={target:r.get('card'),cancelable:true,preventDefault:()=>prevented=true,touches:type==='touchend'?[]:[point],changedTouches:[point]};
      r.get('card').handlers[type]?.(event);r.documentHandlers[type](event);return prevented;
    };
    fire('touchstart');assert.equal(r.get('edgeOpenHint').dataset.edge,edge);assert.equal(fire('touchmove',140),true);
    assert.equal(r.run('window.opened.length'),0,'filled state precedes navigation');assert.equal(r.get('edgeOpenHint').classList.contains('ready'),true);assert.equal(r.get('edgeOpenHint').hidden,false);assert.equal(r.timers.at(-1).delay,500);r.timers.at(-1)();assert.equal(r.run('window.opened.length'),1,'navigation does not require release');
    fire('touchend',140);assert.equal(r.run('window.opened.length'),1);assert.equal(r.run('window.opened[0][0]'),'https://example.com/?story=0');assert.equal(r.run('window.opened[0][1]'),'_self');
    assert.equal(r.title(),title);assert.equal(r.run('consumed.size'),0);assert.equal(r.run('window.scrollY'),240);assert.equal(r.run('gestureActive'),false);assert.equal(r.requests.length,0);
    r.run('finishNavigationReturn()');
    fire('touchstart');fire('touchmove',45);fire('touchend',45);assert.equal(r.run('window.opened.length'),1,'short edge swipe cancels');
    fire('touchstart');fire('touchmove',85);fire('touchmove',35);fire('touchend',35);assert.equal(r.run('window.opened.length'),1,'retreat cancels');
    fire('touchstart');fire('touchmove',85);r.documentHandlers.touchcancel({});fire('touchend',140);assert.equal(r.run('window.opened.length'),1,'interruption cancels');
    fire('touchstart');assert.equal(fire('touchmove',0,160),false);fire('touchend',0,160);assert.equal(r.run('window.opened.length'),1,'vertical edge scrolling stays native');
    fire('touchstart',0,790);assert.equal(fire('touchmove',140,600),false);fire('touchend',140,600);assert.equal(r.run('window.opened.length'),1,'home-bar starts stay protected');
  }
});

test('article titles link to their story and feed titles link only to available homepages',async()=>{
  const r=await reader({demo:true});await flush();
  r.run("feeds['1'].feed_link='https://publisher.example.test/';fillStory(document.getElementById('linkFixture'),{story_title:'Read this',story_feed_id:'1',story_authors:'Writer',story_permalink:'https://publisher.example.test/story',story_content:'Body'})");
  const title=r.get('linkFixture').children[0],meta=r.get('linkFixture').children.find(node=>node.className==='meta');
  assert.equal(title.children[0].tagName,'a');assert.equal(title.children[0].href,'https://publisher.example.test/story');assert.equal(title.textContent,'Read this');
  const feed=meta.children[0].children.find(node=>node.className==='feed-homepage');assert.equal(feed.href,'https://publisher.example.test/');assert.equal(feed.textContent,'The Everyday');assert.equal(feed.rel,'noopener noreferrer');assert.equal(feed.target,'_self');
  assert.equal(meta.children.some(node=>node.className==='open-original'),false);
});

test('return tidying includes only stories behind the front card and is disabled for a one-story folder',async()=>{
  const r=await reader({demo:true});await flush();r.run("matchMedia=()=>({matches:false});scatterDeck=(container,options)=>{window.scattered=options.stories;return {cancel:()=>{}};}");
  assert.equal(r.tidyOptions.canPlay(),true);r.tidyOptions.createEffect({awayMs:3600001});assert.equal(r.run('window.scattered.length'),2);assert.equal(r.run('window.scattered.some(story=>story.story_hash===stories[0].story_hash)'),false);
  r.run("selected='folder:'+JSON.stringify(['Design']);scopeFeeds=['2'];loadSamples()");assert.equal(r.run('stories.length'),1);assert.equal(r.tidyOptions.canPlay(),false);
});
test('edge opening works over linked text and below short cards, with its bubble at the touch height',async()=>{
  const r=await reader({demo:true});await flush();r.get('gestureSafeArea').getBoundingClientRect=()=>({top:772,bottom:800});r.run('window.opened=[]');
  const link=r.get('cardContent').children[0].children[0],target={closest:selector=>selector==='a'?link:null},point=(x,y)=>({identifier:1,clientX:x,clientY:y});
  const fire=(type,x,y)=>{let prevented=false;const event={target,cancelable:true,preventDefault:()=>prevented=true,touches:type==='touchend'?[]:[point(x,y)],changedTouches:[point(x,y)]};r.documentHandlers[type](event);return prevented;};
  for(const y of [240,620]){
    r.run('finishNavigationReturn()');fire('touchstart',385,y);assert.equal(r.get('edgeOpenHint').style.top,(Math.max(80,Math.min(700,y-31))+31)+'px');assert.equal(fire('touchmove',245,y),true);fire('touchend',245,y);r.timers.at(-1)();
    let prevented=false;r.documentHandlers.click({target,preventDefault:()=>prevented=true,stopImmediatePropagation:()=>{}});assert.equal(prevented,true);
  }
  assert.equal(r.run('window.opened.length'),2);assert.equal(r.run('consumed.size'),0);
});

test('link posts keep the source commentary and top citation without fetching the linked article',async()=>{
  const r=await reader({demo:true});await flush();
  const source='https://512pixels.net/2026/12/jetty-pro/',destination='https://hypercritical.co/2026/11/23/jetty-pro/';
  const item={...story('link'),id:source,story_title:'Jetty Pro',story_permalink:destination,
    story_content:'<p>John’s new app is wild and has already found a home on my Mac:</p><blockquote>Quotation.</blockquote>'};
  r.run(`feeds['1'].feed_link='https://512pixels.net/';stories=[${JSON.stringify(item)}];render();`);
  await flush();
  const content=r.get('cardContent'),body=content.children.find(node=>node.className==='body');
  const preview=body.children[0];
  assert.equal(content.children[0].children[0].href,source);
  assert.equal(preview.className,'post-source-link');
  assert.equal(preview.href,destination);
  assert.equal(preview.children[0].textContent,'Jetty Pro');
  assert.equal(preview.children[1].className,'post-source-publisher');
  assert.equal(preview.children[1].textContent,'hypercritical.co');
  assert.equal(r.run('stories[0].body===stories[0].story_content'),true,'the source feed body remains the stored article body');
  assert.equal(body.children.some(node=>node.className==='linked-story'),false);
  assert.equal(r.requests.length,0,'link posts do not request the linked article');
  assert.equal(r.run('stories[0].body===stories[0].story_content'),true);
});

test('512 Pixels H1 destinations render as BirchTree-style source previews',async()=>{
  const r=await reader({demo:true});await flush();
  const source='https://512pixels.net/2026/12/jetty-pro/',destination='https://hypercritical.co/2026/11/23/jetty-pro/';
  const item={...story('jetty'),id:source,story_title:'Jetty Pro',story_permalink:source,
    story_content:'<p>John’s new app is wild and has already found a home on my Mac:</p><blockquote>Quotation.</blockquote>'};
  r.run(`feeds['1'].feed_link='https://512pixels.net/';
    stories=[${JSON.stringify(item)}];
    DOMParser=class{parseFromString(html){
      if(html==='publisher-page'){
        const anchor={textContent:'Jetty Pro ⇢',getAttribute:name=>name==='href'?${JSON.stringify(destination)}:null};
        const heading={textContent:'Jetty Pro ⇢',querySelector:()=>anchor,closest:()=>null};
        return {querySelector:()=>heading,body:{querySelector:()=>heading}};
      }
      const node=(tag,text)=>({nodeType:1,tagName:tag,textContent:text,childNodes:[{nodeType:3,textContent:text}],
        getAttribute:()=>null,hasAttribute:()=>false,querySelector:()=>null,querySelectorAll:()=>[],
        matches(selector){return selector.split(',').map(value=>value.trim().toLowerCase()).includes(tag.toLowerCase());},remove(){}});
      const p=node('P','John’s new app is wild and has already found a home on my Mac:');
      const quote=node('BLOCKQUOTE','Quotation.');
      p.nextElementSibling=quote;
      return {body:{childNodes:[p,quote],children:[p,quote],firstElementChild:p,querySelectorAll:()=>[],querySelector:()=>null}};
    }};
    render();
  `);
  const body=r.get('cardContent').children.find(node=>node.className==='body');
  const request=r.run('discoverPublisherHeadline(stories[0])');
  await flush();
  assert.match(r.requests[0].path,/^article-page\?hash=jetty$/);
  r.requests[0].resolve('publisher-page');
  const headline=await request;
  assert.deepEqual(JSON.parse(JSON.stringify(headline)),{url:destination,title:'Jetty Pro'});
  r.run(`renderStoryBody(Array.from(content.children).find(node=>node.className==='body'),stories[0]);`);
  const rendered=body.children[0],preview=rendered.children[0];
  assert.equal(preview.className,'post-source-link');
  assert.equal(preview.href,destination);
  assert.equal(preview.children[0].textContent,'Jetty Pro');
  assert.match(body.textContent,/John’s new app is wild/);
  assert.match(body.textContent,/Quotation/);
  assert.equal(r.requests.length,1,'the source page is fetched once to discover the linked headline');
});

test('the current article title can initiate a card swipe without opening its link',async()=>{
  for(const mode of ['swipe','spatial'])for(const sign of [-1,1]){
    let shares=0;const r=await reader({demo:true,share:async()=>{shares++;}});await flush();const original=r.title(),link=r.get('cardContent').children[0].children[0],target={closest:selector=>selector==='a'?link:null},point=x=>({identifier:1,clientX:x,clientY:300});
    r.run('window.scrollY=350');
    r.setArrowDirection(mode);
    assert.equal(r.run('window.scrollY'),350);
    assert.equal(r.get('cardContent').children[0].children[0],link);
    const fire=(type,x)=>r.get('card').handlers[type]({target,cancelable:true,preventDefault:()=>{},touches:type==='touchend'?[]:[point(x)],changedTouches:[point(x)]});
    fire('touchstart',200);fire('touchmove',200+sign*140);r.run('paint()');assert.equal(r.run('dx'),sign*140);assert.equal(r.get('stage').classList.contains('engaged'),true);assert.equal(r.title(),original);assert.equal(r.run('consumed.size'),0);
    fire('touchend',200+sign*140);await flush();assert.notEqual(r.title(),original);assert.equal(shares,sign<0?1:0);let blocked=false;r.get('card').handlers.click({target,detail:1,preventDefault:()=>blocked=true,stopImmediatePropagation:()=>{}});assert.equal(blocked,true);
  }
});

test('opening follows the URL directly without window.open or synthetic clicks and saves reader state',async()=>{
  const r=await reader({demo:true});await flush();r.run("window.scrollY=240;window.opened=[];window.open=()=>{throw Error('No popups');}");
  const link=r.get('cardContent').children[0].children[0];let activations=0;link.click=()=>{activations++;};r.run('openCurrentArticle()');r.timers.at(-1)();
  const saved=JSON.parse(r.run("sessionStorage.getItem('fieldnotes.updateResume')"));assert.equal(saved.hash,'sample:0');assert.equal(saved.scrollY,240);
  assert.equal(activations,0);assert.equal(r.run('window.opened.length'),1);assert.equal(r.run('window.opened[0][0]'),link.href);assert.equal(r.run('consumed.size'),0);assert.equal(r.run('navigationInProgress'),true);
});

test('edge open, Back, and title navigation preserve the current story and scroll',async()=>{
  const r=await reader({demo:true});await flush();const original=r.title();r.get('gestureSafeArea').getBoundingClientRect=()=>({top:772,bottom:800});r.run('window.opened=[];window.scrollY=1260');
  mockTitlePosition(r);
  const pageEvent=name=>r.run(`(()=>{const event=new Event('${name}');event.persisted=true;window.dispatchEvent(event);})()`);
  const point=x=>({identifier:1,clientX:x,clientY:300});
  for(let round=0;round<2;round++){
    const link=r.get('cardContent').children[0].children[0],target={closest:selector=>selector==='a'?link:null};
    const fire=(type,x)=>r.documentHandlers[type]({target,cancelable:true,preventDefault:()=>{},touches:type==='touchend'?[]:[point(x)],changedTouches:[point(x)]});
    fire('touchstart',385);fire('touchmove',245);fire('touchend',245);r.timers.at(-1)();assert.ok(r.run("sessionStorage.getItem('fieldnotes.updateResume')"));pageEvent('pagehide');pageEvent('pageshow');
    assert.equal(r.run("sessionStorage.getItem('fieldnotes.updateResume')"),null);assert.equal(r.run('gestureActive||dragging||edgeAwaitingTap'),false);assert.equal(r.get('edgeOpenHint').hidden,true);assert.equal(r.get('stage').classList.contains('engaged'),false);assert.equal(r.get('card').style.transform,'none');
    const click={target,button:0,detail:1,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},stopImmediatePropagation:()=>{}};r.documentHandlers.click(click);assert.equal(click.defaultPrevented,true);assert.equal(link.target,'_self');
    assert.equal(r.run('window.opened.at(-1)[0]'),link.href);assert.ok(!r.get('training').open);pageEvent('pagehide');pageEvent('pageshow');
    assert.equal(r.title(),original);assert.equal(r.run('consumed.size'),0);assert.equal(r.run('window.scrollY'),1260);assert.equal(r.run("sessionStorage.getItem('fieldnotes.updateResume')"),null);
  }
  assert.equal(r.run('window.opened.length'),4);
  r.run('busy=true;resetTransientInteractions()');assert.equal(r.run('busy'),true,'cleanup must not reset an in-flight read/write transaction');
});
test('touch scrolling keeps the card flat until a deliberate swipe displaces it',async()=>{
  const r=await reader({demo:true}),card=r.get('card'),stage=r.get('stage');
  r.run('window.scrollY=120;document.scrollingElement={scrollTop:120,scrollHeight:1600,clientHeight:800}');
  const touch=(type,x,y,cancelable=true)=>{
    const point={identifier:1,clientX:x,clientY:y};
    let prevented=false;
    card.handlers[type]({target:card,cancelable,touches:type==='touchend'?[]:[point],changedTouches:[point],preventDefault:()=>prevented=true});
    r.run('paint()');
    return prevented;
  };
  const lifted=()=>card.classList.contains('held')||stage.classList.contains('engaged');
  touch('touchstart',200,500);
  assert.equal(lifted(),false);
  assert.equal(touch('touchmove',216,501),false);
  assert.equal(touch('touchmove',220,640),false,'a visible card top still allows scrolling to the top of the page');
  assert.equal(lifted(),false);
  touch('touchend',220,640);
  touch('touchstart',200,500);
  assert.equal(touch('touchmove',225,502),true);
  assert.equal(lifted(),true);
  touch('touchmove',200,500);
  assert.equal(lifted(),false,'returning to the starting position removes the lift');
  touch('touchend',200,500);
  touch('touchstart',200,500);
  assert.equal(touch('touchmove',330,540,false),false);
  assert.equal(lifted(),false,'a browser-owned scroll cannot lift the card');
  touch('touchend',330,540);
  assert.equal(r.run('consumed.size'),0);
});

test('browser visibility cleanup cancels held cards and leaves subsequent vertical scrolling native',async()=>{
  const r=await reader({demo:true});await flush();r.run("saveReaderNavigation();gestureActive=dragging=true;dx=140;paint();document.visibilityState='hidden'");r.documentHandlers.visibilitychange();
  assert.equal(r.run('gestureActive||dragging'),false);assert.equal(r.get('read').classList.contains('is-ready'),false);r.run("document.visibilityState='visible'");r.documentHandlers.visibilitychange();assert.equal(r.run("sessionStorage.getItem('fieldnotes.updateResume')"),null);assert.equal(r.run('navigationSaved'),false);
  r.get('card').getBoundingClientRect=()=>({top:-400,bottom:1600,height:2000,left:20,width:350});r.get('articleEnd').getBoundingClientRect=()=>({top:1500,bottom:1600});
  const point=y=>({identifier:1,clientX:200,clientY:y}),target=r.get('card');r.get('card').handlers.touchstart({target,touches:[point(400)],changedTouches:[point(400)]});let prevented=false;r.get('card').handlers.touchmove({target,touches:[point(250)],cancelable:true,preventDefault:()=>prevented=true});assert.equal(prevented,false);assert.equal(r.run('dx'),0);assert.equal(r.run('dy'),0);r.get('card').handlers.touchend({target,touches:[],changedTouches:[point(250)]});assert.equal(r.run('consumed.size'),0);
});

test('a browser return restores near-top scroll on focus without a visibility event',async()=>{
  const storage=readingStorage(),r=await reader({demo:true,deviceStorage:storage});await flush();
  mockTitlePosition(r);
  r.run("window.scrollY=72;followReaderUrl('https://publisher.example/story');window.scrollY=0;window.dispatchEvent(new Event('focus'))");
  assert.equal(r.run('window.scrollY'),72);
  assert.equal(resume.loadReadingPosition(storage).scrollY,72);
  assert.equal(r.run('navigationInProgress||navigationSaved'),false);
});

test('feed homepage touches navigate after Back without needing a synthesized click',async()=>{
  const r=await reader({demo:true});await flush();r.run("feeds['1'].feed_link='https://publisher.example.test/';render();window.opened=[]");
  const restore=()=>r.run("(()=>{const event=new Event('pageshow');event.persisted=true;window.dispatchEvent(event);})()");
  for(let round=0;round<2;round++){
    const link=r.get('cardContent').children.find(node=>node.className==='meta').children[0].children.find(node=>node.className==='feed-homepage');
    const target={closest:selector=>selector==='a'?link:null},point=(x,y)=>({identifier:1,clientX:x,clientY:y});let prevented=false;
    r.get('card').handlers.touchstart({target,touches:[point(200,300)],changedTouches:[point(200,300)]});r.get('card').handlers.touchmove({target,cancelable:true,preventDefault:()=>prevented=true,touches:[point(202,303)]});assert.equal(prevented,true);
    const before=r.run('window.opened.length');r.get('card').handlers.touchend({target,cancelable:true,preventDefault:()=>prevented=true,touches:[],changedTouches:[point(202,303)]});assert.equal(prevented,true);assert.equal(r.run('window.opened.length'),before+1);assert.equal(r.run('window.opened.at(-1)[0]'),link.href);
    const click={target,button:0,detail:1,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},stopImmediatePropagation:()=>{}};r.get('card').handlers.click(click);r.documentHandlers.click(click);assert.equal(r.run('window.opened.length'),before+1,'a following compatibility click cannot open twice');restore();assert.equal(r.run('navigationInProgress'),false);
  }
  assert.equal(r.run('consumed.size'),0);
});


test('filled edge feedback stays latched through retreat and release, and pending navigation is cancelled on leaving',async()=>{
  const r=await reader({demo:true});await flush();r.get('gestureSafeArea').getBoundingClientRect=()=>({top:772,bottom:800});r.run('window.opened=[]');
  const point=x=>({identifier:1,clientX:x,clientY:300}),target=r.get('card');
  const fire=(type,x)=>r.documentHandlers[type]({target,cancelable:true,preventDefault:()=>{},touches:type==='touchend'?[]:[point(x)],changedTouches:[point(x)]});
  fire('touchstart',385);fire('touchmove',245);const first=r.timers.at(-1);
  fire('touchmove',360);fire('touchend',360);
  assert.equal(r.get('edgeOpenHint').classList.contains('ready'),true);assert.equal(r.get('edgeOpenHint').hidden,false);assert.equal(r.get('edgeOpenHint').style.opacity,'1');assert.equal(r.run('gestureActive'),true);assert.equal(r.run('window.opened.length'),0);assert.equal(first.delay,500);
  first();assert.equal(r.run('window.opened.length'),1);assert.equal(r.get('edgeOpenHint').hidden,true);assert.equal(r.run('gestureActive'),false);
  r.run('finishNavigationReturn()');fire('touchstart',385);fire('touchmove',245);const cancelled=r.timers.at(-1);
  r.run("window.dispatchEvent(new Event('pagehide'))");cancelled();assert.equal(r.run('window.opened.length'),1);assert.equal(r.get('edgeOpenHint').hidden,true);assert.equal(r.run('edgeOpenTimer'),null);
  fire('touchstart',385);fire('touchmove',245);const escaped=r.timers.at(-1);fire('touchend',245);r.documentHandlers.keydown({key:'Escape'});escaped();assert.equal(r.run('window.opened.length'),1);assert.equal(r.run('gestureActive'),false);assert.equal(r.get('edgeOpenHint').hidden,true);
});


function mockTitlePosition(reader,bottom=450){
  reader.get('statusBarBackdrop').offsetHeight=0;
  reader.get('cardContent').children[0].getBoundingClientRect=()=>({bottom:bottom-reader.run('window.scrollY')});
}
function readingStorage(){const values=new Map();return {getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};}
test('leaving, returning, and quitting restore both deep and near-top reading positions locally',async()=>{
  const storage=readingStorage(),r=await reader({demo:true,deviceStorage:storage});await flush();
  mockTitlePosition(r);
  r.run("window.scrollY=1450;document.visibilityState='hidden'");r.documentHandlers.visibilitychange();
  assert.equal(JSON.parse(storage.getItem('fieldnotes.readingPosition')).scrollY,1450);
  r.run("window.scrollY=0;document.visibilityState='visible'");r.documentHandlers.visibilitychange();assert.equal(r.run('window.scrollY'),1450);assert.equal(r.run('consumed.size'),0);
  r.run("window.scrollY=400;document.visibilityState='hidden'");r.documentHandlers.visibilitychange();r.run("window.scrollY=0;document.visibilityState='visible'");r.documentHandlers.visibilitychange();assert.equal(r.run('window.scrollY'),400);assert.equal(r.get('resumeBanner').classList.contains('visible'),false);
  const cold=await reader({demo:true,deviceStorage:storage});await flush();assert.equal(cold.run('window.scrollY'),400);assert.equal(cold.title(),r.title());
});
test('a cold offline launch restores the saved current article and scroll instead of the first cached article',async()=>{
  const storage=readingStorage();resume.saveReadingPosition(storage,{hash:'B',scope:'all',scrollY:1600,createdAt:Date.now(),authenticated:true},800);
  const backend=offlineBackendFor([story('A'),story('B')].map(s=>({...s,body:s.story_content,offlineReady:true}))),r=await reader({offlineBackend:backend,online:false,deviceStorage:storage});await flush();assert.equal(r.title(),'Story B');assert.equal(r.run('window.scrollY'),1600);assert.equal(r.requests.length,0);
});
test('browser navigation keeps the open feed, exact scroll, and deferred order after the page is discarded',async()=>{
  const storage=readingStorage(),backend=offlineBackendFor([story('A'),story('C')]);
  let pinned;
  backend.saveReadingStory=async value=>{pinned=structuredClone(value);};
  backend.loadReadingStory=async()=>pinned;
  const first=await reader({offlineBackend:backend,deviceStorage:storage,online:false});await flush();
  first.get('picker').value='feed:1';first.get('picker').onchange();
  first.run("stories.splice(1,0,{...stories[0],story_hash:'B',story_title:'Story B'});render()");
  await first.run("act('defer')");
  assert.equal(first.title(),'Story B');mockTitlePosition(first);
  first.run("window.scrollY=72;followReaderUrl('https://publisher.example/story')");
  assert.equal(resume.loadReadingPosition(storage).scrollY,72,'save synchronously before leaving');
  first.run("window.scrollY=0;window.dispatchEvent(new Event('pagehide'));document.visibilityState='hidden'");
  first.documentHandlers.visibilitychange();await flush();
  assert.equal(pinned.story.story_hash,'B');
  assert.deepEqual(pinned.following.map(s=>s.story_hash),['C','A']);
  const cold=await reader({offlineBackend:backend,deviceStorage:storage,online:false});await flush();
  assert.equal(cold.run('selected'),'feed:1');
  assert.deepEqual(Array.from(cold.run('stories.map(s=>s.story_hash)')),['B','C','A']);
  assert.equal(cold.run('window.scrollY'),72);
  assert.equal(cold.get('returnPositionToast').hidden,true);
});
test('returning from a browser remembers the front card even at the top without downloaded articles',async()=>{
  const storage=readingStorage();
  resume.saveReadingPosition(storage,{hash:'B',scope:'all',scrollY:0,createdAt:Date.now(),authenticated:true,browserReturn:true,deferred:['A']},800);
  const r=await reader({deviceStorage:storage});await flush();
  r.requests[0].resolve(metadata(3));await flush();
  r.requests[1].resolve({stories:[story('A'),story('C')],has_more:false});await flush();
  assert.equal(r.requests[2].path,'story?hash=B');r.requests[2].resolve({stories:[story('B')]});await flush();
  assert.deepEqual(Array.from(r.run('stories.map(s=>s.story_hash)')),['B','C','A']);
  assert.equal(r.run('window.scrollY'),0);
});
test('startup revalidates a saved reading article and will not resurrect one read elsewhere',async()=>{
  const storage=readingStorage();resume.saveReadingPosition(storage,{hash:'A',scope:'all',scrollY:1600,createdAt:Date.now(),authenticated:true},800);
  const backend=offlineBackendFor([story('A'),story('B')].map(s=>({...s,body:s.story_content,offlineReady:true}))),r=await reader({offlineBackend:backend,deviceStorage:storage});await flush();assert.equal(r.title(),'Story A');assert.equal(r.run('window.scrollY'),1600);
  r.requests[0].resolve(metadata(1));await flush();r.requests[1].resolve({stories:[story('B')],has_more:false});await flush();assert.equal(r.requests[2].path,'story?hash=A');r.requests[2].resolve({stories:[{...story('A'),read_status:1}]});await flush();assert.equal(r.title(),'Story B');assert.equal(r.run('window.scrollY'),0);
});
test('late body growth retries a clamped reading position until user interaction cancels it',async()=>{
  const r=await reader({demo:true});await flush();r.run('window.scrollTo=(x,y)=>{window.scrollY=Math.min(y,500);};queueReadingScroll(1500)');assert.equal(r.run('window.scrollY'),500);assert.notEqual(r.run('pendingReadingScroll'),null);
  r.run('window.scrollTo=(x,y)=>{window.scrollY=y;}');r.get('cardContent').handlers.load();assert.equal(r.run('window.scrollY'),1500);assert.equal(r.run('pendingReadingScroll'),null);
  r.run("window.scrollTo=(x,y)=>{window.scrollY=Math.min(y,500);};queueReadingScroll(1500);window.dispatchEvent(new Event('touchstart'))");assert.equal(r.run('pendingReadingScroll'),null);
});

test('authoritative sync keeps a resumed cached article and does not rewind reading progress made during the fetch',async()=>{
  const storage=readingStorage();resume.saveReadingPosition(storage,{hash:'B',scope:'all',scrollY:1600,createdAt:Date.now(),authenticated:true},800);
  const backend=offlineBackendFor([story('A'),story('B')].map(s=>({...s,body:s.story_content,offlineReady:true}))),r=await reader({offlineBackend:backend,deviceStorage:storage});await flush();assert.equal(r.title(),'Story B');assert.equal(r.run('window.scrollY'),1600);r.run('window.scrollY=1900');
  r.requests[0].resolve(metadata(2));await flush();r.requests[1].resolve({stories:[story('A'),story('B')],has_more:false});await flush();assert.equal(r.title(),'Story B');assert.equal(r.run('window.scrollY'),1900);
});

test('stack count shows the selected scope unread total independently of buffered articles and closed titles omit counts',async()=>{
  const r=await reader();r.requests[0].resolve(metadata(80));await flush();r.requests[1].resolve({stories:[story('A')],has_more:false});await flush();assert.equal(r.get('count').textContent,'80');assert.equal(r.run('stories.length'),1);assert.equal(r.get('scopeTitle').textContent,'All Unread');assert.match(r.get('picker').children[0].textContent,/All Unread \(80\)/);
  r.run("selected='folder:'+JSON.stringify(['Fixture']);scopeFeeds=['1'];options()");assert.equal(r.get('count').textContent,'80');assert.equal(r.get('scopeTitle').textContent,'Fixture');
});

test('All Unread prioritizes the favorite folder, keeps other feeds queued, and defers across the full stack',async()=>{
  const r=await reader();
  r.run(`settings.favoriteFolder=()=> 'folder:["Newsletters"]'`);
  const account={feeds:{
    1:{feed_title:'Blogs',active:true,nt:1},
    2:{feed_title:'Daily',active:true,nt:1},
    3:{feed_title:'Weekly',active:true,nt:1}
  },folders:[{Blogs:[1]},{Newsletters:[2,{Weekly:[3]}]}]};
  const older={...story('older'),story_feed_id:'1',story_timestamp:100};
  const newsletters=[{...story('daily'),story_feed_id:'2',story_timestamp:300},{...story('weekly'),story_feed_id:'3',story_timestamp:400}];
  r.requests[0].resolve(account);await flush();
  assert.equal(r.requests[1].path,'stories?page=1&order=oldest&feed=2&feed=3');
  r.requests[1].resolve({stories:newsletters.slice(0,1),has_more:true});await flush();
  assert.equal(r.requests[2].path,'stories?page=2&order=oldest&feed=2&feed=3');
  r.requests[2].resolve({stories:newsletters.slice(1),has_more:false});await flush();
  assert.equal(r.requests[3].path,'stories?page=1&order=oldest&feed=1');
  r.requests[3].resolve({stories:[older],has_more:false});await flush();

  assert.equal(r.title(),'Story daily');
  assert.equal(r.get('scopeTitle').textContent,'All Unread');
  assert.equal(r.get('count').textContent,'3');
  assert.equal(r.run("stories.map(story=>story.story_hash).join(',')"),'daily,weekly,older');

  await r.run("dragging=gestureActive=true;act('defer',0,{axis:'down',dy:150})");
  assert.equal(r.title(),'Story weekly');
  assert.equal(r.run("stories.map(story=>story.story_hash).join(',')"),'weekly,older,daily');
  await r.run("dragging=gestureActive=true;act('defer',0,{axis:'down',dy:150})");
  assert.equal(r.title(),'Story older');
  assert.equal(r.run("stories.map(story=>story.story_hash).join(',')"),'older,daily,weekly');
  assert.equal(r.get('count').textContent,'3');
});

test('resuming an article shows its exact card byline and dismisses the banner on the first action',async()=>{
  const r=await reader({demo:true});await flush();
  mockTitlePosition(r);
  r.run("window.scrollY=1450;document.visibilityState='hidden'");r.documentHandlers.visibilitychange();
  r.run("document.visibilityState='visible'");r.documentHandlers.visibilitychange();
  assert.equal(r.get('resumeBannerTitle').textContent,r.title());
  assert.equal(r.get('resumeBannerByline').textContent,'Maya Chen · The Everyday');
  assert.equal(r.get('resumeBanner').classList.contains('visible'),true);
  assert.equal(r.get('resumeBanner').inert,false);
  r.run(`window.dispatchEvent(Object.assign(new Event('keydown'),{key:'Tab'}));
    for(const type of ['pointerdown','touchstart','click']){
      window.dispatchEvent(Object.assign(new Event(type),{composedPath:()=>[$('resumeSettingsButton')]}));
    }`);
  assert.equal(r.get('resumeBanner').classList.contains('visible'),true);
  r.run("window.dispatchEvent(new Event('touchstart'))");
  assert.equal(r.get('resumeBanner').classList.contains('visible'),false);
  assert.equal(r.get('resumeBanner').inert,true);
  assert.equal(r.run('window.scrollY'),1450);
  r.run("window.scrollY=200;document.visibilityState='hidden'");r.documentHandlers.visibilitychange();
  r.run("document.visibilityState='visible'");r.documentHandlers.visibilitychange();
  assert.equal(r.get('resumeBanner').classList.contains('visible'),false);
});

test('scrolling up past the article title reveals the banner with author and feed title, and hides on scroll down or top',async()=>{
  const r=await reader({demo:true});await flush();
  mockTitlePosition(r);
  r.run("window.scrollY=1200;window.dispatchEvent(new Event('scroll'))");
  assert.equal(r.get('resumeBanner').classList.contains('visible'),false);
  // Scrolling up past threshold reveals banner with author + feed title.
  r.run("window.scrollY=1150;window.dispatchEvent(new Event('scroll'))");
  assert.equal(r.get('resumeBanner').classList.contains('visible'),true);
  assert.equal(r.get('resumeBannerTitle').textContent,r.title());
  assert.equal(r.get('resumeBannerByline').textContent,'Maya Chen · The Everyday');
  // Touching while scrolling up does not prematurely dismiss the scroll-triggered banner.
  r.run("window.dispatchEvent(new Event('touchstart'))");
  assert.equal(r.get('resumeBanner').classList.contains('visible'),true);
  // Scrolling down dismisses the banner.
  r.run("window.scrollY=1180;window.dispatchEvent(new Event('scroll'))");
  assert.equal(r.get('resumeBanner').classList.contains('visible'),false);
  // Scrolling up again shows it, then reaching the top (title visible) dismisses it.
  r.run("window.scrollY=1120;window.dispatchEvent(new Event('scroll'))");
  assert.equal(r.get('resumeBanner').classList.contains('visible'),true);
  r.run("window.scrollY=100;window.dispatchEvent(new Event('scroll'))");
  assert.equal(r.get('resumeBanner').classList.contains('visible'),false);
});

test('resume banner displays article read progress in minutes matching the progress bar and total read length',async()=>{
  const r=await reader({demo:true});await flush();
  mockTitlePosition(r);
  r.run(`
    const body=Array.from(content.children).find(n=>n.className==='body');
    body.textContent='word '.repeat(225*13);
    content.getBoundingClientRect=()=>({top:-500,bottom:1800});
    body.getBoundingClientRect=()=>({top:-400,bottom:1800});
    window.innerHeight=1000;
    window.scrollY=500;
    document.visibilityState='hidden';
  `);
  r.documentHandlers.visibilitychange();
  r.run("document.visibilityState='visible'");
  r.documentHandlers.visibilitychange();
  assert.equal(r.get('resumeBanner').classList.contains('visible'),true);
  // progress = 500 / (800 - (-500)) = 500 / 1300 ~= 0.3846 -> 38% and 8 mins left
  assert.equal(r.get('resumeBannerProgress').value,38);
  assert.equal(r.get('resumeBannerReadProgress').textContent,'8 mins left');
  assert.equal(r.get('resumeBannerReadProgress').hidden,false);
});

test('a native-style jump to top offers a return to the same article position without changing unread state',async()=>{
  const r=await reader({demo:true});await flush();
  r.run("window.scrollY=1400;window.dispatchEvent(new Event('scroll'))");
  r.run("window.scrollY=0;window.dispatchEvent(new Event('scroll'))");
  assert.equal(r.get('returnPositionTitle').textContent,'Return to position?');
  assert.equal(r.get('returnPositionToast').hidden,false);
  await r.get('returnPositionToast').onclick();
  assert.equal(r.run('window.scrollY'),1400);
  assert.equal(r.run('consumed.size'),0);
  assert.equal(r.get('returnPositionToast').hidden,true);
  r.run("scrollReaderTo(0);window.dispatchEvent(new Event('scroll'))");
  assert.equal(r.get('returnPositionToast').hidden,true);
});

test('a read advance ignores the previous scroll reset and restores the toast after new reader input',async()=>{
  const r=await reader({demo:true});await flush();
  const previous=r.title();
  r.run('window.scrollY=1400;window.scrollTo=()=>{};gestureActive=true');
  await r.run("act('read',140)");
  assert.notEqual(r.title(),previous);
  assert.equal(r.get('undoToast').hidden,false);
  r.run("window.scrollY=0;window.dispatchEvent(new Event('scroll'))");
  assert.equal(r.get('returnPositionToast').hidden,true);
  r.run("window.dispatchEvent(new Event('touchstart'));topScroll.reset(600);window.dispatchEvent(new Event('scroll'))");
  assert.equal(r.get('returnPositionToast').hidden,false);
});

test('a reading checkpoint outside the 50-story cache renders and restores before the network responds',async()=>{
  const storage=readingStorage(),backend=offlineBackendFor([story('A')]);
  let pinned;
  backend.saveReadingStory=async value=>{pinned=structuredClone(value);};
  backend.loadReadingStory=async()=>pinned;
  const first=await reader({offlineBackend:backend,deviceStorage:storage});await flush();
  first.requests[0].resolve(metadata(2));await flush();
  first.requests[1].resolve({stories:[story('A'),story('Z')],has_more:false});await flush();
  first.run("stories.reverse();render()");
  mockTitlePosition(first,200);
  // Checkpoint a short read once the title has gone, even before the app is hidden.
  first.run("window.scrollY=300;window.dispatchEvent(new Event('scroll'))");
  first.timers.find(fn=>fn.delay===250)();await flush();
  assert.equal(pinned.story_hash,'Z');
  const coldBackend=offlineBackendFor([story('A')]);
  coldBackend.loadReadingStory=backend.loadReadingStory;
  const cold=await reader({offlineBackend:coldBackend,deviceStorage:storage});await flush();
  assert.equal(cold.requests[0].path,'feeds');
  assert.equal(cold.title(),'Story Z');
  assert.equal(cold.run('window.scrollY'),300);
  assert.equal(cold.get('returnPositionToast').hidden,true);
  assert.equal(cold.get('stage').classList.contains('resume-shuffle'),true);
  const title=cold.get('cardContent').children[0];
  cold.requests[0].resolve(metadata(2));await flush();
  cold.requests[1].resolve({stories:[story('A')],has_more:false});await flush();
  assert.equal(cold.run('stories[0].story_hash'),'Z','sync keeps the visible story actionable during the direct lookup');
  cold.requests[2].resolve({stories:[story('Z')]});await flush();
  assert.equal(cold.get('cardContent').children[0],title);
  assert.equal(cold.run('window.scrollY'),300);
  assert.equal(cold.get('stage').classList.contains('resume-shuffle'),false);
});

test('a linked superscript opens its sanitized inline note without navigating or scrolling the article',async()=>{
  const r=await reader({demo:true});await flush();
  const popup=r.get('footnotePopup');
  popup.style.setProperty=(key,value)=>{popup.style[key]=value;};
  popup.matches=()=>Boolean(popup.open);
  popup.showPopover=()=>{popup.open=true;};
  popup.hidePopover=()=>{popup.open=false;};
  popup.focus=()=>{};

  const text=textContent=>({nodeType:3,textContent});
  const node=(tagName,childNodes=[],attrs={})=>({
    nodeType:1,tagName,childNodes,
    getAttribute:key=>attrs[key]??null,
    textContent:childNodes.map(child=>child.textContent).join('')
  });
  const citation=node('A',[text('1')],{href:'#fn-1'});
  citation.closest=()=>true;
  const backlink=node('A',[text('↩')],{href:'#fnref-1'});
  const note=node('LI',[node('P',[text('A citation.'),backlink]),node('SCRIPT',[text('drop this')])]);
  note.closest=()=>note;
  note.contains=()=>false;
  const source={body:{childNodes:[node('SUP',[citation])]},getElementById:id=>id==='fn-1'?note:null};
  r.run("window.opened=[];window.scrollY=460");
  const fragment=r.run('document.createDocumentFragment()');
  const copy=r.run('copyArticleNode');
  copy(source.body.childNodes[0],fragment,'https://publisher.example/story',source);
  const link=fragment.children[0].children[0];
  link.closest=()=>({getBoundingClientRect:()=>({left:24,right:365})});
  link.focus=()=>{};
  r.get('cardContent').append(fragment);
  assert.equal(link.className,'footnote-reference');
  const navigate=r.run('navigateReaderLink');
  assert.equal(navigate(link),true);
  assert.equal(popup.open,true);
  assert.equal(r.get('footnoteContent').textContent,'A citation.');
  assert.equal(r.run('window.opened.length'),0);
  assert.equal(r.run('window.scrollY'),460);
  r.get('footnoteClose').onclick();
  assert.equal(popup.open,false);
  assert.equal(link.attributes['aria-expanded'],'false');
  const missing=node('A',[text('2')],{href:'#fn-2'});
  missing.closest=()=>true;
  copy(missing,fragment,'https://publisher.example/story',{getElementById:()=>null,getElementsByName:()=>[]});
  assert.equal(fragment.children.at(-1).href,'https://publisher.example/story#fn-2');
  assert.equal(fragment.children.at(-1).className,undefined);
});

test('blog footnote formats, stripped-id lists, inline sidenotes, and hidden notes open as clean popup bubbles',async()=>{
  const base='https://www.dgriffinjones.com/extraordinary/i-was-wrong-about-the-iphone-air.html';
  const RealDOMParser=class{parseFromString(html){return parseDocument(/<body\b/i.test(html||'')?html:`<html><body>${html||''}</body></html>`,base);}};
  const r=await reader({demo:true,DOMParser:RealDOMParser});await flush();
  const popup=r.get('footnotePopup');
  popup.style.setProperty=(key,value)=>{popup.style[key]=value;};
  popup.matches=()=>Boolean(popup.open);
  popup.showPopover=()=>{popup.open=true;};
  popup.hidePopover=()=>{popup.open=false;};
  popup.focus=()=>{};

  const collect=(node,out=[])=>{
    if(!node)return out;
    if(node.className==='footnote-reference')out.push(node);
    for(const child of node.children||[])collect(child,out);
    return out;
  };
  const collectTag=(node,tag,out=[])=>{
    if(!node)return out;
    if(node.tagName===tag)out.push(node);
    for(const child of node.children||[])collectTag(child,tag,out);
    return out;
  };
  const wire=fragment=>{
    r.get('cardContent').replaceChildren(fragment);
    const refs=collect(fragment);
    for(const ref of refs){
      ref.closest=()=>({getBoundingClientRect:()=>({left:24,right:365,top:120,bottom:600})});
      ref.getBoundingClientRect=()=>({left:180,right:204,top:260,bottom:280,width:24,height:20});
      ref.focus=()=>{};
    }
    return refs;
  };

  // 1. MultiMarkdown, www-less URL, post-prefixed ID, bracketed markers, Substack, empty anchor, and non-footnote heading link
  const standardHtml=`
    <p>First<sup id="fnref:1"><a href="#fn:1" rel="footnote">1</a></sup>,
       second<sup><a href="http://dgriffinjones.com/extraordinary/i-was-wrong-about-the-iphone-air.html#post-42-fn-2">[2]</a></sup>,
       third<sup>[<a href="#fn3">3</a>]</sup>,
       fourth<a class="footnote-anchor" id="footnote-anchor-4" href="#footnote-4">4</a>,
       fifth<sup><a href="#fn5">5</a></sup>,
       and <a href="#section-2">jump to section 2</a>.</p>
    <h2 id="section-2">Section 2</h2>
    <div class="footnotes"><ol>
      <li id="fn:1"><p>MultiMarkdown note. <a href="#fnref:1" class="reversefootnote">↩︎</a></p></li>
      <li id="post-42-fn-2"><p>Post-prefixed note. <sup><a href="https://dgriffinjones.com/extraordinary/i-was-wrong-about-the-iphone-air.html#fnref:2">↩</a></sup></p></li>
      <li id="fn3"><p>Bracketed note. <a href="#ref3">Back to text</a></p></li>
    </ol></div>
    <div class="footnote"><a id="footnote-4" href="#footnote-anchor-4" class="footnote-number">4</a><div class="footnote-content"><p>Substack note.</p></div></div>
    <a name="fn5"></a><p>Empty-anchor note.</p>`;
  const cleanFn=r.run('clean'),navigate=r.run('navigateReaderLink');
  const standardFrag=cleanFn(standardHtml,base);
  const standardRefs=wire(standardFrag);
  assert.deepEqual(standardRefs.map(ref=>ref.textContent),['1','2','3','4','5']);
  const sups=collectTag(standardFrag,'SUP');
  assert.equal(sups[2].textContent,'3','decorative brackets around a superscript footnote link are trimmed');
  const allLinks=collectTag(standardFrag,'A');
  const headingLink=allLinks.find(a=>a.textContent==='jump to section 2');
  assert.equal(headingLink.className,undefined,'ordinary heading anchor links are not hijacked as footnotes');

  assert.equal(navigate(standardRefs[0]),true);
  assert.equal(r.get('footnoteContent').textContent.trim(),'MultiMarkdown note.');
  assert.equal(navigate(standardRefs[1]),true);
  assert.equal(r.get('footnoteContent').textContent.trim(),'Post-prefixed note.');
  assert.equal(navigate(standardRefs[2]),true);
  assert.equal(r.get('footnoteContent').textContent.trim(),'Bracketed note.');
  assert.equal(navigate(standardRefs[3]),true);
  assert.equal(r.get('footnoteContent').textContent.trim(),'Substack note.');
  assert.equal(navigate(standardRefs[4]),true);
  assert.equal(r.get('footnoteContent').textContent.trim(),'Empty-anchor note.');

  // Light-dismiss toggle guard: tapping the same active pill right after popover auto-dismiss stays closed,
  // while tapping a different pill opens it immediately.
  popup.open=false;
  popup.handlers.toggle({newState:'closed'});
  assert.equal(navigate(standardRefs[4]),true);
  assert.equal(popup.open,false,'re-tapping a pill just light-dismissed does not immediately reopen it');
  assert.equal(navigate(standardRefs[0]),true);
  assert.equal(popup.open,true,'tapping a different pill still opens its bubble immediately');
  r.get('footnoteClose').onclick();
  assert.equal(popup.open,false);

  // 2. Stripped-id RSS fallback against trailing <hr><ol>
  const strippedHtml=`
    <p>Apple shipped the iPhone Air<sup><a href="#fn1" rel="footnote">1</a></sup> with a surprise<sup><a href="#fn2" rel="footnote">2</a></sup>.</p>
    <hr><ol><li>First stripped-id note.</li><li>Second stripped-id note.</li></ol>`;
  const strippedRefs=wire(cleanFn(strippedHtml,base));
  assert.deepEqual(strippedRefs.map(ref=>ref.textContent),['1','2']);
  assert.equal(navigate(strippedRefs[1]),true);
  assert.equal(r.get('footnoteContent').textContent.trim(),'Second stripped-id note.');
  r.get('footnoteClose').onclick();

  // 3. Inline Tufte sidenote, WordPress Modern Footnote, and hidden footnote container
  const inlineHtml=`
    <p>Prose with a sidenote<label for="sn-1" class="margin-toggle sidenote-number"></label><input type="checkbox" id="sn-1" class="margin-toggle"/><span class="sidenote">Tufte sidenote text.</span>
       and a plugin note<span class="modern-footnotes-footnote"><a href="#">2</a></span><span class="modern-footnotes-footnote__note">Modern footnote text.</span>
       and a hidden note<sup><a href="#fn-hidden">3</a></sup>.</p>
    <div class="footnotes" hidden><ol><li id="fn-hidden"><p>Hidden footnote text.</p></li></ol></div>`;
  const inlineFrag=cleanFn(inlineHtml,base);
  const inlineRefs=wire(inlineFrag);
  assert.deepEqual(inlineRefs.map(ref=>ref.textContent),['1','2','3']);
  assert.equal(inlineFrag.textContent.includes('Tufte sidenote text.'),false,'sidenote text is moved out of inline prose');
  assert.equal(inlineFrag.textContent.includes('Modern footnote text.'),false,'plugin note text is moved out of inline prose');
  assert.equal(inlineFrag.textContent.includes('Hidden footnote text.'),false,'hidden footnote container stays out of article body');
  assert.equal(navigate(inlineRefs[0]),true);
  assert.equal(r.get('footnoteContent').textContent.trim(),'Tufte sidenote text.');
  assert.equal(navigate(inlineRefs[1]),true);
  assert.equal(r.get('footnoteContent').textContent.trim(),'Modern footnote text.');
  assert.equal(navigate(inlineRefs[2]),true);
  assert.equal(r.get('footnoteContent').textContent.trim(),'Hidden footnote text.');
  r.get('footnoteClose').onclick();
});

test('RSS feed-resolved footnotes open as popup bubbles and backlinks or section anchors scroll in-app',async()=>{
  const base='https://www.dgriffinjones.com/extraordinary/i-was-wrong-about-the-iphone-air.html';
  const RealDOMParser=class{parseFromString(html){return parseDocument(/<body\b/i.test(html||'')?html:`<html><body>${html||''}</body></html>`,base);}};
  const r=await reader({demo:true,DOMParser:RealDOMParser});await flush();
  const popup=r.get('footnotePopup');
  popup.style.setProperty=(key,value)=>{popup.style[key]=value;};
  popup.matches=()=>Boolean(popup.open);
  popup.showPopover=()=>{popup.open=true;};
  popup.hidePopover=()=>{popup.open=false;};
  popup.focus=()=>{};

  r.run("window.opened=[];window.scrolled=[];window.scrollY=900;window.scrollTo=options=>window.scrolled.push(options)");

  const collectTag=(node,tag,out=[])=>{
    if(!node)return out;
    if(node.tagName===tag)out.push(node);
    for(const child of node.children||[])collectTag(child,tag,out);
    return out;
  };

  const gdjHtml=`
    <p>I was wrong about the iPhone Air<sup id="fnref1-2026-12-07"><a href="https://www.dgriffinjones.com/extra_ordinary_feed.xml#fn1-2026-12-07" rel="footnote">1</a></sup>
       and also see <a href="https://www.dgriffinjones.com/extra_ordinary_feed.xml#battery">battery notes</a>
       and <a href="https://www.dgriffinjones.com/extraordinary/other-post.html#fn1-2026-12-07">another post</a>.</p>
    <h2 id="battery">Battery Notes</h2>
    <p>More discussion here.</p>
    <div class="footnotes"><hr><ol>
      <li id="fn1-2026-12-07"><p>I really did underestimate it. <a href="https://www.dgriffinjones.com/extra_ordinary_feed.xml#fnref1-2026-12-07" class="reversefootnote">↩</a></p></li>
    </ol></div>`;

  const cleanFn=r.run('clean'),navigate=r.run('navigateReaderLink');
  const frag=cleanFn(gdjHtml,base);
  r.get('cardContent').replaceChildren(frag);
  const links=collectTag(frag,'A');
  const fnRef=links.find(a=>a.className==='footnote-reference');
  assert.ok(fnRef,'feed-resolved footnote link becomes a popup pill');
  assert.equal(fnRef.textContent,'1');
  assert.equal(fnRef.href,base+'#fn1-2026-12-07','rewrites raw feed XML href to clean article fragment');
  fnRef.closest=()=>({getBoundingClientRect:()=>({left:24,right:365,top:120,bottom:600})});
  fnRef.getBoundingClientRect=()=>({left:180,right:204,top:260,bottom:280,width:24,height:20});
  fnRef.focus=()=>{};

  // Tapping the footnote pill opens the floating bubble without leaving the PWA
  assert.equal(navigate(fnRef),true);
  assert.equal(popup.open,true);
  assert.equal(r.get('footnoteContent').textContent.trim(),'I really did underestimate it.');
  assert.equal(r.run('window.opened.length'),0);

  // Tapping the backlink under the bottom footnote scrolls back up in-app instead of opening extra_ordinary_feed.xml
  const backlink=links.find(a=>a.textContent==='↩');
  assert.ok(backlink);
  assert.equal(backlink.href,base+'#fnref1-2026-12-07');
  assert.equal(navigate(backlink),true);
  assert.equal(popup.open,false);
  assert.equal(r.run('window.opened.length'),0,'backlink never leaves the PWA');
  assert.equal(r.run('window.scrolled.length'),1,'backlink smoothly scrolls back to the footnote reference in-app');

  // Tapping an in-article section anchor scrolls in-app instead of leaving the PWA
  const sectionLink=links.find(a=>a.textContent==='battery notes');
  assert.equal(sectionLink.className,undefined);
  assert.equal(navigate(sectionLink),true);
  assert.equal(r.run('window.opened.length'),0,'section anchor never leaves the PWA');
  assert.equal(r.run('window.scrolled.length'),2,'section anchor scrolls to heading in-app');

  // A link to a DIFFERENT article on the same blog is NOT hijacked as an in-app footnote
  const otherPostLink=links.find(a=>a.textContent==='another post');
  assert.equal(otherPostLink.className,undefined);
  assert.equal(otherPostLink.href,'https://www.dgriffinjones.com/extraordinary/other-post.html#fn1-2026-12-07');

  // The bottom footnotes section is auto-collapsed into <details class="article-footnotes"> without a stray <hr>
  const collapsed=frag.children.at(-1);
  assert.equal(collapsed.tagName.toLowerCase(),'details','bottom footnotes section is wrapped in <details>');
  assert.equal(collapsed.className,'article-footnotes');
  assert.equal(Boolean(collapsed.open||collapsed.hasAttribute('open')),false,'collapsed by default');
  assert.equal(collapsed.children[0].tagName.toLowerCase(),'summary');
  assert.equal(collapsed.children[0].textContent,'Footnotes1');
  assert.equal(collapsed.children[1].tagName,'OL','redundant leading <hr> inside footnotes is stripped');
  assert.notEqual(frag.children.at(-2).tagName,'HR','no stray <hr> left right above the collapsed section');

  // Dated footnote ID with stripped target IDs resolves ordinal 1 (not day 07!)
  const strippedDatedHtml=`
    <p>Dated note<sup><a href="https://feedpress.me/extraordinary#fn1-2026-12-07">*</a></sup>.</p>
    <hr><ol><li>First dated note.</li><li>Second dated note.</li></ol>`;
  const strippedFrag=cleanFn(strippedDatedHtml,base,undefined,undefined,undefined,undefined,undefined,undefined,[],[new URL('https://feedpress.me/extraordinary')]);
  r.get('cardContent').replaceChildren(strippedFrag);
  const datedRef=collectTag(strippedFrag,'A').find(a=>a.className==='footnote-reference');
  assert.ok(datedRef,'custom feed URL passed via feedUrls resolves footnote');
  assert.equal(strippedFrag.children.at(-1).className,'article-footnotes','bare trailing <hr><ol> footnotes also auto-collapse');
  datedRef.closest=()=>({getBoundingClientRect:()=>({left:24,right:365,top:120,bottom:600})});
  datedRef.getBoundingClientRect=()=>({left:180,right:204,top:260,bottom:280,width:24,height:20});
  datedRef.focus=()=>{};
  assert.equal(navigate(datedRef),true);
  assert.equal(r.get('footnoteContent').textContent.trim(),'First dated note.');
  r.get('footnoteClose').onclick();

  // Nested article wrapper + preceding Footnotes heading + Substack footnotes all auto-collapse cleanly
  const nestedHtml=`
    <article><div class="post-content">
      <p>Lead paragraph<sup><a href="#fn1">1</a></sup> and second point<sup><a href="#fn2">2</a></sup>.</p>
      <hr>
      <h2>Footnotes</h2>
      <div class="footnotes"><ol>
        <li id="fn1"><p>First nested note.</p></li>
        <li id="fn2"><p>Second nested note.</p></li>
      </ol></div>
    </div></article>`;
  const nestedFrag=cleanFn(nestedHtml,base);
  const nestedElems=nestedFrag.children.filter(node=>node.tagName);
  assert.equal(nestedElems.length,2,'prose paragraph plus one collapsed footnotes section');
  assert.equal(nestedElems[0].tagName,'P');
  assert.equal(nestedElems[1].className,'article-footnotes');
  assert.equal(nestedElems[1].children[0].textContent,'Footnotes2');

  const substackHtml=`
    <p>First<a class="footnote-anchor" id="footnote-anchor-1" href="#footnote-1">1</a> and second<a class="footnote-anchor" id="footnote-anchor-2" href="#footnote-2">2</a>.</p>
    <div class="footnote"><a id="footnote-1" href="#footnote-anchor-1" class="footnote-number">1</a><div class="footnote-content"><p>First Substack note.</p></div></div>
    <div class="footnote"><a id="footnote-2" href="#footnote-anchor-2" class="footnote-number">2</a><div class="footnote-content"><p>Second Substack note.</p></div></div>`;
  const substackFrag=cleanFn(substackHtml,base);
  const substackElems=substackFrag.children.filter(node=>node.tagName);
  assert.equal(substackElems.length,2);
  assert.equal(substackElems[1].className,'article-footnotes');
  assert.equal(substackElems[1].children[0].textContent,'Footnotes2');

  // Ordinary articles without footnotes get no collapsed section
  const plainFrag=cleanFn('<p>Just an ordinary article.</p><ol><li>Item one</li><li>Item two</li></ol>',base);
  assert.equal(plainFrag.children.some(node=>node.className==='article-footnotes'),false);
});

test('unlinked single-asterisk footnotes render as pills, open clean popups, auto-collapse, and ignore styling or newsletters',async()=>{
  const base='https://example.test/posts/asterisk-notes';
  const RealDOMParser=class{parseFromString(html){return parseDocument(/<body\b/i.test(html||'')?html:`<html><body>${html||''}</body></html>`,base);}};
  const r=await reader({demo:true,DOMParser:RealDOMParser});await flush();
  const popup=r.get('footnotePopup');
  popup.style.setProperty=(key,value)=>{popup.style[key]=value;};
  popup.matches=()=>Boolean(popup.open);
  popup.showPopover=()=>{popup.open=true;};
  popup.hidePopover=()=>{popup.open=false;};
  popup.focus=()=>{};

  const collectRefs=(node,out=[])=>{
    if(!node)return out;
    if(node.className==='footnote-reference')out.push(node);
    for(const child of node.children||[])collectRefs(child,out);
    return out;
  };
  const wire=frag=>{
    r.get('cardContent').replaceChildren(frag);
    const refs=collectRefs(frag);
    for(const ref of refs){
      ref.closest=()=>({getBoundingClientRect:()=>({left:24,right:365,top:120,bottom:600})});
      ref.getBoundingClientRect=()=>({left:180,right:204,top:260,bottom:280,width:24,height:20});
      ref.focus=()=>{};
    }
    return refs;
  };
  const cleanFn=r.run('clean'),navigate=r.run('navigateReaderLink');

  // 1. Multiple inline callouts (plain, <sup>*</sup>, after link) pointing to one italicized trailing note
  const multiHtml=`
    <p>This is *really* cool, and <a href="https://example.test/a">Apple</a>* shipped it for $10* (or $20<sup>*</sup> later).</p>
    <p>Skip <code>foo*.js</code>, 5 * 3, f*ck, word**, foo*.js, and <a href="https://example.test/b">docs*</a>.</p>
    <hr>
    <p><em>* Actually, prices exclude <a href="https://example.test/tax">local tax</a>.</em></p>`;
  const multiFrag=cleanFn(multiHtml,base);
  const multiRefs=wire(multiFrag);
  assert.deepEqual(multiRefs.map(ref=>ref.textContent),['*','*','*'],'exactly the 3 valid callouts become pills');
  const multiParagraphs=multiFrag.children.filter(node=>node.tagName==='P');
  assert.equal(multiParagraphs[0].textContent.includes('*really*'),true,'paired markdown emphasis stays untouched');
  assert.equal(multiParagraphs[1].textContent.includes('5 * 3'),true,'math asterisk stays untouched');
  assert.equal(multiParagraphs[1].textContent.includes('f*ck'),true,'mid-word censoring stays untouched');
  assert.equal(multiParagraphs[1].textContent.includes('word**'),true,'double asterisk stays untouched');
  assert.equal(multiParagraphs[1].textContent.includes('foo*.js'),true,'glob filename stays untouched');
  for(const ref of multiRefs){
    assert.equal(navigate(ref),true);
    assert.equal(popup.open,true);
    assert.equal(r.get('footnoteContent').textContent.trim(),'Actually, prices exclude local tax.','popup strips leading asterisk');
    r.get('footnoteClose').onclick();
  }
  const collapsed=multiFrag.children.at(-1);
  assert.equal(collapsed.className,'article-footnotes','trailing asterisk note auto-collapses');
  assert.equal(collapsed.children[0].textContent,'Footnotes1','collapsed badge counts 1 note even with 3 callouts');

  // 2. Trailing <sup>*</sup> note inside nested article wrapper
  const supNoteHtml=`
    <article><div>
      <p>The battery lasted 18 hours.*</p>
      <p><sup>*</sup> Measured at 50% brightness.</p>
    </div></article>`;
  const supFrag=cleanFn(supNoteHtml,base);
  const supRefs=wire(supFrag);
  assert.deepEqual(supRefs.map(ref=>ref.textContent),['*']);
  assert.equal(navigate(supRefs[0]),true);
  assert.equal(r.get('footnoteContent').textContent.trim(),'Measured at 50% brightness.');
  r.get('footnoteClose').onclick();
  assert.equal(supFrag.children.filter(node=>node.tagName).at(-1).className,'article-footnotes');

  // 3. False positives: bullet list, unparsed markdown trailing paragraph, decorative divider, mid-article note
  const falsePositives=[
    '<p>Items* to check:</p><p>* First bullet</p><p>* Second bullet</p>',
    '<p>Something happened* yesterday.</p><p>*Update:* We fixed a typo.</p>',
    '<p>Something happened* yesterday.</p><p>* * *</p>',
    '<p>Something happened* yesterday.</p><p>* Mid-article note.</p><p>Final closing paragraph.</p>',
    '<p>Double tier** only.</p><p>** Double asterisk note.</p>'
  ];
  for(const html of falsePositives){
    const frag=cleanFn(html,base);
    assert.equal(collectRefs(frag).length,0,`should not convert non-footnote pattern: ${html}`);
    assert.equal(frag.children.some(node=>node.className==='article-footnotes'),false);
  }

  // 4. Newsletters are excluded from asterisk footnote parsing
  const newsletterHtml='<p>Special offer* today.</p><p>* Terms apply.</p>';
  assert.equal(collectRefs(cleanFn(newsletterHtml,base,undefined,undefined,true)).length,0,'text newsletter skips asterisk parsing');
  assert.equal(collectRefs(cleanFn(newsletterHtml,base,undefined,undefined,'html')).length,0,'html newsletter skips asterisk parsing');
});

test('a folder reopens at its saved near-top position with the saved front and following cards',async()=>{
  const storage=readingStorage();
  const folder='folder:'+JSON.stringify(['Fixture']);
  const backend=offlineBackendFor([story('A')]);
  await backend.save({...backend.saved,folders:metadata(3).folders,feeds:metadata(3).feeds});
  let pinned;
  backend.loadReadingStory=async()=>pinned;
  backend.saveReadingStory=async value=>{pinned=structuredClone(value);};
  const first=await reader({offlineBackend:backend,deviceStorage:storage,online:false});
  await flush();
  first.get('picker').value=folder;
  first.get('picker').onchange();
  first.run("stories=[{...stories[0],story_hash:'B',story_title:'Story B'},{...stories[0],story_hash:'C',story_title:'Story C'},...stories];render()");
  mockTitlePosition(first);
  first.run("window.scrollY=38;document.visibilityState='hidden'");
  first.documentHandlers.visibilitychange();
  const cold=await reader({offlineBackend:backend,deviceStorage:storage,online:false});
  await flush();
  assert.equal(cold.run('selected'),folder);
  assert.equal(cold.title(),'Story B');
  assert.equal(cold.run('window.scrollY'),38);
  assert.ok(Array.from(cold.run('stories.map(story=>story.story_hash)')).includes('C'));
});

test('cleared folder starts the picker at the top and pull-down opens All Unread only on release',async()=>{
  const r=await reader({demo:true});await flush();
  r.run("selected='folder:'+JSON.stringify(['Design']);scopeFeeds=['2'];loadSamples()");
  await r.run("act('read')");await flush();
  const before=r.run('selected'),picker=r.get('picker');
  assert.equal(picker.children[0].value,before);
  assert.equal(picker.children[0].hidden,true);
  assert.equal(picker.children[1].value,'all');
  const surface=r.get('feedRead'),point=y=>({target:surface,pointerType:'mouse',isPrimary:true,button:0,pointerId:1,clientX:200,clientY:y,cancelable:true,preventDefault(){}});
  surface.handlers.pointerdown(point(300));surface.handlers.pointermove(point(450));await flush();
  assert.equal(r.get('allUnreadButton').classList.contains('ready'),true);
  assert.equal(r.run('selected'),before);
  surface.handlers.pointermove(point(355));surface.handlers.pointerup(point(355));
  assert.equal(r.run('selected'),before);
  surface.handlers.pointerdown(point(300));surface.handlers.pointermove(point(450));
  surface.handlers.pointerup(point(450));await flush();
  assert.equal(r.run('selected'),'all');
  assert.equal(r.run('consumed.size'),1);
  assert.equal(r.get('stage').hidden,false);
});

test('opening All Unread from a cleared folder updates its title before any NewsBlur refresh',async()=>{
  const backend=offlineBackendFor([story('A')]);
  const r=await reader({offlineBackend:backend,online:false});await flush();
  r.run("selected='folder:'+JSON.stringify(['Finished']);scopeFeeds=['2'];stories=[];scopeChecked=true;document.getElementById('scopeTitle').textContent='Finished';options();render()");
  assert.equal(r.title(),'Stack cleared');
  r.get('allUnreadButton').onclick();
  assert.equal(r.title(),'Story A');
  assert.equal(r.get('scopeTitle').textContent,'All Unread');
  assert.equal(r.requests.length,0);
});

test('spatial labels update a cleared stack in place and its downward swipe still opens All Unread',async()=>{
  const r=await reader({demo:true});await flush();
  r.run("selected='folder:'+JSON.stringify(['Design']);scopeFeeds=['2'];loadSamples()");
  await r.run("act('read')");await flush();
  assert.equal(r.get('allUnreadNote').textContent,'↓ All Unread');
  assert.equal(r.get('nextFeedName').textContent,'↑ Life');
  assert.equal(r.get('feedReadNote').textContent,'');
  assert.equal(r.get('stackClearedArt').hidden,true);
  const preview=r.run('scopePreview');
  r.setArrowDirection('spatial');
  assert.equal(r.get('allUnreadNote').textContent,'↑ All Unread');
  assert.equal(r.get('nextFeedName').textContent,'↓ Life');
  assert.equal(r.run('scopePreview'),preview);
  assert.equal(r.title(),'Stack cleared');
  const surface=r.get('feedRead');
  const point=y=>({target:surface,pointerType:'mouse',isPrimary:true,button:0,pointerId:1,clientX:200,clientY:y,cancelable:true,preventDefault(){}});
  surface.handlers.pointerdown(point(300));
  surface.handlers.pointermove(point(450));
  surface.handlers.pointerup(point(450));
  assert.equal(r.run('selected'),'all');
  assert.equal(r.run('consumed.size'),1);
});

function clearedStackDrag(r){
  const surface=r.get('feedRead');
  const point=y=>({target:surface,pointerType:'mouse',isPrimary:true,button:0,pointerId:1,clientX:200,clientY:y,cancelable:true,preventDefault(){}});
  return {
    start:()=>surface.handlers.pointerdown(point(400)),
    move:distance=>surface.handlers.pointermove(point(400+distance)),
    release:distance=>surface.handlers.pointerup(point(400+distance))
  };
}

function recordScopeAnimations(r){
  const animations=[];
  for(const id of ['scopeDialAbove','scopeDialCurrent','scopeDialBelow','stage']){
    r.get(id).animate=(frames,timing)=>{
      let finish;
      const finished=new Promise(resolve=>{finish=resolve;});
      animations.push({id,frames,timing,finish});
      return {finished,cancel:finish};
    };
  }
  return animations;
}

test('cleared-stack title turns with bubble progress and rolls back on a short release',async()=>{
  const r=await reader({demo:true});await flush();
  r.run("selected='folder:'+JSON.stringify(['Design']);scopeFeeds=['2'];loadSamples()");
  await r.run("act('read')");await flush();
  // The test runner normally emulates reduced motion.
  r.run("matchMedia=()=>({matches:false})");
  const animations=recordScopeAnimations(r),drag=clearedStackDrag(r);
  drag.start();drag.move(-54);
  assert.equal(r.run('scopeDial.position'),.4);
  assert.equal(r.get('scopeDialAbove').textContent,'All Unread');
  assert.equal(r.get('scopeDialCurrent').textContent,'Design');
  assert.equal(r.get('scopeDialBelow').textContent,'Life');
  drag.move(-150);
  assert.equal(r.run('scopeDial.position'),.8);
  await flush();
  assert.equal(r.run('scopeDial.position'),.8);
  assert.equal(r.get('count').textContent,'0');
  drag.move(-54);drag.release(-54);
  assert.equal(animations.length,3);
  const current=animations.find(item=>item.id==='scopeDialCurrent');
  assert.deepEqual({...current.frames.at(-1)},motion.scopeTitlePose(0,0));
  animations.forEach(item=>item.finish());
  await flush();
  assert.equal(r.get('scopeDialWindow').classList.contains('turning'),false);
  assert.equal(r.get('scopeTitle').textContent,'Design');
});

test('a committed dial holds the old count until the incoming stack renders',async()=>{
  const r=await reader();await flush();
  r.requests[0].resolve(metadata(4));await flush();
  r.requests[1].resolve({stories:[story('A')],has_more:false});await flush();
  r.run("selected='folder:'+JSON.stringify(['Finished']);scopeFeeds=['2'];stories=[];allScopeStart=[];scopeChecked=true;document.getElementById('scopeTitle').textContent='Finished';options();render();matchMedia=()=>({matches:false})");
  const animations=recordScopeAnimations(r),drag=clearedStackDrag(r);
  drag.start();drag.move(150);drag.release(150);
  assert.equal(r.run('selected'),'all');
  assert.equal(r.run('scopeDial.position'),-.8);
  assert.equal(r.get('count').textContent,'0');
  assert.equal(animations.length,0);
  r.requests.findLast(request=>request.path==='feeds').resolve(metadata(4));await flush();
  assert.equal(r.get('count').textContent,'0');
  r.requests.findLast(request=>request.path.startsWith('stories?')).resolve({stories:[story('B')],has_more:false});await flush();
  assert.equal(r.title(),'Story B');
  assert.equal(r.get('count').textContent,'4');
  const incoming=animations.find(item=>item.id==='scopeDialAbove');
  const stack=animations.find(item=>item.id==='stage');
  assert.deepEqual({...incoming.frames[0]},motion.scopeTitlePose(-1,-.8));
  assert.deepEqual({...incoming.frames.at(-1)},motion.scopeTitlePose(-1,-1));
  assert.deepEqual({...incoming.timing},{...stack.timing});
  animations.forEach(item=>item.finish());await flush();
  assert.equal(r.get('scopeDialWindow').classList.contains('turning'),false);
  assert.equal(r.get('scopeTitle').textContent,'All Unread');
});

test('pulling down keeps the ready All Unread cards hidden until release',async()=>{
  const r=await reader({demo:true});await flush();
  r.run("selected='folder:'+JSON.stringify(['Design']);scopeFeeds=['2'];loadSamples()");
  await r.run("act('read')");await flush();
  r.run("matchMedia=()=>({matches:false})");
  const animations=recordScopeAnimations(r),drag=clearedStackDrag(r);
  drag.start();drag.move(145);await flush();
  assert.equal(r.run("scopePreview.ready&&scopePreview.target.value==='all'"),true);
  assert.equal(r.get('scopePreview').hidden,true);
  assert.equal(r.get('stage').hidden,true);
  assert.equal(r.get('allUnreadButton').classList.contains('ready'),true);
  assert.equal(r.run('scopeDial.position'),-.8);
  drag.release(145);
  assert.equal(r.run('selected'),'all');
  assert.equal(r.get('stage').hidden,false);
  assert.match(animations.find(item=>item.id==='stage').frames[0].transform,/-800px/);
  animations.forEach(item=>item.finish());
});

test('a hold on a linked article image leaves the native menu available and a tap opens the viewer',async()=>{
  const r=await reader({demo:true});await flush();
  r.run("stories[0].image_urls=['https://publisher.example/photo.jpg'];render();window.scrollY=640;window.opened=[]");
  const image=r.get('cardContent').children.find(node=>node.className==='thumbnail');
  const link={target:'_self',href:'https://publisher.example/'};
  image.closest=selector=>selector==='img[data-viewer-image]'?image:selector==='a'?link:null;
  image.getAttribute=name=>name==='src'?image.src:image.attributes[name]??null;
  r.get('viewerImage').removeAttribute=name=>{delete r.get('viewerImage')[name];};
  const dialog=r.get('imageViewer');
  dialog.showModal=()=>{dialog.open=true;};
  const point={identifier:1,clientX:200,clientY:300};
  const card=r.get('card');
  card.handlers.touchstart({target:image,touches:[point],changedTouches:[point]});
  let menuPrevented=false;
  card.handlers.contextmenu({target:image,preventDefault:()=>{menuPrevented=true;}});
  card.handlers.touchend({target:image,changedTouches:[point]});
  assert.equal(menuPrevented,false,'the hold remains available to the native image menu');
  let heldClickBlocked=false;
  card.handlers.click({target:image,detail:1,preventDefault:()=>{heldClickBlocked=true;},stopImmediatePropagation(){}});
  assert.equal(heldClickBlocked,true);
  assert.equal(Boolean(dialog.open),false);
  card.handlers.touchstart({target:image,touches:[point],changedTouches:[point]});
  let prevented=false;
  card.handlers.touchend({changedTouches:[point],preventDefault:()=>{prevented=true;}});
  assert.equal(prevented,true);
  assert.equal(dialog.open,true);
  assert.equal(r.get('viewerImage').src,image.src);
  assert.equal(r.run('window.opened.length'),0);
  assert.equal(r.run('window.scrollY'),640);
  assert.equal(r.run('consumed.size'),0);
});

test('swiping left and right in the image viewer browses visible article photos without losing scroll position',async()=>{
  const r=await reader({demo:true});await flush();
  r.run("window.scrollY=920;window.requestAnimationFrame=fn=>{fn();return 1;};window.cancelAnimationFrame=()=>{};window.setTimeout=()=>1;window.clearTimeout=()=>{};");
  const makePhoto=(src,alt,{hidden=false,complete=false,naturalWidth=800,rects=[{width:300,height:200}],collapsed=false}={})=>({
    src,alt,hidden,complete,naturalWidth,
    getAttribute:name=>name==='src'?src:null,
    getClientRects:()=>rects,
    closest:selector=>selector==='details:not([open])'&&collapsed?{}:null
  });
  const first=makePhoto('https://publisher.example/one.jpg','One');
  const skippedHidden=makePhoto('https://publisher.example/hidden.jpg','Hidden',{hidden:true});
  const skippedBroken=makePhoto('https://publisher.example/broken.jpg','Broken',{complete:true,naturalWidth:0});
  const skippedNotRendered=makePhoto('https://publisher.example/css-hidden.jpg','CSS hidden',{rects:[]});
  const skippedCollapsed=makePhoto('https://publisher.example/details.jpg','In details',{collapsed:true});
  const second=makePhoto('https://publisher.example/two.jpg','Two');
  const third=makePhoto('https://publisher.example/three.jpg','Three');
  const all=[first,skippedHidden,skippedBroken,skippedNotRendered,skippedCollapsed,second,third];
  const content=r.get('cardContent');
  content.contains=node=>all.includes(node);
  content.querySelectorAll=selector=>selector==='img[data-viewer-image]'?all:[];
  const viewerImage=r.get('viewerImage');
  viewerImage.removeAttribute=name=>{delete viewerImage[name];};
  const dialog=r.get('imageViewer');
  dialog.getBoundingClientRect=()=>({width:400,height:800});
  dialog.showModal=()=>{dialog.open=true;};
  dialog.close=()=>{dialog.open=false;dialog.handlers.close?.(new Event('close'));};
  assert.equal(r.run('openArticleImage')(second),true);
  assert.equal(dialog.open,true);
  assert.equal(viewerImage.src,'https://publisher.example/two.jpg');

  const swipe=(x1,x2)=>{
    dialog.handlers.pointerdown({clientX:x1,clientY:400,pointerId:1,button:0});
    dialog.handlers.pointermove({clientX:x2,clientY:404,pointerId:1,button:0});
    dialog.handlers.pointerup({clientX:x2,clientY:404,pointerId:1,button:0});
  };
  swipe(280,140);
  assert.equal(viewerImage.src,'https://publisher.example/three.jpg');
  swipe(120,260);
  assert.equal(viewerImage.src,'https://publisher.example/two.jpg');
  swipe(120,260);
  assert.equal(viewerImage.src,'https://publisher.example/one.jpg');

  dialog.close();
  assert.equal(dialog.open,false);
  assert.equal(r.run('window.scrollY'),920);
});

test('a comic caption already in the feed is deduplicated by its full text',async()=>{
  const r=await reader({demo:true});
  const node=textContent=>({textContent,remove(){this.removed=true;}});
  const identical=node('alt-text: We’ve all chipped in.');
  const distinct=node('Alt text: A different description.');
  const prose=node('The comic includes alt text.');
  const fragment={querySelectorAll:()=>[identical,distinct,prose]};
  r.run('removeDuplicateComicCaption')(fragment,"We've all chipped in.");
  assert.equal(identical.removed,true);
  assert.equal(distinct.removed,undefined);
  assert.equal(prose.removed,undefined);
});

test('image descriptions become native callout metadata across publishers and Tumblr badges leave the body',async()=>{
  const r=await reader({demo:true});
  function picture(src,alt,title){
    const attributes={src,alt,title};
    return {tagName:'IMG',nodeType:1,childNodes:[],getAttribute:key=>attributes[key]};
  }
  const described=picture('https://publisher.example/art-640x480.png','A journal and a red bunny.','Spring arts'),
    extracted=picture('https://publisher.example/art.png',''),
    titled=picture('https://publisher.example/garden.png',null,'A tree in the garden.'),
    generic=picture('https://64.media.tumblr.com/anonymous.png','image');
  const badge={textContent:'ALT',remove(){this.removed=true;}};
  const source={body:{querySelectorAll:selector=>selector==='.tmblr-alt-text-helper'?[badge]:[]}};
  const base='https://publisher.example/feed/story';
  const copy=r.run('copyArticleNode'),fragment=new Element();
  const descriptions=new Map([[logic.articleImageKey(described.getAttribute('src')),r.run('imageDescription')(described)]]);
  r.run('removeTumblrImageLabels')(source,base);
  for(const image of [described,extracted,titled,generic])copy(image,fragment,base,source,descriptions);
  assert.equal(badge.removed,true);
  assert.deepEqual(fragment.children.map(image=>[image.alt,image.title]),[
    ['A journal and a red bunny.','A journal and a red bunny.'],
    ['A journal and a red bunny.','A journal and a red bunny.'],
    ['A tree in the garden.','A tree in the garden.'],
    ['',undefined]
  ]);
});

test('the puzzle button stages real story tags and a verified rule closes the sheet before marking the same card read',async()=>{
  const r=await reader();
  const account=metadata(1);account.feeds[2]={feed_title:'Another feed',active:true,nt:1};
  r.requests[0].resolve(account);await flush();
  r.requests[1].resolve({stories:[{...story('A'),story_permalink:'https://publisher.example/a',story_authors:'Writer',story_tags:['crypto','markets']},{...story('B'),story_feed_id:'2'}],has_more:false});await flush();
  r.run('window.scrollY=530;window.opened=[]');
  const meta=r.get('cardContent').children.find(node=>node.className==='meta');
  const control=meta.children.find(node=>node.className==='train-story-control');
  assert.equal(control.children[0].textContent,' · ');
  const button=control.children.find(node=>node.dataset.trainStory),target={closest:selector=>selector==='button[data-train-story]'?button:null};
  r.documentHandlers.click({target,button:0,detail:1});
  assert.equal(r.get('training').open,true);
  assert.equal(r.get('trainingFeedName').textContent,'Fixture feed');
  const payload={titles:{},authors:{Writer:1},tags:{crypto:-1}};
  r.requests.findLast(request=>request.path==='classifiers?feed=1').resolve({payload});await flush();
  const tags=r.get('trainingTagRules');
  assert.deepEqual(tags.children.map(row=>row.children[1].textContent),['crypto','markets']);
  assert.equal(tags.children[0].dataset.sentiment,'dislike');
  assert.equal(r.get('trainingDirty').textContent,'');
  const order=['dislike','like','hide'];
  for(const list of [tags,r.get('trainingAuthorRules')]){
    assert.deepEqual(list.children[0].children[2].children.map(button=>button.dataset.sentiment),order);
  }
  const composer=r.get('trainingPhraseActions');
  assert.equal(composer.hidden,true);
  r.get('trainingTokens').children[0].onclick();
  assert.equal(r.get('trainingPhrase').value,'Story');
  assert.equal(composer.hidden,false);
  assert.deepEqual(composer.children[0].children.map(button=>button.dataset.sentiment),order);
  assert.equal(composer.children[0].children[0].attributes['aria-label'],'Dislike: Story');
  r.get('trainingTokens').children[0].onclick();
  assert.equal(composer.hidden,true);
  const pressHide=()=>tags.children[0].children[2].children[2].onclick({detail:1});
  pressHide();
  assert.equal(tags.children[0].dataset.sentiment,'hide');
  assert.equal(r.get('trainingDirty').textContent,'Unsaved changes');
  assert.equal(r.get('training').dataset.pending,'save');
  r.get('closeTraining').onclick();
  assert.equal(r.get('trainingDiscard').hidden,false);
  assert.equal(r.get('training').dataset.pending,'discard');
  r.get('keepTraining').onclick();
  assert.equal(r.get('trainingDiscard').hidden,true);
  assert.equal(r.get('training').dataset.pending,'save');
  const rejected=r.get('saveTraining').onclick();
  r.requests.findLast(request=>request.path==='save-classifiers').reject(new Error('Denied'));
  await flush();
  r.requests.findLast(request=>request.path==='classifiers?feed=1').resolve({payload});
  await rejected;
  assert.equal(r.get('training').open,true);
  assert.equal(r.get('trainingDirty').textContent,'Unsaved changes');
  assert.equal(r.get('trainingStatus').textContent,'Denied');
  assert.equal(r.requests.some(request=>request.path==='read'),false);
  const saved=r.get('saveTraining').onclick();
  const write=r.requests.findLast(request=>request.path==='save-classifiers');
  assert.equal(write.body.feed,'1');
  assert.equal(write.body.changes[0].value,'crypto');
  assert.equal(write.body.changes[0].sentiment,'hide');
  write.resolve({code:0});await flush();
  assert.equal(r.get('training').open,true);
  r.requests.findLast(request=>request.path==='classifiers?feed=1').resolve({payload:{...payload,tags:{crypto:-2}}});
  await saved;
  assert.equal(r.get('training').open,false);
  assert.equal(r.title(),'Story A');
  assert.equal(r.run('window.scrollY'),530);
  assert.equal(r.run('window.opened.length'),0);
  const marks=r.requests.filter(request=>request.path==='read');
  assert.equal(marks.length,1);
  assert.equal(marks[0].body.hash,'A');
  assert.equal(r.run('dragAxis'),'horizontal');
  assert.equal(r.get('undoToast').hidden,true);
  marks[0].resolve({code:1});await flush();
  assert.equal(r.title(),'Story B');
  assert.equal(r.run('window.scrollY'),0);
  assert.equal(r.get('undoToast').hidden,false);
  assert.equal(r.requests.at(-1).path,'feeds');
});

test('tapping the training backdrop dismisses a clean sheet and protects edits',async()=>{
  const r=await reader({demo:true});
  const dialog=r.get('training'),input=r.get('trainingPhrase'),prompt=r.get('trainingDiscard');
  dialog.getBoundingClientRect=()=>({left:0,right:390,top:180,bottom:800});
  dialog.closest=()=>null;
  const open=()=>r.run("training.open({story_feed_id:1,story_title:'Sample title'},null,{demo:true})");
  const fire=(type,y)=>dialog.handlers[type]({target:dialog,clientX:200,clientY:y,pointerId:1,pointerType:'touch',button:0,isPrimary:true});
  const tap=y=>{fire('pointerdown',y);fire('pointerup',y);fire('click',y);};
  r.run('window.scrollY=530');
  open();
  tap(200);
  fire('pointerdown',200);fire('pointerup',100);fire('click',100);
  fire('pointerdown',100);fire('pointermove',50);fire('pointerup',100);fire('click',100);
  fire('pointerdown',100);fire('pointercancel',100);fire('click',100);
  assert.equal(dialog.open,true);
  input.value='unfinished phrase';input.oninput();
  tap(100);
  assert.equal(prompt.hidden,false);
  tap(100);
  assert.equal(prompt.hidden,false,'a second backdrop tap must leave the choice open');
  r.get('keepTraining').onclick();
  assert.equal(input.value,'unfinished phrase');
  tap(100);r.get('discardTraining').onclick();
  assert.equal(dialog.open,false);
  open();tap(100);
  assert.equal(dialog.open,false);
  assert.equal(r.run('window.scrollY'),530);
});

test('a visible article-end hint does not claim scrolling before the page bottom',async()=>{
  const r=await reader({demo:true});await flush();
  r.run('document.scrollingElement={scrollHeight:2500,clientHeight:800,scrollTop:1620}');
  r.get('articleEnd').getBoundingClientRect=()=>{const dy=r.run('dy');return {top:710+dy,bottom:774+dy};};
  r.get('gestureSafeArea').getBoundingClientRect=()=>({top:772,bottom:800});
  const card=r.get('card');
  card.getBoundingClientRect=()=>({top:-1500,bottom:795,height:2295});
  function pull(distance){
    const start={identifier:1,clientX:200,clientY:550};
    const end={...start,clientY:start.clientY-distance};
    let prevented=false;
    card.handlers.touchstart({target:card,touches:[start],changedTouches:[start]});
    card.handlers.touchmove({touches:[end],cancelable:true,preventDefault(){prevented=true;}});
    card.handlers.touchend({changedTouches:[end]});
    return prevented;
  }
  assert.equal(pull(140),false);
  assert.equal(r.run('consumed.size'),0);
  // Within iOS bottom-slop tolerance (18px remaining) and articleEnd flush with viewport bottom.
  r.get('articleEnd').getBoundingClientRect=()=>{const dy=r.run('dy');return {top:740+dy,bottom:804+dy};};
  r.run('document.scrollingElement.scrollTop=1682');
  assert.equal(pull(140),true);
  await flush();
  assert.equal(r.run('consumed.size'),1);
});

test('a pull-up still marks read when the finishing touch arrives before its animation frame',async()=>{
  const r=await reader({demo:true});await flush();
  r.run(`document.scrollingElement={scrollHeight:2500,clientHeight:800,scrollTop:1700};
    requestAnimationFrame=fn=>{window.pendingFrame=fn;return 1;};`);
  const card=r.get('card');
  r.get('articleEnd').getBoundingClientRect=()=>{
    const applied=Number(card.style.transform.match(/translate3d\(0,(-?[\d.]+)px/)?.[1]||0);
    return {top:710+applied,bottom:774+applied};
  };
  const fire=(type,clientY)=>{
    const touch={identifier:1,clientX:200,clientY};
    card.handlers[type]({target:card,cancelable:true,preventDefault(){},touches:type==='touchend'?[]:[touch],changedTouches:[touch]});
  };
  fire('touchstart',550);
  fire('touchmove',500);r.run('window.pendingFrame()');
  assert.match(card.style.transform,/translate3d\(0,-50px/);
  fire('touchmove',410);
  assert.match(card.style.transform,/translate3d\(0,-50px/);
  fire('touchend',410);
  await flush();
  assert.equal(r.run('consumed.size'),1);
  assert.equal(r.get('undoToast').hidden,false);
});

test('training dismisses only from the sheet background and protects unfinished edits',async()=>{
  const r=await reader({demo:true});
  const dialog=r.get('training'),input=r.get('trainingPhrase');
  const open=()=>r.run("training.open({story_feed_id:1,story_title:'Sample title'},null,{demo:true})");
  function drag(target,points){
    const events=points.map(([clientX,clientY])=>({identifier:1,clientX,clientY}));
    const start=events[0];
    const end=events.at(-1);
    let prevented=false;
    dialog.handlers.touchstart({target,touches:[start],changedTouches:[start]});
    for(const point of events.slice(1)){
      dialog.handlers.touchmove({cancelable:true,changedTouches:[point],preventDefault(){prevented=true;}});
    }
    assert.equal(dialog.open,true);
    dialog.handlers.touchend({changedTouches:[end]});
    return prevented;
  }
  r.run('window.scrollY=530');
  open();
  const background={closest:()=>null},swipeDown=[[210,300],[210,415]];
  for(const blocked of ['.training-surface','button','input']){
    const target={closest:selector=>selector.split(', ').includes(blocked)?{}:null};
    assert.equal(drag(target,swipeDown),false);
    assert.equal(dialog.open,true);
  }
  assert.equal(drag(background,[[210,390],[210,270]]),false);
  assert.equal(drag(background,[[210,300],[270,307],[270,415]]),false);
  assert.equal(drag(background,[[210,300],[210,350]]),true);
  assert.equal(dialog.open,true);
  assert.equal(dialog.style.transform,'');
  input.value='unfinished phrase';input.oninput();
  assert.equal(drag(background,swipeDown),true);
  assert.equal(r.get('trainingDiscard').hidden,false);
  assert.equal(dialog.open,true);
  r.get('keepTraining').onclick();
  assert.equal(r.get('trainingDiscard').hidden,true);
  assert.equal(input.value,'unfinished phrase');
  drag(background,swipeDown);
  r.get('discardTraining').onclick();
  assert.equal(dialog.open,false);
  open();
  assert.equal(input.value,'');
  assert.equal(drag(background,swipeDown),true);
  assert.equal(dialog.open,false);
  assert.equal(r.run('window.scrollY'),530);
});

function rdReaderFixture({fail=false}={}){
  const item=id=>({id,title:'Raindrop '+id,link:'https://publisher.example/'+id,excerpt:'A saved excerpt.',tags:[],created:'2026-11-29T00:00:00Z',collectionId:13,article:{content:'<p>'+('An imported article paragraph. '.repeat(50))+'</p>'}});
  const state={connected:true,user:{id:42,name:'Reader'},collections:[{id:12,title:'Reading'},{id:13,title:'Reading / Essays'},{id:20,title:'Archive'}],collectionId:'12',nested:true,archiveId:'20',snapshot:{items:[item(1),item(2)]}};
  const calls=[];
  return {calls,state:()=>state,sync:async()=>state,archive:async id=>{calls.push(['archive',id]);if(fail)throw Error('Move failed');const record={item:state.snapshot.items.find(row=>row.id===id)};state.snapshot.items=state.snapshot.items.filter(row=>row.id!==id);return record;},unarchive:async record=>{calls.push(['restore',record.item.id,record.item.collectionId]);state.snapshot.items=[record.item,...state.snapshot.items];},article:async id=>state.snapshot.items.find(row=>row.id===id).article};
}
test('Raindrop deck shows nested folder byline, archives on read, and Undo restores without NewsBlur requests',async()=>{
  const rd=rdReaderFixture(),r=await reader({demo:true,raindropService:rd});r.run('openRaindrop()');
  assert.equal(r.title(),'Raindrop 1');assert.match(r.get('cardContent').children.find(node=>node.className==='meta').dataset.byline,/Reading \/ Essays/);
  await r.run("act('read')");assert.equal(r.title(),'Raindrop 2');assert.deepEqual(rd.calls[0],['archive',1]);assert.equal(r.requests.length,0);
  await r.get('undoToast').onclick();assert.equal(r.title(),'Raindrop 1');assert.deepEqual(rd.calls[1],['restore',1,13]);assert.equal(r.requests.length,0);assert.equal(r.get('picker').disabled,false);assert.equal(r.get('account').disabled,false);
});
test('Raindrop archive failure preserves the current card and offline archiving is explicit',async()=>{
  const rd=rdReaderFixture({fail:true}),r=await reader({demo:true,raindropService:rd});r.run('openRaindrop()');
  await r.run("act('read')");assert.equal(r.title(),'Raindrop 1');assert.match(r.get('status').textContent,/Move failed/);
  r.navigator.onLine=false;await r.run("act('read')");assert.equal(r.title(),'Raindrop 1');assert.match(r.get('status').textContent,/Connect to the internet/);assert.equal(rd.calls.length,1);
});

test('Raindrop refresh reconciles external moves and folder paths in the current deck',async()=>{
  const rd=rdReaderFixture(),r=await reader({demo:true,raindropService:rd});r.run('openRaindrop()');
  rd.state().collections.find(row=>row.id===13).title='Reading / Updated';await r.run('syncRaindrop()');
  assert.match(r.get('cardContent').children.find(node=>node.className==='meta').dataset.byline,/Reading \/ Updated/);
  rd.state().snapshot.items=rd.state().snapshot.items.filter(row=>row.id!==1);await r.run('syncRaindrop()');assert.equal(r.title(),'Raindrop 2');
});
test('cancelled native sharing leaves Raindrop bookmarks in the reading folder',async()=>{
  const rd=rdReaderFixture(),r=await reader({demo:true,raindropService:rd,share:async()=>{throw Object.assign(Error('Cancelled'),{name:'AbortError'});}});r.run('openRaindrop()');
  await r.run("act('share')");assert.equal(r.title(),'Raindrop 1');assert.equal(rd.calls.length,0);assert.match(r.get('status').textContent,/Share cancelled/);
});

test('Raindrop cards replace manual fetch and import controls with offline status and a browser link',async()=>{
  const rd=rdReaderFixture(),r=await reader({demo:true,raindropService:rd});r.run('openRaindrop()');
  let tools=r.get('cardContent').children.find(node=>node.className==='raindrop-reader-tools');assert.equal(tools.children[0].textContent,'Saved offline.');assert.equal(tools.children[1].textContent,'Open in browser');assert.equal(tools.children[1].href,'https://publisher.example/1');assert.equal(tools.children.length,2);
  delete rd.state().snapshot.items[0].article;rd.state().snapshot.items[0].articleFailed=true;r.run('onRaindropChanged(raindropState());render()');
  tools=r.get('cardContent').children.find(node=>node.className==='raindrop-reader-tools');assert.equal(tools.children[0].textContent,'Could not be saved offline. Open in browser to read.');assert.equal(tools.children[1].target,'_self');
});

test('Raindrop nested picker folders filter their subtree, preserve the view on sync, and keep counts through read and Undo',async()=>{
  const rd=rdReaderFixture();rd.state().collections.push({id:14,title:'Reading / Essays / Long reads',parentId:13},{id:15,title:'Reading / Other',parentId:12});rd.state().collections.find(row=>row.id===13).parentId=12;
  rd.state().snapshot.items[1].collectionId=14;rd.state().snapshot.items.push({...rd.state().snapshot.items[0],id:3,title:'Other folder article',collectionId:15});
  const r=await reader({demo:true,raindropService:rd});r.run('openRaindrop()');
  const group=r.get('picker').children.find(node=>node.label==='Raindrop');assert.deepEqual(group.children.map(node=>node.value),['raindrop','raindrop:13','raindrop:14','raindrop:15']);
  r.get('picker').value='raindrop:13';await r.get('picker').onchange();assert.equal(r.run('selected'),'raindrop:13');assert.equal(r.run('stories.length'),2);assert.equal(r.get('scopeTitle').textContent,'Reading / Essays');assert.equal(r.run('scopeUnread()'),2);
  assert.deepEqual(r.get('picker').children.map(node=>node.label||node.textContent),['All Unread (3)','Raindrop','Folders','Feeds']);
  assert.deepEqual(r.get('picker').children[2].children.map(node=>node.textContent),['Design (1)','Life (2)']);
  await r.run("act('read')");assert.equal(r.run('scopeUnread()'),1);await r.get('undoToast').onclick();assert.equal(r.run('scopeUnread()'),2);await r.run('syncRaindrop()');assert.equal(r.run('selected'),'raindrop:13');assert.equal(r.run('stories.length'),2);
  r.get('picker').value='raindrop:14';await r.get('picker').onchange();assert.equal(r.title(),'Raindrop 2');assert.equal(r.run('scopeUnread()'),1);
  r.get('picker').value='raindrop';await r.get('picker').onchange();assert.equal(r.run('stories.length'),3);assert.equal(r.requests.length,0);
});

test('reopening a Raindrop folder loads the saved NewsBlur picker and refreshes its counts after reconnecting',async()=>{
  const rd=rdReaderFixture(),storage=readingStorage(),backend=offlineBackendFor([]);
  storage.setItem('fieldnotes.reader.source','raindrop');
  storage.setItem('fieldnotes.reader.raindrop-scope','raindrop:13');
  await backend.save({...backend.saved,...metadata(7)});
  let loadNewsBlur;
  const r=await reader({raindropService:rd,deviceStorage:storage,online:false,offlineBackend:{...backend,load:()=>new Promise(resolve=>{loadNewsBlur=resolve;})}});
  r.run('onRaindropChanged(raindropState())');
  assert.equal(r.get('scopeTitle').textContent,'Reading / Essays');
  const card=r.get('cardContent').children[0];
  loadNewsBlur(structuredClone(backend.saved));await flush();
  const menu=()=>r.get('picker').children;
  assert.deepEqual(menu().map(node=>node.label||node.textContent),['All Unread (7)','Raindrop','Folders','Feeds']);
  assert.equal(menu()[2].children[0].textContent,'Fixture (7)');
  assert.equal(r.requests.length,0);
  r.navigator.onLine=true;r.run("window.dispatchEvent(new Event('online'))");
  assert.deepEqual(r.requests.map(request=>request.path),['feeds']);
  r.requests[0].resolve(metadata(9));await flush();
  assert.equal(menu()[0].textContent,'All Unread (9)');
  assert.equal(menu()[2].children[0].textContent,'Fixture (9)');
  assert.equal(r.get('picker').value,'raindrop:13');
  assert.equal(r.get('cardContent').children[0],card);
  assert.equal(r.requests.length,1);
});

test('tapping the brand refreshes All Unread in place or returns to All Unread from another scope, and holding logo or title 2s spins while held, shuffles, shows Resetting deck banner for 2s min, and resets the stack',async()=>{
  const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
  assert.match(html,/<button\b[^>]*id="brand"[^>]*class="brand"[^>]*type="button"[^>]*><svg\b[^>]*class="mark"[\s\S]*?<\/svg><span>On Deck<\/span><\/button>/);
  const css=await readFile(new URL('../public/styles.css',import.meta.url),'utf8');
  assert.match(css,/\.brand\.spinning \.mark\{transition:none;will-change:transform;animation:brand-mark-spin 1400ms cubic-bezier\(\.22,1,\.36,1\) 1\}/);
  assert.match(css,/@keyframes brand-mark-spin\{from\{transform:rotate\(0deg\)\}to\{transform:rotate\(1080deg\)\}\}/);

  const storage=readingStorage();
  const a={...story('A'),story_timestamp:100},b={...story('B'),story_timestamp:200},c={...story('C'),story_timestamp:300};
  const backend=offlineBackendFor([a,b,c].map(s=>({...s,body:s.story_content,offlineReady:true})));

  const first=await reader({offlineBackend:backend,deviceStorage:storage,online:false});await flush();
  await first.run("dragging=gestureActive=true;act('defer',0,{axis:'down',dy:150})");
  assert.equal(first.title(),'Story B');
  first.run('window.scrollY=620;window.opened=[]');

  // Quick tap anywhere on the logo or title (< 2s) in All Unread refreshes and keeps the current article, scroll, and deferred order.
  const brand=first.get('brand');
  first.navigator.onLine=true;
  brand.handlers.pointerdown({button:0,clientX:30,clientY:20,pointerId:1});
  assert.equal(brand.classList.contains('holding'),true);
  brand.handlers.pointerup({pointerId:1});
  assert.equal(brand.classList.contains('holding'),false);
  brand.handlers.click({button:0,defaultPrevented:false,preventDefault(){}});
  assert.deepEqual(JSON.parse(JSON.stringify(first.run('window.opened'))),[['./','_self']]);
  const deferredUpdate=first.run('(()=>{const event=Object.assign(new Event("fieldnotes:before-update"),{detail:{defer:false}});window.dispatchEvent(event);return event.detail.defer;})()');
  assert.equal(deferredUpdate,true,'defer automatic updates while refreshing');
  assert.equal(resume.loadReadingPosition(storage).hash,'B');
  assert.equal(resume.loadReadingPosition(storage).scrollY,620);
  assert.deepEqual(resume.loadReadingPosition(storage).deferred,['A']);

  const reloaded=await reader({offlineBackend:backend,deviceStorage:storage,online:false});await flush();
  assert.equal(reloaded.title(),'Story B');
  assert.equal(reloaded.run('window.scrollY'),620);
  assert.deepEqual(Array.from(reloaded.run('stories.map(s=>s.story_hash)')),['B','C','A']);

  // Moving finger away cancels the 2-second hold without resetting.
  const brand2=reloaded.get('brand');
  brand2.handlers.pointerdown({button:0,clientX:30,clientY:20,pointerId:2});
  assert.equal(brand2.classList.contains('holding'),true);
  brand2.handlers.pointermove({clientX:60,clientY:20,pointerId:2});
  assert.equal(brand2.classList.contains('holding'),false);
  assert.equal(reloaded.title(),'Story B');

  // Holding anywhere on the logo or title for 2 seconds starts 3 spins while still held, shuffles, shows the alerts banner for 2s min, and resets the stack.
  reloaded.run('window.opened=[]');
  brand2.handlers.pointerdown({button:0,clientX:95,clientY:20,pointerId:3});
  const holdTimer=reloaded.timers.findLast(fn=>fn.delay===2000);
  assert.ok(holdTimer,'schedules a 2-second hold timer');
  holdTimer();
  assert.equal(brand2.classList.contains('holding'),false);
  assert.equal(brand2.classList.contains('spinning'),true,'logo card spins while still held');
  assert.equal(reloaded.get('stage').classList.contains('shuffling'),true,'deck plays card shuffle animation');
  assert.equal(reloaded.get('stage').classList.contains('resume-shuffle'),true);
  assert.equal(reloaded.get('appUpdateBanner').hidden,false,'shows alerts banner');
  assert.equal(reloaded.get('appUpdateText').textContent,'Resetting deck…');
  assert.equal(reloaded.title(),'Story A','resets to chronological top of stack');
  assert.equal(reloaded.run('window.scrollY'),0);
  assert.deepEqual(Array.from(reloaded.run('stories.map(s=>s.story_hash)')),['A','B','C']);
  assert.equal(reloaded.run('deferred.size'),0);
  assert.equal(resume.loadReadingPosition(storage).hash,'A');
  assert.equal(resume.loadReadingPosition(storage).scrollY,0);
  assert.equal(resume.loadReadingPosition(storage).deferred,undefined);

  // After 3 spins (1400ms), the card stops spinning even if still held.
  reloaded.timers.findLast(fn=>fn.delay===1400)();
  assert.equal(brand2.classList.contains('spinning'),false);
  assert.equal(reloaded.get('appUpdateBanner').hidden,false);

  // Releasing after the 2-second hold must not also trigger a page refresh.
  let clickPrevented=false;
  brand2.handlers.pointerup({pointerId:3});
  brand2.handlers.click({button:0,defaultPrevented:false,preventDefault(){clickPrevented=true;}});
  assert.equal(clickPrevented,true);
  assert.equal(reloaded.run('window.opened.length'),0);

  // Banner and shuffle stay visible for at least 2000ms before clearing.
  reloaded.timers.findLast(fn=>fn.delay===2000)();
  assert.equal(reloaded.get('appUpdateBanner').hidden,true);
  assert.equal(reloaded.get('stage').classList.contains('shuffling'),false);
  assert.equal(reloaded.get('stage').classList.contains('resume-shuffle'),false);

  // Tapping the brand from a folder or Raindrop scope returns to All Unread (the first dropdown item).
  const folderStorage=readingStorage();
  const folderAccount={
    feeds:{1:{feed_title:'Fixture feed',active:true,nt:1},2:{feed_title:'Second feed',active:true,nt:1}},
    folders:[{Fixture:[1]},{Second:[2]}]
  };
  const secondStory={...story('B'),story_feed_id:'2',story_timestamp:200};
  const folderBackend=offlineBackendFor([story('A'),secondStory]);
  await folderBackend.save({...folderBackend.saved,...folderAccount});

  const inFolder=await reader({offlineBackend:folderBackend,deviceStorage:folderStorage,online:false});await flush();
  inFolder.get('picker').value='folder:["Second"]';inFolder.get('picker').onchange();await flush();
  assert.equal(inFolder.run('selected'),'folder:["Second"]');
  inFolder.run('window.scrollY=420;checkpointReadingPosition();window.opened=[]');
  assert.equal(resume.loadReadingPosition(folderStorage).scope,'folder:["Second"]');
  inFolder.get('brand').handlers.click({button:0,defaultPrevented:false,preventDefault(){}});
  assert.deepEqual(JSON.parse(JSON.stringify(inFolder.run('window.opened'))),[['./','_self']]);
  inFolder.run("window.dispatchEvent(new Event('pagehide'))");
  assert.equal(resume.loadReadingPosition(folderStorage),null,'unload must not re-save the old folder scope');
  const backHome=await reader({offlineBackend:folderBackend,deviceStorage:folderStorage,online:false});await flush();
  assert.equal(backHome.run('selected'),'all');
  assert.equal(backHome.get('picker').value,'all');
  assert.equal(backHome.get('scopeTitle').textContent,'All Unread');

  const rd=rdReaderFixture();
  const rdSession=await reader({raindropService:rd,offlineBackend:folderBackend,deviceStorage:folderStorage,online:false});await flush();
  rdSession.run("openRaindrop(undefined,'raindrop:13');window.opened=[]");
  rdSession.get('brand').handlers.click({button:0,defaultPrevented:false,preventDefault(){}});
  rdSession.run("window.dispatchEvent(new Event('pagehide'))");
  assert.equal(folderStorage.getItem('fieldnotes.reader.source'),'newsblur');
  assert.equal(folderStorage.getItem('fieldnotes.reader.raindrop-scope'),null);
});

test('feed title inputs enable word auto-capitalization for mobile keyboards',async()=>{
  const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
  assert.match(html,/<input\b[^>]*id="editFeedTitle"[^>]*autocapitalize="words"[^>]*>/);
  assert.match(html,/<input\b[^>]*id="addedFeedTitle"[^>]*autocapitalize="words"[^>]*>/);
});

test('quitting and reopening preserves the currently open article, exact scroll position, and deferred stack order',async()=>{
  const storage=readingStorage();
  const a={...story('A'),story_timestamp:100},b={...story('B'),story_timestamp:200},c={...story('C'),story_timestamp:300};
  const backend=offlineBackendFor([a,b,c].map(s=>({...s,body:s.story_content,offlineReady:true})));
  let pinned;
  backend.saveReadingStory=async value=>{pinned=structuredClone(value);};
  backend.loadReadingStory=async()=>pinned;

  const first=await reader({offlineBackend:backend,deviceStorage:storage,online:false});await flush();
  assert.equal(first.title(),'Story A');
  await first.run("dragging=gestureActive=true;act('defer',0,{axis:'down',dy:150})");
  assert.equal(first.title(),'Story B');
  assert.deepEqual(Array.from(first.run('stories.map(s=>s.story_hash)')),['B','C','A']);
  // Even without scrolling (scrollY=0) and without pagehide, quitting preserves B and deferred A.
  const coldAtTop=await reader({offlineBackend:backend,deviceStorage:storage,online:false});await flush();
  assert.equal(coldAtTop.title(),'Story B');
  assert.equal(coldAtTop.run('window.scrollY'),0);
  assert.deepEqual(Array.from(coldAtTop.run('stories.map(s=>s.story_hash)')),['B','C','A']);

  // Scrolling partially into B and quitting restores B at that exact scroll position and keeps A deferred.
  mockTitlePosition(coldAtTop,450);
  coldAtTop.run("window.scrollY=220;window.dispatchEvent(new Event('pagehide'))");
  const coldScrolled=await reader({offlineBackend:backend,deviceStorage:storage,online:false});await flush();
  assert.equal(coldScrolled.title(),'Story B');
  assert.equal(coldScrolled.run('window.scrollY'),220);
  assert.deepEqual(Array.from(coldScrolled.run('stories.map(s=>s.story_hash)')),['B','C','A']);
});

test('preferred folder articles appear under the open article if reading has begun, and on top otherwise',async()=>{
  const favoriteFolder='folder:["Newsletters"]';
  const account={
    feeds:{1:{feed_title:'Blogs',active:true,nt:2},2:{feed_title:'Daily',active:true,nt:1}},
    folders:[{Blogs:[1]},{Newsletters:[2]}]
  };
  const blogA={...story('blog-a'),story_feed_id:'1',story_timestamp:100};
  const blogB={...story('blog-b'),story_feed_id:'1',story_timestamp:200};
  const news1={...story('news-1'),story_feed_id:'2',story_timestamp:300};

  // Case 1: User has begun reading blog-b (scrollY > 0), then quits; news-1 arrives -> stays UNDER blog-b.
  {
    const storage=readingStorage();
    const backend=offlineBackendFor([blogA,blogB].map(s=>({...s,body:s.story_content,offlineReady:true})));
    await backend.save({...backend.saved,feeds:{1:account.feeds[1],2:{...account.feeds[2],nt:0}},folders:account.folders});
    resume.saveReadingPosition(storage,{hash:'blog-b',scope:'all',scrollY:320,createdAt:Date.now(),authenticated:true,deferred:['blog-a']},0);

    const cold=await reader({offlineBackend:backend,deviceStorage:storage,favoriteFolder});await flush();
    assert.equal(cold.title(),'Story blog-b');
    assert.equal(cold.run('window.scrollY'),320);

    cold.requests[0].resolve(account);await flush();
    assert.equal(cold.requests[1].path,'stories?page=1&order=oldest&feed=2');
    cold.requests[1].resolve({stories:[news1],has_more:false});await flush();
    assert.equal(cold.requests[2].path,'stories?page=1&order=oldest&feed=1');
    cold.requests[2].resolve({stories:[blogA,blogB],has_more:false});await flush();

    assert.equal(cold.title(),'Story blog-b');
    assert.equal(cold.run('window.scrollY'),320);
    assert.deepEqual(Array.from(cold.run('stories.map(s=>s.story_hash)')),['blog-b','news-1','blog-a']);
  }

  // Case 2: User has NOT begun reading blog-b (scrollY === 0), then quits; news-1 arrives -> appears ON TOP of blog-b.
  {
    const storage=readingStorage();
    const backend=offlineBackendFor([blogA,blogB].map(s=>({...s,body:s.story_content,offlineReady:true})));
    await backend.save({...backend.saved,feeds:{1:account.feeds[1],2:{...account.feeds[2],nt:0}},folders:account.folders});
    resume.saveReadingPosition(storage,{hash:'blog-b',scope:'all',scrollY:0,createdAt:Date.now(),authenticated:true,deferred:['blog-a']},0);

    const cold=await reader({offlineBackend:backend,deviceStorage:storage,favoriteFolder});await flush();
    assert.equal(cold.title(),'Story blog-b');
    assert.equal(cold.run('window.scrollY'),0);

    cold.requests[0].resolve(account);await flush();
    cold.requests[1].resolve({stories:[news1],has_more:false});await flush();
    cold.requests[2].resolve({stories:[blogA,blogB],has_more:false});await flush();

    assert.equal(cold.title(),'Story news-1');
    assert.equal(cold.run('window.scrollY'),0);
    assert.deepEqual(Array.from(cold.run('stories.map(s=>s.story_hash)')),['news-1','blog-b','blog-a']);
  }

  // Case 3: Cached preferred folder article at cold offline launch: on top when scrollY === 0, under when scrollY > 0.
  {
    const storage=readingStorage();
    const backend=offlineBackendFor([blogA,blogB,news1].map(s=>({...s,body:s.story_content,offlineReady:true})));
    await backend.save({...backend.saved,...account});

    resume.saveReadingPosition(storage,{hash:'blog-b',scope:'all',scrollY:0,createdAt:Date.now(),authenticated:true,deferred:['blog-a']},0);
    const unstarted=await reader({offlineBackend:backend,deviceStorage:storage,online:false,favoriteFolder});await flush();
    assert.equal(unstarted.title(),'Story news-1');
    assert.deepEqual(Array.from(unstarted.run('stories.map(s=>s.story_hash)')),['news-1','blog-b','blog-a']);

    resume.saveReadingPosition(storage,{hash:'blog-b',scope:'all',scrollY:180,createdAt:Date.now(),authenticated:true,deferred:['blog-a']},0);
    const started=await reader({offlineBackend:backend,deviceStorage:storage,online:false,favoriteFolder});await flush();
    assert.equal(started.title(),'Story blog-b');
    assert.equal(started.run('window.scrollY'),180);
    assert.deepEqual(Array.from(started.run('stories.map(s=>s.story_hash)')),['blog-b','news-1','blog-a']);
  }
});

test('tapping and holding the header or resume banner settings cog spins it and opens Add Feed expanded',async()=>{
  const r=await reader({demo:true});
  const settingsDialog=r.get('settings');
  let openedNormal=false;
  settingsDialog.showModal=()=>{settingsDialog.open=true;};
  r.get('settingsButton').onclick=()=>{openedNormal=true;settingsDialog.open=true;};

  const btn=r.get('settingsButton');
  btn.handlers.pointerdown({button:0,clientX:360,clientY:20,pointerId:1});
  assert.equal(btn.classList.contains('holding'),true);
  const holdTimer=r.timers.findLast(fn=>fn.delay===550);
  assert.ok(holdTimer,'schedules settings cog hold timer');
  holdTimer();
  assert.equal(btn.classList.contains('holding'),false);
  assert.equal(btn.classList.contains('spinning'),true);
  assert.equal(settingsDialog.open,true,'reduced motion opens Add Feed immediately');
  assert.equal(r.get('addFeedSection').open,true);
  // Follow-up click after hold must not trigger regular onclick
  let stopped=false;
  btn.handlers.click({preventDefault(){},stopImmediatePropagation(){stopped=true;}});
  assert.equal(stopped,true);
  assert.equal(openedNormal,true);

  // Resume banner cog dismisses the banner and expands Add Feed too
  settingsDialog.open=false;
  r.get('addFeedSection').open=false;
  r.run("resumeBannerHash=stories[0].story_hash;$('resumeBanner').classList.add('visible');");
  const rBtn=r.get('resumeSettingsButton');
  rBtn.handlers.pointerdown({button:0,clientX:350,clientY:40,pointerId:2});
  r.timers.findLast(fn=>fn.delay===550)();
  assert.equal(rBtn.classList.contains('spinning'),true);
  assert.equal(settingsDialog.open,true);
  assert.equal(r.get('addFeedSection').open,true);
  assert.equal(r.get('resumeBanner').classList.contains('visible'),false);

  // Moving finger cancels hold without spinning
  settingsDialog.open=false;
  btn.handlers.pointerdown({button:0,clientX:360,clientY:20,pointerId:3});
  assert.equal(btn.classList.contains('holding'),true);
  btn.handlers.pointermove({clientX:320,clientY:20,pointerId:3});
  assert.equal(btn.classList.contains('holding'),false);
});

test('deck shuffles only on empty stage or recent opening sync until feeds resolve, while full brand button scales on press',async()=>{
  const css=await readFile(new URL('../public/styles.css',import.meta.url),'utf8');
  assert.match(css,/\.brand\.holding,\.brand:active:not\(\.spinning\)\{transform:scale\(\.9\)\}/);
  assert.match(css,/\.brand\.spinning \.mark\{transition:none;will-change:transform;animation:brand-mark-spin 1400ms cubic-bezier\(\.22,1,\.36,1\) 1\}/);
  assert.match(css,/#settingsButton\.cog-open svg,#resumeSettingsButton\.cog-open svg\{transform:rotate\(-90deg\)\}/);

  const backend=offlineBackendFor([{...story('A'),body:'Cached body A',offlineReady:true}]);
  const r=await reader({offlineBackend:backend});
  await flush();
  assert.equal(r.title(),'Story A');
  assert.equal(r.get('stage').classList.contains('refreshing'),true);
  assert.equal(r.get('stage').classList.contains('shuffling'),true,'shuffles on opening sync while cached story waits for feeds metadata');
  assert.equal(r.get('stage').classList.contains('resume-shuffle'),true);

  r.requests[0].resolve(metadata(1));await flush();
  assert.equal(r.get('stage').classList.contains('refreshing'),true,'still fetching stories');
  assert.equal(r.get('stage').classList.contains('shuffling'),false,'stops shuffling as soon as unread counts catch up');
  assert.equal(r.get('stage').classList.contains('resume-shuffle'),false);
  r.requests[1].resolve({stories:[story('A')],has_more:false});await flush();
  assert.equal(r.get('stage').classList.contains('refreshing'),false);

  // Routine background sync with an open card does not distractingly shuffle the deck.
  const bgPending=r.retry();
  assert.equal(r.get('stage').classList.contains('refreshing'),true);
  assert.equal(r.get('stage').classList.contains('shuffling'),false);
  assert.equal(r.get('stage').classList.contains('resume-shuffle'),false);
  r.requests[2].resolve(metadata(1));await flush();
  r.requests[3].resolve({stories:[story('A')],has_more:false});await bgPending;

  // Returning to the foreground after >15s shuffles until counts catch up again.
  r.run('lastSync=Date.now()-20000;');
  r.documentHandlers.visibilitychange();
  assert.equal(r.get('stage').classList.contains('shuffling'),true);
  assert.equal(r.get('stage').classList.contains('resume-shuffle'),true);
  r.requests[4].resolve(metadata(1));await flush();
  assert.equal(r.get('stage').classList.contains('shuffling'),false);
  r.requests[5].resolve({stories:[story('A')],has_more:false});await flush();

  // When scrolled mid-article so the top of the deck is out of view, do not show the reshuffling animation.
  r.get('stage').getBoundingClientRect=()=>({top:-160,bottom:640,left:0,right:390,width:390,height:800});
  r.run('lastSync=Date.now()-20000;');
  r.documentHandlers.visibilitychange();
  assert.equal(r.get('stage').classList.contains('shuffling'),false,'does not shuffle when top of deck is off-screen');
  assert.equal(r.get('stage').classList.contains('resume-shuffle'),false);
  r.requests[6].resolve(metadata(1));await flush();
  r.requests[7].resolve({stories:[story('A')],has_more:false});await flush();
});

test('Move Feed Unfollow requires double-tap, applies local-only undo, and pushes NewsBlur writes after timer expiry',async()=>{
  const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
  const moveFeedSection=html.match(/<dialog id="moveFeed"[\s\S]*?<\/dialog>/)?.[0]||'';
  assert.match(moveFeedSection,/<button id="unfollowFeed" type="button">Unfollow feed<\/button>/);
  assert.doesNotMatch(moveFeedSection,/class="training-tokens"[\s\S]*id="unfollowFeed"/);

  let clock=10000,tid=0;const undoTimers=new Map();
  const undoClock={
    now:()=>clock,
    schedule:(fn,ms)=>{const id=++tid;undoTimers.set(id,{fn,at:clock+ms});return id;},
    unschedule:id=>undoTimers.delete(id)
  };
  const advanceUndo=ms=>{clock+=ms;for(const [id,t] of [...undoTimers])if(t.at<=clock){undoTimers.delete(id);t.fn();}};

  const r=await reader({undoClock}),dialog=r.get('moveFeed');
  dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;};
  const account={feeds:{1:{feed_title:'Unfollowed Feed',active:true,nt:2},2:{feed_title:'Kept Feed',active:true,nt:1}},folders:[{Work:[1,2]}]};
  const a={...story('A'),story_feed_id:'1',story_timestamp:100};
  const b={...story('B'),story_feed_id:'1',story_timestamp:150};
  const c={...story('C'),story_feed_id:'2',story_timestamp:200};
  r.requests[0].resolve(account);await flush();
  r.requests[1].resolve({stories:[a,b,c],has_more:false});await flush();

  // Select single-feed scope first to verify unfollowing leaves feed:1 cleanly and Undo restores it
  r.get('picker').value='feed:1';r.get('picker').onchange();
  r.requests[2]?.resolve({stories:[a,b],has_more:false});await flush();
  const requestsBeforeUnfollow=r.requests.length;

  r.run('openMoveFeed(stories[0])');
  assert.equal(dialog.open,true);
  assert.equal(r.get('unfollowFeed').disabled,false);
  assert.equal(r.get('unfollowFeed').textContent,'Unfollow feed');

  // First tap asks for confirmation without closing or calling API
  await r.get('unfollowFeed').onclick();
  assert.equal(dialog.open,true);
  assert.equal(r.get('unfollowFeed').textContent,'Tap again to confirm');
  assert.equal(r.get('unfollowFeed').dataset.confirming,'true');
  assert.equal(r.requests.length,requestsBeforeUnfollow);

  // Clicking elsewhere inside dialog cancels confirmation state
  dialog.handlers.click({target:{closest:()=>null}});
  assert.equal(r.get('unfollowFeed').textContent,'Unfollow feed');
  assert.equal(r.get('unfollowFeed').dataset.confirming,undefined);

  // Double-tap applies local removal + marks item read locally + shows Undo toast with 0 API calls
  await r.get('unfollowFeed').onclick();
  await r.get('unfollowFeed').onclick();
  await flush();
  assert.equal(dialog.open,false);
  assert.equal(r.run('selected'),'all');
  assert.equal(r.run("Boolean(feeds['1'])"),false);
  assert.equal(r.run("stories.some(s=>s.story_hash==='B')"),false);
  assert.equal(r.title(),'Story C');
  assert.equal(r.get('undoToast').hidden,false);
  assert.equal(r.get('undoTitle').textContent,'Unfollowed feed');
  assert.equal(r.requests.length,requestsBeforeUnfollow,'must delay NewsBlur API calls until undo window ends');

  // Clicking Undo restores feed, open article A, queue, and feed:1 scope without API calls
  await r.get('undoToast').onclick();
  await flush();
  assert.equal(r.run('selected'),'feed:1');
  assert.equal(r.run("Boolean(feeds['1'])"),true);
  assert.equal(r.title(),'Story A');
  assert.equal(r.run("stories.some(s=>s.story_hash==='B')"),true);
  assert.equal(r.requests.length,requestsBeforeUnfollow,'undoing unfollow makes zero NewsBlur requests');

  // Re-unfollow and let undo timer expire: pushes read + delete-feed, and failed delete-feed retries via r.retry()
  r.run('openMoveFeed(stories[0])');
  await r.get('unfollowFeed').onclick();
  await r.get('unfollowFeed').onclick();
  await flush();
  assert.equal(r.requests.length,requestsBeforeUnfollow);
  advanceUndo(5000);
  await flush();
  const readReq=r.requests[requestsBeforeUnfollow];
  assert.equal(readReq.path,'read');
  assert.equal(readReq.body.hash,'A');
  readReq.resolve({code:1});
  await flush();
  const delReq=r.requests[requestsBeforeUnfollow+1];
  assert.equal(delReq.path,'delete-feed');
  assert.deepEqual(JSON.parse(JSON.stringify(delReq.body)),{feed:'1',folder:'Work'});
  delReq.reject(new Error('NewsBlur error'));
  await flush();
  assert.equal(r.run('unfollowWrites.failed'),true);

  const retryTask=r.retry();
  const retryDel=r.requests.at(-1);
  assert.equal(retryDel.path,'delete-feed');
  retryDel.resolve({result:'ok'});
  await retryTask;
  await flush();
  assert.equal(r.run('unfollowWrites.failed'),false);
});

test('rapid mark-read swipes advance immediately while NewsBlur writes complete in the background and serialize Undo',async()=>{
  const r=await reader();
  const list=['A','B','C'].map((h,i)=>({...story(h),story_timestamp:100+i}));
  r.requests[0].resolve(metadata(3));await flush();
  r.requests[1].resolve({stories:list,has_more:false});await flush();
  assert.equal(r.title(),'Story A');

  // Two rapid reads resolve cards before either /read request finishes
  r.run('dragging=gestureActive=true;');
  await r.run("act('read',150)");
  assert.equal(r.title(),'Story B','card B appears immediately');
  assert.equal(r.run('busy'),false);
  assert.equal(r.requests[2].path,'read');
  assert.equal(r.requests[2].body.hash,'A');

  r.run('dragging=gestureActive=true;');
  await r.run("act('read',150)");
  assert.equal(r.title(),'Story C','card C appears immediately');
  assert.equal(r.requests[3].path,'read');
  assert.equal(r.requests[3].body.hash,'B');
  assert.equal(r.run('readWrites.active'),true);

  // Undoing B while B's read is in flight restores card immediately and waits to send /unread until /read settles
  await r.get('undoToast').onclick();
  assert.equal(r.title(),'Story B');
  assert.equal(r.requests.filter(req=>req.path==='unread').length,0,'unread waits for in-flight read');

  r.requests[2].resolve({code:1});
  r.requests[3].resolve({code:1});
  await flush();
  assert.equal(r.requests[4].path,'unread');
  assert.equal(r.requests[4].body.hash,'B');
  r.requests[4].resolve({code:1});
  await flush();
  assert.equal(r.run('readWrites.active'),false);
  assert.equal(r.run('unreadWrites.active'),false);
});

test('cleared NewsBlur deck shows hands graphic with bottom Instapaper bubble and isolates unread counts',async()=>{
  const items=[
    {id:101,title:'Instapaper One',url:'https://example.com/1',description:'First',author:'Alice',time:1000,pubtime:null,folderId:'home',article:{content:'<p>Body one</p>',byline:'Alice',parser:'instapaper',parserVersion:'v2'}},
    {id:202,title:'Instapaper Two',url:'https://example.com/2',description:'Second',author:'Bob',time:2000,pubtime:null,folderId:'home',article:{content:'<p>Body two</p>',byline:'Bob',parser:'instapaper',parserVersion:'v2'}}
  ];
  const instapaperService={
    state:()=>({connected:true,relayUrl:'https://relay.example.workers.dev',user:{id:42,name:'reader@example.com'},folders:[{id:'home',title:'Inbox'}],folderId:'home',snapshot:{account:42,folderId:'home',syncedAt:1000,items},downloading:false}),
    async article(id){return items.find(i=>i.id===id).article;},
    async sync(){return this.state();},
    async refreshFolders(){return this.state();},
    async removeLocal(id){const item=items.find(i=>i.id===id);items.splice(items.indexOf(item),1);return {item,account:42,folderId:'home'};},
    async restoreLocal(record){items.unshift(record.item);return this.state();},
    async archiveRemote(){}
  };
  const r=await reader({instapaperService});
  r.requests[0].resolve(metadata(1));
  await flush();
  r.requests[1].resolve({stories:[story('A')],has_more:false});
  await flush();

  // While NewsBlur has unread stories, unread count shows only NewsBlur (1), not Instapaper (2).
  assert.equal(r.title(),'Story A');
  assert.equal(r.get('count').textContent,'1');

  // Clear the last RSS story: middle-ground screen shows hands graphic, hides top All Unread arrow, and shows bottom Instapaper bubble.
  await r.run("act('read',150)");
  await flush();
  assert.equal(r.get('feedRead').hidden,false);
  assert.equal(r.get('stackClearedArt').hidden,false,'hands graphic should be visible when all RSS items are caught up');
  assert.equal(r.get('feedRead').classList.contains('stack-cleared-shown'),true,'hands graphic should trigger fade-in class');
  assert.equal(r.get('allUnreadButton').hidden,true,'top All Unread bubble should be hidden');
  assert.equal(r.get('allUnreadNote').textContent,'','top All Unread label should be empty');
  assert.equal(r.get('nextFeedButton').hidden,false,'bottom Instapaper bubble should be visible');
  assert.equal(r.get('nextFeedName').textContent,'↑ Instapaper');
  assert.equal(r.get('count').textContent,'0','unread count stays 0 for NewsBlur until entering Instapaper');

  // Tapping the bottom bubble enters Instapaper and switches unread count to Instapaper (2).
  r.get('nextFeedButton').onclick();
  await flush();
  assert.equal(r.run('selected'),'instapaper');
  assert.equal(r.title(),'Instapaper One');
  assert.equal(r.get('cardContent').children.find(n=>n.className==='meta').children[0].textContent,'Alice · example.com');
  assert.equal(r.get('count').textContent,'2');
});

test('Instapaper card byline shows author then website without Instapaper and omits NewsBlur fallback when URL is absent',async()=>{
  const items=[
    {id:101,title:'With URL',url:'https://www.theverge.com/2026/story',description:'First',author:'',time:1000,pubtime:null,folderId:'home'},
    {id:202,title:'Author Only',url:'',description:'Second',author:'Sam Writer',time:2000,pubtime:null,folderId:'home',article:{content:'<p>Body two</p>',byline:'Sam Writer',parser:'instapaper',parserVersion:'v2'}},
    {id:303,title:'No Meta',url:'',description:'Third',author:'',time:3000,pubtime:null,folderId:'home',article:{content:'<p>Body three</p>',byline:'',parser:'instapaper',parserVersion:'v2'}}
  ];
  const instapaperService={
    state:()=>({connected:true,relayUrl:'https://relay.example.workers.dev',user:{id:42,name:'reader@example.com'},folders:[{id:'home',title:'Inbox'}],folderId:'home',snapshot:{account:42,folderId:'home',syncedAt:1000,items},downloading:false}),
    async article(id){
      if(id===101)return {content:'<p>Parsed body</p>',byline:'Jane Reporter',privateSource:'',parser:'instapaper',parserVersion:'v2'};
      return items.find(i=>i.id===id).article;
    },
    async sync(){return this.state();},
    async refreshFolders(){return this.state();},
    async removeLocal(id){const item=items.find(i=>i.id===id);items.splice(items.indexOf(item),1);return {item,account:42,folderId:'home'};},
    async restoreLocal(record){items.unshift(record.item);return this.state();},
    async archiveRemote(){}
  };
  const r=await reader({instapaperService});
  r.requests[0].resolve(metadata(0));
  await flush();

  r.get('nextFeedButton').onclick();
  await flush();
  const byline=()=>r.get('cardContent').children.find(n=>n.className==='meta').children[0].textContent;
  assert.equal(byline(),'Jane Reporter · theverge.com','should show parsed author then website hostname without www or Instapaper');

  await r.run("act('read',150)");
  await flush();
  assert.equal(byline(),'Sam Writer','should show author only when bookmark has no URL');

  await r.run("act('read',150)");
  await flush();
  assert.equal(byline(),'','should stay empty rather than showing Instapaper or NewsBlur when both author and website are absent');
});

test('NewsBlur takes priority over Instapaper when idle, waits while mid-article, switches on swipe away, and respects manual selection',async()=>{
  const items=[
    {id:101,title:'Instapaper One',url:'https://example.com/1',description:'First',author:'Alice',time:1000,pubtime:null,folderId:'home',article:{content:'<p>Body one</p>',byline:'Alice',parser:'instapaper',parserVersion:'v2'}},
    {id:202,title:'Instapaper Two',url:'https://example.com/2',description:'Second',author:'Bob',time:2000,pubtime:null,folderId:'home',article:{content:'<p>Body two</p>',byline:'Bob',parser:'instapaper',parserVersion:'v2'}}
  ];
  const instapaperService={
    state:()=>({connected:true,relayUrl:'https://relay.example.workers.dev',user:{id:42,name:'reader@example.com'},folders:[{id:'home',title:'Inbox'}],folderId:'home',snapshot:{account:42,folderId:'home',syncedAt:1000,items},downloading:false}),
    async article(id){return items.find(i=>i.id===id).article;},
    async sync(){return this.state();},
    async refreshFolders(){return this.state();},
    async removeLocal(id){const item=items.find(i=>i.id===id);items.splice(items.indexOf(item),1);return {item,account:42,folderId:'home'};},
    async restoreLocal(record){items.unshift(record.item);return this.state();},
    async archiveRemote(){}
  };
  const r=await reader({instapaperService});
  r.requests[0].resolve(metadata(0));
  await flush();

  // 1. Enter Instapaper from cleared NewsBlur deck, scroll into the article (mid-read).
  r.get('nextFeedButton').onclick();
  await flush();
  assert.equal(r.run('selected'),'instapaper');
  assert.equal(r.title(),'Instapaper One');
  r.run('window.scrollY=400');

  // Background refresh discovers new unread NewsBlur items: stay on Instapaper article while mid-read.
  r.run('lastNewsBlurMetadata=0;refreshNewsBlurPicker()');
  await flush();
  const feedsReq1=r.requests.at(-1);
  assert.equal(feedsReq1.path,'feeds');
  feedsReq1.resolve(metadata(2));
  await flush();
  assert.equal(r.run('selected'),'instapaper','must not interrupt an Instapaper article while scrolled mid-read');
  assert.equal(r.title(),'Instapaper One');

  // Swiping away the finished Instapaper article switches right back to NewsBlur All Unread.
  await r.run("act('read',150)");
  await flush();
  assert.equal(r.run('selected'),'all','finishing an Instapaper article should switch back to NewsBlur when unread items exist');
  for(const req of r.requests.filter(req=>req.path==='feeds'&&!req.settled))req.resolve(metadata(2));
  await flush();
  const nbStoriesReq=r.requests.findLast(req=>req.path.startsWith('stories?'));
  assert.ok(nbStoriesReq,'should fetch NewsBlur stories after switching back to All Unread');
  nbStoriesReq.resolve({stories:[story('Fresh1'),story('Fresh2')],has_more:false});
  await flush();
  assert.equal(r.title(),'Story Fresh1');

  // 2. Manually pick Instapaper while NewsBlur already has 2 unread items: stay in Instapaper for that visit.
  r.run("picker.value='instapaper';picker.onchange()");
  await flush();
  assert.equal(r.run('selected'),'instapaper');
  assert.equal(r.title(),'Instapaper Two');

  // Metadata refresh with the same 2 unread items does NOT bounce the user out of their manual Instapaper visit.
  r.run('lastNewsBlurMetadata=0;refreshNewsBlurPicker()');
  await flush();
  r.requests.at(-1).resolve(metadata(2));
  await flush();
  assert.equal(r.run('selected'),'instapaper','manual Instapaper selection should stay when no new NewsBlur items arrived');

  // When a NEW NewsBlur item arrives (count increases to 3) while idle at top (scrollY=0), delay the changeover so the user sees Instapaper first!
  r.run('window.scrollY=0;lastNewsBlurMetadata=0;refreshNewsBlurPicker()');
  await flush();
  r.requests.at(-1).resolve(metadata(3));
  await flush();
  assert.equal(r.run('selected'),'instapaper','changeover should pause briefly before transitioning so the user sees which stack they are in');
  const pendingTimer=r.run('instapaperSwitchTimer');
  assert.ok(pendingTimer,'should schedule delayed Instapaper-to-NewsBlur changeover timer');

  // If the user starts scrolling during the pause, cancel the changeover and stay in Instapaper.
  r.run("window.scrollY=120;window.dispatchEvent(new Event('scroll'))");
  assert.equal(r.run('instapaperSwitchTimer'),null,'scrolling during the return delay should cancel the pending changeover');

  // Returning to the app while idle at top schedules the delayed changeover, which switches to NewsBlur once the delay elapses.
  r.run('window.scrollY=0;foreground()');
  assert.equal(r.run('selected'),'instapaper','foreground return should pause briefly on Instapaper before transitioning');
  const fgTimer=r.run('instapaperSwitchTimer');
  assert.ok(fgTimer,'foreground return should schedule the delayed changeover');
  r.timers[fgTimer-1]();
  await flush();
  assert.equal(r.run('selected'),'all','once the return delay elapses, NewsBlur should transition in');
});

test('returning from viewing an Instapaper article source via edge swipe keeps the Instapaper article open even when NewsBlur has unread items',async()=>{
  const items=[
    {id:101,title:'Instapaper Source',url:'https://example.com/source',description:'First',author:'Alice',time:1000,pubtime:null,folderId:'home',article:{content:'<p>Body one</p>',byline:'Alice',parser:'instapaper',parserVersion:'v2'}},
    {id:202,title:'Instapaper Next',url:'https://example.com/next',description:'Second',author:'Bob',time:2000,pubtime:null,folderId:'home',article:{content:'<p>Body two</p>',byline:'Bob',parser:'instapaper',parserVersion:'v2'}}
  ];
  const instapaperService={
    state:()=>({connected:true,relayUrl:'https://relay.example.workers.dev',user:{id:42,name:'reader@example.com'},folders:[{id:'home',title:'Inbox'}],folderId:'home',snapshot:{account:42,folderId:'home',syncedAt:1000,items},downloading:false}),
    async article(id){return items.find(i=>i.id===id).article;},
    async sync(){return this.state();},
    async refreshFolders(){return this.state();},
    async removeLocal(id){const item=items.find(i=>i.id===id);items.splice(items.indexOf(item),1);return {item,account:42,folderId:'home'};},
    async restoreLocal(record){items.unshift(record.item);return this.state();},
    async archiveRemote(){}
  };
  const storage=readingStorage();
  const r=await reader({instapaperService,deviceStorage:storage});
  r.requests[0].resolve(metadata(0));
  await flush();

  // Enter Instapaper at scrollY=0, then follow the article source URL (as edge swipe does).
  r.get('nextFeedButton').onclick();
  await flush();
  assert.equal(r.run('selected'),'instapaper');
  assert.equal(r.title(),'Instapaper Source');
  assert.equal(r.get('cardContent').children.some(node=>node.className==='raindrop-reader-tools'),false,'parsed Instapaper cards omit the offline-parsed footer section');
  r.run('window.scrollY=0');
  r.run("followReaderUrl('https://example.com/source')");

  // 1. Live-tab return while NewsBlur now has unread items: stay on the Instapaper article!
  r.run('finishNavigationReturn();foreground()');
  r.run('lastNewsBlurMetadata=0;refreshNewsBlurPicker()');
  await flush();
  r.requests.at(-1).resolve(metadata(2));
  await flush();
  assert.equal(r.run('selected'),'instapaper','returning from viewing an Instapaper article source must not switch away to NewsBlur');
  assert.equal(r.title(),'Instapaper Source');

  // 2. Cold-reload return (iOS purged the PWA tab while viewing the source): still stays on the Instapaper article!
  const cold=await reader({instapaperService,deviceStorage:storage});
  await flush();
  const coldFeeds=cold.requests.find(req=>req.path==='feeds'&&!req.settled);
  if(coldFeeds){coldFeeds.resolve(metadata(2));await flush();}
  assert.equal(cold.run('selected'),'instapaper','cold-reloading after viewing an Instapaper article source must keep Instapaper open');
  assert.equal(cold.title(),'Instapaper Source');

  // 3. Once the user finishes and swipes the Instapaper article away, switch back to NewsBlur.
  await r.run("act('read',150)");
  await flush();
  assert.equal(r.run('selected'),'all','swiping away the Instapaper article after returning should switch to NewsBlur');
});

test('solid status-bar-backdrop is restored for iOS standalone without adding extra header top padding',async()=>{
  const css=await readFile(new URL('../public/styles.css',import.meta.url),'utf8');
  const standaloneBlock=css.match(/@media \(display-mode: standalone\)\s*\{[\s\S]*?\n\}/)?.[0]||'';
  assert.match(standaloneBlock,/\.status-bar-backdrop\s*\{[\s\S]*?position:\s*fixed[\s\S]*?height:\s*env\(safe-area-inset-top,\s*0px\)[\s\S]*?background-color:\s*var\(--paper\)/,'should restore solid fixed status-bar-backdrop matching exact safe-area-inset-top without an extra 8px bar');
  assert.doesNotMatch(standaloneBlock,/\.app-header|\.settings-header/,'should not lower the app or settings header with extra standalone padding');
});

test('multi-image social carousels size to the first image aspect ratio and fit other images with object-fit: contain',async()=>{
  const css=await readFile(new URL('../public/styles.css',import.meta.url),'utf8');
  assert.match(css,/\.post-social-media\[data-carousel="true"\]\s+\.post-social-track\s*\{[\s\S]*?aspect-ratio:\s*var\(--social-album-ratio/);
  assert.match(css,/\.body\s+\.post-social-media\[data-carousel="true"\]\s+\.post-social-image\s*\{[\s\S]*?object-fit:\s*contain/);

  const r=await reader({demo:true});
  await flush();
  const result=r.run(`(()=>{
    const media=buildSocialMedia([
      {src:'https://pbs.twimg.com/media/horiz.jpg',alt:'Horizontal'},
      {src:'https://pbs.twimg.com/media/vert.jpg',alt:'Vertical'}
    ],'X','https://x.com/test/status/1');
    const track=media.children[0];
    const firstImg=track.children[0].children[0];
    const secondImg=track.children[1].children[0];
    secondImg.naturalWidth=900;secondImg.naturalHeight=1600;
    secondImg.handlers.load?.({});
    const afterSecond=media.dataset.albumRatio||'';
    firstImg.naturalWidth=1600;firstImg.naturalHeight=1000;
    firstImg.handlers.load?.({});
    return {afterSecond,afterFirst:media.dataset.albumRatio||'',firstLoading:firstImg.loading,secondLoading:secondImg.loading};
  })()`);
  assert.equal(result.afterSecond,'','a taller second image must not dictate the carousel aspect ratio');
  assert.equal(result.afterFirst,'1600/1000','the carousel aspect ratio should lock to the first image dimensions');
  assert.equal(result.firstLoading,'eager');
  assert.equal(result.secondLoading,'lazy');
});

test('messy stack on launch plays within 500ms of opening and is skipped if stories arrive later',async()=>{
  const late=await reader();
  let latePlays=0;
  late.run('returnTidy={play(){globalThis.__latePlays=(globalThis.__latePlays||0)+1;},cancel(){},active:false};coldTidyOpenedAt=Date.now()-501');
  late.requests[0].resolve(metadata(2));
  await flush();
  late.requests[1].resolve({stories:[story('A'),story('B')],has_more:false});
  await flush();
  latePlays=late.run('globalThis.__latePlays||0');
  assert.equal(latePlays,0,'messy stack must not appear if cards arrive more than 500ms after launch');
  assert.equal(late.run('coldTidyPending'),false,'expired cold tidy should be cleared until the next return');

  const timely=await reader();
  timely.run('returnTidy={play(){globalThis.__timelyPlays=(globalThis.__timelyPlays||0)+1;},cancel(){},active:false};coldTidyOpenedAt=Date.now()-100');
  timely.requests[0].resolve(metadata(2));
  await flush();
  timely.requests[1].resolve({stories:[story('A'),story('B')],has_more:false});
  await flush();
  assert.equal(timely.run('globalThis.__timelyPlays||0'),1,'messy stack should play when cards are ready within 500ms of launch');
});

test('pre-triage return skips showing overlay if unseen stories arrive more than 500ms after return and keeps them for the next attempt',async()=>{
  const r=await reader();
  r.requests[0].resolve(metadata(1));
  await flush();
  r.requests[1].resolve({stories:[story('A')],has_more:false});
  await flush();

  r.run(`
    settings.preTriage=()=>true;
    preTriageStore.seed(['A']);
    globalThis.__openedTriage=[];
    openPreTriageSession=list=>{globalThis.__openedTriage.push(list.map(s=>s.story_hash));};
  `);

  // 1. Late arrival (> 500ms past return): fetches newest-stories in 1 round-trip and does NOT open pre-triage overlay, leaving 'B' unseen.
  r.run('checkNewsBlurForPreTriage(++preTriageCheckToken, Date.now() - 1)');
  await flush();
  assert.match(r.requests.at(-1).path,/^newest-stories\?/,'pre-triage fetches newest-first stories in one round-trip when feeds are known');
  r.requests.at(-1).resolve({stories:[story('B'),story('A')],has_more:false});
  await flush();
  assert.equal(r.run('JSON.stringify(globalThis.__openedTriage)'),'[]','pre-triage must not appear when stories arrive after 500ms');

  // 2. Timely arrival (within 500ms of return): opens pre-triage with the still-unseen story 'B'.
  r.run('checkNewsBlurForPreTriage(++preTriageCheckToken, Date.now() + 500)');
  await flush();
  assert.match(r.requests.at(-1).path,/^newest-stories\?/);
  r.requests.at(-1).resolve({stories:[story('B'),story('A')],has_more:false});
  await flush();
  assert.equal(r.run('JSON.stringify(globalThis.__openedTriage)'),JSON.stringify([['B']]),'unseen story should appear on the next timely return within 500ms');
});

test('pre-triage opens immediately from cached unseen stories without waiting for network, tolerates iOS scale drift, and triggers after 15 minutes away',async()=>{
  const r=await reader();
  r.requests[0].resolve(metadata(2));
  await flush();
  r.requests[1].resolve({stories:[story('A'),story('B')],has_more:false});
  await flush();

  r.run(`
    settings.preTriage=()=>true;
    preTriageStore.seed(['A']);
    globalThis.__openedTriage=[];
    openPreTriageSession=list=>{globalThis.__openedTriage.push(list.map(s=>s.story_hash));};
  `);

  // Tiny iOS visualViewport.scale drift still allows pre-triage, while real pinch-zoom blocks it.
  r.run('window.visualViewport={width:390,height:844,scale:1.0004};');
  assert.equal(r.run('canShowPreTriage()'),true,'tiny iOS visualViewport.scale drift should not block pre-triage');
  r.run('window.visualViewport={width:390,height:844,scale:1.25};');
  assert.equal(r.run('canShowPreTriage()'),false,'genuine pinch-zoom should still block pre-triage');
  r.run('window.visualViewport={width:390,height:844,scale:1};');

  // 1. Cached unseen story 'B' opens immediately before any network call resolves.
  const reqCountBefore=r.requests.length;
  r.run('checkNewsBlurForPreTriage(++preTriageCheckToken, Date.now() + 500)');
  assert.equal(r.run('JSON.stringify(globalThis.__openedTriage)'),JSON.stringify([['B']]),'cached unseen story opens pre-triage immediately at 0ms');
  assert.equal(r.requests.length,reqCountBefore,'no blocking network request needed before opening cached pre-triage');

  // 2. Warm return threshold is 15 minutes (14m skipped, 15m triggers).
  r.run(`
    settings.tidyEveryReturn=()=>false;
    globalThis.__triageChecks=0;
    checkNewsBlurForPreTriage=()=>{globalThis.__triageChecks++;};
    preTriageOverlay=null;
    preTriageAway=true;
    preTriageLeftAt=Date.now() - 14*60*1000;
    handlePreTriageReturn();
  `);
  assert.equal(r.run('globalThis.__triageChecks'),0,'14 minutes away should not trigger pre-triage');

  r.run(`
    preTriageAway=true;
    preTriageLeftAt=Date.now() - 15*60*1000 - 100;
    handlePreTriageReturn();
  `);
  assert.equal(r.run('globalThis.__triageChecks'),1,'15 minutes away should trigger pre-triage');
});

test('Debug section reports per-account download sizes and success rates for NewsBlur, Instapaper, and Raindrop',async()=>{
  const ipItems=[
    {id:1,title:'IP 1',url:'https://example.com/1',description:'',author:'',time:1000,pubtime:null,folderId:'home',article:{content:'<p>'+'Instapaper body. '.repeat(40)+'</p>',byline:'',parser:'instapaper',parserVersion:'v2'}},
    {id:2,title:'IP 2',url:'https://example.com/2',description:'',author:'',time:2000,pubtime:null,folderId:'home',article:{content:'<p>'+'Instapaper body. '.repeat(40)+'</p>',byline:'',parser:'instapaper',parserVersion:'v2'}},
    {id:3,title:'IP 3',url:'https://example.com/3',description:'',author:'',time:3000,pubtime:null,folderId:'home',articleFailed:true}
  ];
  const rdItems=[
    {id:10,title:'RD 1',link:'https://example.com/10',excerpt:'',tags:[],created:'',collectionId:5,article:{content:'<p>'+'Raindrop body. '.repeat(30)+'</p>',byline:'',parser:'defuddle',parserVersion:'0.19.13'}},
    {id:11,title:'RD 2',link:'https://example.com/11',excerpt:'',tags:[],created:'',collectionId:5,articleFailed:true}
  ];
  const instapaperService={
    state:()=>({connected:true,relayUrl:'https://relay.example.workers.dev',user:{id:42,name:'ip@example.com'},folders:[{id:'home',title:'Inbox'}],folderId:'home',snapshot:{account:42,folderId:'home',syncedAt:1000,items:ipItems},downloading:false})
  };
  const raindropService={
    state:()=>({connected:true,user:{id:99,name:'rd@example.com'},collections:[{id:5,title:'Reading'}],collectionId:'5',nested:false,archiveId:'-99',snapshot:{account:99,collectionId:'5',nested:false,syncedAt:1000,items:rdItems},downloading:false})
  };
  const offlineBackend={
    load:async()=>({
      feeds:metadata(2).feeds,folders:metadata(2).folders,holds:[],pending:[],verifiedAt:1000,serial:1,
      stories:[
        {...story('A'),offlineReady:true,textFailed:false},
        {...story('B'),offlineReady:false,textFailed:true}
      ]
    }),
    save:async()=>{},clear:async()=>{},loadReadingStory:async()=>null,saveReadingStory:async()=>{}
  };
  const r=await reader({online:false,offlineBackend,instapaperService,raindropService});
  await flush();
  r.get('settings').open=true;
  r.run('showOfflineStorage()');
  assert.match(r.get('debugNewsBlurStats').textContent,/\d+(?:\.\d+)? (?:B|KB|MB) · 50% \(1\/2\)/);
  assert.match(r.get('debugInstapaperStats').textContent,/\d+(?:\.\d+)? (?:B|KB|MB) · 67% \(2\/3\)/);
  assert.match(r.get('debugRaindropStats').textContent,/\d+(?:\.\d+)? (?:B|KB|MB) · 50% \(1\/2\)/);
});

test('enabling full-text mode upgrades previously cached feed stories, hydrates across scopes without refetching, and renders offline',async()=>{
  const data=new Map();
  const storage={getItem:key=>data.get(key)||null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};
  const summary='<p>Short feed summary.</p>';
  const a={...story('A'),story_timestamp:100,story_content:summary,body:summary,offlineReady:true};
  const b={...story('B'),story_timestamp:200,story_content:summary,body:summary,offlineReady:true};
  const c={...story('C'),story_timestamp:300,story_content:summary,body:summary,offlineReady:true};
  const backend=offlineBackendFor([a,b,c]);
  const r=await reader({offlineBackend:backend,deviceStorage:storage});
  await flush();
  r.requests[0].resolve(metadata(3));await flush();
  r.requests[1].resolve({stories:[story('A'),story('B'),story('C')].map((item,i)=>({...item,story_timestamp:(i+1)*100,story_content:summary})),has_more:false});
  await flush();
  const fullTextButton=r.get('cardContent').children.find(node=>node.className==='meta')
    .children.find(node=>node.className==='train-story-control').children.at(-1);
  const toggle=fullTextButton.onclick();
  await flush();
  const reqA=r.requests.find(req=>req.path==='text?hash=A&force=true');
  assert.ok(reqA,'manual toggle fetches full text for current story');
  reqA.resolve({original_text:'<p>Complete full text for story A with rich paragraphs.</p>'});
  await toggle;await flush();
  // Enabling full-text mode should trigger background download for B and C even though they were previously offlineReady with feed summaries.
  const reqB=r.requests.find(req=>req.path==='text?hash=B');
  const reqC=r.requests.find(req=>req.path==='text?hash=C');
  assert.ok(reqB,'next story B should automatically download full text');
  assert.ok(reqC,'queued story C should also download full text in background');
  reqB.resolve({original_text:'<p>Complete full text for story B.</p>'});
  reqC.resolve({original_text:'<p>Complete full text for story C.</p>'});
  await flush();
  await r.run('offline.commit()');
  assert.match(backend.saved.stories.find(s=>s.story_hash==='B').body,/Complete full text for story B/);
  assert.match(backend.saved.stories.find(s=>s.story_hash==='C').body,/Complete full text for story C/);

  // Switching to single-feed scope and syncing must hydrate cached full text without refetching.
  r.get('picker').value='feed:1';
  r.get('picker').onchange();
  await flush();
  const scopeBefore=r.requests.length;
  const scopeStories=r.requests.findLast(req=>req.path.startsWith('stories?'));
  scopeStories.resolve({stories:[{...story('A'),story_timestamp:100,story_content:summary},{...story('B'),story_timestamp:200,story_content:summary},{...story('C'),story_timestamp:300,story_content:summary}],has_more:false});
  const scopeFeeds=r.requests.findLast(req=>req.path==='feeds');
  if(scopeFeeds)scopeFeeds.resolve(metadata(3));
  await flush();
  assert.equal(r.requests.slice(scopeBefore).some(req=>req.path.startsWith('text?')),false,'cached full text must not be refetched after scope switch');
  assert.match(r.run('storyBodyHtml(stories[0])'),/Complete full text for story A/);
  assert.match(r.run('storyBodyHtml(stories[1])'),/Complete full text for story B/);

  // Reopening offline displays the saved full text immediately with zero network calls.
  data.delete('fieldnotes.readingPosition');
  const offlineReader=await reader({offlineBackend:backend,online:false,deviceStorage:storage});
  await flush();
  assert.equal(offlineReader.requests.length,0);
  assert.match(offlineReader.run('storyBodyHtml(stories[0])'),/Complete full text for story A/);
  assert.match(offlineReader.run('storyBodyHtml(stories[1])'),/Complete full text for story B/);
});

test('non-expanded feed SEO header image is scraped in background and on deck, saved to offline/checkpoint, and stays gone offline or on reload',async()=>{
  const RealDOMParser=class{parseFromString(html){return parseDocument(html,'https://blog.example/post');}};
  const banner1='https://blog.example/assets/seo-card-1.png';
  const banner2='https://blog.example/assets/seo-card-2.png';
  const makePost=(hash,ts,banner)=>({
    story_hash:hash,story_feed_id:'1',story_title:'Post '+hash,
    story_permalink:`https://blog.example/post-${hash}`,story_timestamp:ts,read_status:0,
    story_content:'<p>This is a complete non-expanded RSS article with no inline images. '.repeat(4)+'</p>',
    image_urls:[banner]
  });
  const pageHtml=banner=>`<!doctype html><html><head><meta property="og:image" content="${banner}"></head><body><header><a href="/"><img src="${banner}"></a></header><main><article><p>This is a complete non-expanded RSS article with no inline images. Enough text for content check.</p></article></main></body></html>`;
  const data=new Map();
  const storage={getItem:key=>data.get(key)||null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};
  let pinned=null;
  const backend=offlineBackendFor([]);
  backend.saveReadingStory=async value=>{pinned=structuredClone(value);};
  backend.loadReadingStory=async()=>structuredClone(pinned);

  const r=await reader({offlineBackend:backend,deviceStorage:storage,DOMParser:RealDOMParser});
  await flush();
  r.requests[0].resolve(metadata(2));await flush();
  r.requests[1].resolve({stories:[makePost('1',100,banner1),makePost('2',200,banner2)],has_more:false});
  await flush();

  // Both the active card (1) and the next card on deck (2) verify their SEO covers.
  const page1=r.requests.find(req=>req.path==='article-page?hash=1');
  const page2=r.requests.find(req=>req.path==='article-page?hash=2');
  assert.ok(page1,'active story checks SEO cover');
  assert.ok(page2,'next story on deck pre-verifies SEO cover before swipe');
  page1.resolve(pageHtml(banner1));
  page2.resolve(pageHtml(banner2));
  await flush();
  await r.run('offline.commit()');

  assert.equal(r.run('stories[0].coverVerified'),true);
  assert.equal(r.run('stories[1].coverVerified'),true);
  assert.deepEqual(JSON.parse(r.run('JSON.stringify(stories[0].offlineImages)')),[],'rejected SEO cover is removed from offlineImages');
  assert.deepEqual(JSON.parse(r.run('JSON.stringify(stories[1].offlineImages)')),[],'next story rejected SEO cover is removed from offlineImages');
  assert.equal(pinned?.story?.coverVerified??pinned?.coverVerified,true,'readingStory checkpoint is updated once SEO cover is scraped');
  assert.equal(r.run('Array.from(nextContent.children).find(n=>n.className==="thumbnail")?.hidden'),true,'next card on deck hides rejected SEO cover before user swipes');

  // Reopen offline: neither story renders a thumbnail and zero requests are made.
  const offlineReader=await reader({offlineBackend:backend,online:false,deviceStorage:storage,DOMParser:RealDOMParser});
  await flush();
  assert.equal(offlineReader.requests.length,0);
  assert.equal(offlineReader.run('Array.from(content.children).some(n=>n.className==="thumbnail")'),false,'cached rejected SEO cover never flashes on reload offline');
  assert.equal(offlineReader.run('Array.from(nextContent.children).some(n=>n.className==="thumbnail")'),false,'next card also renders without SEO cover offline');

  // Reopen online and sync fresh stories from NewsBlur: hydrated cache prevents any repeat article-page fetch.
  const onlineReader=await reader({offlineBackend:backend,online:true,deviceStorage:storage,DOMParser:RealDOMParser});
  await flush();
  onlineReader.requests[0].resolve(metadata(2));await flush();
  onlineReader.requests[1].resolve({stories:[makePost('1',100,banner1),makePost('2',200,banner2)],has_more:false});
  await flush();
  assert.equal(onlineReader.requests.some(req=>req.path.startsWith('article-page?')),false,'verified SEO covers are never refetched after sync');
  assert.equal(onlineReader.run('Array.from(content.children).some(n=>n.className==="thumbnail")'),false);
});

test('unverified SEO cover degrades safely offline and scrapes once back online',async()=>{
  const RealDOMParser=class{parseFromString(html){return parseDocument(html,'https://blog.example/offline-post');}};
  const banner='https://blog.example/assets/seo-offline.png';
  const unverified={
    story_hash:'1:off',story_feed_id:'1',story_title:'Offline Post',
    story_permalink:'https://blog.example/offline-post',story_timestamp:100,read_status:0,
    story_content:'<p>Offline readable body text without inline images. '.repeat(4)+'</p>',
    body:'<p>Offline readable body text without inline images. '.repeat(4)+'</p>',
    offlineReady:true,image_urls:[banner]
  };
  const backend=offlineBackendFor([unverified]);
  const r=await reader({offlineBackend:backend,online:false,DOMParser:RealDOMParser});
  await flush();
  assert.equal(r.requests.length,0,'offline viewer makes no network calls');
  assert.equal(r.run('stories[0].coverVerified'),undefined,'offline open must not falsely mark cover verified');
  assert.equal(r.run('Array.from(content.children).find(n=>n.className==="thumbnail")?.hidden'),false,'unverified cover still displays offline when source is unreachable');

  // Going back online triggers verification and strips the SEO banner.
  r.navigator.onLine=true;
  r.run("window.dispatchEvent(new Event('online'))");
  await flush();
  const pageReq=r.requests.find(req=>req.path==='article-page?hash=1%3Aoff');
  assert.ok(pageReq,'reconnecting verifies previously unverified SEO cover');
  pageReq.resolve(`<!doctype html><html><head><meta property="og:image" content="${banner}"></head><body><header><a href="/"><img src="${banner}"></a></header><main><article><p>Offline readable body text without inline images. Long enough paragraph to confirm page content.</p></article></main></body></html>`);
  await flush();
  assert.equal(r.run('stories[0].coverVerified'),true);
  assert.equal(r.run('Array.from(content.children).find(n=>n.className==="thumbnail")?.hidden'),true);
});

test('full-text archive fallback reuses article-page HTML to verify and strip SEO covers in a single request',async()=>{
  const RealDOMParser=class{parseFromString(html){return parseDocument(html,'https://blog.example/full-post');}};
  const data=new Map([['fieldnotes.fullTextFeeds','{"1":"full"}']]);
  const storage={getItem:key=>data.get(key)||null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};
  const banner='https://blog.example/assets/seo-full.png';
  const item={
    story_hash:'1:full',story_feed_id:'1',story_title:'Full Post',
    story_permalink:'https://blog.example/full-post',story_timestamp:100,read_status:0,
    story_content:'<p>Short teaser.</p>',
    image_urls:[banner]
  };
  const backend=offlineBackendFor([]);
  const r=await reader({offlineBackend:backend,deviceStorage:storage,DOMParser:RealDOMParser});
  await flush();
  r.requests[0].resolve(metadata(1));await flush();
  r.requests[1].resolve({stories:[item],has_more:false});await flush();
  const textReq=r.requests.find(req=>req.path==='text?hash=1%3Afull');
  assert.ok(textReq);
  textReq.resolve({failed:true});await flush();
  const pageReqs=r.requests.filter(req=>req.path==='article-page?hash=1%3Afull');
  assert.equal(pageReqs.length,1,'fallback should make one article-page request');
  pageReqs[0].resolve(`<!doctype html><html><head><meta property="og:image" content="${banner}"></head><body><header><a href="/"><img src="${banner}"></a></header><main><article><p>${'Expanded publisher paragraph content. '.repeat(12)}</p></article></main></body></html>`);
  await flush();
  assert.equal(r.requests.filter(req=>req.path==='article-page?hash=1%3Afull').length,1,'cover verification must reuse the archive HTML instead of refetching article-page');
  assert.match(r.run('stories[0].body'),/Expanded publisher paragraph content/);
  assert.equal(r.run('stories[0].coverVerified'),true);
  assert.deepEqual(JSON.parse(r.run('JSON.stringify(stories[0].rejectedCovers)')),['blog.example/assets/seo-full.png']);
});

test('persisted publisherHeadline and leadImageChecked render offline and skip repeat article-page fetches on reload',async()=>{
  const RealDOMParser=class{parseFromString(html){return parseDocument(html,'https://512pixels.net/2026/12/post/');}};
  const source='https://512pixels.net/2026/12/post/',destination='https://hypercritical.co/2026/11/23/post/';
  const linkItem={
    story_hash:'1:ph',story_feed_id:'1',id:source,story_title:'Jetty Pro',story_permalink:source,story_timestamp:100,read_status:0,
    story_content:'<p>Commentary:</p><blockquote>Quotation from target.</blockquote>'
  };
  const account={feeds:{1:{feed_title:'512 Pixels',feed_link:'https://512pixels.net/',active:true,nt:1}},folders:[{Blogs:[1]}]};
  const backend=offlineBackendFor([]);
  const r=await reader({offlineBackend:backend,DOMParser:RealDOMParser});
  await flush();
  r.requests[0].resolve(account);await flush();
  r.requests[1].resolve({stories:[linkItem],has_more:false});await flush();
  const pageReq=r.requests.find(req=>req.path==='article-page?hash=1%3Aph');
  assert.ok(pageReq);
  pageReq.resolve(`<!doctype html><html><body><h1><a href="${destination}">Jetty Pro ⇢</a></h1><article><p>Commentary</p></article></body></html>`);
  await flush();
  await r.run('offline.commit()');
  assert.deepEqual(backend.saved.stories[0].publisherHeadline,{url:destination,title:'Jetty Pro'});
  assert.equal(backend.saved.stories[0].publisherHeadlineChecked,true);

  // Reopen offline: renders the saved publisher headline immediately with zero network requests.
  const offlineReader=await reader({offlineBackend:backend,online:false,DOMParser:RealDOMParser});
  await flush();
  assert.equal(offlineReader.requests.length,0);
  assert.deepEqual(JSON.parse(offlineReader.run('JSON.stringify(storyBodyState(stories[0]).headline)')),{url:destination,title:'Jetty Pro'});
});

test('read-later paragraph bookmarks persist across RSS switches and show a non-expiring bottom banner until tapped, scrolled down, or swiped down',async()=>{
  const storage=readingStorage();
  const longPara=label=>`<p>${`${label} `.repeat(15)}ending sentence.</p>`;
  const ipItems=[
    {id:101,title:'First Long Read',url:'https://example.com/first',description:'',author:'Ada',time:1000,pubtime:null,folderId:'home',article:{content:longPara('Alpha one')+longPara('Alpha two'),byline:'Ada',parser:'instapaper',parserVersion:'v2'}},
    {id:202,title:'Second Long Read',url:'https://example.com/second',description:'',author:'Grace',time:2000,pubtime:null,folderId:'home',article:{content:longPara('Paragraph one')+longPara('Paragraph two')+longPara('Paragraph three'),byline:'Grace',parser:'instapaper',parserVersion:'v2'}}
  ];
  const instapaperService={
    state:()=>({connected:true,relayUrl:'https://relay.example.workers.dev',user:{id:42,name:'ip@example.com'},folders:[{id:'home',title:'Inbox'}],folderId:'home',snapshot:{account:42,folderId:'home',syncedAt:1000,items:ipItems},downloading:false})
  };
  const rdItems=[
    {id:301,title:'Raindrop One',link:'https://example.com/rd1',excerpt:'',tags:[],created:'',collectionId:5,article:{content:longPara('RD A')+longPara('RD B'),byline:'',parser:'defuddle',parserVersion:'0.19.13'}},
    {id:302,title:'Raindrop Two',link:'https://example.com/rd2',excerpt:'',tags:[],created:'',collectionId:5,article:{content:longPara('RD First')+longPara('RD Second'),byline:'',parser:'defuddle',parserVersion:'0.19.13'}}
  ];
  const raindropService={
    state:()=>({connected:true,user:{id:99,name:'rd@example.com'},collections:[{id:5,title:'Reading'}],collectionId:'5',nested:false,archiveId:'-99',snapshot:{account:99,collectionId:'5',nested:false,syncedAt:1000,items:rdItems},downloading:false})
  };
  const r=await reader({instapaperService,raindropService,deviceStorage:storage,DOMParser:class{parseFromString(html){return parseDocument(/<body\b/i.test(html||'')?html:`<html><body>${html||''}</body></html>`,'https://example.com/');}}});
  await flush();
  r.requests[0].resolve(metadata(1));await flush();
  r.requests[1].resolve({stories:[story('rss:1')],has_more:false});await flush();

  // Open the second Instapaper article and place a bookmark between paragraph 0 and paragraph 1
  r.run('openInstapaper(202,{manual:true,animate:false})');
  await flush();
  assert.equal(r.title(),'Second Long Read');
  r.run(`(()=>{
    const body=Array.from(content.children).find(n=>n.className==='body');
    const ps=collectBookmarkBlocks(body);
    ps[0].getBoundingClientRect=()=>({top:100,bottom:160});
    ps[1].getBoundingClientRect=()=>({top:182,bottom:242});
    ps[2].getBoundingClientRect=()=>({top:264,bottom:324});
    handleReadLaterBookmarkClick({
      defaultPrevented:false,button:0,metaKey:false,ctrlKey:false,shiftKey:false,altKey:false,
      clientY:171,target:body,preventDefault(){}
    });
  })()`);
  assert.equal(r.run("readLaterBookmarks.get('instapaper:202')?.blockIndex"),0,'bookmark saved between paragraph 0 and 1');

  // Switch away to RSS feeds (All Unread) -> banner is hidden while in RSS
  r.run("selected='all';stories=[{story_hash:'rss:1',story_feed_id:'1',story_title:'Story rss:1',story_timestamp:100,read_status:0,story_content:'<p>Test RSS story</p>'}];render()");
  await flush();
  assert.equal(r.run('bookmarkBanner.active'),false);

  // Return to Instapaper without specifying an id -> brings bookmarked article to top and shows persistent bottom banner
  r.run('openInstapaper(undefined,{manual:true,animate:false})');
  await flush();
  assert.equal(r.title(),'Second Long Read','returns to the bookmarked read-later article');
  assert.equal(r.run('bookmarkBanner.active'),true,'bottom return banner appears');
  assert.equal(r.get('bookmarkReturnBanner').hidden,false);

  // Banner does NOT auto-expire via timers; tapping jumps to the bookmark and dismisses it
  r.run(`(()=>{
    const body=Array.from(content.children).find(n=>n.className==='body');
    const findMarker=node=>node.className==='reader-bookmark-marker'?node:(node.children||[]).map(findMarker).find(Boolean)||null;
    const marker=findMarker(body);
    body.querySelector=sel=>sel==='.reader-bookmark-marker'?marker:null;
    marker.getBoundingClientRect=()=>({top:900,bottom:920});
    $('statusBarBackdrop').offsetHeight=0;
  })()`);
  r.get('bookmarkReturnButton').handlers.click({});
  assert.equal(r.run('bookmarkBanner.active'),false,'tapping banner dismisses it');
  assert.equal(r.run('window.scrollY'),852,'tapping banner scrolls smoothly to the bookmarked paragraph break');

  // Re-open banner and verify manual scroll down dismisses it
  r.run('window.scrollY=0;bookmarkBanner.show("instapaper:202");');
  assert.equal(r.run('bookmarkBanner.active'),true);
  r.run("window.scrollY=40;window.dispatchEvent(new Event('scroll'))");
  assert.equal(r.run('bookmarkBanner.active'),false,'manual scroll down dismisses bottom banner');

  // Re-open banner and verify swiping down off screen dismisses it
  r.run('window.scrollY=0;bookmarkBanner.show("instapaper:202");');
  assert.equal(r.run('bookmarkBanner.active'),true);
  const banner=r.get('bookmarkReturnBanner');
  banner.handlers.pointerdown({pointerId:7,clientY:700,button:0});
  banner.handlers.pointermove({pointerId:7,clientY:750});
  banner.handlers.pointerup({pointerId:7,clientY:750});
  assert.equal(r.run('bookmarkBanner.active'),false,'swiping bottom banner down dismisses it');

  // Works identically for Raindrop read-later articles too
  r.run("openRaindrop(302,'raindrop',{animate:false})");
  await flush();
  assert.equal(r.title(),'Raindrop Two');
  r.run(`(()=>{
    const body=Array.from(content.children).find(n=>n.className==='body');
    const ps=collectBookmarkBlocks(body);
    ps[0].getBoundingClientRect=()=>({top:100,bottom:160});
    ps[1].getBoundingClientRect=()=>({top:182,bottom:242});
    handleReadLaterBookmarkClick({
      defaultPrevented:false,button:0,metaKey:false,ctrlKey:false,shiftKey:false,altKey:false,
      clientY:171,target:body,preventDefault(){}
    });
  })()`);
  assert.equal(r.run("readLaterBookmarks.get('raindrop:302')?.blockIndex"),0,'Raindrop bookmark saved cleanly');
  r.run("openRaindrop(undefined,'raindrop',{animate:false})");
  await flush();
  assert.equal(r.title(),'Raindrop Two','returning to Raindrop surfaces the bookmarked article');
  assert.equal(r.run('bookmarkBanner.active'),true,'Raindrop shows the same bottom return banner');
});

test('articles viewed or sent to the back of the main deck are flagged triaged and excluded from pre-triage after reopen',async()=>{
  const storage=readingStorage();
  const r=await reader({deviceStorage:storage});
  await flush();
  r.requests[0].resolve(metadata(4));await flush();
  const s1=story('feed:1'),s2=story('feed:2'),s3=story('feed:3'),s4=story('feed:4');
  r.requests[1].resolve({stories:[s1],has_more:false});await flush();

  // Seed pre-triage with the initial story so subsequent new stories are unseen until seen/triaged in the main deck
  r.run("preTriageStore.seed(['feed:1']);preTriageColdPending=false;preTriageChecking=false;");

  // Refresh arrives with three new articles in the main deck
  r.run('stories=[...stories, ...JSON.parse(incoming)];render();'.replace('JSON.parse(incoming)',JSON.stringify([s2,s3,s4])));
  await flush();

  // User swipes s1 down (defer) -> moves to s2 (viewed in full screen) -> swipes s2 down (defer) -> lands on s3 (viewed in full screen)
  // User never reaches s4 in the main deck
  await r.run("act('defer',0,{axis:'down',dy:100})");
  await flush();
  assert.equal(r.title(),'Story feed:2');
  assert.equal(r.run("stories.find(s=>s.story_hash==='feed:1')?.triaged"),true,'deferred s1 is flagged triaged');
  assert.equal(r.run("stories.find(s=>s.story_hash==='feed:2')?.triaged"),true,'viewed s2 in main deck is flagged triaged');

  await r.run("act('defer',0,{axis:'down',dy:100})");
  await flush();
  assert.equal(r.title(),'Story feed:3');
  assert.equal(r.run("stories.find(s=>s.story_hash==='feed:3')?.triaged"),true,'viewed s3 in main deck is flagged triaged');
  assert.equal(r.run("stories.find(s=>s.story_hash==='feed:4')?.triaged"),undefined,'unreached s4 is not triaged yet');

  // Reopen the app with the same storage: fresh API copies of feed:1..feed:4 arrive
  const reopened=await reader({deviceStorage:storage});
  await flush();
  reopened.requests[0].resolve(metadata(4));await flush();
  reopened.requests[1].resolve({stories:[story('feed:1'),story('feed:2'),story('feed:3'),story('feed:4')],has_more:false});await flush();

  const unseenHashes=JSON.parse(reopened.run(`JSON.stringify(collectUnseenPreTriageStories(${JSON.stringify([story('feed:1'),story('feed:2'),story('feed:3'),story('feed:4')])}).map(s=>s.story_hash))`));
  assert.deepEqual(unseenHashes,['feed:4'],'only the genuinely unseen article appears in pre-triage after reopen');
});

