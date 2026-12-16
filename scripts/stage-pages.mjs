import {execFileSync} from 'node:child_process';
import {cp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const VERSION_PATTERN=/^v[\d.]+$/;
const ISO_DATE_PATTERN=/^\d{4}-\d{2}-\d{2}$/;
const SW_VERSION_LINE=/const VERSION='fieldnotes-shell-[^']+';/;
const VERSION_NOTE_TAG=/<p id="versionNote" class="settings-release">[\s\S]*?<\/p>/;
const BUILD_TIME_TAG=/<p id="lastUpdatedNote">Last updated <time id="lastUpdatedTime" datetime="[^"]*">[\s\S]*?<\/time><\/p>/;
const BUILD_DATE_FORMAT=new Intl.DateTimeFormat('en-US',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'});

export function escapeHtml(text){
  return String(text)
    .replaceAll('&','&amp;')
    .replaceAll('<','&lt;')
    .replaceAll('>','&gt;')
    .replaceAll('"','&quot;')
    .replaceAll("'",'&#39;');
}

export function normalizeVersion(raw){
  const trimmed=String(raw??'').trim();
  const normalized=/^\d+(?:\.\d+)*$/.test(trimmed)?`v${trimmed}`:trimmed;
  if(!VERSION_PATTERN.test(normalized))throw new Error(`Invalid Pages release version: ${JSON.stringify(raw)}`);
  return normalized;
}

export function normalizeSummary(raw){
  const firstLine=String(raw??'').split(/\r?\n/).map(line=>line.trim()).find(Boolean)||'';
  const collapsed=firstLine.replace(/\s+/g,' ').trim();
  if(!collapsed)return 'Automatic build';
  return collapsed.length>140?`${collapsed.slice(0,139).trimEnd()}…`:collapsed;
}

export function formatBuildDate(isoDate){
  if(!ISO_DATE_PATTERN.test(isoDate))throw new Error(`Invalid ISO build date: ${JSON.stringify(isoDate)}`);
  const parsed=new Date(`${isoDate}T00:00:00Z`);
  if(Number.isNaN(parsed.getTime())||parsed.toISOString().slice(0,10)!==isoDate){
    throw new Error(`Invalid calendar build date: ${JSON.stringify(isoDate)}`);
  }
  return BUILD_DATE_FORMAT.format(parsed);
}

export function stampServiceWorker(source,version){
  const normalized=normalizeVersion(version);
  if(!SW_VERSION_LINE.test(source))throw new Error('Could not find VERSION declaration in public/sw.js');
  return source.replace(SW_VERSION_LINE,`const VERSION='fieldnotes-shell-${normalized}';`);
}

export function stampIndexHtml(source,{version,summary,buildDate}){
  const normalizedVersion=normalizeVersion(version);
  const normalizedSummary=normalizeSummary(summary);
  const formattedDate=formatBuildDate(buildDate);
  if(!VERSION_NOTE_TAG.test(source))throw new Error('Could not find #versionNote element in public/index.html');
  if(!BUILD_TIME_TAG.test(source))throw new Error('Could not find build <time> element in public/index.html');
  const note=`${escapeHtml(normalizedVersion)} · ${escapeHtml(normalizedSummary)}`;
  return source
    .replace(VERSION_NOTE_TAG,`<p id="versionNote" class="settings-release">${note}</p>`)
    .replace(BUILD_TIME_TAG,`<p id="lastUpdatedNote">Last updated <time id="lastUpdatedTime" datetime="${buildDate}">${escapeHtml(formattedDate)}</time></p>`);
}

function readGit(rootDir,args){
  try{
    return execFileSync('git',args,{cwd:rootDir,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
  }catch{
    return '';
  }
}

export async function stagePages({rootDir=process.cwd(),outDir=join(rootDir,'_site'),version,summary,buildDate}={}){
  const resolvedRoot=resolve(rootDir);
  const resolvedOut=resolve(outDir);
  const resolvedVersion=normalizeVersion(version||`v${readGit(resolvedRoot,['rev-list','--count','HEAD'])||'0'}`);
  const resolvedSummary=normalizeSummary(summary||readGit(resolvedRoot,['log','-1','--pretty=%s']));
  const resolvedDate=buildDate||new Date().toISOString().slice(0,10);

  await rm(resolvedOut,{recursive:true,force:true});
  await mkdir(resolvedOut,{recursive:true});
  await cp(join(resolvedRoot,'index.html'),join(resolvedOut,'index.html'));
  await cp(join(resolvedRoot,'public'),join(resolvedOut,'public'),{recursive:true});
  await writeFile(join(resolvedOut,'.nojekyll'),'');

  const swPath=join(resolvedOut,'public','sw.js');
  const htmlPath=join(resolvedOut,'public','index.html');
  const [swSource,htmlSource]=await Promise.all([readFile(swPath,'utf8'),readFile(htmlPath,'utf8')]);
  await Promise.all([
    writeFile(swPath,stampServiceWorker(swSource,resolvedVersion)),
    writeFile(htmlPath,stampIndexHtml(htmlSource,{version:resolvedVersion,summary:resolvedSummary,buildDate:resolvedDate}))
  ]);
  return {outDir:resolvedOut,version:resolvedVersion,summary:resolvedSummary,buildDate:resolvedDate};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const result=await stagePages({
    outDir:process.env.PAGES_OUT_DIR||'_site',
    version:process.env.PAGES_VERSION,
    summary:process.env.PAGES_SUMMARY,
    buildDate:process.env.PAGES_BUILD_DATE
  });
  console.log(`Staged GitHub Pages site in ${result.outDir} (${result.version} · ${result.summary}, ${result.buildDate})`);
}
