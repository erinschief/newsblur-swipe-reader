import {test} from 'node:test';
import assert from 'node:assert/strict';
import {saveUpdateResume,takeUpdateResume,saveReadingPosition,loadReadingPosition,clearReadingPosition} from '../public/resume.js';
function storage(){const map=new Map();return {getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k),map};}
test('automatic reload marker is one-use local metadata and excludes tokens/article bodies',()=>{
  const s=storage(),state={hash:'1:abc',scope:'all',scrollY:1520,createdAt:10000,authenticated:true,deckTurn:4,accessToken:'must-not-save',story_content:'must-not-save',consumedDemo:[]};
  assert.equal(saveUpdateResume(s,state),true);const raw=[...s.map.values()][0];assert.doesNotMatch(raw,/must-not-save/);const restored=takeUpdateResume(s,10001);assert.equal(restored.hash,'1:abc');assert.equal(restored.scrollY,1520);assert.equal(takeUpdateResume(s,10001),null);
});
test('expired or malformed reload markers cannot hijack reader state',()=>{
  const s=storage();saveUpdateResume(s,{hash:'1:abc',scope:'all',scrollY:100,createdAt:1});assert.equal(takeUpdateResume(s,1800002),null);s.setItem('fieldnotes.updateResume','invalid');assert.equal(takeUpdateResume(s),null);
});
test('unavailable local session storage does not block an app update',()=>{
  const s={setItem:()=>{throw Error('blocked');},getItem:()=>{throw Error('blocked');}};assert.equal(saveUpdateResume(s,{}),false);assert.equal(takeUpdateResume(s),null);
});

test('reading memory persists locally across launches, saves deep positions and excludes sensitive fields',()=>{
  const s=storage(),state={hash:'1:abc',scope:'all',scrollY:1500,createdAt:1000,authenticated:true,accessToken:'secret',story_content:'private body'};
  assert.equal(saveReadingPosition(s,state,800),true);const saved=loadReadingPosition(s,100000000);assert.equal(saved.scrollY,1500);assert.equal(saved.hash,'1:abc');assert.equal(loadReadingPosition(s,100000000).hash,'1:abc');assert.doesNotMatch([...s.map.values()][0],/secret|private body/);
  for(const y of [0,400,800]){saveReadingPosition(s,{...state,scrollY:y},800);assert.equal(loadReadingPosition(s,1001).scrollY,0);}
  clearReadingPosition(s);assert.equal(loadReadingPosition(s,1001),null);
});
test('reading memory persists deferred story order unless resetDeck is set and tolerates unavailable or invalid storage',()=>{
  const blocked={getItem:()=>{throw Error('blocked');},setItem:()=>{throw Error('blocked');},removeItem:()=>{throw Error('blocked');}};assert.equal(saveReadingPosition(blocked,{scrollY:1400},800),false);assert.equal(loadReadingPosition(blocked),null);assert.doesNotThrow(()=>clearReadingPosition(blocked));
  const s=storage();s.setItem('fieldnotes.readingPosition','invalid');assert.equal(loadReadingPosition(s),null);
  saveReadingPosition(s,{hash:'1:b',scope:'all',scrollY:240,createdAt:1000,authenticated:true,deferred:['1:a','']},0);
  const kept=loadReadingPosition(s,1001);assert.equal(kept.hash,'1:b');assert.equal(kept.scrollY,240);assert.deepEqual(kept.deferred,['1:a']);
  saveReadingPosition(s,{hash:'1:abc',scope:'all',scrollY:1400,createdAt:1000,resetDeck:true,deferred:['1:a']},800);const value=loadReadingPosition(s,1001);assert.equal(value.hash,'');assert.equal(value.scrollY,0);assert.equal(value.deferred,undefined);
});

test('scroll-to-top detection saves the start of a native animated jump and ignores touch momentum',async()=>{
  const {createScrollToTopTracker}=await import('../public/resume.js');
  let clock=0;
  const tracker=createScrollToTopTracker({now:()=>clock});
  tracker.reset(1800);
  for(const [time,y] of [[10,1650],[100,900],[185,220],[260,40]]){
    clock=time;
    assert.equal(tracker.observe(y),null);
  }
  clock=315;
  assert.equal(tracker.observe(0),1800);
  tracker.reset(1800);
  tracker.input();
  for(const [time,y] of [[375,1700],[600,1200],[850,400],[1100,0]]){
    clock=time;
    assert.equal(tracker.observe(y),null);
  }
});

test('read-later bookmark store persists per story hash, finds latest bookmarked story, and resolves paragraph gaps and anchors',async()=>{
  const {parseHTML}=await import('linkedom');
  const {createReadLaterBookmarkStore,findBookmarkGap,resolveBookmarkAnchor,createBookmarkMarker,snapScrollYToParagraphBreak}=await import('../public/resume.js');

  const s=storage();
  const store=createReadLaterBookmarkStore(s);
  store.set('instapaper:10',{blockIndex:1,snippet:'Second paragraph text.',savedAt:1000});
  store.set('raindrop:20',{blockIndex:2,snippet:'Third paragraph text.',savedAt:2000});
  assert.equal(store.has('instapaper:10'),true);
  assert.equal(store.latestFor([{story_hash:'instapaper:10'},{story_hash:'raindrop:20'}])?.story_hash,'raindrop:20');

  // Persists across reloads
  const reloaded=createReadLaterBookmarkStore(s);
  assert.equal(reloaded.get('instapaper:10')?.blockIndex,1);
  assert.equal(reloaded.get('raindrop:20')?.snippet,'Third paragraph text.');
  reloaded.remove('raindrop:20');
  assert.equal(reloaded.has('raindrop:20'),false);

  // Gap hit-testing between paragraphs (even inside wrapper div)
  const {document}=parseHTML('<!doctype html><html><body><div class="body"><div class="page"><p>First paragraph text.</p><p>Second paragraph text.</p><p>Third paragraph text.</p></div></div></body></html>');
  const body=document.querySelector('.body');
  const paragraphs=Array.from(body.querySelectorAll('p'));
  const boxes=[
    {top:100,bottom:160},
    {top:182,bottom:242},
    {top:264,bottom:324}
  ];
  paragraphs.forEach((p,i)=>{p.getBoundingClientRect=()=>boxes[i];});

  // Tap in the 22px white space between paragraph 0 and paragraph 1 (y = 171)
  const gap0=findBookmarkGap(body,171,{target:body});
  assert.equal(gap0?.blockIndex,0);
  assert.equal(gap0?.prev,paragraphs[0]);
  assert.equal(gap0?.snippet,'First paragraph text.');

  // Tap in the middle of paragraph 1 (y = 212) does NOT trigger a bookmark
  assert.equal(findBookmarkGap(body,212,{target:paragraphs[1]}),null);

  // Anchor resolution falls back to snippet if paragraph index shifted
  const resolved=resolveBookmarkAnchor(body,{blockIndex:0,snippet:'Second paragraph text.'});
  assert.equal(resolved?.blockIndex,1);
  assert.equal(resolved?.anchor,paragraphs[1]);

  // Marker builds inward-facing triangle + dashed line
  const marker=createBookmarkMarker(document,{blockIndex:1});
  assert.equal(marker.className,'reader-bookmark-marker');
  assert.ok(marker.querySelector('.reader-bookmark-triangle polygon'),'renders inward-facing triangle SVG');
  assert.ok(marker.querySelector('.reader-bookmark-line'),'renders dashed line across card');

  // Paragraph-break scroll snapping snaps mid-paragraph scroll up to paragraph top
  paragraphs[0].getBoundingClientRect=()=>({top:-220,bottom:-120});
  paragraphs[1].getBoundingClientRect=()=>({top:-34,bottom:86});
  paragraphs[2].getBoundingClientRect=()=>({top:108,bottom:228});
  assert.equal(snapScrollYToParagraphBreak(body,500,{inset:16,viewportHeight:800}),450,'snaps mid-paragraph reading position to paragraph start');
  // Already at/below reading line stays unchanged
  paragraphs[1].getBoundingClientRect=()=>({top:18,bottom:138});
  assert.equal(snapScrollYToParagraphBreak(body,500,{inset:16,viewportHeight:800}),500);
});

