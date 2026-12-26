import {articleAuthor,decodeStoryTitle} from './logic.js';
import {publicationDate} from './visibility.js';

export const PRE_TRIAGE_MAX_VISIBLE=6;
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

// Three columns of two cards each in a cascading stagger:
// |   |   (left top, right top)
//   |     (center upper, between side top and side bottom)
// |   |   (left bottom, right bottom)
//   |     (center lower, below both side stacks)
const STAGGERED_SLOTS=[
  {col:0,row:0,ax:0.00,ay:0.00,angle:-7.5},
  {col:2,row:0,ax:1.00,ay:0.03,angle:8.0},
  {col:1,row:0,ax:0.50,ay:0.31,angle:-3.5},
  {col:0,row:1,ax:0.02,ay:0.62,angle:6.5},
  {col:2,row:1,ax:0.98,ay:0.65,angle:-6.5},
  {col:1,row:1,ax:0.50,ay:0.98,angle:4.0}
];

export function preTriageLayout(count,{width,height,turn=0,topPad=0}){
  const visible=Math.min(PRE_TRIAGE_MAX_VISIBLE,Math.max(0,count));
  const fieldW=Math.min(width,620);
  const fieldLeft=(width-fieldW)/2;
  const cardW=Math.min(170,Math.max(122,Math.round(fieldW*0.38)));
  const cardH=Math.round(cardW*1.32);
  const resolvedTopPad=Math.max(82,Number.isFinite(topPad)?topPad:0);
  const bottomPad=74;
  const sidePad=8;
  const usableW=Math.max(0,fieldW-cardW-sidePad*2);
  const usableH=Math.max(0,height-cardH-resolvedTopPad-bottomPad);

  const slots=STAGGERED_SLOTS.slice(0,visible).map((slot,i)=>{
    // Keep horizontal spread organic while preserving the cascading 3-column geometry.
    const jitterX=Math.sin(turn*2.1+i*1.7)*0.03;
    const jitterY=Math.cos(turn*1.5+i*2.3)*0.025;
    const x=fieldLeft+sidePad+usableW*Math.max(0,Math.min(1,slot.ax+jitterX));
    const y=resolvedTopPad+usableH*Math.max(0,Math.min(1,slot.ay+jitterY));
    const angle=slot.angle+Math.sin(turn+i*2)*2.2;
    return {slotIndex:i,col:slot.col,row:slot.row,x,y,angle};
  });

  return {width:cardW,height:cardH,slots};
}

export function createPreTriageStore(storage){
  let seeded=false;
  let hashes=[];
  let hashSet=new Set();

  function load(){
    try{
      const raw=JSON.parse(storage?.getItem?.(SEEN_STORAGE_KEY)||'null');
      if(raw&&typeof raw==='object'){
        seeded=raw.seeded===true;
        hashes=Array.isArray(raw.hashes)?raw.hashes.filter(h=>typeof h==='string'&&h.length).slice(-MAX_STORED_HASHES):[];
        hashSet=new Set(hashes);
      }
    }catch{
      seeded=false;hashes=[];hashSet=new Set();
    }
  }

  function save(){
    try{
      storage?.setItem?.(SEEN_STORAGE_KEY,JSON.stringify({seeded,hashes:hashes.slice(-MAX_STORED_HASHES)}));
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
    size:()=>hashSet.size,
    seed(list=[]){
      seeded=true;
      addHashes(list);
      save();
    },
    markHandled(list=[]){
      const changed=addHashes(list);
      if(changed||!seeded){seeded=true;save();}
    },
    unseen(stories=[]){
      if(!seeded)return [];
      return stories.filter(story=>story?.story_hash&&!hashSet.has(story.story_hash));
    },
    reset(){
      seeded=false;hashes=[];hashSet=new Set();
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
    flickThreshold:0.38
  };

  // Build overlay DOM
  const overlay=doc.createElement('div');
  const clampedTop=Math.max(0,Math.round(topOffset));
  overlay.className=clampedTop===0?'pre-triage-overlay has-top-inset':'pre-triage-overlay';
  overlay.setAttribute('role','dialog');
  overlay.setAttribute('aria-modal','true');
  overlay.setAttribute('aria-label',debug?'Pre-triage test mode':'Pre-triage new articles');
  overlay.style.top=clampedTop+'px';

  // Top indicators (Discard ← | N new | To stack →)
  const indicators=doc.createElement('div');
  indicators.className='pre-triage-indicators';

  const indLeft=doc.createElement('button');
  indLeft.type='button';
  indLeft.className='pre-triage-indicator left';
  indLeft.setAttribute('aria-label','Discard top card (mark read)');
  indLeft.innerHTML='<span class="pre-triage-indicator-label">Discard</span><span class="pre-triage-indicator-arrow" aria-hidden="true"><svg width="20" height="12" viewBox="0 0 24 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 7H3"/><path d="M9 1.5 3 7l6 5.5"/></svg></span>';

  const pill=doc.createElement('span');
  pill.className='pre-triage-counter';
  pill.setAttribute('role','status');
  pill.setAttribute('aria-live','polite');

  const indRight=doc.createElement('button');
  indRight.type='button';
  indRight.className='pre-triage-indicator right';
  indRight.setAttribute('aria-label','Move top card to stack');
  indRight.innerHTML='<span class="pre-triage-indicator-label">To stack</span><span class="pre-triage-indicator-arrow" aria-hidden="true"><svg width="20" height="12" viewBox="0 0 24 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h18"/><path d="m15 1.5 6 5.5-6 5.5"/></svg></span>';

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

  // Bottom-right translucent "Skip this time" button with label above
  const skipWrap=doc.createElement('div');
  skipWrap.className='pre-triage-skip-wrap';
  const skipLabel=doc.createElement('span');
  skipLabel.className='pre-triage-skip-label';
  skipLabel.textContent='Skip this time';
  skipLabel.setAttribute('aria-hidden','true');
  const skipBtn=doc.createElement('button');
  skipBtn.type='button';
  skipBtn.className='pre-triage-action-btn pre-triage-skip-btn';
  skipBtn.setAttribute('aria-label','Skip this time');
  skipBtn.innerHTML='<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
  skipWrap.append(skipLabel,skipBtn);

  overlay.append(indicators,stage,undoBtn,skipWrap);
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
    const show=n>0&&!finishing&&!closed;
    undoBtn.hidden=!show;
    undoBtn.classList.toggle('is-visible',show);
    undoCountEl.hidden=n<=1;
    undoCountEl.textContent=String(n);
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
    badgeLeft.textContent='Discard';

    const badgeRight=doc.createElement('span');
    badgeRight.className='pre-triage-card-badge right';
    badgeRight.textContent='To stack';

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
    el.append(paper,badgeLeft,badgeRight,heading,meta);

    const cardObj={
      story,
      el,
      badgeLeft,
      badgeRight,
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
      // Ease-in cubic upward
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
    cardObj.el.classList.remove('hint-left','hint-right');
    cardObj.badgeLeft.style.opacity='0';
    cardObj.badgeRight.style.opacity='0';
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
      slideCardInFromTop(nextCard,0);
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

    // Clear slot reference immediately; replacement waits until card clears the screen
    if(activeBySlot[cardObj.slotIndex]===cardObj){
      activeBySlot[cardObj.slotIndex]=null;
    }

    pendingActions.push({
      cardObj,
      story:cardObj.story,
      action:dir<0?'discard':'stack',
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
      // Cards stay solid (no opacity fade) as they slide off-screen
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

  function undoLastAction(){
    if(finishing||closed||pendingActions.length===0)return;
    const last=pendingActions.pop();
    const cardObj=last.cardObj;
    const slotIndex=last.slotIndex;

    // If a replacement card already slid into this slot, send it back up to the front of waitingQueue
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
    cardObj.el.style.pointerEvents='auto';
    cardObj.el.classList.remove('hint-left','hint-right');
    cardObj.badgeLeft.style.opacity='0';
    cardObj.badgeRight.style.opacity='0';

    updatePill();
    updateUndoUI();

    if(reducedMotion){
      cardObj.x=cardObj.restX;cardObj.y=cardObj.restY;cardObj.angle=cardObj.restAngle;
      applyCardTransform(cardObj);
      return;
    }

    // If the card was already hidden off-screen, start just outside its exit edge;
    // if it was still mid-flight when Undo was tapped, glide smoothly from its current spot!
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
    if(finishing||closed)return;
    const visibleCards=activeBySlot.filter(c=>c&&!c.dismissed);
    if(!visibleCards.length){
      finishSession({skipped:true});
      return;
    }
    // Disable interactions while cards slide back up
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
    let pointerId=null,startClientX=0,startClientY=0,originX=0,originY=0,grabBiasY=0,samples=[];

    el.addEventListener('pointerdown',event=>{
      if(cardObj.dismissed||finishing||closed)return;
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
      samples=[{x:event.clientX,y:event.clientY,t:performance.now()}];
      applyCardTransform(cardObj,1.03);
    });

    el.addEventListener('pointermove',event=>{
      if(pointerId!==event.pointerId||!cardObj.grabbed)return;
      const dx=event.clientX-startClientX;
      const dy=event.clientY-startClientY;
      cardObj.x=originX+dx;
      cardObj.y=originY+dy;
      const naturalTilt=Math.max(-12,Math.min(12,dx*0.035-dx*grabBiasY*0.025));
      cardObj.angle=cardObj.restAngle+naturalTilt;
      applyCardTransform(cardObj,1.03);

      const ts=performance.now();
      samples.push({x:event.clientX,y:event.clientY,t:ts});
      while(samples.length>2&&ts-samples[0].t>90)samples.shift();

      const totalDx=cardObj.x-cardObj.restX;
      const progress=Math.abs(totalDx)/physics.threshold;
      const dir=totalDx<0?-1:totalDx>0?1:0;
      setIndicatorState(dir,progress);

      el.classList.toggle('hint-left',dir<0&&progress>0.35);
      el.classList.toggle('hint-right',dir>0&&progress>0.35);
      cardObj.badgeLeft.style.opacity=dir<0?String(Math.min(1,Math.max(0,(progress-0.3)*1.4))):'0';
      cardObj.badgeRight.style.opacity=dir>0?String(Math.min(1,Math.max(0,(progress-0.3)*1.4))):'0';
    });

    function onRelease(event){
      if(pointerId!==event.pointerId||!cardObj.grabbed)return;
      try{el.releasePointerCapture(pointerId);}catch{}
      pointerId=null;
      cardObj.grabbed=false;
      el.classList.remove('is-grabbed');

      let vx=0,vy=0;
      if(samples.length>=2){
        const first=samples[0],last=samples[samples.length-1];
        const dt=Math.max(12,last.t-first.t);
        vx=(last.x-first.x)/dt;
        vy=(last.y-first.y)/dt;
      }

      const totalDx=cardObj.x-cardObj.restX;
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
    const top=getTopActiveCard();
    if(top)slideCardOffTable(top,-1,-0.45,-0.03,-0.01);
  });
  indRight.addEventListener('click',()=>{
    const top=getTopActiveCard();
    if(top)slideCardOffTable(top,1,0.45,-0.03,0.01);
  });
  undoBtn.addEventListener('click',undoLastAction);
  skipBtn.addEventListener('click',skipThisTime);

  function onKeyDown(event){
    if(closed||finishing)return;
    if(event.key==='Escape'){event.preventDefault();skipThisTime();}
    else if(event.key==='ArrowLeft'){const top=getTopActiveCard();if(top){event.preventDefault();slideCardOffTable(top,-1,-0.45,-0.03,-0.01);}}
    else if(event.key==='ArrowRight'){const top=getTopActiveCard();if(top){event.preventDefault();slideCardOffTable(top,1,0.45,-0.03,0.01);}}
    else if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='z'){event.preventDefault();undoLastAction();}
  }
  doc.addEventListener('keydown',onKeyDown);

  function cleanup(){
    if(closed)return;
    closed=true;
    clearTimeout(finishTimer);
    doc.removeEventListener('keydown',onKeyDown);
    setBlurred(false);
    overlay.remove();
    onClose();
  }

  // Deal initial up-to-6 cards in 3×2 staggered columns, positioned off-screen above
  // the top edge so they wait a second before flying down cleanly.
  layout.slots.forEach((_,slotIndex)=>{
    const cardObj=createCardElement(stories[slotIndex],slotIndex);
    activeBySlot[slotIndex]=cardObj;
    if(!reducedMotion){
      cardObj.x=cardObj.restX+(slotIndex%2===0?-14:14);
      cardObj.y=-cardObj.h-36-slotIndex*18;
      cardObj.angle=cardObj.restAngle*0.45;
      applyCardTransform(cardObj);
    }
  });
  updatePill();
  updateUndoUI();

  raf(()=>{
    if(closed)return;
    overlay.classList.add('is-active');
    setBlurred(true);
    const initialDelay=reducedMotion?0:1000;
    activeBySlot.forEach((cardObj,i)=>{
      if(cardObj)slideCardInFromTop(cardObj,initialDelay+i*44);
    });
  });

  return {
    cancel:cleanup,
    undo:undoLastAction,
    skip:skipThisTime,
    swipeTop:dir=>{const top=getTopActiveCard();if(top)slideCardOffTable(top,dir,dir*0.45,-0.03,dir*0.01);},
    get active(){return !closed;},
    get pendingCount(){return pendingActions.length;},
    get remainingCount(){return unmanagedCount();},
    overlay
  };
}
