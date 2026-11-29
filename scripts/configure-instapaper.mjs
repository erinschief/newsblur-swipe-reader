// Configure the public backend destination and CSPs, never credentials.
import {readFile,writeFile} from 'node:fs/promises';
const url=new URL(process.argv[2]||'');
if(url.origin!==process.argv[2]||url.protocol!=='https:'&&!(url.protocol==='http:'&&url.hostname==='localhost'))throw new Error('Pass a single HTTPS backend origin, without trailing slash or path.');
const origin=url.origin,config=new URL('../public/instapaper-config.js',import.meta.url);
const previousText=await readFile(config,'utf8');
let previous='';try{previous=JSON.parse(previousText.match(/instapaperBackendOrigin=(.*);/)?.[1]);}catch{/* Initial configuration uses an empty string. */}
for(const path of ['../public/index.html','../public/instapaper-callback.html','../server.js']){
  const file=new URL(path,import.meta.url),source=await readFile(file,'utf8');
  const next=source.replace(/connect-src 'self'([^;"\n]*)/g,(directive,rest)=>{
    const destinations=rest.trim().split(/\s+/).filter(value=>value&&value!==previous&&value!==origin);
    return "connect-src 'self' "+[origin,...destinations].join(' ');
  });
  await writeFile(file,next);
}
await writeFile(config,'// Public backend origin. No credentials.\nexport const instapaperBackendOrigin='+JSON.stringify(origin)+';\n');
console.log('Configured backend: '+origin);
console.log('Register callback: '+origin+'/api/instapaper/callback');
