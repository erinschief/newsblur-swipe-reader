// App shell and explicitly approved article images only. Never cache API/auth traffic.
// v189 republish trigger: ensure the hosted Pages source refreshes the release.
const VERSION='fieldnotes-shell-v189';
// Raindrop collection sync, entirely on device.
const base=new URL('./',self.location.href);
const assets=['./','index.html','app.js','logic.js','gestures.js','image-viewer.js','motion.js','undo.js','offline.js','deck.js','resume.js','library.js','visibility.js','preferences.js','icon-license.txt','newsblur.js','training.js','training-rules.js','auth.js','article-reader.js','vendor/defuddle.js','vendor/defuddle-LICENSE.txt','raindrop.js','raindrop-settings.js','callback.js','oauth-callback.html','oauth-setup.html','pwa.js','styles.css','manifest.webmanifest','on-deck.svg','on-deck-180.png','on-deck-192.png','on-deck-512.png'];
const allowed=new Set(assets.map(path=>new URL(path,base).href));
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(VERSION);
    await cache.addAll(assets.map(path=>new Request(new URL(path,base),{cache:'reload',credentials:'omit'})));
  })());
});
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  const keys=await caches.keys();
  await Promise.all(keys.filter(key=>key.startsWith('fieldnotes-shell-')&&key!==VERSION).map(key=>caches.delete(key)));
  await self.clients.claim();
})()));
const IMAGE_CACHE='fieldnotes-article-images-v1',manifestUrl=new URL('__article_images__',base).href;
let approved=null,imageUpdates=Promise.resolve();
async function imageUrls(){if(approved)return approved;const cache=await caches.open(IMAGE_CACHE),saved=await cache.match(manifestUrl);if(!approved)approved=new Set(saved?await saved.json():[]);return approved;}
self.addEventListener('message',event=>{
  if(event.data==='ACTIVATE_UPDATE'){self.skipWaiting();return;}
  if(event.data?.type!=='ARTICLE_IMAGES')return;
  imageUpdates=imageUpdates.catch(()=>{}).then(async()=>{
    const urls=(event.data.urls||[]).filter(url=>{try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password&&!(u.hostname.endsWith('newsblur.com')&&!/^\/(media|static)\//.test(u.pathname));}catch{return false;}});
    approved=new Set(urls);const cache=await caches.open(IMAGE_CACHE);await cache.put(manifestUrl,new Response(JSON.stringify(urls),{headers:{'Content-Type':'application/json'}}));
    for(const request of await cache.keys())if(request.url!==manifestUrl&&!approved.has(request.url))await cache.delete(request);
    event.ports?.[0]?.postMessage('ready');
  });event.waitUntil(imageUpdates);
});
self.addEventListener('fetch',event=>{
  const request=event.request,url=new URL(request.url);
  if(url.hostname.endsWith('newsblur.com')&&!/^\/(media|static)\//.test(url.pathname))return;
  if(request.method==='GET'&&request.destination==='image'&&url.protocol==='https:'&&!allowed.has(url.href)){
    event.respondWith((async()=>{
      const list=await imageUrls();if(!list.has(url.href))return fetch(request);
      const cache=await caches.open(IMAGE_CACHE),saved=await cache.match(request);if(saved)return saved;
      const response=await fetch(new Request(request,{credentials:'omit',referrerPolicy:'no-referrer'}));
      if((response.ok||response.type==='opaque')&&approved.has(url.href)){try{await cache.put(request,response.clone());}catch{/* Safari may reject an image when storage is full. */}}
      return response;
    })());return;
  }
  const feedLaunch=request.mode==='navigate'&&url.origin===base.origin&&url.searchParams.has('url')&&
    (url.pathname===base.pathname||url.pathname===new URL('index.html',base).pathname);
  const cacheKey=feedLaunch?base.href:url.href;
  if(request.method!=='GET'||url.origin!==base.origin||url.search&&!feedLaunch||!allowed.has(cacheKey))return;
  event.respondWith((async()=>{
    const cache=await caches.open(VERSION);
    const cached=await cache.match(feedLaunch?new Request(base):request,{ignoreVary:true});
    return cached||fetch(request);
  })());
});
