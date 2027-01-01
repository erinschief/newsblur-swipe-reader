import {articleAuthor,decodeStoryTitle} from './logic.js';
import {publicationDate} from './visibility.js';

export const PRE_TRIAGE_MAX_VISIBLE=4;
export const PRE_TRIAGE_SKIP_COOLDOWN_MS=60*60*1000;
const SEEN_STORAGE_KEY='fieldnotes.preTriageSeen';
const MAX_STORED_HASHES=2000;

export function relativeTimeLabel(story,now=Date.now()){
  const date=publicationDate(story);
  if(!date)return '';
  const nowMs=now instanceof Date?now.getTime():Number(now);
  const diffSec=Math.max(0,Math.floor((nowMs-date.getTime())/1000));
  if(diffSec<60)return 'Just now';
  const diffMin=Math.floor(diffSec/60);
  if(diffMin<60)return `${diffMin}m ago`;
  const diffHr=Math.floor(diffMin/60);
  if(diffHr<24)return `${diffHr}h ago`;
  const diffDay=Math.floor(diffHr/24);
  if(diffDay<7)return `${diffDay}d ago`;
  const diffWeek=Math.floor(diffDay/7);
  if(diffDay<30)return `${diffWeek}w ago`;
  const diffMonth=Math.floor(diffDay/30.4375);
  if(diffDay<365)return `${Math.max(1,diffMonth)}mo ago`;
  const diffYear=Math.floor(diffDay/365.25);
  return `${Math.max(1,diffYear)}y ago`;
}

// Four spaced cards arranged in a clean parallelogram (two columns, right column
// shifted downward relative to the left column so opposite sides stay parallel):
//   [0]
//           [1]
//   [2]
//           [3]
const PARALLELOGRAM_SLOTS=[
  {col:0,row:0,ax:0.04,ay:0.02,angle:-6.5},
  {col:1,row:0,ax:0.96,ay:0.24,angle:6.5},
  {col:0,row:1,ax:0.04,ay:0.72,angle:5.5},
  {col:1,row:1,ax:0.96,ay:0.94,angle:-5.5}
];

export function preTriageLayout(count,{width,height,turn=0,topPad=0}){
  const visible=Math.min(PRE_TRIAGE_MAX_VISIBLE,Math.max(0,count));
  const fieldW=Math.min(width,620);
  const fieldLeft=(width-fieldW)/2;
  const cardW=Math.min(176,Math.max(130,Math.round(fieldW*0.41)));
  const cardH=Math.round(cardW*1.32);
  const resolvedTopPad=Math.max(82,Number.isFinite(topPad)?topPad:0);
  const bottomPad=74;
  const sidePad=14;
  const usableW=Math.max(0,fieldW-cardW-sidePad*2);
  const usableH=Math.max(0,height-cardH-resolvedTopPad-bottomPad);

  const slots=PARALLELOGRAM_SLOTS.slice(0,visible).map((slot,i)=>{
    // Subtle tactile jitter while keeping the four-card parallelogram clearly spaced.
    const jitterX=Math.sin(turn*2.1+i*1.7)*0.02;
    const jitterY=Math.cos(turn*1.5+i*2.3)*0.018;
    const x=fieldLeft+sidePad+usableW*Math.max(0,Math.min(1,slot.ax+jitterX));
    const y=resolvedTopPad+usableH*Math.max(0,Math.min(1,slot.ay+jitterY));
    const angle=slot.angle+Math.sin(turn+i*2)*2.0;
    return {slotIndex:i,col:slot.col,row:slot.row,x,y,angle};
  });

  return {width:cardW,height:cardH,slots};
}

export function createPreTriageStore(storage){
  let seeded=false;
  let hashes=[];
  let hashSet=new Set();
  let cooldownUntil=0;

  function load(){
    try{
      const raw=JSON.parse(storage?.getItem?.(SEEN_STORAGE_KEY)||'null');
      if(raw&&typeof raw==='object'){
        seeded=raw.seeded===true;
        hashes=Array.isArray(raw.hashes)?raw.hashes.filter(h=>typeof h==='string'&&h.length).slice(-MAX_STORED_HASHES):[];
        hashSet=new Set(hashes);
        cooldownUntil=Number.isFinite(raw.cooldownUntil)&&raw.cooldownUntil>0?raw.cooldownUntil:0;
      }
    }catch{
      seeded=false;hashes=[];hashSet=new Set();cooldownUntil=0;
    }
  }

  function save(){
    try{
      const payload={seeded,hashes:hashes.slice(-MAX_STORED_HASHES)};
      if(cooldownUntil>0)payload.cooldownUntil=cooldownUntil;
      storage?.setItem?.(SEEN_STORAGE_KEY,JSON.stringify(payload));
      return true;
    }catch{return false;}
  }

  function addHashes(list){
    let changed=false;
    for(const hash of list||[]){
      if(typeof hash!=='string'||!hash||hashSet.has(hash))continue;
      hashSet.add(hash);
      hashes.push(hash);
      changed=true;
    }
    if(hashes.length>MAX_STORED_HASHES){
      hashes=hashes.slice(-MAX_STORED_HASHES);
      hashSet=new Set(hashes);
    }
    return changed;
  }

  load();

  return {
    isSeeded:()=>seeded,
    has:hash=>hashSet.has(hash),
    isTriaged(storyOrHash){
      if(!storyOrHash)return false;
      if(typeof storyOrHash==='string')return hashSet.has(storyOrHash);
      return storyOrHash.triaged===true||(Boolean(storyOrHash.story_hash)&&hashSet.has(storyOrHash.story_hash));
    },
    size:()=>hashSet.size,
    cooldownUntil:()=>cooldownUntil,
    inCooldown(now=Date.now()){
      const nowMs=now instanceof Date?now.getTime():Number(now);
      return cooldownUntil>nowMs;
    },
    startCooldown(durationMs=PRE_TRIAGE_SKIP_COOLDOWN_MS,now=Date.now()){
      const nowMs=now instanceof Date?now.getTime():Number(now);
      const ms=Math.max(0,Number(durationMs)||0);
      cooldownUntil=ms>0?nowMs+ms:0;
      save();
      return cooldownUntil;
    },
    clearCooldown(){
      if(!cooldownUntil)return;
      cooldownUntil=0;
      save();
    },
    seed(list=[]){
      seeded=true;
      addHashes(list);
      save();
    },
    markTriaged(list=[]){
      const toAdd=[];
      for(const item of list||[]){
        if(!item)continue;
        if(typeof item==='string'){
          if(item)toAdd.push(item);
        }else if(typeof item==='object'){
          item.triaged=true;
          if(typeof item.story_hash==='string'&&item.story_hash)toAdd.push(item.story_hash);
        }
      }
      if(addHashes(toAdd))save();
    },
    markHandled(list=[]){
      const toAdd=[];
      for(const item of list||[]){
        if(!item)continue;
        if(typeof item==='string'){
          if(item)toAdd.push(item);
        }else if(typeof item==='object'){
          item.triaged=true;
          if(typeof item.story_hash==='string'&&item.story_hash)toAdd.push(item.story_hash);
        }
      }
      const changed=addHashes(toAdd);
      if(changed||!seeded){seeded=true;save();}
    },
    unseen(stories=[]){
      if(!seeded)return [];
      return stories.filter(story=>story?.story_hash&&story.triaged!==true&&!hashSet.has(story.story_hash));
    },
    reset(){
      seeded=false;hashes=[];hashSet=new Set();cooldownUntil=0;
      try{storage?.removeItem?.(SEEN_STORAGE_KEY);}catch{}
    }
  };
}

function storyFeedLabel(story,feeds,doc){
  const feedTitle=feeds?.[story.story_feed_id]?.feed_title||story.publisher||'';
  if(feedTitle)return decodeStoryTitle(feedTitle,doc);
  return articleAuthor(story,feeds?.[story.story_feed_id])||'';
}

export function createPreTriageOverlay(container,{
  stories=[],
  feeds={},
  blurTarget=null,
  blurTargets=null,
  topOffset=52,
  turn=0,
  debug=false,
  reducedMotion=false,
  now=()=>Date.now(),
  renderPreview=null,
  onCommit=()=>{},
  onClose=()=>{}
}={}){
  if(!stories.length)return null;
  const doc=container.ownerDocument;
  const win=doc.defaultView||globalThis;
  const raf=fn=>win.requestAnimationFrame?win.requestAnimationFrame(fn):setTimeout(()=>fn(performance.now()),16);
  const targets=(Array.isArray(blurTargets)?blurTargets:[blurTarget]).filter(Boolean);
  const setBlurred=on=>{for(const target of targets)target?.classList?.toggle?.('pre-triage-blurred',on);};

  const physics={
    speedScale:0.90,
    friction:0.96,
    threshold:84,
    flickThreshold:0.38,
    upThreshold:60,
    upFlickThreshold:0.34,
    previewWidthRatio:0.85,
    flipMs:460
  };

  // Build overlay DOM
  const overlay=doc.createElement('div');
  const clampedTop=Math.max(0,Math.round(topOffset));
  overlay.className=clampedTop===0?'pre-triage-overlay has-top-inset':'pre-triage-overlay';
  overlay.setAttribute('role','dialog');
  overlay.setAttribute('aria-modal','true');
  overlay.setAttribute('aria-label',debug?'Pre-triage test mode':'Pre-triage new articles');
  overlay.style.top=clampedTop+'px';

  // Top indicators (To stack ← | N new | Mark as read →) stay above both the mess and expanded preview
  const indicators=doc.createElement('div');
  indicators.className='pre-triage-indicators';

  const indLeft=doc.createElement('button');
  indLeft.type='button';
  indLeft.className='pre-triage-indicator left';
  indLeft.setAttribute('aria-label','Move top card to stack');
  indLeft.innerHTML='<span class="pre-triage-indicator-label">To stack</span><span class="pre-triage-indicator-arrow" aria-hidden="true"><svg width="20" height="12" viewBox="0 0 24 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 7H3"/><path d="M9 1.5 3 7l6 5.5"/></svg></span>';

  const pill=doc.createElement('span');
  pill.className='pre-triage-counter';
  pill.setAttribute('role','status');
  pill.setAttribute('aria-live','polite');

  const indRight=doc.createElement('button');
  indRight.type='button';
  indRight.className='pre-triage-indicator right';
  indRight.setAttribute('aria-label','Mark top card as read');
  indRight.innerHTML='<span class="pre-triage-indicator-label">Mark as read</span><span class="pre-triage-indicator-arrow" aria-hidden="true"><svg width="20" height="12" viewBox="0 0 24 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h18"/><path d="m15 1.5 6 5.5-6 5.5"/></svg></span>';

  indicators.append(indLeft,pill,indRight);

  // Interactive card mess stage
  const stage=doc.createElement('div');
  stage.className='pre-triage-stage';

  // Bottom-center translucent Undo button (immediately usable as soon as it appears)
  const undoBtn=doc.createElement('button');
  undoBtn.type='button';
  undoBtn.className='pre-triage-action-btn pre-triage-undo-btn';
  undoBtn.setAttribute('aria-label','Undo last pre-triage action');
  undoBtn.hidden=true;
  undoBtn.innerHTML='<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg><span class="pre-triage-undo-count" hidden>0</span>';
  const undoCountEl=undoBtn.querySelector('.pre-triage-undo-count');

  // Bottom-right translucent "Skip for now" button with label above
  const skipWrap=doc.createElement('div');
  skipWrap.className='pre-triage-skip-wrap';
  const skipLabel=doc.createElement('span');
  skipLabel.className='pre-triage-skip-label';
  skipLabel.textContent='Skip for now';
  skipLabel.setAttribute('aria-hidden','true');
  const skipBtn=doc.createElement('button');
  skipBtn.type='button';
  skipBtn.className='pre-triage-action-btn pre-triage-skip-btn';
  skipBtn.setAttribute('aria-label','Skip for now');
  skipBtn.innerHTML='<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
  skipWrap.append(skipLabel,skipBtn);

  // Separate GPU-composited scrim & 3D preview host (no opacity transition on the 3D ancestor)
  const previewScrim=doc.createElement('div');
  previewScrim.className='pre-triage-preview-scrim';
  previewScrim.setAttribute('aria-hidden','true');

  const previewStage=doc.createElement('div');
  previewStage.className='pre-triage-preview-stage';
  previewStage.setAttribute('aria-hidden','true');

  overlay.append(indicators,stage,undoBtn,skipWrap,previewScrim,previewStage);
  container.append(overlay);

  const stageW=overlay.clientWidth||win.visualViewport?.width||win.innerWidth||390;
  const stageH=overlay.clientHeight||Math.max(400,(win.visualViewport?.height||win.innerHeight||844)-clampedTop);
  const indicatorBottom=indicators.getBoundingClientRect?.().bottom||0;
  const overlayTop=overlay.getBoundingClientRect?.().top||0;
  const measuredTopPad=indicatorBottom>overlayTop?Math.ceil(indicatorBottom-overlayTop)+10:0;
  const layout=preTriageLayout(Math.min(PRE_TRIAGE_MAX_VISIBLE,stories.length),{width:stageW,height:stageH,turn,topPad:measuredTopPad});

  let closed=false;
  let finishing=false;
  let topZ=10;
  let previewing=null; // { cardObj, flipper, targetX, targetY, targetW, targetH, s0, dx, dy }
  let animatingPreview=false;
  const activeBySlot=new Array(layout.slots.length).fill(null);
  const waitingQueue=stories.slice(layout.slots.length);
  const pendingActions=[]; // { cardObj, story, action:'discard'|'stack', dir, slotIndex }
  let finishTimer=null;

  function unmanagedCount(){
    const onTable=activeBySlot.filter(c=>c&&!c.dismissed).length;
    return onTable+waitingQueue.length;
  }

  function updatePill(){
    const n=unmanagedCount();
    pill.textContent=debug?`${n} new · test`:`${n} new`;
  }

  function updateUndoUI(){
    const n=pendingActions.length;
    const show=n>0&&!finishing&&!closed&&!previewing;
    undoBtn.hidden=!show;
    undoBtn.classList.toggle('is-visible',show);
    undoCountEl.hidden=n<=1;
    undoCountEl.textContent=String(n);
    skipWrap.hidden=Boolean(previewing);
  }

  function setIndicatorState(dir,progress){
    indLeft.classList.remove('is-engaged','is-ready');
    indRight.classList.remove('is-engaged','is-ready');
    if(dir<0&&progress>0.15)indLeft.classList.add(progress>=1?'is-ready':'is-engaged');
    else if(dir>0&&progress>0.15)indRight.classList.add(progress>=1?'is-ready':'is-engaged');
  }

  function applyCardTransform(cardObj,scale=1){
    const s=scale!==1?` scale(${scale})`:'';
    cardObj.el.style.transform=`translate3d(${cardObj.x.toFixed(1)}px,${cardObj.y.toFixed(1)}px,0) rotate(${cardObj.angle.toFixed(2)}deg)${s}`;
  }

  function buildDefaultPreviewContent(scrollEl,story){
    const titleEl=doc.createElement('h1');
    titleEl.className='pre-triage-preview-title';
    const titleText=decodeStoryTitle(story.story_title||'Untitled story',doc);
    const linkHref=story.story_permalink&&/^https?:\/\//i.test(story.story_permalink)?story.story_permalink:'';
    if(linkHref){
      const a=doc.createElement('a');
      a.href=linkHref;
      a.target='_self';
      a.rel='noopener noreferrer';
      a.textContent=titleText;
      titleEl.append(a);
    }else{
      titleEl.textContent=titleText;
    }

    const metaEl=doc.createElement('div');
    metaEl.className='pre-triage-preview-meta';
    const bylineParts=[articleAuthor(story,feeds[story.story_feed_id]),storyFeedLabel(story,feeds,doc)].filter(Boolean);
    const bylineSpan=doc.createElement('span');
    bylineSpan.textContent=bylineParts.join(' · ');
    const timeSpan=doc.createElement('span');
    timeSpan.textContent=relativeTimeLabel(story,now());
    metaEl.append(bylineSpan,timeSpan);

    const bodyEl=doc.createElement('div');
    bodyEl.className='body pre-triage-preview-body';
    const plain=String(story.story_content||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
    const p=doc.createElement('p');
    p.textContent=plain||'No preview text available.';
    bodyEl.append(p);

    scrollEl.append(titleEl,metaEl,bodyEl);
  }

  function createCardElement(story,slotIndex){
    const slot=layout.slots[slotIndex];
    const el=doc.createElement('div');
    el.className='pre-triage-card';
    el.style.width=layout.width+'px';
    el.style.height=layout.height+'px';
    topZ+=1;
    el.style.zIndex=String(topZ);

    const paper=doc.createElement('div');
    paper.className='pre-triage-card-paper';

    const badgeLeft=doc.createElement('span');
    badgeLeft.className='pre-triage-card-badge left';
    badgeLeft.textContent='To stack';

    const badgeRight=doc.createElement('span');
    badgeRight.className='pre-triage-card-badge right';
    badgeRight.textContent='Mark as read';

    const badgeUp=doc.createElement('span');
    badgeUp.className='pre-triage-card-badge up';
    badgeUp.textContent='Preview ↑';

    const heading=doc.createElement('h2');
    heading.textContent=decodeStoryTitle(story.story_title||'Untitled story',doc);

    const meta=doc.createElement('div');
    meta.className='pre-triage-card-meta';

    const feedEl=doc.createElement('span');
    feedEl.className='pre-triage-card-feed';
    feedEl.textContent=storyFeedLabel(story,feeds,doc);
    feedEl.hidden=!feedEl.textContent;

    const timeEl=doc.createElement('span');
    timeEl.className='pre-triage-card-time';
    timeEl.textContent=relativeTimeLabel(story,now());
    timeEl.hidden=!timeEl.textContent;

    meta.append(feedEl,timeEl);
    el.append(paper,badgeLeft,badgeRight,badgeUp,heading,meta);

    const cardObj={
      story,
      el,
      badgeLeft,
      badgeRight,
      badgeUp,
      slotIndex,
      w:layout.width,
      h:layout.height,
      x:slot.x,
      y:slot.y,
      angle:slot.angle,
      restX:slot.x,
      restY:slot.y,
      restAngle:slot.angle,
      grabbed:false,
      dismissed:false,
      animToken:0
    };

    attachDragPhysics(cardObj);
    stage.append(el);
    return cardObj;
  }

  // Slide a card down from above the top edge (solid, no opacity fade)
  function slideCardInFromTop(cardObj,delay=0){
    cardObj.animToken+=1;
    const token=cardObj.animToken;
    if(reducedMotion){
      cardObj.x=cardObj.restX;cardObj.y=cardObj.restY;cardObj.angle=cardObj.restAngle;
      applyCardTransform(cardObj);
      return;
    }
    const startX=cardObj.restX+(cardObj.slotIndex%2===0?-14:14);
    const startY=-cardObj.h-36-cardObj.slotIndex*18;
    const startA=cardObj.restAngle*0.45;
    const duration=460;
    cardObj.x=startX;cardObj.y=startY;cardObj.angle=startA;
    applyCardTransform(cardObj);
    const beginTime=performance.now()+delay;

    function step(ts){
      if(closed||cardObj.animToken!==token||cardObj.grabbed||cardObj.dismissed)return;
      if(ts<beginTime){raf(step);return;}
      const t=Math.min(1,(ts-beginTime)/duration);
      const ease=1-Math.pow(1-t,4);
      cardObj.x=startX+(cardObj.restX-startX)*ease;
      cardObj.y=startY+(cardObj.restY-startY)*ease;
      cardObj.angle=startA+(cardObj.restAngle-startA)*ease;
      applyCardTransform(cardObj);
      if(t<1)raf(step);
      else{
        cardObj.x=cardObj.restX;cardObj.y=cardObj.restY;cardObj.angle=cardObj.restAngle;
        applyCardTransform(cardObj);
      }
    }
    raf(step);
  }

  // Slide a card back UP off the top of the screen (solid, no opacity fade)
  function slideCardUpOffScreen(cardObj,delay=0,onDone=()=>{}){
    cardObj.animToken+=1;
    const token=cardObj.animToken;
    cardObj.el.style.pointerEvents='none';
    if(reducedMotion){
      cardObj.el.remove();
      onDone();
      return;
    }
    const startX=cardObj.x,startY=cardObj.y,startA=cardObj.angle;
    const endY=-cardObj.h-44;
    const duration=320;
    const beginTime=performance.now()+delay;

    function step(ts){
      if(closed||cardObj.animToken!==token)return;
      if(ts<beginTime){raf(step);return;}
      const t=Math.min(1,(ts-beginTime)/duration);
      const ease=t*t*t;
      cardObj.x=startX;
      cardObj.y=startY+(endY-startY)*ease;
      cardObj.angle=startA*(1-ease*0.6);
      applyCardTransform(cardObj);
      if(t<1)raf(step);
      else{
        cardObj.el.remove();
        onDone();
      }
    }
    raf(step);
  }

  function settleCardBack(cardObj){
    cardObj.animToken+=1;
    const token=cardObj.animToken;
    cardObj.el.classList.remove('hint-left','hint-right','hint-up');
    cardObj.badgeLeft.style.opacity='0';
    cardObj.badgeRight.style.opacity='0';
    cardObj.badgeUp.style.opacity='0';
    if(reducedMotion){
      cardObj.x=cardObj.restX;cardObj.y=cardObj.restY;cardObj.angle=cardObj.restAngle;
      applyCardTransform(cardObj);
      return;
    }
    let x=cardObj.x,y=cardObj.y,angle=cardObj.angle;
    let vx=0,vy=0,va=0;
    let lastTime=performance.now();
    function step(ts){
      if(closed||cardObj.animToken!==token||cardObj.grabbed||cardObj.dismissed)return;
      const dt=Math.min(32,Math.max(4,ts-lastTime))/1000;
      lastTime=ts;
      const k=220,c=26;
      vx+=((cardObj.restX-x)*k-vx*c)*dt;
      vy+=((cardObj.restY-y)*k-vy*c)*dt;
      va+=((cardObj.restAngle-angle)*k-va*c)*dt;
      x+=vx*dt;y+=vy*dt;angle+=va*dt;
      cardObj.x=x;cardObj.y=y;cardObj.angle=angle;
      applyCardTransform(cardObj);
      if(Math.abs(cardObj.restX-x)<0.4&&Math.abs(cardObj.restY-y)<0.4&&Math.abs(cardObj.restAngle-angle)<0.1&&Math.hypot(vx,vy)<4){
        cardObj.x=cardObj.restX;cardObj.y=cardObj.restY;cardObj.angle=cardObj.restAngle;
        applyCardTransform(cardObj);
        return;
      }
      raf(step);
    }
    raf(step);
  }

  function finishSession({skipped=false}={}){
    if(finishing||closed)return;
    finishing=true;
    updateUndoUI();
    skipBtn.disabled=true;
    setIndicatorState(0,0);
    overlay.classList.remove('is-active');
    setBlurred(false);

    // Deferred processing: wait until the blur screen fades away before applying triages
    const fadeMs=reducedMotion?0:320;
    finishTimer=setTimeout(()=>{
      if(closed)return;
      const discarded=pendingActions.filter(a=>a.action==='discard').map(a=>a.story);
      const stacked=pendingActions.filter(a=>a.action==='stack').map(a=>a.story);
      cleanup();
      onCommit({discarded,stacked,skipped,debug});
    },fadeMs);
  }

  function refillSlotOrFinish(slotIndex){
    if(finishing||closed)return;
    // Wait until card is off-screen (caller invokes this upon off-screen completion),
    // then slide a new card down from the top into its vacated slot if more remain.
    if(waitingQueue.length>0&&!activeBySlot[slotIndex]){
      const nextStory=waitingQueue.shift();
      const nextCard=createCardElement(nextStory,slotIndex);
      activeBySlot[slotIndex]=nextCard;
      slideCardInFromTop(nextCard,300);
      updatePill();
      return;
    }
    if(unmanagedCount()===0){
      finishSession({skipped:false});
    }
  }

  function slideCardOffTable(cardObj,dir,vxInit=0,vyInit=0,vrInit=0){
    if(cardObj.dismissed||finishing||closed)return;
    cardObj.dismissed=true;
    cardObj.animToken+=1;
    const token=cardObj.animToken;
    cardObj.el.style.pointerEvents='none';
    setIndicatorState(dir,1);

    if(activeBySlot[cardObj.slotIndex]===cardObj){
      activeBySlot[cardObj.slotIndex]=null;
    }

    pendingActions.push({
      cardObj,
      story:cardObj.story,
      action:dir<0?'stack':'discard',
      dir,
      slotIndex:cardObj.slotIndex
    });

    updatePill();
    updateUndoUI();
    setTimeout(()=>{if(!closed)setIndicatorState(0,0);},180);

    if(reducedMotion){
      cardObj.el.hidden=true;
      refillSlotOrFinish(cardObj.slotIndex);
      return;
    }

    const baseSpeed=0.72*physics.speedScale;
    const userBoost=Math.min(0.65,Math.abs(vxInit)*0.45)*physics.speedScale;
    let vx=dir*(baseSpeed+userBoost);
    let vy=Math.max(-0.32,Math.min(0.32,vyInit*0.42));
    let vr=vrInit+dir*0.014;
    let x=cardObj.x,y=cardObj.y,angle=cardObj.angle;
    let lastTime=performance.now();

    function step(ts){
      if(closed||cardObj.animToken!==token)return;
      const dt=Math.min(32,Math.max(4,ts-lastTime));
      lastTime=ts;
      const decay=Math.pow(physics.friction,dt/16.67);
      vx*=decay;vy*=decay;vr*=decay;
      const minSpeed=0.24*physics.speedScale;
      if(Math.abs(vx)<minSpeed)vx=dir*minSpeed;

      x+=vx*dt;y+=vy*dt;angle+=vr*dt;
      cardObj.x=x;cardObj.y=y;cardObj.angle=angle;
      applyCardTransform(cardObj);

      const offScreen=dir<0?(x+cardObj.w<-36):(x>stageW+36);
      if(offScreen){
        cardObj.el.hidden=true;
        refillSlotOrFinish(cardObj.slotIndex);
        return;
      }
      raf(step);
    }
    raf(step);
  }

  // ===========================================================================
  // Smooth 60fps GPU-Composited 3D Preview Mode (85% width article viewer)
  // ===========================================================================
  function previewTransform(tx,ty,tilt,scale,rotY){
    return `perspective(1200px) translate3d(${tx.toFixed(1)}px,${ty.toFixed(1)}px,0) rotate(${tilt.toFixed(2)}deg) scale(${scale.toFixed(4)}) rotateY(${rotY}deg)`;
  }

  function openCardPreview(cardObj,{mode='tap'}={}){
    if(previewing||animatingPreview||cardObj.dismissed||finishing||closed)return;
    animatingPreview=true;
    setIndicatorState(0,0);
    cardObj.el.classList.remove('is-grabbed','hint-left','hint-right','hint-up');
    cardObj.badgeLeft.style.opacity='0';
    cardObj.badgeRight.style.opacity='0';
    cardObj.badgeUp.style.opacity='0';

    const curStageW=overlay.clientWidth||stageW;
    const curStageH=overlay.clientHeight||stageH;
    const indRect=indicators.getBoundingClientRect?.();
    const ovRect=overlay.getBoundingClientRect?.();
    const indicatorBottomY=indRect&&ovRect&&indRect.bottom>ovRect.top?Math.ceil(indRect.bottom-ovRect.top):70;

    // 85% width (capped on wide screens like a comfortable reader card),
    // floating cleanly BELOW the top Discard / To stack indicators and ABOVE the other 5 cards.
    const targetW=Math.min(560,Math.round(curStageW*physics.previewWidthRatio));
    const targetX=Math.round((curStageW-targetW)/2);
    const targetY=indicatorBottomY+10;
    const targetH=Math.max(320,curStageH-targetY-22);

    const s0=cardObj.w/targetW;
    const startCenterX=cardObj.x+cardObj.w/2;
    const startCenterY=cardObj.y+cardObj.h/2;
    const startTx=startCenterX-targetW/2;
    const startTy=startCenterY-targetH/2;

    const frontH=Math.round(targetW*(cardObj.h/cardObj.w));
    const frontTop=Math.round((targetH-frontH)/2);

    const flipper=doc.createElement('div');
    flipper.className='pre-triage-preview-flipper is-flipping';
    flipper.style.width=targetW+'px';
    flipper.style.height=targetH+'px';
    flipper.style.transform=previewTransform(startTx,startTy,cardObj.angle,s0,0);

    // Front face (mini card snapshot at exact mini-card aspect ratio)
    const frontFace=doc.createElement('div');
    frontFace.className='pre-triage-preview-face pre-triage-preview-face-front';
    frontFace.style.top=frontTop+'px';
    frontFace.style.bottom='auto';
    frontFace.style.height=frontH+'px';

    const frontTitle=doc.createElement('h2');
    frontTitle.textContent=decodeStoryTitle(cardObj.story.story_title||'Untitled story',doc);
    const frontMeta=doc.createElement('div');
    frontMeta.className='pre-triage-card-meta';
    const frontFeed=doc.createElement('span');
    frontFeed.className='pre-triage-card-feed';
    frontFeed.textContent=storyFeedLabel(cardObj.story,feeds,doc);
    frontFeed.hidden=!frontFeed.textContent;
    const frontTime=doc.createElement('span');
    frontTime.className='pre-triage-card-time';
    frontTime.textContent=relativeTimeLabel(cardObj.story,now());
    frontTime.hidden=!frontTime.textContent;
    frontMeta.append(frontFeed,frontTime);
    frontFace.append(frontTitle,frontMeta);

    // Back face (pre-laid-out 85% scrollable article card from frame 0 — zero reflow)
    const backFace=doc.createElement('div');
    backFace.className='pre-triage-preview-face pre-triage-preview-face-back';
    const scrollEl=doc.createElement('div');
    scrollEl.className='pre-triage-preview-scroll';
    if(typeof renderPreview==='function')renderPreview(scrollEl,cardObj.story);
    else buildDefaultPreviewContent(scrollEl,cardObj.story);
    backFace.append(scrollEl);

    flipper.append(frontFace,backFace);
    previewStage.replaceChildren(flipper);
    previewStage.setAttribute('aria-hidden','false');
    previewScrim.setAttribute('aria-hidden','false');

    const previewObj={cardObj,flipper,scrollEl,targetX,targetY,targetW,targetH,s0,dx:0,dy:0,snapAnim:null};
    previewing=previewObj;
    updateUndoUI();
    attachPreviewGestures(previewObj);

    const enterReadingState=()=>{
      flipper.classList.remove('is-flipping');
      flipper.classList.add('is-reading');
      flipper.style.left=targetX+'px';
      flipper.style.top=targetY+'px';
      flipper.style.transform='';
      previewObj.dx=0;
      previewObj.dy=0;
    };

    if(reducedMotion||!flipper.animate){
      cardObj.el.style.visibility='hidden';
      previewScrim.classList.add('is-open');
      previewStage.classList.add('is-open');
      enterReadingState();
      animatingPreview=false;
      return;
    }

    // Double rAF promotes both GPU textures before frame 1 so the flip never drops frames
    raf(()=>{
      if(closed||previewing!==previewObj)return;
      cardObj.el.style.visibility='hidden';
      previewScrim.classList.add('is-open');
      previewStage.classList.add('is-open');

      raf(()=>{
        if(closed||previewing!==previewObj)return;
        const midTx=(startTx+targetX)/2;
        const midTy=mode==='swipeUp'?(targetY-62):(startTy+targetY)/2;
        const midS=s0+(1-s0)*0.5;
        const keyframes=[
          {
            transform:previewTransform(startTx,startTy,cardObj.angle,s0,0),
            offset:0,
            easing:'cubic-bezier(0.42, 0, 0.85, 0.45)'
          },
          {
            transform:previewTransform(midTx,midTy,cardObj.angle*0.35,midS,90),
            offset:mode==='swipeUp'?0.40:0.44,
            easing:'cubic-bezier(0.15, 0.55, 0.22, 1)'
          },
          {
            transform:previewTransform(targetX,targetY,0,1,180),
            offset:1
          }
        ];

        const anim=flipper.animate(keyframes,{duration:physics.flipMs,fill:'forwards'});
        anim.finished.catch(()=>{}).finally(()=>{
          if(closed||previewing!==previewObj)return;
          enterReadingState();
          anim.cancel();
          animatingPreview=false;
        });
      });
    });
  }

  function cancelSnapAnim(previewObj){
    if(previewObj?.snapAnim){
      try{previewObj.snapAnim.cancel();}catch{}
      previewObj.snapAnim=null;
    }
  }

  function snapPreviewBack(previewObj){
    const {flipper}=previewObj;
    cancelSnapAnim(previewObj);
    if(reducedMotion||!flipper.animate||(previewObj.dx===0&&previewObj.dy===0)){
      flipper.style.transform='';
      previewObj.dx=0;previewObj.dy=0;
      return;
    }
    const startTf=flipper.style.transform||'translate3d(0px,0px,0) rotate(0deg)';
    const endTf='translate3d(0px,0px,0) rotate(0deg)';
    const anim=flipper.animate([
      {transform:startTf},
      {transform:endTf}
    ],{duration:220,easing:'cubic-bezier(0.22, 0.72, 0.25, 1)',fill:'forwards'});
    previewObj.snapAnim=anim;
    anim.finished.catch(()=>{}).finally(()=>{
      if(previewObj.snapAnim===anim){
        previewObj.snapAnim=null;
        flipper.style.transform='';
        previewObj.dx=0;previewObj.dy=0;
      }
      try{anim.cancel();}catch{}
    });
  }

  function pausePreviewMedia(){
    for(const video of previewStage.querySelectorAll?.('video')||[]){
      try{video.pause?.();}catch{}
      if(video.hasAttribute?.('src')){
        video.removeAttribute('src');
        video.preload='none';
        try{video.load?.();}catch{}
      }
    }
  }

  function closeCardPreview({action='back',fromDx=0,fromDy=0,fromTilt=0}={}){
    if(!previewing||animatingPreview||closed)return;
    animatingPreview=true;
    const previewObj=previewing;
    cancelSnapAnim(previewObj);
    const {cardObj,flipper,targetX,targetY,targetW,targetH,s0}=previewObj;
    const curX=targetX+fromDx;
    const curY=targetY+fromDy;
    flipper.classList.remove('is-reading');
    flipper.classList.add('is-flipping');
    previewScrim.style.opacity='';

    const finalizeDiscardOrStack=(dir)=>{
      pausePreviewMedia();
      previewStage.replaceChildren();
      previewStage.classList.remove('is-open');
      previewStage.setAttribute('aria-hidden','true');
      previewScrim.classList.remove('is-open');
      previewScrim.setAttribute('aria-hidden','true');
      previewing=null;
      animatingPreview=false;

      cardObj.dismissed=true;
      cardObj.el.hidden=true;
      cardObj.el.style.visibility='';
      if(activeBySlot[cardObj.slotIndex]===cardObj)activeBySlot[cardObj.slotIndex]=null;
      pendingActions.push({cardObj,story:cardObj.story,action,dir,slotIndex:cardObj.slotIndex});
      updatePill();
      updateUndoUI();
      refillSlotOrFinish(cardObj.slotIndex);
    };

    if(action==='discard'||action==='stack'){
      const dir=action==='stack'?-1:1;
      setIndicatorState(dir,1);
      setTimeout(()=>{if(!closed)setIndicatorState(0,0);},190);
      previewScrim.classList.remove('is-open');
      if(reducedMotion||!flipper.animate){
        finalizeDiscardOrStack(dir);
        return;
      }
      const curStageW=overlay.clientWidth||stageW;
      const exitDx=(dir<0?-targetW-44:curStageW+44)-targetX;
      const anim=flipper.animate([
        {transform:`translate3d(${fromDx}px,${fromDy}px,0) rotate(${fromTilt}deg)`},
        {transform:`translate3d(${exitDx}px,${fromDy+14}px,0) rotate(${dir*7}deg)`}
      ],{duration:300,easing:'cubic-bezier(0.28, 0.08, 0.22, 1)',fill:'forwards'});
      anim.finished.catch(()=>{}).finally(()=>{
        if(!closed)finalizeDiscardOrStack(dir);
      });
      return;
    }

    const finalizeReturn=()=>{
      pausePreviewMedia();
      cardObj.x=cardObj.restX;
      cardObj.y=cardObj.restY;
      cardObj.angle=cardObj.restAngle;
      applyCardTransform(cardObj);
      cardObj.el.style.visibility='';
      previewStage.replaceChildren();
      previewStage.classList.remove('is-open');
      previewStage.setAttribute('aria-hidden','true');
      previewScrim.classList.remove('is-open');
      previewScrim.setAttribute('aria-hidden','true');
      previewing=null;
      animatingPreview=false;
      updateUndoUI();
    };

    previewScrim.classList.remove('is-open');
    if(reducedMotion||!flipper.animate){
      finalizeReturn();
      return;
    }

    flipper.style.left='0px';
    flipper.style.top='0px';
    flipper.style.transform=previewTransform(curX,curY,fromTilt,1,180);

    const restCenterX=cardObj.restX+cardObj.w/2;
    const restCenterY=cardObj.restY+cardObj.h/2;
    const endTx=restCenterX-targetW/2;
    const endTy=restCenterY-targetH/2;
    const midTx=(curX+endTx)/2;
    const midTy=(curY+endTy)/2;
    const midTilt=(fromTilt+cardObj.restAngle)/2;
    const midS=(1+s0)/2;
    const dur=Math.round(physics.flipMs*0.85);

    const anim=flipper.animate([
      {
        transform:previewTransform(curX,curY,fromTilt,1,180),
        offset:0,
        easing:'cubic-bezier(0.45, 0, 0.9, 0.5)'
      },
      {
        transform:previewTransform(midTx,midTy,midTilt,midS,90),
        offset:0.44,
        easing:'cubic-bezier(0.1, 0.5, 0.25, 1)'
      },
      {
        transform:previewTransform(endTx,endTy,cardObj.restAngle,s0,0),
        offset:1
      }
    ],{duration:dur,fill:'forwards'});

    anim.finished.catch(()=>{}).finally(()=>{
      if(!closed)finalizeReturn();
    });
  }

  function attachPreviewGestures(previewObj){
    const {flipper,scrollEl}=previewObj;
    let pid=null,startX=0,startY=0,lockedAxis=null,startScrollTop=0,samples=[];

    function applyPreviewDrag(dx,dy){
      previewObj.dx=dx;
      previewObj.dy=dy;
      const tilt=Math.max(-9,Math.min(9,dx*0.028));
      flipper.style.transform=`translate3d(${dx}px,${dy}px,0) rotate(${tilt}deg)`;
    }

    flipper.addEventListener('pointerdown',event=>{
      if(animatingPreview||previewing!==previewObj)return;
      if(event.button!==undefined&&event.button>0)return;
      if(pid!==null)return;
      cancelSnapAnim(previewObj);
      flipper.style.transform='';
      pid=event.pointerId;
      startX=event.clientX;
      startY=event.clientY;
      startScrollTop=scrollEl.scrollTop;
      lockedAxis=null;
      previewObj.dx=0;
      previewObj.dy=0;
      samples=[{x:event.clientX,y:event.clientY,t:performance.now()}];
    });

    flipper.addEventListener('pointermove',event=>{
      if(pid!==event.pointerId||animatingPreview)return;
      const dx=event.clientX-startX;
      const dy=event.clientY-startY;

      if(!lockedAxis){
        if(Math.hypot(dx,dy)<12)return;
        if(Math.abs(dx)>=18&&Math.abs(dx)>Math.abs(dy)*1.8){
          lockedAxis='drag';
          try{flipper.setPointerCapture(pid);}catch{}
        }else if(dy>=20&&dy>Math.abs(dx)*1.5&&startScrollTop===0&&scrollEl.scrollTop===0){
          // At the exact top of the article (not rubber-banding) and pulling straight down
          lockedAxis='drag';
          try{flipper.setPointerCapture(pid);}catch{}
        }else if(Math.abs(dy)>=12){
          lockedAxis='scroll';
          return;
        }else{
          return;
        }
      }

      if(lockedAxis==='scroll')return;
      event.preventDefault();

      const ts=performance.now();
      samples.push({x:event.clientX,y:event.clientY,t:ts});
      while(samples.length>2&&ts-samples[0].t>90)samples.shift();

      applyPreviewDrag(dx,dy);

      const horizDominant=Math.abs(dx)>Math.max(24,Math.abs(dy)*0.85);
      if(horizDominant){
        const prog=Math.abs(dx)/86;
        const dir=dx<0?-1:1;
        setIndicatorState(dir,prog);
        flipper.classList.toggle('hint-left',dir<0&&prog>0.35);
        flipper.classList.toggle('hint-right',dir>0&&prog>0.35);
      }else{
        setIndicatorState(0,0);
        flipper.classList.remove('hint-left','hint-right');
      }

      // Compositor-only opacity on the scrim while pulling down
      const downPull=Math.max(0,dy);
      previewScrim.style.opacity=downPull>10?String(Math.max(0.35,1-downPull/280)):'';
    });

    function onRelease(event){
      if(pid!==event.pointerId)return;
      const axis=lockedAxis;
      pid=null;
      lockedAxis=null;
      try{flipper.releasePointerCapture(event.pointerId);}catch{}
      previewScrim.style.opacity='';

      if(!axis||axis==='scroll'){
        if(previewObj.dx===0&&previewObj.dy===0)flipper.style.transform='';
        return;
      }

      if(event.type==='pointercancel'){
        setIndicatorState(0,0);
        flipper.classList.remove('hint-left','hint-right');
        snapPreviewBack(previewObj);
        return;
      }

      let vx=0,vy=0;
      if(samples.length>=2){
        const a=samples[0],b=samples[samples.length-1];
        const dt=Math.max(12,b.t-a.t);
        vx=(b.x-a.x)/dt;
        vy=(b.y-a.y)/dt;
      }

      const dx=previewObj.dx;
      const dy=previewObj.dy;
      const curTilt=Math.max(-9,Math.min(9,dx*0.028));

      const isHorizFlick=Math.abs(vx)>=0.36&&Math.abs(dx)>22&&Math.sign(vx)===Math.sign(dx)&&Math.abs(dx)>=Math.abs(dy)*0.85;
      const isHorizPast=Math.abs(dx)>=86&&Math.abs(dx)>=Math.abs(dy)*0.85;
      if(isHorizFlick||isHorizPast){
        const dir=isHorizFlick?Math.sign(vx):Math.sign(dx);
        closeCardPreview({action:dir<0?'stack':'discard',fromDx:dx,fromDy:dy,fromTilt:curTilt});
        return;
      }

      const isDownFlick=vy>=0.34&&dy>24;
      const isDownPast=dy>=72;
      if(isDownFlick||isDownPast){
        setIndicatorState(0,0);
        flipper.classList.remove('hint-left','hint-right');
        closeCardPreview({action:'back',fromDx:dx,fromDy:dy,fromTilt:curTilt});
        return;
      }

      setIndicatorState(0,0);
      flipper.classList.remove('hint-left','hint-right');
      snapPreviewBack(previewObj);
    }

    flipper.addEventListener('pointerup',onRelease);
    flipper.addEventListener('pointercancel',onRelease);
  }

  previewScrim.addEventListener('click',()=>{
    if(previewing&&!animatingPreview)closeCardPreview({action:'back'});
  });
  previewStage.addEventListener('click',event=>{
    if(event.target===previewStage&&previewing&&!animatingPreview)closeCardPreview({action:'back'});
  });

  function undoLastAction(){
    if(finishing||closed||previewing||pendingActions.length===0)return;
    const last=pendingActions.pop();
    const cardObj=last.cardObj;
    const slotIndex=last.slotIndex;

    const occupant=activeBySlot[slotIndex];
    if(occupant&&occupant!==cardObj){
      activeBySlot[slotIndex]=null;
      waitingQueue.unshift(occupant.story);
      slideCardUpOffScreen(occupant,0);
    }

    cardObj.dismissed=false;
    cardObj.animToken+=1;
    const token=cardObj.animToken;
    activeBySlot[slotIndex]=cardObj;

    topZ+=1;
    cardObj.el.style.zIndex=String(topZ);
    cardObj.el.hidden=false;
    cardObj.el.style.visibility='';
    cardObj.el.style.pointerEvents='auto';
    cardObj.el.classList.remove('hint-left','hint-right','hint-up');
    cardObj.badgeLeft.style.opacity='0';
    cardObj.badgeRight.style.opacity='0';
    cardObj.badgeUp.style.opacity='0';

    updatePill();
    updateUndoUI();

    if(reducedMotion){
      cardObj.x=cardObj.restX;cardObj.y=cardObj.restY;cardObj.angle=cardObj.restAngle;
      applyCardTransform(cardObj);
      return;
    }

    const wasOffScreen=cardObj.x+cardObj.w<0||cardObj.x>stageW;
    const startX=wasOffScreen?(last.dir<0?-cardObj.w-24:stageW+24):cardObj.x;
    const startY=wasOffScreen?cardObj.restY:cardObj.y;
    const startA=wasOffScreen?cardObj.restAngle+last.dir*8:cardObj.angle;
    const duration=320;
    const startTime=performance.now();

    cardObj.x=startX;cardObj.y=startY;cardObj.angle=startA;
    applyCardTransform(cardObj);

    function step(ts){
      if(closed||cardObj.animToken!==token||cardObj.grabbed||cardObj.dismissed)return;
      const t=Math.min(1,(ts-startTime)/duration);
      const ease=1-Math.pow(1-t,3);
      cardObj.x=startX+(cardObj.restX-startX)*ease;
      cardObj.y=startY+(cardObj.restY-startY)*ease;
      cardObj.angle=startA+(cardObj.restAngle-startA)*ease;
      applyCardTransform(cardObj);
      if(t<1)raf(step);
    }
    raf(step);
  }

  function skipThisTime(){
    if(finishing||closed||previewing)return;
    const visibleCards=activeBySlot.filter(c=>c&&!c.dismissed);
    if(!visibleCards.length){
      finishSession({skipped:true});
      return;
    }
    undoBtn.hidden=true;
    skipBtn.disabled=true;
    let remaining=visibleCards.length;
    visibleCards.forEach((cardObj,i)=>{
      activeBySlot[cardObj.slotIndex]=null;
      slideCardUpOffScreen(cardObj,i*32,()=>{
        remaining-=1;
        if(remaining<=0)finishSession({skipped:true});
      });
    });
  }

  function attachDragPhysics(cardObj){
    const el=cardObj.el;
    let pointerId=null,startClientX=0,startClientY=0,originX=0,originY=0,grabBiasY=0,downTime=0,maxMove=0,samples=[];

    el.addEventListener('pointerdown',event=>{
      if(cardObj.dismissed||finishing||closed||previewing||animatingPreview)return;
      if(event.button!==undefined&&event.button>0)return;
      pointerId=event.pointerId;
      try{el.setPointerCapture(pointerId);}catch{}
      cardObj.animToken+=1;
      cardObj.grabbed=true;
      topZ+=1;
      el.style.zIndex=String(topZ);
      el.classList.add('is-grabbed');

      const rect=el.getBoundingClientRect();
      grabBiasY=rect.height?Math.max(-1,Math.min(1,(event.clientY-(rect.top+rect.height/2))/(rect.height/2))):0;
      startClientX=event.clientX;
      startClientY=event.clientY;
      originX=cardObj.x;
      originY=cardObj.y;
      downTime=performance.now();
      maxMove=0;
      samples=[{x:event.clientX,y:event.clientY,t:downTime}];
      applyCardTransform(cardObj,1.03);
    });

    el.addEventListener('pointermove',event=>{
      if(pointerId!==event.pointerId||!cardObj.grabbed)return;
      const dx=event.clientX-startClientX;
      const dy=event.clientY-startClientY;
      maxMove=Math.max(maxMove,Math.hypot(dx,dy));
      cardObj.x=originX+dx;
      cardObj.y=originY+dy;
      const naturalTilt=Math.max(-12,Math.min(12,dx*0.035-dx*grabBiasY*0.025));
      cardObj.angle=cardObj.restAngle+naturalTilt;
      applyCardTransform(cardObj,1.03);

      const ts=performance.now();
      samples.push({x:event.clientX,y:event.clientY,t:ts});
      while(samples.length>2&&ts-samples[0].t>90)samples.shift();

      const totalDx=cardObj.x-cardObj.restX;
      const totalDy=cardObj.y-cardObj.restY;
      const isUpIntent=totalDy<-18&&Math.abs(totalDy)>Math.abs(totalDx)*1.15;

      if(isUpIntent){
        setIndicatorState(0,0);
        const upProg=Math.abs(totalDy)/physics.upThreshold;
        el.classList.remove('hint-left','hint-right');
        el.classList.toggle('hint-up',upProg>0.35);
        cardObj.badgeLeft.style.opacity='0';
        cardObj.badgeRight.style.opacity='0';
        cardObj.badgeUp.style.opacity=String(Math.min(1,Math.max(0,(upProg-0.25)*1.5)));
      }else{
        el.classList.remove('hint-up');
        cardObj.badgeUp.style.opacity='0';
        const progress=Math.abs(totalDx)/physics.threshold;
        const dir=totalDx<0?-1:totalDx>0?1:0;
        setIndicatorState(dir,progress);

        el.classList.toggle('hint-left',dir<0&&progress>0.35);
        el.classList.toggle('hint-right',dir>0&&progress>0.35);
        cardObj.badgeLeft.style.opacity=dir<0?String(Math.min(1,Math.max(0,(progress-0.3)*1.4))):'0';
        cardObj.badgeRight.style.opacity=dir>0?String(Math.min(1,Math.max(0,(progress-0.3)*1.4))):'0';
      }
    });

    function onRelease(event){
      if(pointerId!==event.pointerId||!cardObj.grabbed)return;
      try{el.releasePointerCapture(pointerId);}catch{}
      pointerId=null;
      cardObj.grabbed=false;
      el.classList.remove('is-grabbed');

      // Clean tap -> open preview directly toward center
      const tapDuration=performance.now()-downTime;
      if(event.type==='pointerup'&&maxMove<10&&tapDuration<360){
        openCardPreview(cardObj,{mode:'tap'});
        return;
      }

      let vx=0,vy=0;
      if(samples.length>=2){
        const first=samples[0],last=samples[samples.length-1];
        const dt=Math.max(12,last.t-first.t);
        vx=(last.x-first.x)/dt;
        vy=(last.y-first.y)/dt;
      }

      const totalDx=cardObj.x-cardObj.restX;
      const totalDy=cardObj.y-cardObj.restY;

      // Swipe up -> push higher toward top then flip into preview
      const isUpFlick=vy<=-physics.upFlickThreshold&&totalDy<-18&&Math.abs(totalDy)>Math.abs(totalDx)*1.1;
      const isUpDist=totalDy<=-physics.upThreshold&&Math.abs(totalDy)>Math.abs(totalDx)*1.1;
      if(isUpFlick||isUpDist){
        openCardPreview(cardObj,{mode:'swipeUp'});
        return;
      }

      const isFlick=Math.abs(vx)>=physics.flickThreshold&&Math.abs(totalDx)>20&&Math.sign(vx)===Math.sign(totalDx);
      const isPastDistance=Math.abs(totalDx)>=physics.threshold;

      if(isFlick||isPastDistance){
        const dir=isFlick?Math.sign(vx):Math.sign(totalDx);
        const vr=-vx*grabBiasY*0.025;
        slideCardOffTable(cardObj,dir,vx,vy,vr);
      }else{
        setIndicatorState(0,0);
        settleCardBack(cardObj);
      }
    }

    el.addEventListener('pointerup',onRelease);
    el.addEventListener('pointercancel',onRelease);
  }

  function getTopActiveCard(){
    const alive=activeBySlot.filter(c=>c&&!c.dismissed);
    if(!alive.length)return null;
    return alive.reduce((best,cur)=>Number(cur.el.style.zIndex)>=Number(best.el.style.zIndex)?cur:best,alive[0]);
  }

  indLeft.addEventListener('click',()=>{
    if(previewing){closeCardPreview({action:'stack'});return;}
    const top=getTopActiveCard();
    if(top)slideCardOffTable(top,-1,-0.45,-0.03,-0.01);
  });
  indRight.addEventListener('click',()=>{
    if(previewing){closeCardPreview({action:'discard'});return;}
    const top=getTopActiveCard();
    if(top)slideCardOffTable(top,1,0.45,-0.03,0.01);
  });
  undoBtn.addEventListener('click',undoLastAction);
  skipBtn.addEventListener('click',skipThisTime);

  function onKeyDown(event){
    if(closed||finishing)return;
    if(previewing){
      if(event.key==='Escape'){event.preventDefault();closeCardPreview({action:'back'});}
      else if(event.key==='ArrowLeft'){event.preventDefault();closeCardPreview({action:'stack'});}
      else if(event.key==='ArrowRight'){event.preventDefault();closeCardPreview({action:'discard'});}
      return;
    }
    if(event.key==='Escape'){event.preventDefault();skipThisTime();}
    else if(event.key==='ArrowLeft'){const top=getTopActiveCard();if(top){event.preventDefault();slideCardOffTable(top,-1,-0.45,-0.03,-0.01);}}
    else if(event.key==='ArrowRight'){const top=getTopActiveCard();if(top){event.preventDefault();slideCardOffTable(top,1,0.45,-0.03,0.01);}}
    else if(event.key==='ArrowUp'){const top=getTopActiveCard();if(top){event.preventDefault();openCardPreview(top,{mode:'swipeUp'});}}
    else if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='z'){event.preventDefault();undoLastAction();}
  }
  doc.addEventListener('keydown',onKeyDown);

  function cleanup(){
    if(closed)return;
    closed=true;
    clearTimeout(finishTimer);
    pausePreviewMedia();
    doc.removeEventListener('keydown',onKeyDown);
    setBlurred(false);
    overlay.remove();
    onClose();
  }

  // Deal initial up-to-6 cards in 3×2 staggered columns and slide them in from the top
  layout.slots.forEach((_,slotIndex)=>{
    const cardObj=createCardElement(stories[slotIndex],slotIndex);
    activeBySlot[slotIndex]=cardObj;
  });
  updatePill();
  updateUndoUI();

  raf(()=>{
    if(closed)return;
    overlay.classList.add('is-active');
    setBlurred(true);
    activeBySlot.forEach((cardObj,i)=>{
      if(cardObj)slideCardInFromTop(cardObj,i*44);
    });
  });

  return {
    cancel:cleanup,
    undo:undoLastAction,
    skip:skipThisTime,
    previewTop:(mode='tap')=>{const top=getTopActiveCard();if(top)openCardPreview(top,{mode});},
    closePreview:(action='back')=>closeCardPreview({action}),
    swipeTop:dir=>{
      if(previewing){closeCardPreview({action:dir<0?'stack':'discard'});return;}
      const top=getTopActiveCard();
      if(top)slideCardOffTable(top,dir,dir*0.45,-0.03,dir*0.01);
    },
    get active(){return !closed;},
    get previewActive(){return Boolean(previewing);},
    get pendingCount(){return pendingActions.length;},
    get remainingCount(){return unmanagedCount();},
    overlay
  };
}
