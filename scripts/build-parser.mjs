import {build} from 'esbuild';
import {readFile,writeFile,readdir} from 'node:fs/promises';
const output='public/vendor/defuddle.js';
await build({entryPoints:['scripts/parser-entry.js'],bundle:true,platform:'browser',format:'esm',target:'es2022',minify:true,legalComments:'external',outfile:output,
  banner:{js:'// Defuddle 0.19.13 + LinkeDOM 0.18.15. See defuddle-LICENSE.txt and README.md.'}});
// The packages ship prebundled distributions, so retain notices for their
// pinned runtime dependencies as well as the two direct runtime libraries.
const lock=JSON.parse(await readFile('package-lock.json','utf8')),notices=[];
for(const [path,entry] of Object.entries(lock.packages)){
  if(!path.startsWith('node_modules/')||path.includes('esbuild'))continue;
  const licenses=(await readdir(path)).filter(name=>/^(licen[sc]e|copying|notice)(\..*)?$/i.test(name)).sort();
  for(const license of licenses)notices.push(path.replace('node_modules/','')+' '+entry.version+' · '+license+'\n\n'+await readFile(path+'/'+license,'utf8'));
}
notices.push('Bundled JavaScript notices\n\n'+await readFile(output+'.LEGAL.txt','utf8').catch(()=>''));
await writeFile('public/vendor/defuddle-LICENSE.txt',notices.join('\n\n--------------------\n\n'));
