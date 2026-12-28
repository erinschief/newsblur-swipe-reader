import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('full-text loading spinner rotates its arc around the exact SVG view-box center inside a stationary 16px box',async()=>{
  const css=await readFile(new URL('../public/styles.css',import.meta.url),'utf8');
  const svgRule=css.match(/\.story-feed-button\s+svg\s*\{([^}]+)\}/)?.[1];
  assert.ok(svgRule,'story-feed-button svg rule exists');
  assert.match(svgRule,/width:\s*16px/);
  assert.match(svgRule,/height:\s*16px/);
  const rule=css.match(/\.story-feed-button\[data-full-text-state="loading"\]\s+\.full-text-fetch-arc\s*\{([^}]+)\}/)?.[1];
  assert.ok(rule,'loading spinner arc rule exists');
  assert.match(rule,/transform-box:\s*view-box/);
  assert.match(rule,/transform-origin:\s*50%\s+50%/);
  assert.match(rule,/animation:\s*app-update-spin/);
});
