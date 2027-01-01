import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {PRE_TRIAGE_MAX_VISIBLE,PRE_TRIAGE_SKIP_COOLDOWN_MS,relativeTimeLabel,preTriageLayout,createPreTriageStore,createPreTriageOverlay} from '../public/pre-triage.js';
import {preferences} from '../public/preferences.js';

function memoryStorage(){
  const map=new Map();
  return {
    getItem:key=>map.has(key)?map.get(key):null,
    setItem:(key,value)=>map.set(key,String(value)),
    removeItem:key=>map.delete(key)
  };
}

test('relativeTimeLabel always formats concise relative times',()=>{
  const now=Date.UTC(2026,11,25,12,0,0);
  const ago=sec=>({story_timestamp:Math.floor((now-sec*1000)/1000)});
  assert.equal(relativeTimeLabel(ago(20),now),'Just now');
  assert.equal(relativeTimeLabel(ago(12*60),now),'12m ago');
  assert.equal(relativeTimeLabel(ago(3*3600),now),'3h ago');
  assert.equal(relativeTimeLabel(ago(2*86400),now),'2d ago');
  assert.equal(relativeTimeLabel(ago(14*86400),now),'2w ago');
  assert.equal(relativeTimeLabel(ago(65*86400),now),'2mo ago');
  assert.equal(relativeTimeLabel(ago(400*86400),now),'1y ago');
  assert.equal(relativeTimeLabel({},now),'');
});

test('preTriageLayout arranges up to 4 cards in a spaced 2x2 parallelogram',()=>{
  const layout=preTriageLayout(12,{width:390,height:780,turn:1});
  assert.equal(layout.slots.length,PRE_TRIAGE_MAX_VISIBLE);
  assert.equal(layout.slots.length,4);

  const byCol={0:[],1:[]};
  for(const slot of layout.slots){
    byCol[slot.col].push(slot);
    assert.ok(slot.y>=80,'cards stay below top indicator area');
    assert.ok(slot.y+layout.height<=780-70,'cards leave room above bottom action buttons');
  }
  assert.equal(byCol[0].length,2);
  assert.equal(byCol[1].length,2);

  // Parallelogram geometry: right column sits shifted downward relative to left column,
  // with parallel vertical spacing on both columns and clean horizontal separation.
  const [leftTop,leftBottom]=byCol[0].sort((a,b)=>a.y-b.y);
  const [rightTop,rightBottom]=byCol[1].sort((a,b)=>a.y-b.y);
  assert.ok(rightTop.x>leftTop.x+layout.width+10,'top row cards have clear horizontal spacing');
  assert.ok(rightBottom.x>leftBottom.x+layout.width+10,'bottom row cards have clear horizontal spacing');
  assert.ok(rightTop.y>leftTop.y+50,'right top card is shifted down relative to left top');
  assert.ok(rightBottom.y>leftBottom.y+50,'right bottom card is shifted down relative to left bottom');
  const leftRise=leftBottom.y-leftTop.y;
  const rightRise=rightBottom.y-rightTop.y;
  assert.ok(Math.abs(leftRise-rightRise)<25,'left and right column spans stay parallel');
});

test('createPreTriageStore seeds retroactive items, surfaces newly arrived stories, and persists a 1-hour skip cooldown',()=>{
  const storage=memoryStorage();
  const store=createPreTriageStore(storage);
  assert.equal(PRE_TRIAGE_SKIP_COOLDOWN_MS,60*60*1000);
  assert.equal(store.isSeeded(),false);
  assert.equal(store.inCooldown(1000),false);
  assert.deepEqual(store.unseen([{story_hash:'a:1'}]),[],'unseeded store never dumps retroactive backlog');

  store.seed(['a:1','a:2']);
  assert.equal(store.isSeeded(),true);
  assert.deepEqual(store.unseen([{story_hash:'a:1'},{story_hash:'a:3'}]).map(s=>s.story_hash),['a:3']);

  store.markHandled(['a:3']);
  const t0=Date.UTC(2026,11,26,10,0,0);
  const until=store.startCooldown(PRE_TRIAGE_SKIP_COOLDOWN_MS,t0);
  assert.equal(until,t0+60*60*1000);
  assert.equal(store.inCooldown(t0),true);
  assert.equal(store.inCooldown(t0+59*60*1000),true);
  assert.equal(store.inCooldown(t0+60*60*1000),false);

  const reloaded=createPreTriageStore(storage);
  assert.equal(reloaded.isSeeded(),true);
  assert.equal(reloaded.has('a:3'),true);
  assert.equal(reloaded.inCooldown(t0+30*60*1000),true,'1-hour skip cooldown persists across app reopen');
  assert.equal(reloaded.inCooldown(t0+61*60*1000),false,'cooldown expires after 1 hour');
  assert.deepEqual(reloaded.unseen([{story_hash:'a:3'},{story_hash:'a:4'}]).map(s=>s.story_hash),['a:4']);

  reloaded.clearCooldown();
  assert.equal(reloaded.inCooldown(t0+1000),false);

  reloaded.startCooldown(PRE_TRIAGE_SKIP_COOLDOWN_MS,t0);
  reloaded.reset();
  assert.equal(reloaded.isSeeded(),false);
  assert.equal(reloaded.inCooldown(t0+1000),false);
});

test('createPreTriageStore tracks explicit triaged flags and excludes main-deck triaged stories after reload',()=>{
  const storage=memoryStorage();
  const store=createPreTriageStore(storage);
  const early={story_hash:'early:1'};
  store.markTriaged([early]);
  assert.equal(early.triaged,true,'markTriaged sets story.triaged flag');
  assert.equal(store.isTriaged(early),true);
  assert.equal(store.isSeeded(),false,'marking before seeding does not prematurely flip seeded');

  store.seed(['seed:1']);
  const deferred={story_hash:'new:1'};
  const inMemoryFlagged={story_hash:'new:2',triaged:true};
  const unseen={story_hash:'new:3'};
  store.markTriaged([deferred]);
  assert.equal(deferred.triaged,true);
  assert.deepEqual(store.unseen([early,deferred,inMemoryFlagged,unseen]).map(s=>s.story_hash),['new:3']);

  // Reloading from storage with fresh API objects still remembers triaged hashes
  const reloaded=createPreTriageStore(storage);
  assert.equal(reloaded.isTriaged({story_hash:'new:1'}),true);
  assert.deepEqual(reloaded.unseen([{story_hash:'early:1'},{story_hash:'new:1'},{story_hash:'new:3'}]).map(s=>s.story_hash),['new:3']);
});

test('preTriageOverlay deals max 4 cards, updates unmanaged pill, refills on clear, supports immediate multi-step undo, and defers commit until finish',async()=>{
  const {document,window}=parseHTML('<!doctype html><html><body><main></main></body></html>');
  window.requestAnimationFrame=fn=>fn(performance.now());
  const main=document.querySelector('main');
  const now=Date.UTC(2026,11,25,12,0,0);
  const stories=Array.from({length:9},(_,i)=>({
    story_hash:'s:'+i,
    story_feed_id:'1',
    story_title:'Story '+i,
    story_timestamp:Math.floor((now-(i+1)*600000)/1000)
  }));
  const feeds={'1':{feed_title:'Morning Dispatch'}};

  let committed=null;
  let closed=false;
  const controller=createPreTriageOverlay(document.body,{
    stories,
    feeds,
    blurTarget:main,
    reducedMotion:true,
    now:()=>now,
    onCommit:result=>{committed=result;},
    onClose:()=>{closed=true;}
  });

  assert.equal(controller.active,true);
  assert.equal(main.classList.contains('pre-triage-blurred'),true);
  assert.equal(controller.overlay.querySelectorAll('.pre-triage-card').length,4,'shows at most 4 cards at a time');
  assert.equal(controller.overlay.querySelector('.pre-triage-counter').textContent,'9 new');

  // Top indicators match main-deck direction: Left = To stack, Right = Mark as read
  assert.equal(controller.overlay.querySelector('.pre-triage-indicator.left .pre-triage-indicator-label').textContent,'To stack');
  assert.equal(controller.overlay.querySelector('.pre-triage-indicator.right .pre-triage-indicator-label').textContent,'Mark as read');

  // Feed title and relative time are at the bottom of the card
  const firstCard=controller.overlay.querySelector('.pre-triage-card');
  assert.equal(firstCard.querySelector('.pre-triage-card-feed').textContent,'Morning Dispatch');
  assert.equal(firstCard.querySelector('.pre-triage-card-time').textContent,'10m ago');
  assert.equal(firstCard.querySelector('.pre-triage-card-badge.left').textContent,'To stack');
  assert.equal(firstCard.querySelector('.pre-triage-card-badge.right').textContent,'Mark as read');

  const undoBtn=controller.overlay.querySelector('.pre-triage-undo-btn');
  assert.equal(undoBtn.hidden,true);

  // Swipe 1st card left (to stack): pill drops to 8 new, undo immediately usable, replacement card enters
  controller.swipeTop(-1);
  assert.equal(controller.remainingCount,8);
  assert.equal(controller.overlay.querySelector('.pre-triage-counter').textContent,'8 new');
  assert.equal(undoBtn.hidden,false,'undo button is immediately usable');
  assert.equal(committed,null,'commit is deferred until all cards finish');

  // Swipe 2nd card right (discard / mark read)
  controller.swipeTop(1);
  assert.equal(controller.remainingCount,7);
  assert.equal(controller.pendingCount,2);

  // Undo both actions (multi-step undo)
  undoBtn.click();
  assert.equal(controller.remainingCount,8);
  assert.equal(controller.pendingCount,1);
  undoBtn.click();
  assert.equal(controller.remainingCount,9);
  assert.equal(controller.pendingCount,0);
  assert.equal(undoBtn.hidden,true);

  // Swipe all 9 cards (4 left = stack, 5 right = discard)
  for(let i=0;i<9;i++)controller.swipeTop(i<4?-1:1);
  await new Promise(resolve=>setTimeout(resolve,20));

  assert.equal(closed,true);
  assert.equal(main.classList.contains('pre-triage-blurred'),false);
  assert.ok(committed,'commit runs once all cards are triaged and blur clears');
  assert.equal(committed.stacked.length,4);
  assert.equal(committed.discarded.length,5);
  assert.equal(committed.skipped,false);
  assert.equal(committed.debug,false);
});

test('Skip for now closes overlay, unblurs, and preserves skipped cards while committing prior swipes',async()=>{
  const {document,window}=parseHTML('<!doctype html><html><body><main></main></body></html>');
  window.requestAnimationFrame=fn=>fn(performance.now());
  const main=document.querySelector('main');
  const stories=Array.from({length:4},(_,i)=>({story_hash:'k:'+i,story_title:'Card '+i,story_timestamp:1700000000}));

  let committed=null;
  const controller=createPreTriageOverlay(document.body,{
    stories,
    blurTarget:main,
    reducedMotion:true,
    debug:true,
    onCommit:result=>{committed=result;}
  });

  const skipLabel=controller.overlay.querySelector('.pre-triage-skip-label');
  const skipBtn=controller.overlay.querySelector('.pre-triage-skip-btn');
  assert.equal(skipLabel.textContent,'Skip for now');
  assert.equal(skipBtn.getAttribute('aria-label'),'Skip for now');

  controller.swipeTop(1);
  skipBtn.click();
  await new Promise(resolve=>setTimeout(resolve,20));

  assert.equal(main.classList.contains('pre-triage-blurred'),false);
  assert.equal(committed.skipped,true);
  assert.equal(committed.debug,true,'debug flag is propagated so app treats debug cards as non-actionable');
  assert.equal(committed.discarded.length,1);
  assert.equal(committed.stacked.length,0);
});

test('preTriage preference defaults to false and accepts explicit true',()=>{
  assert.equal(preferences({}).preTriage,false);
  assert.equal(preferences({preTriage:'true'}).preTriage,false);
  assert.equal(preferences({preTriage:true}).preTriage,true);
});

test('archiveArticleUrl builds an archive.ph lookup URL from the clean base URL',async()=>{
  const {archiveArticleUrl}=await import('../public/logic.js');
  assert.equal(
    archiveArticleUrl('https://www.nytimes.com/2026/12/25/tech/story.html?utm_source=rss&smid=share#comments'),
    'https://archive.ph/newest/https://www.nytimes.com/2026/12/25/tech/story.html'
  );
  assert.equal(archiveArticleUrl('javascript:alert(1)'),'');
  assert.equal(archiveArticleUrl('https://user:pass@example.com/post'),'');
  assert.equal(archiveArticleUrl('not-a-url'),'');
});

test('preTriageOverlay preview mode renders 85% article card with source title link, flips back cleanly, pauses videos, and supports direct triage + undo',async()=>{
  const {document,window}=parseHTML('<!doctype html><html><body><main></main></body></html>');
  window.requestAnimationFrame=fn=>fn(performance.now());
  const main=document.querySelector('main');
  const now=Date.UTC(2026,11,25,12,0,0);
  const stories=Array.from({length:8},(_,i)=>({
    story_hash:'p:'+i,
    story_feed_id:'1',
    story_title:'Preview Story '+i,
    story_permalink:`https://example.com/story/${i}`,
    story_content:`<p>Body paragraph for story ${i}.</p>`,
    story_timestamp:Math.floor((now-(i+1)*600000)/1000)
  }));
  const feeds={'1':{feed_title:'Field Notes'}};

  let videoPaused=false;
  let committed=null;
  const controller=createPreTriageOverlay(document.body,{
    stories,
    feeds,
    blurTarget:main,
    reducedMotion:true,
    now:()=>now,
    renderPreview:(scrollEl,story)=>{
      const h=document.createElement('h1');
      h.className='pre-triage-preview-title';
      const a=document.createElement('a');
      a.href=story.story_permalink;
      a.textContent=story.story_title;
      h.append(a);
      const vid=document.createElement('video');
      vid.setAttribute('src','https://cdn.example.com/clip.mp4');
      vid.pause=()=>{videoPaused=true;};
      scrollEl.append(h,vid);
    },
    onCommit:result=>{committed=result;}
  });

  assert.equal(controller.previewActive,false);
  assert.equal(controller.remainingCount,8);

  // Open preview on top card
  controller.previewTop('tap');
  assert.equal(controller.previewActive,true);
  const titleLink=controller.overlay.querySelector('.pre-triage-preview-title a');
  assert.ok(titleLink,'title in preview mode links to article source');
  assert.match(titleLink.getAttribute('href'),/^https:\/\/example\.com\/story\/\d+$/);
  const flipper=controller.overlay.querySelector('.pre-triage-preview-flipper');
  assert.ok(flipper,'preview flipper is mounted');
  assert.equal(flipper.classList.contains('is-reading'),true,'preview flipper flattens 3D layer with .is-reading once settled for smooth scrolling');
  assert.equal(flipper.style.transform,'','reading mode clears transform so iOS Safari keeps native compositor scrolling');

  // Flip back pauses preview videos, keeps unmanaged count unchanged, and restores card visibility
  controller.closePreview('back');
  assert.equal(flipper.classList.contains('is-reading'),false,'.is-reading is removed when closing preview');
  assert.equal(videoPaused,true,'inline preview video is paused when closing preview');
  assert.equal(controller.previewActive,false);
  assert.equal(controller.remainingCount,8);
  assert.equal(controller.pendingCount,0);

  // Open preview again and swipe right to discard directly from preview
  controller.previewTop('swipeUp');
  assert.equal(controller.previewActive,true);
  controller.swipeTop(1);
  assert.equal(controller.previewActive,false);
  assert.equal(controller.remainingCount,7);
  assert.equal(controller.pendingCount,1);

  // Undo restores the card cleanly back to 8 unmanaged
  controller.undo();
  assert.equal(controller.remainingCount,8);
  assert.equal(controller.pendingCount,0);

  // Swipe left from preview moves card to stack, then skip commits it as stacked
  controller.previewTop('tap');
  controller.swipeTop(-1);
  controller.skip();
  await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(committed.stacked.length,1);
  assert.equal(committed.discarded.length,0);
});


