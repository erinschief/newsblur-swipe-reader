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
import * as articleReader from '../public/article-reader.js';
import {parseDocument} from '../public/vendor/defuddle.js';

const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};

async function createAppContext({fetchImpl,minimizeInstagram=false}={}){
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
  const context=vm.createContext({
    ...logic,...library,...visibility,...deck,...motion,...gestures,...imageViewer,...training,...resume,...undo,...offlineModule,...raindrop,...articleReader,
    api:()=>new Promise(()=>{}),
    configureAuth:()=>{},
    createAuth:()=>({hasSession:()=>false}),
    initSettings:()=>({arrowDirection:()=>'swipe',minimizeInstagram:()=>minimizeInstagram,favoriteFolder:()=>'',updateFavoriteFolders:()=>{},connection:()=>{}}),
    window:page,
    document:docProxy,
    navigator:{onLine:true},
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
  assert.match(vimeoSvg.querySelector('path').getAttribute('d'),/^M23\.977/);

  assert.equal(youtube.dataset.provider,'youtube');
  assert.equal(youtube.querySelector('.post-video-play svg').getAttribute('viewBox'),'0 0 10 10');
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

test('mediaDestination parses Instagram post, reel, user-prefixed, embed, and short URLs',async()=>{
  const app=await createAppContext();
  const cases=[
    ['https://www.instagram.com/p/C8abc123/?utm_source=ig_embed',{url:'https://www.instagram.com/p/C8abc123/',label:'View post on Instagram',instagram:{shortcode:'C8abc123',author:''}}],
    ['https://www.instagram.com/natgeo/p/C8abc123/',{url:'https://www.instagram.com/p/C8abc123/',label:'View post on Instagram',instagram:{shortcode:'C8abc123',author:'@natgeo'}}],
    ['https://www.instagram.com/reels/D1xyz999/',{url:'https://www.instagram.com/reel/D1xyz999/',label:'View post on Instagram',instagram:{shortcode:'D1xyz999',author:''}}],
    ['https://www.instagram.com/p/C8abc123/embed/captioned/',{url:'https://www.instagram.com/p/C8abc123/',label:'View post on Instagram',instagram:{shortcode:'C8abc123',author:''}}],
    ['https://instagr.am/p/C8abc123/',{url:'https://www.instagram.com/p/C8abc123/',label:'View post on Instagram',instagram:{shortcode:'C8abc123',author:''}}],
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
  const card=body.querySelector('.post-instagram-card');
  assert.ok(card);
  assert.equal(card.dataset.provider,'instagram');

  const media=card.querySelector('.post-instagram-media');
  assert.equal(media.dataset.carousel,'true');
  assert.equal(media.dataset.swipeIgnore,'true');

  const imgs=[...card.querySelectorAll('.post-instagram-image')];
  assert.deepEqual(imgs.map(img=>img.getAttribute('src')),[
    'https://cdn.example/ig/slide1.jpg',
    'https://cdn.example/ig/slide2.jpg',
    'https://cdn.example/ig/slide3.jpg'
  ]);

  const dots=[...card.querySelectorAll('.post-instagram-dot')];
  assert.equal(dots.length,3);
  assert.equal(dots[0].classList.contains('active'),true);
  assert.equal(dots[1].classList.contains('active'),false);

  const footer=card.querySelector('.post-instagram-footer');
  assert.equal(footer.getAttribute('href'),'https://www.instagram.com/p/C8abc123/');
  assert.equal(card.querySelector('.post-instagram-author').textContent,'Jane Doe (@hikerjane)');
  assert.equal(card.querySelector('.post-instagram-description').textContent,'Morning light over Mount Rainier.');
  assert.doesNotMatch(card.textContent,/likes|comments|Great shot|View this post/i);
});

test('single-image and image-less Instagram embeds render cleanly without carousel controls',async()=>{
  const app=await createAppContext();
  const body=app.cleanHtml(`
    <figure data-provider="instagram" data-url="https://www.instagram.com/natgeo/p/Single123/">
      <img src="https://cdn.example/ig/single.jpg" alt="Glacier">
      <figcaption>Glacier calving at dawn.</figcaption>
    </figure>
    <iframe src="https://www.instagram.com/p/NoImg456/embed/captioned/" title="Instagram embed"></iframe>
  `);
  const cards=[...body.querySelectorAll('.post-instagram-card')];
  assert.equal(cards.length,2);

  const [single,noImg]=cards;
  assert.equal(single.querySelectorAll('.post-instagram-image').length,1);
  assert.equal(single.querySelector('.post-instagram-media').dataset.carousel,undefined);
  assert.equal(single.querySelector('.post-instagram-media').dataset.swipeIgnore,undefined);
  assert.equal(single.querySelector('.post-instagram-dots'),null);
  assert.equal(single.querySelector('.post-instagram-author').textContent,'@natgeo');
  assert.equal(single.querySelector('.post-instagram-description').textContent,'Glacier calving at dawn.');

  assert.equal(noImg.querySelector('.post-instagram-media'),null);
  assert.equal(noImg.querySelector('.post-instagram-author').textContent,'Instagram');
  assert.equal(noImg.querySelector('.post-instagram-description').textContent,'View post on Instagram');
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

test('minimized Instagram embeds render in video/link style with an Instagram icon in the preview corner bubble',async()=>{
  const app=await createAppContext({minimizeInstagram:true});
  const body=app.cleanHtml(`
    <blockquote class="instagram-media" data-instgrm-captioned data-instgrm-permalink="https://www.instagram.com/p/C8abc123/">
      <div>
        <img src="https://cdn.example/ig/slide1.jpg" alt="First photo">
        <img src="https://cdn.example/ig/slide2.jpg" alt="Second photo">
        <p><a href="https://www.instagram.com/p/C8abc123/">Morning light over Mount Rainier.</a></p>
        <p>A post shared by Jane Doe (@hikerjane)</p>
      </div>
    </blockquote>
    <iframe src="https://www.instagram.com/p/NoImg456/embed/captioned/"></iframe>
  `);
  assert.equal(body.querySelector('.post-instagram-card'),null);
  const links=[...body.querySelectorAll('.post-video-link[data-provider="instagram"]')];
  assert.equal(links.length,2);

  const [withPhoto,withoutPhoto]=links;
  assert.equal(withPhoto.tagName,'A');
  assert.equal(withPhoto.getAttribute('href'),'https://www.instagram.com/p/C8abc123/');
  assert.equal(withPhoto.querySelector('.post-video-thumbnail').getAttribute('src'),'https://cdn.example/ig/slide1.jpg');
  assert.equal(withPhoto.querySelector('.post-video-thumbnail').hidden,false);
  assert.equal(withPhoto.querySelector('.post-video-play svg').getAttribute('viewBox'),'0 0 24 24');
  assert.ok(withPhoto.querySelector('.post-video-play svg rect'));
  assert.equal(withPhoto.querySelector('.post-video-title').textContent,'Morning light over Mount Rainier.');
  assert.equal(withPhoto.querySelector('.post-video-channel').textContent,'Jane Doe (@hikerjane)');

  assert.equal(withoutPhoto.querySelector('.post-video-thumbnail').hidden,true);
  assert.ok(withoutPhoto.querySelector('.post-video-play svg rect'));
  assert.equal(withoutPhoto.querySelector('.post-video-title').textContent,'View post on Instagram');
  assert.equal(withoutPhoto.querySelector('.post-video-channel').textContent,'Instagram');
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
