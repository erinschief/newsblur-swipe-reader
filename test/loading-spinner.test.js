import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('full-text loading spinner rotates around the SVG viewBox center',async()=>{
  const css=await readFile(new URL('../public/styles.css',import.meta.url),'utf8');
  const rule=css.match(/\.story-feed-button\[data-full-text-state="loading"\]\s+svg\s*\{([^}]+)\}/)?.[1];
  assert.ok(rule,'loading spinner rule exists');
  assert.match(rule,/display:\s*block/);
  assert.match(rule,/transform-box:\s*view-box/);
  assert.match(rule,/transform-origin:\s*50%\s+50%/);
  assert.match(rule,/animation:\s*app-update-spin/);
});
