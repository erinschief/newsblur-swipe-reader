import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createInstapaperBackend} from './server/instapaper.js';
const root = fileURLToPath(new URL('./public/', import.meta.url));
export function createApp({instapaper=createInstapaperBackend()}={}){return http.createServer(async(req,res)=>{
  const url = new URL(req.url,'http://localhost');
  res.setHeader('X-Content-Type-Options','nosniff');
  // Remove the obsolete app cookie from the previous server-session version.
  res.setHeader('Set-Cookie','reader=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' https: data:; style-src 'self'; script-src 'self'; connect-src 'self' https://www.newsblur.com https://noembed.com; worker-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action https://www.newsblur.com");
  if(url.pathname==='/sw.js')res.setHeader('Content-Security-Policy',"default-src 'self'; connect-src 'self' https:; script-src 'self'");
  const json=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
  try {
    if(url.pathname.startsWith('/api/instapaper/')){await instapaper(req,res);return;}
    if(url.pathname==='/instapaper-config.js'&&process.env.INSTAPAPER_BACKEND_ORIGIN){
      res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'});
      res.end('export const instapaperBackendOrigin='+JSON.stringify(process.env.INSTAPAPER_BACKEND_ORIGIN)+';');return;
    }
    // Static host only: never parse, store, or forward login/session data.
    if(url.pathname.startsWith('/api/'))return json(410,{error:'Server authentication removed. Connect directly to NewsBlur from this device.'});
    if(req.method!=='GET')return json(405,{error:'Method not allowed'});
    const files={'/':'index.html','/index.html':'index.html','/app.js':'app.js','/logic.js':'logic.js','/gestures.js':'gestures.js','/image-viewer.js':'image-viewer.js','/training.js':'training.js','/training-rules.js':'training-rules.js','/motion.js':'motion.js','/undo.js':'undo.js','/offline.js':'offline.js','/deck.js':'deck.js','/resume.js':'resume.js','/library.js':'library.js','/visibility.js':'visibility.js','/preferences.js':'preferences.js','/icon-license.txt':'icon-license.txt','/newsblur.js':'newsblur.js','/instapaper.js':'instapaper.js','/instapaper-auth.js':'instapaper-auth.js','/instapaper-config.js':'instapaper-config.js','/instapaper-callback.js':'instapaper-callback.js','/instapaper-callback.html':'instapaper-callback.html','/auth.js':'auth.js','/callback.js':'callback.js','/oauth-callback.html':'oauth-callback.html','/oauth-setup.html':'oauth-setup.html','/styles.css':'styles.css','/manifest.webmanifest':'manifest.webmanifest','/on-deck.svg':'on-deck.svg','/sw.js':'sw.js','/pwa.js':'pwa.js','/on-deck-180.png':'on-deck-180.png','/on-deck-192.png':'on-deck-192.png','/on-deck-512.png':'on-deck-512.png'};
    const name=files[url.pathname];if(!name)return json(404,{error:'Not found'});
    const types={html:'text/html',js:'text/javascript',css:'text/css',webmanifest:'application/manifest+json',svg:'image/svg+xml',png:'image/png',txt:'text/plain'};
    res.writeHead(200,{'Content-Type':types[name.split('.').pop()],'Cache-Control':'no-cache'});res.end(await readFile(root+name));
  }catch(e){json(e.status||502,{error:e.status===401?'Session expired. Reconnect to NewsBlur.':'Request failed. Please retry.'});}
});}
if(process.argv[1]===fileURLToPath(import.meta.url))createApp().listen(Number(process.env.PORT)||3000,process.env.HOST||'127.0.0.1',()=>console.log('Reader listening on port '+(process.env.PORT||3000)));
