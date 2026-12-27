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
import * as selLink from '../public/selection-link.js';
import {parseDocument} from '../public/vendor/defuddle.js';

async function createAppContext({fetchImpl=async()=>{throw Error('unexpected fetch');},spotifyCredentials={clientId:'',clientSecret:''},expandSocialEmbed=()=>true}={}){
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
  Object.assign(page,{innerHeight:800,innerWidth:390,scrollY:0,scrollTo:(x,y)=>{page.scrollY=y;},setInterval:()=>0,clearInterval:()=>{}});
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
    ...logic,...library,...visibility,...deck,...motion,...gestures,...imageViewer,...training,...resume,...undo,...offlineModule,...raindrop,...instapaper,...articleReader,...selLink,
    api:()=>new Promise(()=>{}),
    configureAuth:()=>{},
    createAuth:()=>({hasSession:()=>false}),
    initSettings:()=>({arrowDirection:()=>'swipe',expandSocialEmbed,linkPeekKey:()=>'',spotifyCredentials:()=>spotifyCredentials,favoriteFolder:()=>'',updateFavoriteFolders:()=>{},connection:()=>{}}),
    window:page,
    document:docProxy,
    navigator:{onLine:true},
    location:{href:'https://reader.example/',assign:()=>{}},
    localStorage:storage,
    sessionStorage:storage,
    matchMedia:()=>({matches:false,addEventListener:()=>{}}),
    DOMParser:class{parseFromString(markup){return parseDocument('<!doctype html><html><body>'+(markup||'')+'</body></html>','https://reader.example/');}},
    URL,URLSearchParams,AbortController,AbortSignal,Event,CustomEvent,
    fetch:fetchImpl,btoa,atob,
    setTimeout,clearTimeout,setInterval:()=>0,clearInterval:()=>{},
    requestAnimationFrame:fn=>{fn();return 1;},cancelAnimationFrame:()=>{},
    queueMicrotask,performance:{now:()=>Date.now()},console
  });
  const source=(await readFile(new URL('../public/app.js',import.meta.url),'utf8'))
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\r?\n/gm,'')
    .replace(/\nif\(auth\.hasSession\(\)\)[\s\S]*$/,'');
  vm.runInContext(source,context);
  return {
    context,
    cleanHtml(markup,base='https://publisher.example/post',{newsletter=false}={}){
      context.__testHtml=markup;
      context.__testBase=base;
      context.__testNewsletter=newsletter;
      return vm.runInContext(`(()=>{
        const node=document.createElement('div');
        node.className='body';
        node.append(clean(__testHtml,__testBase,undefined,undefined,__testNewsletter));
        return node;
      })()`,context);
    }
  };
}

test('newsletterSenderAddress extracts sender email from NewsBlur newsletter feed_address',()=>{
  assert.equal(logic.newsletterSenderAddress({is_newsletter:true},{feed_address:'newsletter:99:editor@openhomefoundation.org'}),'editor@openhomefoundation.org');
  assert.equal(logic.newsletterSenderAddress({is_newsletter:false},{feed_address:'https://example.com/feed.xml'}),'');
});

test('articleImageKey deduplicates Squarespace ?format=, Jetpack i0.wp.com, -scaled, and .webp variants',()=>{
  assert.equal(
    logic.articleImageKey('https://images.squarespace-cdn.com/content/v1/abc/photo.png?format=1000w'),
    logic.articleImageKey('https://images.squarespace-cdn.com/content/v1/abc/photo.png?format=1500w')
  );
  assert.equal(
    logic.articleImageKey('https://i0.wp.com/www.example.com/wp-content/uploads/2026/hero-759x500.jpg?w=759&ssl=1'),
    logic.articleImageKey('https://example.com/wp-content/uploads/2026/hero-scaled.jpg.webp')
  );
});

test('YouTube-linked images remain images while Apple Music, Spotify, SoundCloud, and Bandcamp become square music cards',async()=>{
  const app=await createAppContext();
  const body=app.cleanHtml(`
    <p><a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"><img src="https://publisher.example/custom-still.jpg" alt="Custom still"></a></p>
    <p><a href="https://music.apple.com/gb/album/karaoke-single/6827621159?ls=1"><img src="https://toolbox.marketingtools.apple.com/api/v2/badges/listen-on-apple-music/standard-white/en-us" alt="Listen on Apple Music"></a></p>
    <iframe src="https://open.spotify.com/embed/track/1j3EBEfTsVzembHzSS1ZLo?utm_source=generator"></iframe>
    <iframe src="https://w.soundcloud.com/player/?url=https%3A//api.soundcloud.com/tracks/245578129&amp;visual=true"></iframe>
    <figure class="embed embed-bandcamp"><a class="embed-play" href="https://joanna0annie.bandcamp.com/track/meowstep" data-embed-src="https://bandcamp.com/EmbeddedPlayer/track=4167046980/">Play</a></figure>
  `);
  assert.equal(body.querySelectorAll('.post-video-link[data-provider="youtube"]').length,0);
  assert.equal(body.querySelector('img[src="https://publisher.example/custom-still.jpg"]')?.alt,'Custom still');
  const musicCards=[...body.querySelectorAll('.post-video-link[data-media-kind="music"]')];
  assert.deepEqual(musicCards.map(el=>el.dataset.provider),['apple-music','spotify','soundcloud','bandcamp']);
  assert.equal(body.querySelector('img[src*="marketingtools.apple.com"]'),null);
  assert.equal(musicCards[3].querySelector('.post-video-title').textContent,'Meowstep');
  assert.equal(musicCards[3].querySelector('.post-video-channel').textContent,'joanna0annie');
});

test('Spotify track cards resolve to album URL when Spotify API credentials are configured',async()=>{
  const app=await createAppContext({
    spotifyCredentials:{clientId:'cid',clientSecret:'csec'},
    fetchImpl:async(url)=>{
      if(String(url).includes('accounts.spotify.com/api/token')){
        return {ok:true,json:async()=>({access_token:'tok_123',expires_in:3600})};
      }
      if(String(url).includes('api.spotify.com/v1/tracks/1j3EBEfTsVzembHzSS1ZLo')){
        return {ok:true,json:async()=>({
          name:'Boujee',
          artists:[{name:'Hellebaby'}],
          album:{
            external_urls:{spotify:'https://open.spotify.com/album/ALBUM999'},
            images:[{url:'https://i.scdn.co/image/cover640'}]
          }
        })};
      }
      throw Error('unexpected '+url);
    }
  });
  const body=app.cleanHtml(`<p>Check out the new single below.</p><iframe src="https://open.spotify.com/embed/track/1j3EBEfTsVzembHzSS1ZLo"></iframe>`);
  app.context.hydrateVideoLinks(body);
  await new Promise(r=>setTimeout(r,20));
  const card=body.querySelector('.post-video-link');
  assert.equal(card?.dataset?.provider,'spotify');
  assert.equal(card.href,'https://open.spotify.com/album/ALBUM999');
  assert.equal(card.querySelector('.post-video-title').textContent,'Boujee');
  assert.equal(card.querySelector('.post-video-channel').textContent,'Hellebaby');
  assert.equal(card.querySelector('.post-video-thumbnail').getAttribute('src'),'https://i.scdn.co/image/cover640');
});

test('Bandcamp embeds recover canonical album URL and hydrate album artwork into the image field',async()=>{
  const app=await createAppContext({
    fetchImpl:async(url)=>{
      const s=String(url);
      if(s.includes('api.song.link/v1-alpha.1/links')){
        return {ok:false,status:404,json:async()=>({})};
      }
      if(s.includes('api.microlink.io')&&s.includes('underscores.bandcamp.com')){
        return {ok:true,json:async()=>({
          status:'success',
          data:{
            title:'U, by underscores',
            author:'underscores',
            image:{url:'https://f4.bcbits.com/img/a3381234567_10.jpg'}
          }
        })};
      }
      throw Error('unexpected '+url);
    }
  });
  const body=app.cleanHtml(`
    <p>Listen to the album:</p>
    <iframe src="https://bandcamp.com/EmbeddedPlayer/album=3381234567/size=large/" seamless><a href="https://underscores.bandcamp.com/album/u">U by underscores</a></iframe>
  `);
  app.context.hydrateVideoLinks(body);
  await new Promise(r=>setTimeout(r,20));
  const card=body.querySelector('.post-video-link[data-provider="bandcamp"]');
  assert.ok(card,'Bandcamp iframe should render as a Bandcamp music card');
  assert.equal(card.href,'https://underscores.bandcamp.com/album/u');
  assert.equal(card.querySelector('.post-video-title').textContent,'U');
  assert.equal(card.querySelector('.post-video-channel').textContent,'underscores');
  const thumb=card.querySelector('.post-video-thumbnail');
  assert.equal(thumb.hidden,false,'album art thumbnail should be visible once hydrated');
  assert.equal(thumb.getAttribute('src'),'https://f4.bcbits.com/img/a3381234567_10.jpg');
});

test('YouTube click-to-play and cookie-warning facades become YouTube viewer cards without cookie notice text',async()=>{
  const app=await createAppContext();
  const body=app.cleanHtml(`
    <p>Intro paragraph.</p>
    <figure class="embed embed-youtube"><a class="embed-play" href="https://www.youtube.com/watch?v=dQw4w9WgXcQ" data-embed-src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ">▶ Click to play YouTube video <span>Loads from YouTube, which may set cookies</span></a></figure>
    <figure><a href="https://www.youtube.com/watch?v=M7lc1UVf-VE">▶ Click to play YouTube video Loads from YouTube, which may set cookies</a></figure>
    <p><a href="https://youtu.be/aqz-KE-bpKQ">▶ Click to play YouTube video</a></p>
    <p>Loads from YouTube, which may set cookies</p>
    <figure><img src="https://i.ytimg.com/vi/jNQXAC9IVRw/hqdefault.jpg" alt="YouTube thumbnail"><p>▶ Click to play YouTube video</p><p>Loads from YouTube, which may set cookies</p></figure>
  `);
  const ytCards=[...body.querySelectorAll('.post-video-link[data-provider="youtube"]')];
  assert.equal(ytCards.length,4,'all four YouTube cookie-warning facades should become YouTube viewer cards');
  assert.deepEqual(ytCards.map(el=>el.href),[
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com/watch?v=M7lc1UVf-VE',
    'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
    'https://www.youtube.com/watch?v=jNQXAC9IVRw'
  ]);
  assert.doesNotMatch(body.textContent,/Click to play YouTube video|may set cookies/i,'cookie warning facade text should be stripped');
  assert.ok(ytCards[0].querySelector('.post-video-center-play svg'),'expanded video embed should include centered play button');
  assert.ok(ytCards[0].querySelector('.post-video-play svg'),'expanded video embed should keep corner provider badge');
  const css=await readFile(new URL('../public/styles.css',import.meta.url),'utf8');
  assert.match(css,/\.post-video-center-play\s*\{\s*display:none;/);
  assert.match(css,/\.body\s+\.post-video-link\[data-media-kind="video"\]\[data-expanded="true"\]\s+\.post-video-center-play\s*\{[\s\S]*?inset:50% auto auto 50%/);
});

test('compact social embed without image hides image preview box and stacks two-line name and handle',async()=>{
  const app=await createAppContext();
  const body=vm.runInContext(`(()=>{
    const node=document.createElement('div');node.className='body';
    const a=document.createElement('a');
    formatCompactSocialLink(a,{provider:'mastodon',url:'https://mastodon.social/@bag/123',author:'BasicAppleGuy (@BasicAppleGuy@mastodon.social)',description:'Hello world',images:[]});
    node.append(a);
    return node;
  })()`,app.context);
  const link=body.querySelector('.post-video-link');
  assert.equal(link.dataset.hasMedia,'false');
  assert.equal(link.querySelector('.post-video-image').hidden,true);
  assert.equal(link.querySelector('.post-social-author-name').textContent,'BasicAppleGuy');
  assert.equal(link.querySelector('.post-social-author-handle').textContent,'@BasicAppleGuy@mastodon.social');
});

test('Twitter/X embed skips twemoji heart image so real media is not blocked',async()=>{
  const app=await createAppContext();
  const body=app.cleanHtml(`
    <blockquote class="twitter-tweet">
      <p>Thank you, Kaylee <img src="https://abs-0.twimg.com/emoji/v2/72x72/2764.png" alt="❤️"></p>
      &mdash; TGR Haas F1 Team (@HaasF1Team) <a href="https://x.com/HaasF1Team/status/123456789">Dec 18, 2026</a>
    </blockquote>
  `);
  const card=body.querySelector('.post-social-card[data-provider="twitter"]');
  assert.ok(card);
  assert.equal(card.querySelector('.post-social-media'),null);
  assert.equal(card.querySelector('.post-social-author-name').textContent,'TGR Haas F1 Team');
  assert.equal(card.querySelector('.post-social-author-handle').textContent,'@HaasF1Team');
});

test('Pixanami Where to follow links, inline tag list, and Open Home social icons (including Discord) render cleanly',async()=>{
  const app=await createAppContext();
  const body=app.cleanHtml(`
    <ul class="tag-list"><li><a href="/tags/breakcore" rel="tag">Breakcore</a></li><li><a href="/tags/electronic" rel="tag">Electronic</a></li></ul>
    <h2>Where to follow</h2>
    <ul>
      <li><a href="https://joanna0annie.bandcamp.com">Bandcamp</a></li>
      <li><a href="https://www.youtube.com/@Joannaannie8">YouTube</a></li>
      <li><a href="https://soundcloud.com/joannaannie">SoundCloud</a></li>
      <li><a href="https://www.instagram.com/prodbyjoannaannie">Instagram</a></li>
    </ul>
    <p><a href="https://discord.gg/home-assistant"><img style="width: 36px" src="https://building.open-home.io/content/images/discord-512.png" alt="Discord"></a></p>
  `,'https://pixanami.com/blog/test');
  assert.ok(body.querySelector('ul.article-tag-list'));
  const followTexts=[...body.querySelectorAll('ul:not(.article-tag-list) a')].map(a=>a.textContent);
  assert.deepEqual(followTexts,['Bandcamp','YouTube','SoundCloud','Instagram']);
  const discordImg=body.querySelector('img[alt="Discord"]');
  assert.ok(discordImg.classList.contains('article-image-social-icon'));
  assert.equal(discordImg.style.maxWidth,'28px');
});

test('duplicate opening headline and unattributed cover thumbnail are hidden when body opens with attributed hero figure',async()=>{
  const app=await createAppContext();
  const res=vm.runInContext(`(()=>{
    const story={
      story_hash:'pix:1',
      story_feed_id:'9',
      story_title:'underscores — U',
      story_permalink:'https://pixanami.com/blog/underscores-music',
      image_urls:['https://pixanami.com/og/underscores-music.png'],
      story_content:\`
        <h1>underscores — U</h1>
        <figure>
          <img src="https://pixanami.com/images/underscores-hero.webp" alt="underscores">
          <figcaption>Photo credit: Artist Press</figcaption>
        </figure>
        <p>Why I picked this album for the week.</p>
      \`
    };
    const cardTarget=document.createElement('div');
    const body=fillStory(cardTarget,story);
    const thumb=cardTarget.querySelector('img.thumbnail');
    const bodyH1=body.querySelector('h1');
    const heroFigure=body.querySelector('figure');
    return {
      thumbHidden:Boolean(thumb?.hidden),
      hasBodyH1:Boolean(bodyH1),
      heroSrc:heroFigure?.querySelector('img')?.getAttribute('src')||'',
      caption:heroFigure?.querySelector('figcaption')?.textContent?.trim()||''
    };
  })()`,app.context);
  assert.equal(res.thumbHidden,true,'unattributed og:image cover thumbnail should be hidden when body opens with hero figure');
  assert.equal(res.hasBodyH1,false,'duplicate opening H1 matching story_title should be removed');
  assert.equal(res.heroSrc,'https://pixanami.com/images/underscores-hero.webp');
  assert.equal(res.caption,'Photo credit: Artist Press','attributed hero figure caption should remain visible');

  const fullTextRes=vm.runInContext(`(()=>{
    feedTextModes.set('9','full');
    const story={
      story_hash:'pix:2',
      story_feed_id:'9',
      story_title:'underscores — U',
      story_permalink:'https://pixanami.com/blog/underscores-music',
      image_urls:['https://pixanami.com/og/underscores-music.png'],
      story_content:'<p>Short feed teaser.</p>',
      body:\`
        <p>artist spotlight · underscores</p>
        <ul><li><a href="https://pixanami.com/tag/dance-pop">Dance Pop</a></li><li><a href="https://pixanami.com/tag/electronic">Electronic</a></li></ul>
        <p>She made an album about the mall she used to walk to in high school, and she wrote, produced and mixed the Grammy-nominated 'Music' herself. As somebody who's into the production side of things, I had to share it.</p>
        <h1><a href="https://pixanami.com/blog/underscores-music">underscores - U</a></h1>
        <p><img src="https://pixanami.com/media/underscores-hero.jpg" alt=""></p>
        <figure>
          <img src="https://pixanami.com/images/underscores-hero.webp" alt="underscores">
          <figcaption>Image via thefader.com</figcaption>
        </figure>
        <p>So, when April Harper Grey was in high school in San Francisco, she had this ritual.</p>
      \`
    };
    const cardTarget=document.createElement('div');
    const body=fillStory(cardTarget,story);
    const thumb=cardTarget.querySelector('img.thumbnail');
    const bodyImgs=[...body.querySelectorAll('img')];
    return {
      thumbHidden:Boolean(thumb?.hidden),
      hasBodyH1:Boolean(body.querySelector('h1')),
      imgCount:bodyImgs.length,
      heroSrc:bodyImgs[0]?.getAttribute('src')||'',
      caption:body.querySelector('figcaption')?.textContent?.trim()||''
    };
  })()`,app.context);
  assert.equal(fullTextRes.thumbHidden,true,'cover thumbnail should be hidden even when full-text grab has a standfirst intro paragraph before hero figure');
  assert.equal(fullTextRes.hasBodyH1,false,'self-linked duplicate H1 with alternate dash should be removed');
  assert.equal(fullTextRes.imgCount,1,'unattributed duplicate opening image before attributed hero figure should be removed');
  assert.equal(fullTextRes.heroSrc,'https://pixanami.com/images/underscores-hero.webp');
  assert.equal(fullTextRes.caption,'Image via thefader.com');
});

test('stitchAdjacentImages joins top stacked images inside newsletter tables',async()=>{
  const app=await createAppContext();
  const body=app.cleanHtml(`
    <table><tbody>
      <tr><td><img src="https://cdn.example/top1.jpg" width="600" height="300"></td></tr>
      <tr><td><img src="https://cdn.example/top2.jpg" width="600" height="300"></td></tr>
    </tbody></table>
  `,'https://www.newsblur.com/newsletters/story/1:abc',{newsletter:'plain'});
  const imgs=[...body.querySelectorAll('img')];
  assert.equal(imgs.length,2);
  assert.ok(imgs[0].classList.contains('image-join-after'));
  assert.ok(imgs[1].classList.contains('image-join-before'));
});

test('image viewer prefers high-res data-viewer-src and scales double-tap zoom for very tall images',()=>{
  const handlers={};
  const dialog={
    open:false,
    showModal(){this.open=true;},
    close(){this.open=false;},
    getBoundingClientRect:()=>({width:400,height:800,left:0,top:0}),
    addEventListener(type,fn){handlers[type]=fn;},
    setPointerCapture(){},
    releasePointerCapture(){}
  };
  const image={src:'',alt:'',style:{},naturalWidth:400,naturalHeight:4000,addEventListener(){},removeAttribute(){}};
  const closeButton={addEventListener(){}};
  const page={setTimeout,clearTimeout,requestAnimationFrame:fn=>{fn();return 1;},cancelAnimationFrame:()=>{},addEventListener(){}};
  const viewer=imageViewer.bindImageViewer({dialog,image,neighbor:{alt:'',style:{},hidden:true,removeAttribute(){}},closeButton,page});
  const source={src:'https://example.com/tall-300w.jpg',dataset:{viewerSrc:'https://example.com/tall-2500w.jpg'},alt:'Tall'};
  viewer.open(source,{items:[source]});
  assert.equal(image.src,'https://example.com/tall-2500w.jpg');
  handlers.pointerdown({button:0,pointerId:1,clientX:200,clientY:400});
  handlers.pointerup({pointerId:1,clientX:200,clientY:400});
  handlers.pointerdown({button:0,pointerId:2,clientX:200,clientY:400});
  handlers.pointerup({pointerId:2,clientX:200,clientY:400});
  const scaleMatch=image.style.transform.match(/scale\(([\d.]+)\)/);
  assert.ok(scaleMatch&&Number(scaleMatch[1])>5,'tall image double-tap zooms past 5x');
});

test('Raindrop settings displays offline saved, pending, and failed counts in expanded Account section',()=>{
  const els=new Map();
  const makeEl=id=>{
    if(!els.has(id))els.set(id,{id,value:'',checked:false,disabled:false,hidden:false,textContent:'',dataset:{},children:[],append(...c){this.children.push(...c);},replaceChildren(...c){this.children=[...c];},addEventListener(){}});
    return els.get(id);
  };
  const doc={getElementById:makeEl,createElement:tag=>makeEl(tag+Math.random()),addEventListener(){},visibilityState:'visible'};
  const mockSync={
    state:()=>({
      connected:true,
      user:{name:'Erin'},
      collections:[{id:1,title:'Reading'}],
      collectionId:'1',
      nested:false,
      archiveId:'-99',
      downloading:false,
      snapshot:{
        syncedAt:Date.now(),
        items:[
          {id:1,article:{content:'<p>ok</p>'}},
          {id:2,article:{content:'<p>ok</p>'}},
          {id:3,articleFailed:true},
          {id:4}
        ]
      }
    }),
    restore:async()=>{}
  };
  raindrop.bindRaindrop({document:doc,storage:{getItem:()=>null,setItem:()=>{},removeItem:()=>{}},sync:mockSync,page:{addEventListener(){}},canDownload:()=>false});
  const el=doc.getElementById('raindropOfflineCount');
  assert.equal(el.hidden,false);
  assert.equal(el.textContent,'2 of 4 saved offline · 1 pending · 1 failed');
});

test('video embeds set data-expanded only in expanded mode and stay compact otherwise',async()=>{
  const app=await createAppContext();
  const expandedBody=app.cleanHtml('<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>');
  const expandedCard=expandedBody.querySelector('.post-video-link[data-provider="youtube"]');
  assert.ok(expandedCard);
  assert.equal(expandedCard.dataset.mediaKind,'video');
  assert.equal(expandedCard.dataset.expanded,'true');

  const compactApp=await createAppContext({expandSocialEmbed:()=>false});
  const compactBody=compactApp.cleanHtml('<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>');
  const compactCard=compactBody.querySelector('.post-video-link[data-provider="youtube"]');
  assert.ok(compactCard);
  assert.equal(compactCard.dataset.mediaKind,'video');
  assert.equal(compactCard.dataset.expanded,undefined);
});

test('cleanHtml trims leading empty paragraphs, breaks, and blank lines in GitHub-style pre/release content',async()=>{
  const app=await createAppContext();
  const releaseBody=app.cleanHtml('<p>&nbsp;</p><br><h2>What\'s Changed</h2><ul><li>Fix</li></ul>','https://github.com/cli/cli/releases/tag/v2.108.0');
  assert.equal(releaseBody.firstChild.tagName,'H2');
  assert.equal(releaseBody.firstChild.textContent,"What's Changed");

  const commitBody=app.cleanHtml('\n  <pre><code>\n\nMerge pull request #73\n\nBody</code></pre>','https://github.com/erinschief/newsblur-swipe-reader/commit/dfa1e9a');
  assert.equal(commitBody.firstChild.tagName,'PRE');
  assert.equal(commitBody.firstChild.textContent,'Merge pull request #73\n\nBody');

  const leadingBrBody=app.cleanHtml('<p><br>First real line</p>','https://github.com/example/repo/releases/tag/v1.0.0');
  assert.equal(leadingBrBody.firstChild.tagName,'P');
  assert.equal(leadingBrBody.firstChild.innerHTML,'First real line');
});

test('newsblur requestFor supports include_read=true when re-opening a NewsBlur story by hash',async()=>{
  const {requestFor}=await import('../public/newsblur.js');
  const readReq=requestFor('story?hash=9894556:0c1dad&include_read=true');
  assert.match(readReq.url,/h=9894556%3A0c1dad/);
  assert.match(readReq.url,/read_filter=all/);
  assert.match(readReq.url,/include_hidden=true/);

  const unreadReq=requestFor('story?hash=9894556:0c1dad');
  assert.match(unreadReq.url,/read_filter=unread/);
  assert.match(unreadReq.url,/include_hidden=false/);
});

test('API key settings show live confirmation states on paste and hide setup steps when connected',async()=>{
  const els=new Map();
  const get=id=>{
    if(!els.has(id))els.set(id,{id,value:'',checked:false,disabled:false,hidden:false,textContent:'',dataset:{},style:{setProperty(){}},setAttribute(){},addEventListener(){},focus(){},select(){},show(){this.open=true;},showModal(){this.open=true;},classList:{toggle(){}},querySelector:()=>null});
    return els.get(id);
  };
  const footer=get('readerActions');
  footer.children=[get('share'),get('footerHint'),get('read')];
  Object.defineProperty(footer,'firstElementChild',{get:()=>footer.children[0]});
  footer.prepend=n=>{footer.children=[n,...footer.children.filter(c=>c!==n)];};
  footer.append=n=>{footer.children=[...footer.children.filter(c=>c!==n),n];};
  const store=new Map();
  const storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
  const context={
    Date,setTimeout:()=>1,clearTimeout:()=>{},storage,navigator:{},
    document:{getElementById:get,documentElement:{dataset:{},style:{setProperty(){}}},querySelector:()=>({setAttribute(){}}),addEventListener(){}},
    matchMedia:()=>({matches:false,addEventListener(){}})
  };
  const source=(await readFile(new URL('../public/preferences.js',import.meta.url),'utf8')).replace(/^export /gm,'');
  vm.runInNewContext(source+'\ninitSettings({storage,onRetry:()=>{}})',context);

  assert.equal(get('spotifyApiDetails').dataset.connection,'disconnected');
  assert.equal(get('spotifySetupSteps').hidden,false);
  assert.equal(get('linkPeekApiDetails').dataset.connection,'disconnected');
  assert.equal(get('linkPeekSetupSteps').hidden,false);

  get('spotifyClientId').oninput({type:'input',target:{value:'cid_123'}});
  assert.equal(get('spotifyApiDetails').dataset.connection,'partial');
  assert.match(get('spotifyApiStatus').textContent,/Client ID saved/);
  assert.equal(get('spotifySetupSteps').hidden,false);

  get('spotifyClientSecret').oninput({type:'input',target:{value:'csec_456'}});
  assert.equal(get('spotifyApiDetails').dataset.connection,'connected');
  assert.equal(get('spotifyStatusText').textContent,'Connected');
  assert.match(get('spotifyApiStatus').textContent,/Spotify API connected/);
  assert.equal(get('spotifySetupSteps').hidden,true);
  assert.equal(get('spotifyFields').hidden,true);
  assert.equal(get('spotifyEdit').hidden,false);
  get('spotifyEdit').onclick();
  assert.equal(get('spotifyFields').hidden,false);
  assert.equal(get('spotifyEdit').textContent,'Done');
  get('spotifyEdit').onclick();
  assert.equal(get('spotifyFields').hidden,true);

  get('linkPeekKey').oninput({type:'input',target:{value:'lp_key_999'}});
  assert.equal(get('linkPeekApiDetails').dataset.connection,'connected');
  assert.equal(get('linkPeekStatusText').textContent,'Connected');
  assert.match(get('linkPeekApiStatus').textContent,/saved and connected/i);
  assert.equal(get('linkPeekSetupSteps').hidden,true);
  assert.equal(get('linkPeekFields').hidden,true);
  assert.equal(get('linkPeekEdit').hidden,false);
  get('linkPeekEdit').onclick();
  assert.equal(get('linkPeekFields').hidden,false);
  get('linkPeekEdit').onclick();
  assert.equal(get('linkPeekFields').hidden,true);
});

test('linked article images show a bottom-right link button while keeping image viewer support',async()=>{
  const app=await createAppContext();
  const body=app.cleanHtml(`
    <p><a href="https://example.com/destination"><img src="https://example.com/hero.jpg" width="600" height="400" alt="Hero"></a></p>
    <p><a href="https://example.com/direct.jpg"><img src="https://example.com/direct.jpg" width="600" height="400" alt="Direct"></a></p>
    <p><a href="https://example.com/gif-page"><img src="https://example.com/loop.gif" width="480" height="320" alt="Loop"></a></p>
  `,'https://blog.example/post');

  const heroImg=body.querySelector('img[alt="Hero"]');
  assert.equal(heroImg.hasAttribute('data-viewer-image'),true);
  const heroFrame=heroImg.closest('.image-overlay-frame');
  assert.ok(heroFrame);
  const heroLinkBtn=heroFrame.querySelector('button.image-link-button');
  assert.ok(heroLinkBtn);
  assert.equal(heroLinkBtn.dataset.imageLinkUrl,'https://example.com/destination');

  const directImg=body.querySelector('img[alt="Direct"]');
  assert.equal(directImg.hasAttribute('data-viewer-image'),true);
  assert.equal(directImg.closest('.image-overlay-frame'),null);

  const gifImg=body.querySelector('img[alt="Loop"]');
  const gifFrame=gifImg.closest('.gif-frame.image-overlay-frame');
  assert.ok(gifFrame);
  assert.ok(gifFrame.querySelector('button.gif-toggle'));
  assert.ok(gifFrame.querySelector('button.image-link-button'));
  assert.equal(gifFrame.querySelector('button.image-link-button').dataset.imageLinkUrl,'https://example.com/gif-page');
});

test('newsletter feed title link opens floating #newsletterSenderPill with copy action instead of navigating',async()=>{
  const app=await createAppContext();
  const result=vm.runInContext(`(()=>{
    feeds={'42':{feed_title:'Morning Brief',feed_address:'newsletter:123:brief@example.com',feed_link:'https://www.newsblur.com/newsletters/'}};
    const story={story_hash:'42:abc',story_feed_id:'42',story_permalink:'https://www.newsblur.com/newsletters/story/42:abc',story_content:'<p>Hello</p>'};
    const meta=document.createElement('div');
    const byline=document.createElement('span');
    fillStoryByline(meta,byline,story);
    const link=byline.querySelector('a[data-newsletter-sender]');
    content.append(link);
    link.getBoundingClientRect=()=>({left:24,top:120,right:140,bottom:140,width:116,height:20});
    const pill=document.getElementById('newsletterSenderPill');
    pill.getBoundingClientRect=()=>({width:220,height:32});
    const handled=navigateReaderLink(link);
    return {
      target:link.target,
      handled,
      pillHidden:pill.hidden,
      label:document.getElementById('newsletterSenderLabel').textContent
    };
  })()`,app.context);
  assert.equal(result.target,'_self');
  assert.equal(result.handled,true);
  assert.equal(result.pillHidden,false);
  assert.equal(result.label,'brief@example.com');
});






