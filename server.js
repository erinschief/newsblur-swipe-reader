import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const root = fileURLToPath(new URL('./public/', import.meta.url));
export function createApp(){return http.createServer(async(req,res)=>{
  const url = new URL(req.url,'http://localhost');
  res.setHeader('X-Content-Type-Options','nosniff');
  // Remove the obsolete app cookie from the previous server-session version.
  res.setHeader('Set-Cookie','reader=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' https: data:; media-src 'self' https:; style-src 'self'; script-src 'self'; connect-src 'self' https:; worker-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action https://www.newsblur.com");
  if(url.pathname==='/sw.js')res.setHeader('Content-Security-Policy',"default-src 'self'; connect-src 'self' https:; script-src 'self'");
  const json=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
  try {
    // Static host only: never parse, store, or forward login/session data.
    if(url.pathname.startsWith('/api/'))return json(410,{error:'Server authentication removed. Connect directly to NewsBlur from this device.'});
    if(req.method!=='GET')return json(405,{error:'Method not allowed'});
    const files={'/':'index.html','/index.html':'index.html','/app.js':'app.js','/logic.js':'logic.js','/gestures.js':'gestures.js','/image-viewer.js':'image-viewer.js','/training.js':'training.js','/training-rules.js':'training-rules.js','/motion.js':'motion.js','/undo.js':'undo.js','/offline.js':'offline.js','/deck.js':'deck.js','/resume.js':'resume.js','/library.js':'library.js','/visibility.js':'visibility.js','/preferences.js':'preferences.js','/icon-license.txt':'icon-license.txt','/newsblur.js':'newsblur.js','/article-reader.js':'article-reader.js','/vendor/defuddle.js':'vendor/defuddle.js','/vendor/defuddle-LICENSE.txt':'vendor/defuddle-LICENSE.txt','/vendor/defuddle.js.LEGAL.txt':'vendor/defuddle.js.LEGAL.txt','/raindrop.js':'raindrop.js','/raindrop-settings.js':'raindrop-settings.js','/instapaper.js':'instapaper.js','/instapaper-settings.js':'instapaper-settings.js','/auth.js':'auth.js','/callback.js':'callback.js','/oauth-callback.html':'oauth-callback.html','/oauth-setup.html':'oauth-setup.html','/styles.css':'styles.css','/manifest.webmanifest':'manifest.webmanifest','/on-deck.svg':'on-deck.svg','/sw.js':'sw.js','/pwa.js':'pwa.js','/on-deck-180.png':'on-deck-180.png','/on-deck-192.png':'on-deck-192.png','/on-deck-512.png':'on-deck-512.png'};
    const name=files[url.pathname];if(!name)return json(404,{error:'Not found'});
    const types={html:'text/html',js:'text/javascript',css:'text/css',webmanifest:'application/manifest+json',svg:'image/svg+xml',png:'image/png',txt:'text/plain'};
    res.writeHead(200,{'Content-Type':types[name.split('.').pop()],'Cache-Control':'no-cache'});res.end(await readFile(root+name));
  }catch{json(502,{error:'Request failed. Please retry.'});}
});}
if(process.argv[1]===fileURLToPath(import.meta.url))createApp().listen(Number(process.env.PORT)||3000,process.env.HOST||'127.0.0.1',()=>console.log('Reader listening on port '+(process.env.PORT||3000)));
