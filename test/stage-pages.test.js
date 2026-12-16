import {test} from 'node:test';
import assert from 'node:assert/strict';
import {access,mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {formatBuildDate,normalizeSummary,normalizeVersion,stagePages,stampIndexHtml,stampServiceWorker} from '../scripts/stage-pages.mjs';

test('stagePages stages root redirect and public app while stamping release metadata',async()=>{
  const outDir=await mkdtemp(join(tmpdir(),'on-deck-pages-'));
  try{
    const result=await stagePages({
      rootDir:new URL('..',import.meta.url).pathname,
      outDir,
      version:'265',
      summary:'Fix swipe-to-share & <icons>\n\nExtra commit body ignored',
      buildDate:'2026-12-08'
    });
    assert.deepEqual(result,{
      outDir,
      version:'v265',
      summary:'Fix swipe-to-share & <icons>',
      buildDate:'2026-12-08'
    });

    await access(join(outDir,'index.html'));
    await access(join(outDir,'.nojekyll'));
    await access(join(outDir,'public','oauth-callback.html'));
    await assert.rejects(access(join(outDir,'server.js')));
    await assert.rejects(access(join(outDir,'test')));

    const sw=await readFile(join(outDir,'public','sw.js'),'utf8');
    assert.match(sw,/const VERSION='fieldnotes-shell-v265';/);

    const html=await readFile(join(outDir,'public','index.html'),'utf8');
    assert.match(html,/<p id="versionNote" class="settings-release">v265 · Fix swipe-to-share &amp; &lt;icons&gt;<\/p>/);
    assert.match(html,/<p id="lastUpdatedNote">Last updated <time id="lastUpdatedTime" datetime="2026-12-08">December 8, 2026<\/time><\/p>/);

    // Ensure pwa.js release parser extracts the exact stamped version token.
    const noteText=html.match(/<p id="versionNote" class="settings-release">([\s\S]*?)<\/p>/)?.[1]||'';
    assert.equal(noteText.match(/^v[\d.]+/)?.[0],'v265');
  }finally{
    await rm(outDir,{recursive:true,force:true});
  }
});

test('staging helpers validate inputs and fail loudly on missing template markers',()=>{
  assert.equal(normalizeVersion('265'),'v265');
  assert.equal(normalizeVersion(' v265.1 '),'v265.1');
  assert.throws(()=>normalizeVersion('dev'),/Invalid Pages release version/);

  assert.equal(normalizeSummary('\n  First   line  \nSecond line'),'First line');
  assert.equal(normalizeSummary('   '),'Automatic build');

  assert.equal(formatBuildDate('2026-01-05'),'January 5, 2026');
  assert.throws(()=>formatBuildDate('2026-02-30'),/Invalid calendar build date/);
  assert.throws(()=>formatBuildDate('12/08/2026'),/Invalid ISO build date/);

  assert.throws(()=>stampServiceWorker('const OTHER=1;','v265'),/VERSION declaration/);
  assert.throws(()=>stampIndexHtml('<p id="lastUpdatedNote">Last updated <time id="lastUpdatedTime" datetime="2026-01-01">Jan 1</time></p>',{version:'v265',summary:'Test',buildDate:'2026-12-08'}),/#versionNote/);
  assert.throws(()=>stampIndexHtml('<p id="versionNote" class="settings-release">dev</p>',{version:'v265',summary:'Test',buildDate:'2026-12-08'}),/build <time>/);
});
