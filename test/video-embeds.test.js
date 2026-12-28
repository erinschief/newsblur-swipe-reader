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

const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};

async function createAppContext({fetchImpl,expandSocialEmbed=()=>true,linkPeekKey='',storage:customStorage,online=true}={}){
  const expandFn=typeof expandSocialEmbed==='function'?expandSocialEmbed:provider=>expandSocialEmbed[provider]??true;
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
  const storage=customStorage||{getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
  const docProxy=new Proxy(liveDoc,{
    get(target,prop){
      if(prop==='getElementById')return get;
      if(prop==='querySelector')return selector=>get(selector);
      if(prop==='visibilityState')return 'visible';
      const val=Reflect.get(target,prop,target);
      return typeof val==='function'?val.bind(target):val;
    }
  });
  const context=vm.createContext({
    ...logic,...library,...visibility,...deck,...motion,...gestures,...imageViewer,...training,...resume,...undo,...offlineModule,...raindrop,...instapaper,...articleReader,
    api:()=>new Promise(()=>{}),
    configureAuth:()=>{},
    createAuth:()=>({hasSession:()=>false}),
    initSettings:()=>({arrowDirection:()=>'swipe',expandSocialEmbed:expandFn,linkPeekKey:()=>linkPeekKey,favoriteFolder:()=>'',updateFavoriteFolders:()=>{},connection:()=>{}}),
    window:page,
    document:docProxy,
    navigator:{onLine:online},
    location:{href:'https://reader.example/',assign:()=>{}},
    localStorage:storage,
    sessionStorage:storage,
    Option:function(text,value){const opt=liveDoc.createElement('option');opt.textContent=text;opt.value=value;return opt;},
    Image:class{},
    DOMParser:class{parseFromString(html){return parseDocument('<!doctype html><html><body>'+(html||'')+'</body></html>','https://reader.example/');}},
    fetch:fetchImpl||(()=>Promise.reject(new Error('Unexpected fetch'))),
    AbortSignal:{timeout:()=>new AbortController().signal},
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
  return {
    run:code=>vm.runInContext(code,context),
    cleanHtml:(html,base='https://publisher.example/post',kind)=>{
      const container=liveDoc.createElement('div');
      context.__testHtml=html;
      context.__testBase=base;
      context.__testKind=kind;
      const frag=vm.runInContext('clean(__testHtml,__testBase,undefined,undefined,undefined,undefined,__testKind)',context);
      container.append(frag);
      return container;
    },
    hydrate:container=>{
      context.__testBody=container;
      vm.runInContext('hydrateVideoLinks(__testBody)',context);
    },
    renderStory:(story,feedMap={})=>{
      context.__testStory=story;
      context.__testFeeds=feedMap;
      return vm.runInContext(`(()=>{
        feeds={...feeds,...__testFeeds};
        const content=document.getElementById('cardContent');
        const body=document.createElement('div');
        body.className='body';
        content.replaceChildren(body);
        renderStoryBody(body,__testStory);
        return body;
      })()`,context);
    }
  };
}

test('mediaDestination parses Vimeo watch, player, unlisted hash, channel, and group URLs while rejecting non-video paths',async()=>{
  const app=await createAppContext();
  const cases=[
    ['https://vimeo.com/76979871',{url:'https://vimeo.com/76979871',label:'Watch on Vimeo',videoId:'76979871',provider:'vimeo'}],
    ['https://www.vimeo.com/76979871/',{url:'https://vimeo.com/76979871',label:'Watch on Vimeo',videoId:'76979871',provider:'vimeo'}],
    ['https://vimeo.com/76979871/8272103f6e',{url:'https://vimeo.com/76979871/8272103f6e',label:'Watch on Vimeo',videoId:'76979871',provider:'vimeo',hash:'8272103f6e'}],
    ['https://player.vimeo.com/video/76979871?h=8272103f6e&badge=0',{url:'https://vimeo.com/76979871/8272103f6e',label:'Watch on Vimeo',videoId:'76979871',provider:'vimeo',hash:'8272103f6e'}],
    ['https://player.vimeo.com/video/76979871/8272103f6e',{url:'https://vimeo.com/76979871/8272103f6e',label:'Watch on Vimeo',videoId:'76979871',provider:'vimeo',hash:'8272103f6e'}],
    ['https://vimeo.com/channels/staffpicks/76979871',{url:'https://vimeo.com/76979871',label:'Watch on Vimeo',videoId:'76979871',provider:'vimeo'}],
    ['https://vimeo.com/groups/shortfilms/videos/76979871',{url:'https://vimeo.com/76979871',label:'Watch on Vimeo',videoId:'76979871',provider:'vimeo'}],
    ['https://vimeo.com/showcase/12345/video/76979871',{url:'https://vimeo.com/76979871',label:'Watch on Vimeo',videoId:'76979871',provider:'vimeo'}],
    ['https://vimeo.com/ondemand/film/76979871',{url:'https://vimeo.com/76979871',label:'Watch on Vimeo',videoId:'76979871',provider:'vimeo'}],
    ['https://vimeo.com/manage/videos/76979871/8272103f6e',{url:'https://vimeo.com/76979871/8272103f6e',label:'Watch on Vimeo',videoId:'76979871',provider:'vimeo',hash:'8272103f6e'}],
    ['https://vimeo.com/about',null],
    ['https://vimeo.com/channels/staffpicks',null],
    ['https://vimeo.com/76979871/comments',null],
    ['https://vimeo.com.evil.example/76979871',null]
  ];
  for(const [input,expected] of cases){
    assert.deepEqual(JSON.parse(JSON.stringify(app.run(`mediaDestination(${JSON.stringify(input)})`))),expected,input);
  }
});

test('Vimeo embeds render a YouTube-style callout card with the Vimeo logo badge in the thumbnail circle',async()=>{
  const app=await createAppContext();
  const body=app.cleanHtml(`
    <p>Intro paragraph.</p>
    <iframe src="https://player.vimeo.com/video/76979871?h=8272103f6e&amp;app_id=58479" title="The New Vimeo Player"></iframe>
    <iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" title="Example YouTube Video"></iframe>
  `);
  const cards=[...body.querySelectorAll('.post-video-link')];
  assert.equal(cards.length,2);

  const [vimeo,youtube]=cards;
  assert.equal(vimeo.dataset.provider,'vimeo');
  assert.equal(vimeo.getAttribute('href'),'https://vimeo.com/76979871/8272103f6e');
  assert.equal(vimeo.querySelector('.post-video-title').textContent,'The New Vimeo Player');
  assert.equal(vimeo.querySelector('.post-video-channel').textContent,'Vimeo');
  const vimeoThumb=vimeo.querySelector('.post-video-thumbnail');
  assert.equal(vimeoThumb.hidden,true);
  const vimeoSvg=vimeo.querySelector('.post-video-play svg');
  assert.equal(vimeoSvg.getAttribute('viewBox'),'0 0 24 24');
  assert.match(vimeoSvg.querySelector('path').getAttribute('d'),/^M22\.5/);

  assert.equal(youtube.dataset.provider,'youtube');
  assert.equal(youtube.querySelector('.post-video-play svg').getAttribute('viewBox'),'0 0 24 24');
  assert.equal(youtube.querySelector('.post-video-thumbnail').getAttribute('src'),'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg');
});

test('Vimeo detection handles figures, declarative data-vimeo-* embeds, thumbnail links, and bare URLs on their own line',async()=>{
  const app=await createAppContext();
  const body=app.cleanHtml(`
    <figure data-provider="vimeo" data-url="https://vimeo.com/111111111"></figure>
    <div data-vimeo-id="222222222"></div>
    <p><a href="https://player.vimeo.com/video/333333333"><img src="https://i.vimeocdn.com/video/poster.jpg" alt="Custom Poster Title"></a></p>
    <p>https://vimeo.com/444444444</p>
    <p>Inline mention https://vimeo.com/555555555 stays plain text.</p>
  `);
  const cards=[...body.querySelectorAll('.post-video-link')];
  assert.equal(cards.length,4);
  assert.deepEqual(cards.map(c=>c.getAttribute('href')),[
    'https://vimeo.com/111111111',
    'https://vimeo.com/222222222',
    'https://vimeo.com/333333333',
    'https://vimeo.com/444444444'
  ]);
  // Thumbnail-link preserves its existing poster image and alt text immediately
  assert.equal(cards[2].querySelector('.post-video-title').textContent,'Custom Poster Title');
  assert.equal(cards[2].querySelector('.post-video-thumbnail').getAttribute('src'),'https://i.vimeocdn.com/video/poster.jpg');
  assert.equal(cards[2].querySelector('.post-video-thumbnail').hidden,false);
  // Generic default title falls back to Watch on Vimeo
  assert.equal(cards[0].querySelector('.post-video-title').textContent,'Watch on Vimeo');
});

test('hydrateVideoLinks fetches Vimeo oEmbed metadata to populate title, author, and poster, and degrades gracefully on restricted videos',async()=>{
  const requests=[];
  const app=await createAppContext({
    fetchImpl:async(url)=>{
      requests.push(url);
      if(url.includes('76979871')){
        return {
          ok:true,
          json:async()=>({
            provider_name:'Vimeo',
            title:'Hydrated Vimeo Film',
            author_name:'Vimeo Staff',
            thumbnail_url:'https://i.vimeocdn.com/video/452001751-thumb_640.jpg'
          })
        };
      }
      return {ok:false,status:403};
    }
  });
  const body=app.cleanHtml(`
    <iframe src="https://player.vimeo.com/video/76979871?h=8272103f6e" title="Vimeo video player"></iframe>
    <iframe src="https://player.vimeo.com/video/999999999" title="Paywalled Clip"></iframe>
  `);
  app.hydrate(body);
  await flush();

  assert.equal(requests.length,2);
  assert.equal(requests[0],'https://vimeo.com/api/oembed.json?url=https%3A%2F%2Fvimeo.com%2F76979871%2F8272103f6e');
  assert.equal(requests[1],'https://vimeo.com/api/oembed.json?url=https%3A%2F%2Fvimeo.com%2F999999999');

  const [publicCard,restrictedCard]=body.querySelectorAll('.post-video-link');
  assert.equal(publicCard.querySelector('.post-video-title').textContent,'Hydrated Vimeo Film');
  assert.equal(publicCard.querySelector('.post-video-channel').textContent,'Vimeo Staff');
  assert.equal(publicCard.querySelector('.post-video-thumbnail').getAttribute('src'),'https://i.vimeocdn.com/video/452001751-thumb_640.jpg');
  assert.equal(publicCard.querySelector('.post-video-thumbnail').hidden,false);

  // Restricted video keeps its iframe title and default Vimeo label without broken image
  assert.equal(restrictedCard.querySelector('.post-video-title').textContent,'Paywalled Clip');
  assert.equal(restrictedCard.querySelector('.post-video-channel').textContent,'Vimeo');
  assert.equal(restrictedCard.querySelector('.post-video-thumbnail').hidden,true);
});

test('hasFeedVideo recognizes Vimeo iframes, figures, and data-vimeo-id embeds',async()=>{
  const app=await createAppContext();
  assert.equal(app.run(`hasFeedVideo({story_content:'<iframe src="https://player.vimeo.com/video/76979871"></iframe>',story_permalink:'https://example.test/1'})`),true);
  assert.equal(app.run(`hasFeedVideo({story_content:'<div data-vimeo-id="76979871"></div>',story_permalink:'https://example.test/2'})`),true);
  assert.equal(app.run(`hasFeedVideo({story_content:'<blockquote class="instagram-media" data-instgrm-permalink="https://www.instagram.com/p/C8abc123/"></blockquote>',story_permalink:'https://example.test/3'})`),true);
  assert.equal(app.run(`hasFeedVideo({story_content:'<p>Just text</p>',story_permalink:'https://example.test/4'})`),false);
});

test('mediaDestination parses Instagram, Bluesky, X/Twitter, Threads, and Mastodon post URLs',async()=>{
  const app=await createAppContext();
  const cases=[
    ['https://www.instagram.com/p/C8abc123/?utm_source=ig_embed',{url:'https://www.instagram.com/p/C8abc123/',label:'View post on Instagram',social:{provider:'instagram',shortcode:'C8abc123',author:''}}],
    ['https://www.instagram.com/natgeo/p/C8abc123/',{url:'https://www.instagram.com/p/C8abc123/',label:'View post on Instagram',social:{provider:'instagram',shortcode:'C8abc123',author:'@natgeo'}}],
    ['https://www.instagram.com/reels/D1xyz999/',{url:'https://www.instagram.com/reel/D1xyz999/',label:'View post on Instagram',social:{provider:'instagram',shortcode:'D1xyz999',author:''}}],
    ['https://www.instagram.com/p/C8abc123/embed/captioned/',{url:'https://www.instagram.com/p/C8abc123/',label:'View post on Instagram',social:{provider:'instagram',shortcode:'C8abc123',author:''}}],
    ['https://instagr.am/p/C8abc123/',{url:'https://www.instagram.com/p/C8abc123/',label:'View post on Instagram',social:{provider:'instagram',shortcode:'C8abc123',author:''}}],
    ['https://bsky.app/profile/cranksy.app/post/3lbxyz123',{url:'https://bsky.app/profile/cranksy.app/post/3lbxyz123',label:'View post on Bluesky',social:{provider:'bluesky',actor:'cranksy.app',rkey:'3lbxyz123',author:'@cranksy.app'}}],
    ['https://embed.bsky.app/embed/did:plc:abc123/app.bsky.feed.post/3lbxyz123',{url:'https://bsky.app/profile/did:plc:abc123/post/3lbxyz123',label:'View post on Bluesky',social:{provider:'bluesky',actor:'did:plc:abc123',rkey:'3lbxyz123',author:''}}],
    ['https://x.com/playdate/status/1234567890123456789',{url:'https://x.com/playdate/status/1234567890123456789',label:'View post on X',social:{provider:'twitter',statusId:'1234567890123456789',author:'@playdate'}}],
    ['https://www.threads.net/@panic/post/C9xyz123',{url:'https://www.threads.net/@panic/post/C9xyz123',label:'View post on Threads',social:{provider:'threads',shortcode:'C9xyz123',author:'@panic'}}],
    ['https://mastodon.social/@panic/113456789012345678',{url:'https://mastodon.social/@panic/113456789012345678',label:'View post on Mastodon',social:{provider:'mastodon',host:'mastodon.social',statusId:'113456789012345678',author:'@panic@mastodon.social'}}],
    ['https://www.instagram.com/explore/',null],
    ['https://www.instagram.com/natgeo/',null]
  ];
  for(const [input,expected] of cases){
    assert.deepEqual(JSON.parse(JSON.stringify(app.run(`mediaDestination(${JSON.stringify(input)})`))),expected,input);
  }
});

test('Instagram album embeds render full-width swipeable carousel with only description and author',async()=>{
  const app=await createAppContext();
  const body=app.cleanHtml(`
    <p>Article intro.</p>
    <blockquote class="instagram-media" data-instgrm-captioned data-instgrm-permalink="https://www.instagram.com/p/C8abc123/?utm_source=ig_embed">
      <div>
        <img src="https://cdn.example/ig/slide1.jpg" alt="First photo">
        <img src="https://cdn.example/ig/slide2.jpg" alt="Second photo">
        <img src="https://cdn.example/ig/slide3.jpg" alt="Third photo">
        <p><a href="https://www.instagram.com/p/C8abc123/">View this post on Instagram</a></p>
        <p><a href="https://www.instagram.com/p/C8abc123/">Morning light over Mount Rainier.</a></p>
        <p>1,234 likes</p>
        <p>View all 48 comments</p>
        <div class="comments"><p>Great shot!</p></div>
        <p>A post shared by <a href="https://www.instagram.com/hikerjane/">Jane Doe (@hikerjane)</a> on Dec 10, 2026 at 8:00am PST</p>
      </div>
    </blockquote>
  `);
  const card=body.querySelector('.post-social-card');
  assert.ok(card);
  assert.equal(card.dataset.provider,'instagram');

  const media=card.querySelector('.post-social-media');
  assert.equal(media.dataset.carousel,'true');
  assert.equal(media.dataset.swipeIgnore,'true');

  const imgs=[...card.querySelectorAll('.post-social-image')];
  assert.deepEqual(imgs.map(img=>img.getAttribute('src')),[
    'https://cdn.example/ig/slide1.jpg',
    'https://cdn.example/ig/slide2.jpg',
    'https://cdn.example/ig/slide3.jpg'
  ]);

  const dots=[...card.querySelectorAll('.post-social-dot')];
  assert.equal(dots.length,3);
  assert.equal(dots[0].classList.contains('active'),true);
  assert.equal(dots[1].classList.contains('active'),false);

  const footer=card.querySelector('.post-social-footer');
  assert.equal(footer.getAttribute('href'),'https://www.instagram.com/p/C8abc123/');
  assert.equal(card.querySelector('.post-social-author').textContent,'Jane Doe@hikerjane');
  assert.equal(card.querySelector('.post-social-description').textContent,'Morning light over Mount Rainier.');
  assert.doesNotMatch(card.textContent,/likes|comments|Great shot|View this post/i);
});

test('single-image and image-less social embeds render cleanly without carousel controls',async()=>{
  const app=await createAppContext();
  const body=app.cleanHtml(`
    <figure data-provider="instagram" data-url="https://www.instagram.com/natgeo/p/Single123/">
      <img src="https://cdn.example/ig/single.jpg" alt="Glacier">
      <figcaption>Glacier calving at dawn.</figcaption>
    </figure>
    <iframe src="https://www.instagram.com/p/NoImg456/embed/captioned/" title="Instagram embed"></iframe>
  `);
  const cards=[...body.querySelectorAll('.post-social-card')];
  assert.equal(cards.length,2);

  const [single,noImg]=cards;
  assert.equal(single.querySelectorAll('.post-social-image').length,1);
  assert.equal(single.querySelector('.post-social-media').dataset.carousel,undefined);
  assert.equal(single.querySelector('.post-social-media').dataset.swipeIgnore,undefined);
  assert.equal(single.querySelector('.post-social-dots'),null);
  assert.equal(single.querySelector('.post-social-author').textContent,'@natgeo');
  assert.equal(single.querySelector('.post-social-description').textContent,'Glacier calving at dawn.');

  assert.equal(noImg.querySelector('.post-social-media'),null);
  assert.equal(noImg.querySelector('.post-social-author').textContent,'Instagram');
  assert.equal(noImg.querySelector('.post-social-description').textContent,'View post on Instagram');
});

test('Bluesky embeds hydrate live post text, author, and swipeable photo albums in expanded and compact modes',async()=>{
  const requests=[];
  const mockFetch=async(url)=>{
    requests.push(url);
    return {
      ok:true,
      json:async()=>({
        thread:{
          post:{
            author:{displayName:'Cranksy',handle:'cranksy.bsky.social'},
            record:{text:'Scroll Bluesky with the Playdate crank!'},
            embed:{
              images:[
                {fullsize:'https://cdn.bsky.app/img/feed_fullsize/slide1.jpg',alt:'Playdate photo 1'},
                {fullsize:'https://cdn.bsky.app/img/feed_fullsize/slide2.jpg',alt:'Playdate photo 2'}
              ]
            }
          }
        }
      })
    };
  };

  // Expanded Bluesky embed (like The Verge article)
  const expanded=await createAppContext({fetchImpl:mockFetch,expandSocialEmbed:{bluesky:true,instagram:false}});
  const body=expanded.cleanHtml(`
    <blockquote class="bluesky-embed" data-bluesky-uri="at://did:plc:cranksy123/app.bsky.feed.post/3lbxyz123">
      <p lang="en">Scroll Bluesky with the Playdate crank!</p>
      &mdash; Cranksy (@cranksy.bsky.social) <a href="https://bsky.app/profile/did:plc:cranksy123/post/3lbxyz123">Dec 11, 2026</a>
    </blockquote>
    <blockquote class="instagram-media" data-instgrm-permalink="https://www.instagram.com/p/C8abc123/">
      <p><a href="https://www.instagram.com/p/C8abc123/">Compact Instagram caption</a></p>
      <p>A post shared by Jane Doe (@hikerjane)</p>
    </blockquote>
  `);
  expanded.hydrate(body);
  await flush();

  assert.equal(requests.length,1);
  assert.match(requests[0],/^https:\/\/public\.api\.bsky\.app\/xrpc\/app\.bsky\.feed\.getPostThread\?/);

  // Bluesky rendered expanded with hydrated 2-image swipeable carousel
  const bsky=body.querySelector('.post-social-card[data-provider="bluesky"]');
  assert.ok(bsky);
  assert.equal(bsky.querySelector('.post-social-author').textContent,'Cranksy@cranksy.bsky.social');
  assert.equal(bsky.querySelector('.post-social-description').textContent,'Scroll Bluesky with the Playdate crank!');
  assert.equal(bsky.querySelector('.post-social-media').dataset.carousel,'true');
  assert.equal(bsky.querySelector('.post-social-media').dataset.swipeIgnore,'true');
  assert.deepEqual([...bsky.querySelectorAll('.post-social-image')].map(img=>img.getAttribute('src')),[
    'https://cdn.bsky.app/img/feed_fullsize/slide1.jpg',
    'https://cdn.bsky.app/img/feed_fullsize/slide2.jpg'
  ]);

  // Meanwhile Instagram respected its per-network compact toggle in the same article
  const compactIg=body.querySelector('.post-video-link[data-provider="instagram"]');
  assert.ok(compactIg);
  assert.equal(compactIg.querySelector('.post-video-title').textContent,'Compact Instagram caption');
  assert.equal(compactIg.querySelector('.post-video-channel').textContent,'Jane Doe@hikerjane');

  // Compact Bluesky embed also hydrates thumbnail, description, and author
  const compact=await createAppContext({fetchImpl:mockFetch,expandSocialEmbed:{bluesky:false}});
  const compactBody=compact.cleanHtml('<iframe src="https://embed.bsky.app/embed/did:plc:cranksy123/app.bsky.feed.post/3lbxyz123"></iframe>');
  compact.hydrate(compactBody);
  await flush();
  const compactBsky=compactBody.querySelector('.post-video-link[data-provider="bluesky"]');
  assert.ok(compactBsky);
  assert.equal(compactBsky.querySelector('.post-video-thumbnail').getAttribute('src'),'https://cdn.bsky.app/img/feed_fullsize/slide1.jpg');
  assert.equal(compactBsky.querySelector('.post-video-thumbnail').hidden,false);
  assert.equal(compactBsky.querySelector('.post-video-title').textContent,'Scroll Bluesky with the Playdate crank!');
  assert.equal(compactBsky.querySelector('.post-video-channel').textContent,'Cranksy@cranksy.bsky.social');
});

test('bindSwipe ignores horizontal drags starting inside data-swipe-ignore album carousels',()=>{
  let started=false;
  const surface=new EventTarget();
  surface.ownerDocument=new EventTarget();
  const carouselChild={closest:selector=>selector.includes('[data-swipe-ignore]')?{}:null};
  gestures.bindSwipe(surface,{
    canStart:()=>true,
    onStart:()=>{started=true;},
    onMove:()=>{},
    onCancel:()=>{},
    onRelease:()=>{}
  });
  const start=new Event('touchstart');
  start.touches=[{identifier:1,clientX:200,clientY:200}];
  start.changedTouches=start.touches;
  Object.defineProperty(start,'target',{value:carouselChild});
  surface.dispatchEvent(start);
  assert.equal(started,false);
});

test('cleanArticleControls removes Material Icons ligatures like location_on and language without harming editorial italics',async()=>{
  const app=await createAppContext();
  const body=app.cleanHtml(`
    <h2>The Little Gay Pub</h2>
    <h4><i class="material-icons">location_on</i> 1100 P St., NW</h4>
    <h4><i>location_on</i> 900 F St., NW</h4>
    <h4><i>language</i> <a href="https://example.com">Website</a></h4>
    <p>The <i>language</i> of holiday design matters.</p>
  `);
  const headings=[...body.querySelectorAll('h4')].map(h=>h.textContent.trim());
  assert.deepEqual(headings,['1100 P St., NW','900 F St., NW','Website']);
  assert.equal(body.querySelector('p').textContent.trim(),'The language of holiday design matters.');
  assert.equal(body.querySelector('p i').textContent,'language');
});

test('YouTube extraction reads title/channel from Verge-style frames, figure attributes, and ignores generic placeholders',async()=>{
  const app=await createAppContext();
  assert.deepEqual(
    JSON.parse(JSON.stringify(app.run(`mediaDestination("https://music.youtube.com/watch?v=casgaAIJcSs")`))),
    {url:'https://www.youtube.com/watch?v=casgaAIJcSs',label:'Watch on YouTube',videoId:'casgaAIJcSs',provider:'youtube'}
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(app.run(`mediaDestination("https://www.youtube.com/v/casgaAIJcSs")`))),
    {url:'https://www.youtube.com/watch?v=casgaAIJcSs',label:'Watch on YouTube',videoId:'casgaAIJcSs',provider:'youtube'}
  );

  const body=app.cleanHtml(`
    <figure class="wp-block-embed is-type-video is-provider-youtube wp-block-embed-youtube"><div class="wp-block-embed__wrapper">
      <div><iframe title="The Weeknd, Michael McDonald, Justice “My Only Vice” &amp; “Starting From Zero” GTAVI - The Game Awards" src="https://www.youtube.com/embed/casgaAIJcSs?rel=0"></iframe></div>
    </div></figure>
    <figure data-title="Figure Title Fallback" data-author="Rockstar Games">
      <iframe title="YouTube" src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>
    </figure>
    <iframe aria-label="Aria Video Title" data-author-name="Aria Channel" src="https://www.youtube-nocookie.com/embed/jNQXAC9IVRw"></iframe>
    <figure data-provider="youtube" data-url="https://youtu.be/M7lc1UVf-VE" data-title="Declarative YouTube" data-channel="YouTube Developers"></figure>
    <iframe title="Video player" src="https://www.youtube.com/embed/aqz-KE-bpKQ"></iframe>
  `);
  const cards=[...body.querySelectorAll('.post-video-link')];
  assert.equal(cards.length,5);

  assert.equal(cards[0].querySelector('.post-video-title').textContent,'The Weeknd, Michael McDonald, Justice “My Only Vice” & “Starting From Zero” GTAVI - The Game Awards');
  assert.equal(cards[0].querySelector('.post-video-channel').textContent,'YouTube');

  assert.equal(cards[1].querySelector('.post-video-title').textContent,'Figure Title Fallback');
  assert.equal(cards[1].querySelector('.post-video-channel').textContent,'Rockstar Games');

  assert.equal(cards[2].querySelector('.post-video-title').textContent,'Aria Video Title');
  assert.equal(cards[2].querySelector('.post-video-channel').textContent,'Aria Channel');

  assert.equal(cards[3].querySelector('.post-video-title').textContent,'Declarative YouTube');
  assert.equal(cards[3].querySelector('.post-video-channel').textContent,'YouTube Developers');

  assert.equal(cards[4].querySelector('.post-video-title').textContent,'Watch on YouTube');
  assert.equal(cards[4].querySelector('.post-video-channel').textContent,'YouTube');
});

test('hydrateVideoLinks queries official YouTube oEmbed first, falls back to noembed, and retries after transient failure',async()=>{
  const requests=[];
  let attempt=0;
  const app=await createAppContext({
    fetchImpl:async(url)=>{
      requests.push(url);
      if(url.includes('casgaAIJcSs')){
        return {
          ok:true,
          json:async()=>({
            provider_name:'YouTube',
            title:'The Weeknd, Michael McDonald, Justice “My Only Vice” & “Starting From Zero” GTAVI - The Game Awards',
            author_name:'thegameawards'
          })
        };
      }
      if(url.includes('dQw4w9WgXcQ')){
        if(url.startsWith('https://www.youtube.com/oembed'))return {ok:false,status:403};
        return {
          ok:true,
          json:async()=>({
            provider_name:'YouTube',
            title:'Fallback Title via Noembed',
            author_name:'Fallback Channel'
          })
        };
      }
      if(url.includes('jNQXAC9IVRw')){
        attempt++;
        if(attempt<=2)return {ok:false,status:503};
        return {
          ok:true,
          json:async()=>({
            provider_name:'YouTube',
            title:'Recovered After Retry',
            author_name:'jawed'
          })
        };
      }
      return {ok:false,status:404};
    }
  });

  const body=app.cleanHtml(`
    <p>Rockstar just put out Grand Theft Auto VI: Original Score.</p>
    <p>[Media: https://www.youtube.com/watch?v=casgaAIJcSs]</p>
    <iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" title="YouTube video player"></iframe>
    <iframe src="https://www.youtube.com/embed/jNQXAC9IVRw"></iframe>
  `,'https://www.theverge.com/entertainment/1054765/ladies-and-gentlemen-the-weeknd','verge-quick');

  app.hydrate(body);
  await flush();

  const [vergeCard,fallbackCard,retryCard]=body.querySelectorAll('.post-video-link');
  assert.equal(vergeCard.querySelector('.post-video-title').textContent,'The Weeknd, Michael McDonald, Justice “My Only Vice” & “Starting From Zero” GTAVI - The Game Awards');
  assert.equal(vergeCard.querySelector('.post-video-channel').textContent,'thegameawards');

  assert.equal(fallbackCard.querySelector('.post-video-title').textContent,'Fallback Title via Noembed');
  assert.equal(fallbackCard.querySelector('.post-video-channel').textContent,'Fallback Channel');

  // Transient failure leaves placeholder intact and allows subsequent retry
  assert.equal(retryCard.querySelector('.post-video-title').textContent,'Watch on YouTube');
  assert.equal(retryCard.querySelector('.post-video-channel').textContent,'YouTube');

  assert.deepEqual(requests,[
    'https://www.youtube.com/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DcasgaAIJcSs&format=json',
    'https://www.youtube.com/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ&format=json',
    'https://www.youtube.com/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DjNQXAC9IVRw&format=json',
    'https://noembed.com/embed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ',
    'https://noembed.com/embed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DjNQXAC9IVRw'
  ]);

  // Retry succeeds on next hydration pass (e.g., returning online or foreground)
  app.hydrate(body);
  await flush();
  assert.equal(retryCard.querySelector('.post-video-title').textContent,'Recovered After Retry');
  assert.equal(retryCard.querySelector('.post-video-channel').textContent,'jawed');
});

test('Bluesky embeds work after class stripping, with [image or embed], URL-encoded DIDs, Media tags, and standalone links',async()=>{
  const app=await createAppContext();
  const body=app.cleanHtml(`
    <blockquote>
      <p>Playing with Cranksy on Playdate! <a href="https://bsky.app/profile/did%3Aplc%3Acranksy123/post/3lbxyz123">[image or embed]</a></p>
      &mdash; Cranksy (<a href="https://bsky.app/profile/did%3Aplc%3Acranksy123">@cranksy.bsky.social</a>)
      <a href="https://bsky.app/profile/did%3Aplc%3Acranksy123/post/3lbxyz123">December 11, 2026 at 10:00 AM</a>
    </blockquote>
    <p>[Media: https://bsky.app/profile/cranksy.bsky.social/post/3lbxyz456]</p>
    <p><a href="https://bsky.app/profile/cranksy.bsky.social/post/3lbxyz789">View post on Bluesky</a></p>
    <blockquote><p>As noted in <a href="https://bsky.app/profile/author.bsky.social/post/3quote">this thread</a>, normal editorial quotes stay blockquotes.</p></blockquote>
  `,'https://www.theverge.com/tech/1054764/cranksy-bluesky-mastodon-client-panic-playdate-crank-handheld','verge-quick');

  const cards=[...body.querySelectorAll('.post-social-card[data-provider="bluesky"]')];
  assert.equal(cards.length,3);

  assert.equal(cards[0].querySelector('.post-social-author').textContent,'Cranksy@cranksy.bsky.social');
  assert.equal(cards[0].querySelector('.post-social-description').textContent,'Playing with Cranksy on Playdate!');
  assert.equal(cards[0].querySelector('.post-social-footer').getAttribute('href'),'https://bsky.app/profile/did:plc:cranksy123/post/3lbxyz123');

  assert.equal(cards[1].querySelector('.post-social-footer').getAttribute('href'),'https://bsky.app/profile/cranksy.bsky.social/post/3lbxyz456');
  assert.equal(cards[2].querySelector('.post-social-footer').getAttribute('href'),'https://bsky.app/profile/cranksy.bsky.social/post/3lbxyz789');

  // Normal editorial blockquote mentioning a Bluesky link inline is preserved as a blockquote
  assert.equal(body.querySelectorAll('blockquote').length,1);
});

test('hydrateSocialEmbeds populates Instagram preview image and clean caption via LinkPeek when key is set, and falls back cleanly without one',async()=>{
  // Without a LinkPeek API key, no preview request is sent and native fallback remains
  const noKeyCalls=[];
  const noKeyApp=await createAppContext({fetchImpl:async url=>{noKeyCalls.push(url);return {ok:true,json:async()=>({})};}});
  const noKeyBody=noKeyApp.cleanHtml('<blockquote class="instagram-media" data-instgrm-permalink="https://www.instagram.com/p/NoKey123/"></blockquote>');
  noKeyApp.hydrate(noKeyBody);
  await flush();
  assert.equal(noKeyCalls.length,0);
  assert.equal(noKeyBody.querySelector('.post-social-media'),null);
  assert.equal(noKeyBody.querySelector('.post-social-description').textContent,'View post on Instagram');

  // With a LinkPeek API key, fetches /v1/preview?url=...&key=...
  const calls=[];
  const mockFetch=async url=>{
    calls.push(url);
    if(url.includes('TreePost123')){
      return {
        ok:true,
        json:async()=>({
          url:'https://www.instagram.com/p/TreePost123/',
          title:'Instagram',
          description:'1,234 likes, 56 comments - bigntoasty on December 10, 2026: &quot;The Red, White...and Blue Wave &#x2764;&#xfe0f; &#064;dito&quot;.',
          image:'https://scontent.cdninstagram.com/v/t51/tree.jpg?oh=abc&amp;oe=123',
          site_name:'Instagram'
        })
      };
    }
    if(url.includes('TitleAuthor456')){
      return {
        ok:true,
        json:async()=>({
          url:'https://www.instagram.com/p/TitleAuthor456/',
          title:'DC Trees on Instagram: "Holiday lights at the Wharf"',
          description:'',
          image:'https://scontent.cdninstagram.com/v/t51/wharf.jpg'
        })
      };
    }
    return {
      ok:true,
      json:async()=>({
        url:'https://www.instagram.com/p/LoginWall999/',
        title:'Login • Instagram',
        description:'Create an account or log in to Instagram - Share what you are into.',
        image:'https://static.cdninstagram.com/rsrc.php/v3/yI/r/VsNE-OHk_8a.png'
      })
    };
  };

  const app=await createAppContext({linkPeekKey:'lp_secret_123',fetchImpl:mockFetch});
  const body=app.cleanHtml(`
    <blockquote class="instagram-media" data-instgrm-permalink="https://www.instagram.com/bigntoasty/p/TreePost123/"></blockquote>
    <blockquote class="instagram-media" data-instgrm-permalink="https://www.instagram.com/p/TitleAuthor456/"></blockquote>
    <blockquote class="instagram-media" data-instgrm-permalink="https://www.instagram.com/p/LoginWall999/"></blockquote>
  `);
  app.hydrate(body);
  await flush();

  assert.equal(calls[0],'https://linkpeek-api.linkpeek.workers.dev/v1/preview?url=https%3A%2F%2Fwww.instagram.com%2Fp%2FTreePost123%2F&key=lp_secret_123');

  const [hydrated,fromTitle,loginWall]=body.querySelectorAll('.post-social-card[data-provider="instagram"]');
  assert.equal(hydrated.querySelector('.post-social-image').getAttribute('src'),'https://scontent.cdninstagram.com/v/t51/tree.jpg?oh=abc&oe=123');
  assert.equal(hydrated.querySelector('.post-social-author').textContent,'@bigntoasty');
  assert.equal(hydrated.querySelector('.post-social-description').textContent,'The Red, White...and Blue Wave ❤️ @dito');
  assert.doesNotMatch(hydrated.textContent,/likes|comments|&quot;|&#/i);

  assert.equal(fromTitle.querySelector('.post-social-image').getAttribute('src'),'https://scontent.cdninstagram.com/v/t51/wharf.jpg');
  assert.equal(fromTitle.querySelector('.post-social-author').textContent,'DC Trees');
  assert.equal(fromTitle.querySelector('.post-social-description').textContent,'Holiday lights at the Wharf');

  // Login-wall / generic logo response is ignored cleanly
  assert.equal(loginWall.querySelector('.post-social-media'),null);
  assert.equal(loginWall.querySelector('.post-social-description').textContent,'View post on Instagram');
});



test('Verge-style iframely Bluesky embeds (empty link inside wrapper figure) become a single social card',async()=>{
  const app=await createAppContext({fetchImpl:async()=>({ok:false})});
  const body=app.cleanHtml(`
    <p>Cranksy is a new Bluesky client.</p>
    <figure class="wp-block-embed is-provider-bluesky-social"><div class="wp-block-embed__wrapper">
      <div class="iframely-embed"><div class="iframely-responsive" style="padding-bottom: 56.25%;"><a href="https://bsky.app/profile/ricobeck.bsky.social/post/3n46t7bk7es2q" data-iframely-url="https://iframely.net/api/iframe?url=x"></a></div></div>
      <script async src="//iframely.net/embed.js"></script>
    </div></figure>
    <p>After.</p>
  `);
  const cards=body.querySelectorAll('.post-social-card[data-provider="bluesky"],.post-video-link[data-social-embed="true"]');
  assert.equal(cards.length,1);
  assert.equal(body.querySelectorAll('figure').length,1);
  assert.equal(Boolean(body.querySelector('.iframely-embed')),false);
  assert.equal(cards[0].querySelector('.post-social-footer').getAttribute('href'),'https://bsky.app/profile/ricobeck.bsky.social/post/3n46t7bk7es2q');
});

test('social embeds flag video, GIF, reel, and multi-photo media in expanded and compact cards',async()=>{
  const requests=[];
  const app=await createAppContext({
    expandSocialEmbed:{bluesky:true,mastodon:false},
    fetchImpl:async url=>{
      requests.push(url);
      if(url.includes('bsky.app')){
        return {ok:true,json:async()=>({thread:{post:{author:{handle:'a.bsky.social',displayName:'A'},record:{text:'Clip'},embed:{$type:'app.bsky.embed.video#view',thumbnail:'https://video.bsky.app/thumb.jpg',playlist:'https://video.bsky.app/p.m3u8'}}}})};
      }
      return {ok:true,json:async()=>({account:{acct:'m@mastodon.social',display_name:'M'},content:'<p>Loop</p>',media_attachments:[{type:'gifv',preview_url:'https://files.example/loop.png'},{type:'image',url:'https://files.example/two.jpg'}]})};
    }
  });
  const body=app.cleanHtml(`
    <blockquote class="bluesky-embed" data-bluesky-uri="at://did:plc:abc123/app.bsky.feed.post/3lvideo"><p>Clip</p></blockquote>
    <blockquote class="mastodon-embed" data-url="https://mastodon.social/@panic/113456789012345678"></blockquote>
  `);
  app.hydrate(body);
  await flush();
  const bsky=body.querySelector('.post-social-card[data-provider="bluesky"]');
  assert.equal(bsky.querySelector('.post-social-slide').dataset.media,'video');
  assert.equal(Boolean(bsky.querySelector('.post-social-kind')),true);
  const masto=body.querySelector('[data-provider="mastodon"]');
  assert.equal(masto.querySelector('.post-video-kind').textContent,'GIF');
  assert.equal(requests.length,2);
});

test('Instagram reel URLs and multi-photo albums are labelled in cards',async()=>{
  const app=await createAppContext({fetchImpl:async()=>({ok:false})});
  const body=app.cleanHtml('<blockquote class="instagram-media" data-instgrm-permalink="https://www.instagram.com/reel/Cabc123/"><a href="https://www.instagram.com/reel/Cabc123/"><img src="https://scontent.cdninstagram.com/r.jpg" width="640" height="640"></a></blockquote>');
  const card=body.querySelector('.post-social-card[data-provider="instagram"]');
  assert.equal(card.querySelector('.post-social-slide').dataset.media,'video');
});

test('play button vs no play button works across Instagram, X/Twitter, Threads, Bluesky GIFs, and inline video posters',async()=>{
  const app=await createAppContext({
    linkPeekKey:'lp_key_1',
    fetchImpl:async url=>{
      if(url.includes('IgVideo1')){
        return {ok:true,json:async()=>({url:'https://www.instagram.com/p/IgVideo1/',type:'video.other',description:'Clip',image:'https://scontent.cdninstagram.com/v/vid.jpg'})};
      }
      if(url.includes('IgPhoto2')){
        return {ok:true,json:async()=>({url:'https://www.instagram.com/p/IgPhoto2/',type:'article',description:'Still',image:'https://scontent.cdninstagram.com/v/still.jpg'})};
      }
      if(url.includes('api.fxtwitter.com/status/111111')){
        return {ok:true,json:async()=>({code:200,tweet:{url:'https://x.com/user/status/111111',id:'111111',text:'X vid',author:{name:'User',screen_name:'user'},media:{all:[{type:'video',thumbnail_url:'https://pbs.twimg.com/ext_tw_video_thumb/111111/pu/img/frame.jpg'}]}}})};
      }
      if(url.includes('api.fxtwitter.com/status/222222')){
        return {ok:true,json:async()=>({code:200,tweet:{url:'https://x.com/user/status/222222',id:'222222',text:'X gif',author:{name:'User',screen_name:'user'},media:{all:[{type:'gif',thumbnail_url:'https://pbs.twimg.com/tweet_video_thumb/abc.jpg'}]}}})};
      }
      if(url.includes('api.fxtwitter.com/status/333333')){
        return {ok:true,json:async()=>({code:200,tweet:{url:'https://x.com/user/status/333333',id:'333333',text:'X photo',author:{name:'User',screen_name:'user'},media:{all:[{type:'photo',url:'https://pbs.twimg.com/media/photo.jpg'}]}}})};
      }
      if(url.includes('ThreadsVid')){
        return {ok:true,json:async()=>({url:'https://www.threads.net/@u/post/ThreadsVid',type:'video',description:'Threads clip',image:'https://scontent.cdninstagram.com/t/clip.jpg'})};
      }
      if(url.includes('3lgif')){
        return {ok:true,json:async()=>({thread:{post:{author:{handle:'g.bsky.social'},record:{text:'Gif'},embed:{external:{uri:'https://media.tenor.com/abc/fun.gif',thumb:'https://cdn.bsky.app/img/feed_thumbnail/plain/gif.jpeg',title:'fun'}}}}})};
      }
      return {ok:true,json:async()=>({thread:{post:{author:{handle:'l.bsky.social'},record:{text:'Link'},embed:{external:{uri:'https://example.com/article',thumb:'https://cdn.bsky.app/img/feed_thumbnail/plain/link.jpeg',title:'Article'}}}}})};
    }
  });
  const body=app.cleanHtml(`
    <blockquote class="instagram-media" data-instgrm-permalink="https://www.instagram.com/p/IgVideo1/"></blockquote>
    <blockquote class="instagram-media" data-instgrm-permalink="https://www.instagram.com/p/IgPhoto2/"></blockquote>
    <blockquote class="twitter-tweet"><a href="https://x.com/user/status/111111">https://x.com/user/status/111111</a></blockquote>
    <blockquote class="twitter-tweet"><a href="https://x.com/user/status/222222">https://x.com/user/status/222222</a></blockquote>
    <blockquote class="twitter-tweet"><a href="https://x.com/user/status/333333">https://x.com/user/status/333333</a></blockquote>
    <blockquote class="text-post-media" data-url="https://www.threads.net/@u/post/ThreadsVid"></blockquote>
    <blockquote class="bluesky-embed" data-bluesky-uri="at://did:plc:g/app.bsky.feed.post/3lgif"></blockquote>
    <blockquote class="bluesky-embed" data-bluesky-uri="at://did:plc:l/app.bsky.feed.post/3llink"></blockquote>
    <blockquote class="twitter-tweet"><video poster="https://pbs.twimg.com/ext_tw_video_thumb/9/frame.jpg"></video><p>Inline vid</p><a href="https://x.com/user/status/999999">Dec 12, 2026</a></blockquote>
  `);
  app.hydrate(body);
  await flush();

  const cards=[...body.querySelectorAll('.post-social-card')];
  assert.equal(cards.length,9);
  assert.equal(cards[0].querySelector('.post-social-slide').dataset.media,'video');
  assert.equal(cards[1].querySelector('.post-social-slide').dataset.media,undefined);
  assert.equal(cards[1].querySelector('.post-social-kind'),null);
  assert.equal(cards[2].querySelector('.post-social-slide').dataset.media,'video');
  assert.equal(cards[3].querySelector('.post-social-slide').dataset.media,'gif');
  assert.equal(cards[4].querySelector('.post-social-slide').dataset.media,undefined);
  assert.equal(cards[5].querySelector('.post-social-slide').dataset.media,'video');
  assert.equal(cards[6].querySelector('.post-social-slide').dataset.media,'gif');
  assert.equal(cards[7].querySelector('.post-social-slide').dataset.media,undefined);
  assert.equal(cards[8].querySelector('.post-social-slide').dataset.media,'video');
  // Tapping media in both hydrated and inline embeds opens the post link directly
  assert.equal(cards[0].querySelector('.post-social-slide').tagName,'A');
  assert.equal(cards[0].querySelector('.post-social-slide').getAttribute('href'),'https://www.instagram.com/p/IgVideo1/');
  assert.equal(cards[0].querySelector('.post-social-slide').getAttribute('target'),'_self');
  assert.equal(cards[8].querySelector('.post-social-slide').tagName,'A');
  assert.equal(cards[8].querySelector('.post-social-slide').getAttribute('href'),'https://x.com/user/status/999999');
});

test('Bluesky quote-reply posts (recordWithMedia#view) show both reply image and quoted post, and deduplicate existing RSS images',async()=>{
  const payload={
    thread:{
      post:{
        author:{handle:'discontinuedfoods.bsky.social',displayName:'Discontinued Foods'},
        record:{text:''},
        embed:{
          $type:'app.bsky.embed.recordWithMedia#view',
          media:{
            $type:'app.bsky.embed.images#view',
            images:[{fullsize:'https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:xav3/bafkreiegh7qlvauqj5c56bfqutwd3jezifssbskfs7bsu6d7jq6qyf5k6u',alt:'Reply image'}]
          },
          record:{
            record:{
              $type:'app.bsky.embed.record#viewRecord',
              uri:'at://did:plc:pfuwnava4i7xpbx6khgyflyv/app.bsky.feed.post/3n4ql5mc62c2j',
              author:{handle:'scissors.myatproto.social',displayName:'Scissors'},
              value:{text:'excuse me what are we doing example.com/mac',facets:[{index:{byteStart:28,byteEnd:43},features:[{$type:'app.bsky.richtext.facet#link',uri:'https://example.com/mac-and-cheese'}]}]},
              embeds:[{
                $type:'app.bsky.embed.images#view',
                images:[{fullsize:'https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:pfuwnava4i7xpbx6khgyflyv/bafkreiejtzyzfgt5kyjy5aenr7n346zmchyrikne3uvyowiigya5ftxpt4',alt:'Kraft Mac & Cheese Cinnamon Roll flavor'}]
              }]
            }
          }
        }
      }
    }
  };
  const app=await createAppContext({fetchImpl:async()=>({ok:true,json:async()=>payload})});

  // 1. Embedded Bluesky quote post shows BOTH reply image and nested quoted post with its image
  const embedBody=app.cleanHtml('<blockquote class="bluesky-embed" data-bluesky-uri="at://did:plc:xav3/app.bsky.feed.post/3n4qnyu5ris26"></blockquote>');
  app.hydrate(embedBody);
  await flush();
  const card=embedBody.querySelector('.post-social-card[data-provider="bluesky"]');
  assert.equal(card.querySelector(':scope > .post-social-media .post-social-image').getAttribute('src'),'https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:xav3/bafkreiegh7qlvauqj5c56bfqutwd3jezifssbskfs7bsu6d7jq6qyf5k6u');
  const quote=card.querySelector('.post-social-quote');
  assert.ok(quote);
  assert.equal(quote.querySelector('.post-social-quote-author').textContent,'Scissors@scissors.myatproto.social');
  assert.equal(quote.querySelector('.post-social-quote-text').textContent,'excuse me what are we doing example.com/mac');
  assert.equal(quote.querySelector('.post-social-inline-link').getAttribute('href'),'https://example.com/mac-and-cheese');
  assert.equal(quote.querySelector('.post-social-image').getAttribute('src'),'https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:pfuwnava4i7xpbx6khgyflyv/bafkreiejtzyzfgt5kyjy5aenr7n346zmchyrikne3uvyowiigya5ftxpt4');
  assert.equal(quote.querySelector('.post-social-quote-author').getAttribute('href'),'https://bsky.app/profile/scissors.myatproto.social/post/3n4ql5mc62c2j');

  // 2. Bluesky RSS story with [contains quote post or other embedded content] and an already-rendered quoted image
  //    hydrates the missing reply image while deduplicating the already-rendered quoted image
  const rssBody=app.cleanHtml(
    '<p><img src="https://cdn.bsky.app/img/feed_thumbnail/plain/did:plc:pfuwnava4i7xpbx6khgyflyv/bafkreiejtzyzfgt5kyjy5aenr7n346zmchyrikne3uvyowiigya5ftxpt4"></p><p>[contains quote post or other embedded content]</p>',
    'https://bsky.app/profile/discontinuedfoods.bsky.social/post/3n4qnyu5ris26',
    'bluesky-post'
  );
  app.hydrate(rssBody);
  await flush();
  const rssCard=rssBody.querySelector('.post-social-card[data-provider="bluesky"]');
  assert.ok(rssCard);
  assert.equal(rssCard.querySelector(':scope > .post-social-media .post-social-image').getAttribute('src'),'https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:xav3/bafkreiegh7qlvauqj5c56bfqutwd3jezifssbskfs7bsu6d7jq6qyf5k6u');
  assert.equal(Boolean(rssCard.querySelector('.post-social-quote .post-social-media')),false);
  assert.equal(rssCard.querySelector('.post-social-quote-text').textContent,'excuse me what are we doing example.com/mac');
});

test('Twitter/X iframe embeds hydrate full tweet + quoted tweet via FxTwitter and retry cleanly after transient failure',async()=>{
  let attempts=0;
  const calls=[];
  const app=await createAppContext({
    fetchImpl:async url=>{
      calls.push(url);
      if(url.includes('/status/2001')){
        attempts++;
        if(attempts===1)return {ok:false};
        return {
          ok:true,
          json:async()=>({
            code:200,
            tweet:{
              url:'https://x.com/alice/status/2001',
              text:'Look at this reply clip',
              author:{name:'Alice',screen_name:'alice'},
              media:{all:[{type:'video',thumbnail_url:'https://pbs.twimg.com/ext_tw_video_thumb/2001/frame.jpg'}]},
              quote:{
                url:'https://x.com/bob/status/1999',
                text:'Original quoted tweet https://example.com/story.',
                author:{name:'Bob',screen_name:'bob'},
                media:{photos:[{type:'photo',url:'https://pbs.twimg.com/media/bobphoto.jpg',altText:'Bob photo'}]}
              }
            }
          })
        };
      }
      return {ok:false};
    }
  });

  const body=app.cleanHtml(`
    <iframe src="https://platform.twitter.com/embed/Tweet.html?id=2001&theme=dark"></iframe>
    <iframe src="https://twitframe.com/show?url=https%3A%2F%2Ftwitter.com%2Fcharlie%2Fstatus%2F2002"></iframe>
  `);
  const cards=[...body.querySelectorAll('.post-social-card[data-provider="twitter"]')];
  assert.equal(cards.length,2);
  assert.equal(cards[1].querySelector('.post-social-footer').getAttribute('href'),'https://x.com/charlie/status/2002');

  // First hydration fails transiently -> card stays clean and is cleared for retry
  app.hydrate(body);
  await flush();
  assert.equal(cards[0].querySelector('.post-social-media'),null);

  // Second hydration retries and populates outer video + nested quoted tweet
  app.hydrate(body);
  await flush();
  assert.equal(calls.filter(u=>u.includes('api.fxtwitter.com/status/2001')).length,2);
  assert.equal(cards[0].querySelector('.post-social-author').textContent,'Alice@alice');
  assert.equal(cards[0].querySelector('.post-social-description').textContent,'Look at this reply clip');
  assert.equal(cards[0].querySelector('.post-social-footer').getAttribute('href'),'https://x.com/alice/status/2001');
  assert.equal(cards[0].querySelector(':scope > .post-social-media .post-social-slide').dataset.media,'video');
  const quote=cards[0].querySelector('.post-social-quote');
  assert.ok(quote);
  assert.equal(quote.querySelector('.post-social-quote-author').textContent,'Bob@bob');
  assert.equal(quote.querySelector('.post-social-quote-text').textContent,'Original quoted tweet https://example.com/story.');
  assert.equal(quote.querySelector('.post-social-inline-link').getAttribute('href'),'https://example.com/story');
  assert.equal(quote.querySelector('.post-social-image').getAttribute('src'),'https://pbs.twimg.com/media/bobphoto.jpg');
  assert.equal(quote.querySelector('.post-social-quote-author').getAttribute('href'),'https://x.com/bob/status/1999');
});

test('X text-only posts exclude author profile avatars so no black square image is rendered',async()=>{
  const app=await createAppContext({fetchImpl:async()=>({ok:false})});
  const body=app.cleanHtml(`
    <blockquote class="twitter-tweet">
      <img src="https://pbs.twimg.com/profile_images/652769518075248640/black_400x400.jpg" width="400" height="400">
      <p>Unused account status with no post image.</p>
      <a href="https://x.com/House_Owner/status/652769518075248640">Oct 10, 2015</a>
    </blockquote>
  `);
  const card=body.querySelector('.post-social-card[data-provider="twitter"]');
  assert.ok(card);
  assert.equal(card.querySelector('.post-social-image'),null);
  assert.match(card.textContent,/Unused account status/);
});

test('Bluesky RSS quote replies convert [contains quote post] into an embedded post card with quoted media',async()=>{
  const requests=[];
  const app=await createAppContext({
    fetchImpl:async url=>{
      requests.push(url);
      return {
        ok:true,
        json:async()=>({
          thread:{
            post:{
              uri:'at://did:plc:parent/app.bsky.feed.post/3n4lubejolc2j',
              author:{handle:'discontinuedfoods.bsky.social',displayName:'Discontinued Foods'},
              record:{text:'Remember these?'},
              embed:{
                record:{
                  uri:'at://did:plc:quoted99/app.bsky.feed.post/3quote777',
                  author:{handle:'retro.bsky.social',displayName:'Retro Snacks'},
                  value:{text:'Original soda can from 1998.'},
                  embeds:[{
                    images:[{fullsize:'https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:quoted99/soda.jpeg',alt:'1998 soda can'}]
                  }]
                }
              }
            }
          }
        })
      };
    }
  });
  const body=app.cleanHtml(
    '<p>Remember these?</p><p>[contains quote post or other embedded content]</p>',
    'https://bsky.app/profile/discontinuedfoods.bsky.social/post/3n4lubejolc2j',
    'bluesky-post'
  );
  const card=body.querySelector('.post-social-card[data-provider="bluesky"]');
  assert.ok(card);
  app.hydrate(body);
  await flush();

  assert.equal(requests.length,1);
  assert.match(requests[0],/getPostThread\?uri=.*discontinuedfoods/);
  assert.equal(card.querySelector('.post-social-author').textContent,'Retro Snacks@retro.bsky.social');
  assert.equal(card.querySelector('.post-social-description').textContent,'Original soda can from 1998.');
  const img=card.querySelector('.post-social-image');
  assert.equal(img?.getAttribute('src'),'https://cdn.bsky.app/img/feed_fullsize/plain/did:plc:quoted99/soda.jpeg');
  assert.equal(card.querySelector('.post-social-footer').getAttribute('href'),'https://bsky.app/profile/retro.bsky.social/post/3quote777');
});

test('social embeds unwrap nested shells for full width, show a retry button on failure, and record LinkPeek calls',async()=>{
  let attempt=0;
  const usageCalls=[];
  const app=await createAppContext({
    linkPeekKey:'lp_key_live',
    fetchImpl:async()=>{
      attempt++;
      if(attempt===1)return {ok:false,status:502};
      return {
        ok:true,
        headers:new Map([['X-RateLimit-Limit','100'],['X-RateLimit-Remaining','94']]),
        json:async()=>({
          url:'https://www.instagram.com/p/Motor123/',
          author:'Moto',
          description:'Wide fold launch photo',
          image:'https://scontent.cdninstagram.com/moto.jpg'
        })
      };
    }
  });
  app.run(`settings.recordLinkPeekUsage=(entry)=>{globalThis.__usageCalls=(globalThis.__usageCalls||[]);globalThis.__usageCalls.push(entry);};`);
  const body=app.cleanHtml('<figure><div class="embed-wrap"><blockquote class="instagram-media" data-instgrm-permalink="https://www.instagram.com/p/Motor123/"></blockquote></div></figure>');
  assert.equal(body.children.length,1,'wrapper figure and div are unwrapped');
  const card=body.firstElementChild;
  assert.equal(card.className,'post-social-card');
  const retry=card.querySelector('.post-social-retry');
  assert.ok(retry);
  assert.equal(retry.hidden,true);

  app.hydrate(body);
  await flush();
  assert.equal(card.dataset.socialFailed,'true');
  assert.equal(retry.hidden,false,'retry button becomes visible after failed social hydration');

  const clickEv=retry.ownerDocument.createEvent('Event');
  clickEv.initEvent('click',false,true);
  retry.dispatchEvent(clickEv);
  await flush();
  assert.equal(card.dataset.socialFailed,undefined);
  assert.equal(retry.hidden,true);
  assert.equal(card.querySelector('.post-social-image')?.getAttribute('src'),'https://scontent.cdninstagram.com/moto.jpg');
  const recorded=JSON.parse(app.run('JSON.stringify(globalThis.__usageCalls)'));
  usageCalls.push(...recorded);
  assert.deepEqual(usageCalls,[
    {increment:true},
    {increment:true},
    {limit:'100',remaining:'94'}
  ]);
});

test('hydrated social quotes are persisted in localStorage and render offline without network calls',async()=>{
  const store=new Map();
  const storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
  let fetches=0;
  const app1=await createAppContext({
    storage,
    fetchImpl:async()=>{
      fetches++;
      return {
        ok:true,
        json:async()=>({
          code:200,
          tweet:{
            url:'https://x.com/alice/status/9001',
            text:'Cached outer tweet',
            author:{name:'Alice',screen_name:'alice'},
            quote:{url:'https://x.com/bob/status/9000',text:'Cached quote https://example.com/cached',author:{name:'Bob',screen_name:'bob'}}
          }
        })
      };
    }
  });
  const liveBody1=app1.cleanHtml('<blockquote class="twitter-tweet"><a href="https://x.com/alice/status/9001">https://x.com/alice/status/9001</a></blockquote>');
  app1.hydrate(liveBody1);
  await flush();
  assert.equal(fetches,1);
  assert.equal(liveBody1.querySelector('.post-social-quote-text').textContent,'Cached quote https://example.com/cached');
  assert.ok(store.has('fieldnotes.socialCache'));

  // A brand-new offline session restores the cached quote with zero network requests
  const app2=await createAppContext({
    storage,
    online:false,
    fetchImpl:async()=>{throw new Error('should not fetch offline when cached');}
  });
  const liveBody2=app2.cleanHtml('<blockquote class="twitter-tweet"><a href="https://x.com/alice/status/9001">https://x.com/alice/status/9001</a></blockquote>');
  app2.hydrate(liveBody2);
  // Cached quote is applied synchronously before any microtask flush (no pop-in on card load)
  assert.equal(liveBody2.querySelector('.post-social-quote-text').textContent,'Cached quote https://example.com/cached');
  await flush();
  assert.equal(fetches,1);
  assert.equal(liveBody2.querySelector('.post-social-quote-text').textContent,'Cached quote https://example.com/cached');
  assert.equal(liveBody2.querySelector('.post-social-inline-link').getAttribute('href'),'https://example.com/cached');
});

test('cleanArticleControls removes repetitive Flickr and syndicated "posted a photo:" prefixes without harming editorial prose',async()=>{
  const app=await createAppContext({fetchImpl:async()=>({ok:false})});

  // Standard Flickr RSS block prefix
  const flickr=app.cleanHtml(`
    <p><a href="https://www.flickr.com/people/nasa2explore/">NASA Johnson</a> posted a photo:</p>
    <p><a href="https://www.flickr.com/photos/nasa2explore/55682365356/" title="Launch"><img src="https://live.staticflickr.com/65535/55682365356_b79b5fc0b8_b.jpg" alt="Launch"></a></p>
    <p>Liftoff from Kennedy Space Center.</p>
  `,'https://www.flickr.com/photos/nasa2explore/55682365356/');
  assert.doesNotMatch(flickr.textContent,/posted a photo:/i);
  assert.ok(flickr.querySelector('img'));
  assert.match(flickr.textContent,/Liftoff from Kennedy Space Center/);

  // Inline prefix before <br><img>
  const inline=app.cleanHtml(`
    <p><a href="https://example.com/u/jane">Jane Doe</a> shared 3 photos:<br><img src="https://example.com/1.jpg" alt="One"></p>
  `,'https://example.com/post/1');
  assert.doesNotMatch(inline.textContent,/shared 3 photos:/i);
  assert.ok(inline.querySelector('img'));

  // Editorial sentence mentioning "posted a photo" is preserved
  const editorial=app.cleanHtml(`
    <p>Yesterday NASA Johnson posted a photo of the moon.</p>
    <p><img src="https://example.com/moon.jpg" alt="Moon"></p>
  `,'https://example.com/article');
  assert.match(editorial.textContent,/Yesterday NASA Johnson posted a photo of the moon\./);
});

test('inline X embeds render quoted tweets from FxTwitter without a LinkPeek key and fall back to LinkPeek when FxTwitter fails',async()=>{
  const requests=[];
  const app=await createAppContext({
    fetchImpl:async url=>{
      requests.push(url);
      return {
        ok:true,
        json:async()=>({
          code:200,
          tweet:{
            url:'https://x.com/outer/status/777111',
            id:'777111',
            text:'Look at this chart.',
            author:{name:'Outer Author',screen_name:'outer'},
            media:{all:[]},
            quote:{
              url:'https://x.com/quoted/status/888222',
              id:'888222',
              text:'Original post with chart image.',
              author:{name:'Quoted Author',screen_name:'quoted'},
              media:{all:[{type:'photo',url:'https://pbs.twimg.com/media/quoted-chart.jpg',altText:'Chart'}]}
            }
          }
        })
      };
    }
  });
  const body=app.cleanHtml('<blockquote class="twitter-tweet"><p>Look at this chart.</p><a href="https://x.com/outer/status/777111">Dec 15, 2026</a></blockquote>');
  app.hydrate(body);
  await flush();

  assert.deepEqual(requests,['https://api.fxtwitter.com/status/777111']);
  const card=body.querySelector('.post-social-card[data-provider="twitter"]');
  assert.equal(card.querySelector('.post-social-footer .post-social-author').textContent,'Outer Author@outer');
  assert.equal(card.querySelector('.post-social-footer .post-social-description').textContent,'Look at this chart.');
  const quote=card.querySelector('.post-social-quote');
  assert.ok(quote,'quoted tweet box is rendered underneath outer footer');
  assert.equal(card.querySelector('.post-social-footer').nextElementSibling,quote);
  assert.equal(quote.querySelector('.post-social-quote-author').textContent,'Quoted Author@quoted');
  assert.equal(quote.querySelector('.post-social-quote-text').textContent,'Original post with chart image.');
  assert.equal(quote.querySelector('.post-social-quote-author').getAttribute('href'),'https://x.com/quoted/status/888222');
  assert.equal(quote.querySelector('.post-social-image')?.getAttribute('src'),'https://pbs.twimg.com/media/quoted-chart.jpg');

  // When FxTwitter fails and a LinkPeek key exists, falls back to LinkPeek without forwarding empty/null rate headers
  const fbRequests=[];
  const fbApp=await createAppContext({
    linkPeekKey:'lp_fallback',
    fetchImpl:async url=>{
      fbRequests.push(url);
      if(url.includes('api.fxtwitter.com'))return {ok:false,status:503};
      return {
        ok:true,
        headers:new Map([['X-RateLimit-Limit','100'],['X-RateLimit-Remaining',''],['X-RateLimit-Reset','1799999999']]),
        json:async()=>({url:'https://x.com/user/status/444555',description:'Fallback tweet text',image:'https://pbs.twimg.com/media/fb.jpg'})
      };
    }
  });
  fbApp.run('settings.recordLinkPeekUsage=(entry)=>{globalThis.__fbUsage=(globalThis.__fbUsage||[]);globalThis.__fbUsage.push(entry);};');
  const fbBody=fbApp.cleanHtml('<blockquote class="twitter-tweet"><a href="https://x.com/user/status/444555">https://x.com/user/status/444555</a></blockquote>');
  fbApp.hydrate(fbBody);
  await flush();
  assert.equal(fbRequests.length,2);
  assert.match(fbRequests[0],/api\.fxtwitter\.com\/status\/444555/);
  assert.match(fbRequests[1],/linkpeek-api\.linkpeek\.workers\.dev\/v1\/preview/);
  assert.equal(fbBody.querySelector('.post-social-description').textContent,'Fallback tweet text');
  assert.equal(fbBody.querySelector('.post-social-image')?.getAttribute('src'),'https://pbs.twimg.com/media/fb.jpg');
  const fbUsage=JSON.parse(fbApp.run('JSON.stringify(globalThis.__fbUsage)'));
  assert.deepEqual(fbUsage,[{increment:true},{limit:'100',reset:'1799999999'}]);
});

test('direct X RSS quote-reply stories append quoted tweet card underneath and Bluesky quote embeds nest .post-social-quote',async()=>{
  const requests=[];
  const app=await createAppContext({
    fetchImpl:async url=>{
      requests.push(url);
      if(url.includes('api.fxtwitter.com/status/555999')){
        return {
          ok:true,
          json:async()=>({
            code:200,
            tweet:{
              url:'https://x.com/replyauthor/status/555999',
              id:'555999',
              text:'Reply commentary',
              author:{name:'Reply Author',screen_name:'replyauthor'},
              quote:{
                url:'https://x.com/orig/status/123000',
                id:'123000',
                text:'Quoted source tweet.',
                author:{name:'Original Account',screen_name:'orig'},
                media:{all:[{type:'photo',url:'https://pbs.twimg.com/media/source-pic.jpg'}]}
              }
            }
          })
        };
      }
      return {
        ok:true,
        json:async()=>({
          thread:{
            post:{
              uri:'at://did:plc:parent2/app.bsky.feed.post/3outer',
              author:{handle:'outer.bsky.social',displayName:'Outer'},
              record:{text:'Outer Bluesky commentary'},
              embed:{
                images:[{fullsize:'https://cdn.bsky.app/img/outer.jpg',alt:'Outer image'}],
                record:{
                  uri:'at://did:plc:quoted2/app.bsky.feed.post/3inner',
                  author:{handle:'inner.bsky.social',displayName:'Inner'},
                  value:{text:'Inner quoted Bluesky post'},
                  embeds:[{images:[{fullsize:'https://cdn.bsky.app/img/inner.jpg',alt:'Inner image'}]}]
                }
              }
            }
          }
        })
      };
    }
  });

  const xStory={
    story_hash:'1:555999',
    story_feed_id:'1',
    story_permalink:'https://x.com/replyauthor/status/555999',
    story_content:'<p>Reply commentary from RSS</p>'
  };
  const storyBody=app.renderStory(xStory);
  await flush();
  assert.equal(requests.length,1);
  const quotedCard=storyBody.querySelector('.post-social-card[data-provider="twitter"][data-quoted-tweet="true"]');
  assert.ok(quotedCard,'direct X RSS quote reply appends quoted tweet card below body');
  assert.equal(quotedCard.querySelector('.post-social-author').textContent,'Original Account@orig');
  assert.equal(quotedCard.querySelector('.post-social-description').textContent,'Quoted source tweet.');
  assert.equal(quotedCard.querySelector('.post-social-image')?.getAttribute('src'),'https://pbs.twimg.com/media/source-pic.jpg');
  // Re-hydrating does not append a duplicate quoted tweet card
  app.hydrate(storyBody);
  await flush();
  assert.equal(storyBody.querySelectorAll('.post-social-card[data-quoted-tweet="true"]').length,1);

  const bskyBody=app.cleanHtml('<blockquote class="bluesky-embed" data-bluesky-uri="at://did:plc:parent2/app.bsky.feed.post/3outer"></blockquote>');
  app.hydrate(bskyBody);
  await flush();
  const bskyCard=bskyBody.querySelector('.post-social-card[data-provider="bluesky"]');
  assert.equal(bskyCard.querySelector('.post-social-footer .post-social-description').textContent,'Outer Bluesky commentary');
  assert.equal(bskyCard.querySelector('.post-social-media .post-social-image')?.getAttribute('src'),'https://cdn.bsky.app/img/outer.jpg');
  const bskyQuote=bskyCard.querySelector('.post-social-quote');
  assert.ok(bskyQuote,'inline Bluesky post populates nested .post-social-quote');
  assert.equal(bskyQuote.querySelector('.post-social-quote-author').textContent,'Inner@inner.bsky.social');
  assert.equal(bskyQuote.querySelector('.post-social-quote-text').textContent,'Inner quoted Bluesky post');
  assert.equal(bskyQuote.querySelector('.post-social-image')?.getAttribute('src'),'https://cdn.bsky.app/img/inner.jpg');
});

test('Bluesky self-threads show 1/2 badge and author continuation replies on both embedded cards and direct RSS stories',async()=>{
  const requests=[];
  const app=await createAppContext({
    fetchImpl:async url=>{
      requests.push(String(url));
      return {
        ok:true,
        json:async()=>({
          thread:{
            post:{
              uri:'at://did:plc:foods/app.bsky.feed.post/3n5qrvf3bc222',
              author:{did:'did:plc:foods',handle:'discontinuedfoods.bsky.social',displayName:'Discontinued Foods'},
              record:{text:'Part one of the snack history.'}
            },
            replies:[
              {
                post:{
                  uri:'at://did:plc:other/app.bsky.feed.post/3other',
                  author:{did:'did:plc:other',handle:'someoneelse.bsky.social',displayName:'Someone Else'},
                  record:{text:'Unrelated reply from another account.'}
                }
              },
              {
                post:{
                  uri:'at://did:plc:foods/app.bsky.feed.post/3n5qrvf3bc223',
                  author:{did:'did:plc:foods',handle:'discontinuedfoods.bsky.social',displayName:'Discontinued Foods'},
                  record:{text:'Part two with the rest of the story.'},
                  embed:{images:[{fullsize:'https://cdn.bsky.app/img/part2.jpg',alt:'Part two photo'}]}
                },
                replies:[]
              }
            ]
          }
        })
      };
    }
  });

  // 1. Embedded Bluesky social card
  const embedBody=app.cleanHtml('<p><a href="https://bsky.app/profile/discontinuedfoods.bsky.social/post/3n5qrvf3bc222">https://bsky.app/profile/discontinuedfoods.bsky.social/post/3n5qrvf3bc222</a></p>');
  app.hydrate(embedBody);
  await flush();
  assert.equal(requests.length,1);
  assert.match(requests[0],/depth=6&parentHeight=6/);
  const card=embedBody.querySelector('.post-social-card[data-provider="bluesky"]');
  assert.equal(card.querySelector('.post-social-thread-badge')?.textContent,'1/2');
  const cardReplies=card.querySelectorAll('.post-social-thread-reply');
  assert.equal(cardReplies.length,1,'only same-author continuation replies are included');
  assert.equal(cardReplies[0].querySelector('.post-social-thread-reply-index')?.textContent,'2/2');
  assert.match(cardReplies[0].textContent,/Part two with the rest of the story\./);
  assert.equal(cardReplies[0].querySelector('.post-social-image')?.getAttribute('src'),'https://cdn.bsky.app/img/part2.jpg');

  // 2. Direct Bluesky RSS story (reuses cached thread data without duplicate network call)
  const bskyStory={
    story_hash:'1:bsky-thread',
    story_feed_id:'1',
    story_permalink:'https://bsky.app/profile/discontinuedfoods.bsky.social/post/3n5qrvf3bc222',
    story_content:'<p>Part one of the snack history.</p>'
  };
  const storyBody=app.renderStory(bskyStory);
  await flush();
  assert.equal(requests.length,1,'direct Bluesky RSS story reuses cached thread metadata');
  assert.equal(storyBody.querySelector('.story-thread-note')?.textContent,'Thread · 1/2');
  const storyReplies=storyBody.querySelectorAll('.story-thread-reply');
  assert.equal(storyReplies.length,1);
  assert.equal(storyReplies[0].querySelector('.post-social-thread-reply-index')?.textContent,'2/2');
  assert.equal(storyReplies[0].querySelector('p')?.textContent,'Part two with the rest of the story.');
  assert.equal(storyReplies[0].querySelector('img')?.getAttribute('src'),'https://cdn.bsky.app/img/part2.jpg');
});

