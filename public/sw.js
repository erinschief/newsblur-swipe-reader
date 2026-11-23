// Cache only the shipped app. Never intercept NewsBlur, login, or publisher traffic.
const VERSION='fieldnotes-shell-v18';
// Real backing-card pocket shuffle and timed three-second return tidy.
const base=new URL('./',self.location.href);
const assets=['./','index.html','app.js','logic.js','gestures.js','motion.js','undo.js','deck.js','resume.js','library.js','visibility.js','preferences.js','icon-license.txt','newsblur.js','auth.js','callback.js','oauth-callback.html','oauth-setup.html','pwa.js','styles.css','manifest.webmanifest','icon.svg','icon-180.png','icon-192.png','icon-512.png'];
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
self.addEventListener('message',event=>{if(event.data==='ACTIVATE_UPDATE')self.skipWaiting();});
self.addEventListener('fetch',event=>{
  const request=event.request,url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==base.origin||url.search||!allowed.has(url.href))return;
  event.respondWith((async()=>{
    const cache=await caches.open(VERSION);
    const cached=await cache.match(request,{ignoreVary:true});
    return cached||fetch(request);
  })());
});
