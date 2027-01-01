import {paperTransform} from './deck.js';
import {articleAuthor,decodeStoryTitle} from './logic.js';
export {PRE_TRIAGE_SKIP_COOLDOWN_MS,createPreTriageOverlay,createPreTriageStore,relativeTimeLabel} from './pre-triage.js';
// Article content only translates. The resting paper outline stays unchanged.
export function swipeTransform(dx){return `translate3d(${dx}px,${-Math.min(10,Math.abs(dx)*.04)}px,0) rotate(0deg)`;}
export function cardFrame({axis='horizontal',dx=0,dy=0,pose,height}){
  return {card:axis==='horizontal'?swipeTransform(dx):`translate3d(0,${dy}px,0) rotate(0deg)`,paper:paperTransform(pose,height)};
}

export function bindStackCount({document,number,digits,caption,reducedMotion}){
  const page=document.defaultView;
  let position=null,target=null,scope=null,frame=null,columns=[],measureContext=null;
  function digit(text,className=''){
    const node=document.createElement('span');node.className=className;node.textContent=text;return node;
  }
  function alignEdge(){
    const slot=digits.firstElementChild?.getBoundingClientRect().width;
    if(!slot)return;
    measureContext ||= document.createElement('canvas').getContext?.('2d')||null;
    if(!measureContext)return;
    function ink(node,text){
      const style=page.getComputedStyle(node);
      measureContext.font=`${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      return measureContext.measureText(text);
    }
    const reference=ink(digits,'8'),label=ink(caption,caption.textContent);
    const digitInset=(slot+reference.width)/2-reference.actualBoundingBoxRight;
    const labelInset=label.width-label.actualBoundingBoxRight;
    const offset=digitInset-labelInset;
    if(Number.isFinite(offset))digits.style.setProperty('--count-edge-offset',offset+'px');
  }
  if(typeof ResizeObserver!=='undefined')new ResizeObserver(alignEdge).observe(digits);
  document.fonts?.ready.then(alignEdge);
  function show(value){
    const first=position===null;
    digits.replaceChildren(...Array.from(String(value),character=>digit(character)));
    position=value;
    columns=[];
    if(first)alignEdge();
  }
  function stop(){
    if(frame!==null)page.cancelAnimationFrame(frame);
    frame=null;
  }
  function paint(value){
    const lower=Math.floor(value),progress=value-lower;
    const before=String(lower).padStart(columns.length);
    const after=progress?String(lower+1).padStart(columns.length):before;
    // Both directions use the same two faces between adjacent counts. Higher
    // places only move when this step crosses their carry or borrow boundary.
    const transform=y=>`translateY(${y*100}%) rotateX(${-y*34}deg)`;
    columns.forEach(({outgoing,incoming},index)=>{
      if(outgoing.textContent!==before[index])outgoing.textContent=before[index];
      if(incoming.textContent!==after[index])incoming.textContent=after[index];
      const rolling=before[index]!==after[index];
      outgoing.style.transform=rolling?transform(-progress):'';
      outgoing.style.opacity=rolling?1-progress:1;
      incoming.style.transform=rolling?transform(1-progress):'';
      incoming.style.opacity=rolling?progress:0;
    });
  }
  function roll(){
    stop();
    if(position===target){show(target);return;}
    const from=position,to=target,distance=Math.abs(to-from);
    const width=String(Math.max(Math.ceil(from),to)).length;
    if(columns.length<width){
      columns=Array.from({length:width},()=>{
        const column=digit(''),outgoing=digit('','stack-count-face'),incoming=digit('','stack-count-face');
        column.append(outgoing,incoming);
        return {column,outgoing,incoming};
      });
      paint(from);
      digits.replaceChildren(...columns.map(({column})=>column));
    }
    const travelTime=Math.min(1000,120+32*distance);
    const easingTime=distance>1?Math.min(75,travelTime/5):0;
    const duration=travelTime+easingTime;
    let start;
    function tick(timestamp){
      start??=timestamp;
      const elapsed=timestamp-start;
      if(elapsed>=duration){frame=null;show(to);return;}
      let progress=elapsed/travelTime;
      if(!easingTime)progress=1-(1-progress)**3;
      else if(elapsed>travelTime-easingTime){
        // Take twice as long over the last stretch, easing to a stop.
        const remaining=(duration-elapsed)/(2*easingTime);
        progress=1-(easingTime/travelTime)*remaining**2;
      }
      position=from+(to-from)*progress;
      paint(position);
      frame=page.requestAnimationFrame(tick);
    }
    frame=page.requestAnimationFrame(tick);
  }
  return (value,nextScope,animate)=>{
    const changed=value!==target;
    if(changed){
      target=value;
      number.textContent=String(value);
      number.setAttribute('aria-label',`${value} unread articles in stack`);
    }
    if(scope!==nextScope||!animate||reducedMotion()||!page?.requestAnimationFrame){
      scope=nextScope;
      stop();
      if(position!==target||columns.length)show(target);
    }else if(changed)roll();
  };
}

export function pivotAt(clientY,top,height){return Math.max(0,Math.min(height,clientY-top));}
export function swipeAway(card,action,dx,{width,height=800,reducedMotion=false,axis='horizontal',dy=0}){
  if(reducedMotion||!card.animate)return {finished:Promise.resolve(),cancel:()=>{}};
  const sign=action==='read'?1:-1,end=sign*Math.max(width*1.35,Math.abs(dx)+width);
  const vertical=axis==='up'||axis==='down';
  const start=vertical?`translate3d(0,${dy}px,0) rotate(0deg)`:swipeTransform(dx);
  const downEnd=Math.max(height+48,dy+260);
  const finish=axis==='down'?`translate3d(0,${downEnd}px,0) rotate(0deg)`:axis==='up'?`translate3d(0,${-Math.max(height*1.25,Math.abs(dy)+height)}px,0) rotate(0deg)`:swipeTransform(end);
  const frames=axis==='down'
    ?[{transform:start,opacity:1},{transform:finish,opacity:1}]
    :[{transform:start,opacity:1},{transform:finish,opacity:0}];
  const animation=card.animate(frames,{duration:axis==='down'?220:260,easing:'cubic-bezier(.22,.7,.3,1)',fill:'forwards'});
  return {finished:animation.finished.catch(()=>{}),cancel:()=>animation.cancel()};
}

// Only a paper skin travels underneath the new article: no duplicated article
// content, account data, layout reads per frame, or second scroll container.
export function tuckUnderDeck(stage,{height,dy=0,targetTransform,reducedMotion=false}){
  if(reducedMotion||!stage.animate)return {finished:Promise.resolve(),cancel:()=>{}};
  const skin=stage.ownerDocument.createElement('div');
  skin.className='paper tucked-paper';skin.setAttribute('aria-hidden','true');skin.style.height=height+'px';
  stage.classList.add('tucking');stage.append(skin);
  const animation=skin.animate([
    {transform:`translate3d(0,${Math.max(140,dy)}px,0) rotate(0deg)`,opacity:1,offset:0},
    {transform:targetTransform,opacity:1,offset:.82},
    {transform:targetTransform,opacity:0,offset:1}
  ],{duration:280,easing:'cubic-bezier(.22,.68,.28,1)',fill:'forwards'});
  const cancel=()=>{animation.cancel();skin.remove();stage.classList.remove('tucking');};
  return {finished:animation.finished.catch(()=>{}).finally(cancel),cancel};
}

export function scatteredLayout(count,{width,height,turn=0,awayMs=0}){
  const cardWidth=Math.min(178,Math.max(136,width*.44)),cardHeight=cardWidth*1.35;
  const positions=[[.01,.02],[.99,.2],[.38,.48],[.04,.98],[.98,.97],[.01,.5],[.64,.72],[.48,.03]];
  const messier=awayMs>60*60*1000,left=messier?-20:12,top=Math.min(messier?20:52,height*.09),bottom=messier?-16:12;
  const spanX=Math.max(0,width-cardWidth-left*2),spanY=Math.max(0,height-cardHeight-top-bottom);
  return {width:cardWidth,height:cardHeight,cards:positions.slice(0,Math.min(8,count)).map(([x,y],i)=>({x:left+spanX*Math.max(0,Math.min(1,x+Math.sin(turn*2+i)*(messier?.22:.12))),y:top+spanY*Math.max(0,Math.min(1,y+Math.cos(turn+i*3)*(messier?.18:.1))),angle:(i%2?1:-1)*((messier?9:5)+(turn+i*3)%(messier?12:8))}))};
}

// Temporary title/author snapshots only. The real article and scroll never move.
export function scatterDeck(container,{stage,stories,feeds={},width,height,turn=0,awayMs=0,target,reducedMotion=false,schedule=setTimeout,unschedule=clearTimeout}){
  if(reducedMotion||!container.animate||!stories.length)return {play:()=>Promise.resolve(),cancel:()=>{}};
  const layout=scatteredLayout(stories.length,{width,height,turn,awayMs}),doc=container.ownerDocument;
  const overlay=doc.createElement('div');overlay.className='return-tidy';overlay.setAttribute('aria-hidden','true');
  const underlay=doc.createElement('div');underlay.className='return-tidy return-tidy-under';underlay.setAttribute('aria-hidden','true');
  const cards=layout.cards.map((pose,i)=>{
    const card=doc.createElement('div'),skin=doc.createElement('div'),title=doc.createElement('h2'),author=doc.createElement('p');
    card.className='return-card';skin.className='return-card-paper';title.textContent=decodeStoryTitle(stories[i].story_title||'Untitled story',doc);author.textContent=articleAuthor(stories[i],feeds[stories[i].story_feed_id])||feeds[stories[i].story_feed_id]?.feed_title||stories[i].publisher||'';author.hidden=!author.textContent;
    card.style.width=layout.width+'px';card.style.height=layout.height+'px';card.style.transform=`translate3d(${pose.x}px,${pose.y}px,0) rotate(${pose.angle}deg)`;
    card.append(skin,title,author);overlay.append(card);return {card,skin,pose};
  });
  container.append(overlay);container.append(underlay);
  let animations=[],timers=[],closed=false,playing=false;
  const cancel=()=>{if(closed)return;closed=true;timers.forEach(unschedule);animations.forEach(a=>a.cancel());overlay.remove();underlay.remove();stage.classList.remove('return-collecting');};
  return {cancel,play:async()=>{
    if(closed||playing)return;playing=true;
    try{
      const rect=target(),x=Math.max(18,Math.min(width-layout.width-18,rect.left+(rect.width-layout.width)/2)),y=Math.max(76,Math.min(height-layout.height-24,rect.top+36));
      stage.classList.add('return-collecting');
      cards.forEach(({card,pose},i)=>{
        const delay=500+(cards.length>1?i*400/(cards.length-1):0),options={duration:900,delay,easing:'linear',fill:'forwards'};
        // Get the entire card outside the article before changing layers. The
        // following straight stroke progressively occludes it under the deck,
        // rather than abruptly hiding an overlapping card or shrinking it away.
        const fromLeft=pose.x+layout.width/2<rect.left+rect.width/2;
        const entryX=fromLeft?rect.left-layout.width-24:rect.left+rect.width+24;
        timers.push(schedule(()=>{if(!closed)underlay.append(card);},delay+options.duration*.57));
        const start=`translate3d(${pose.x}px,${pose.y}px,0) rotate(${pose.angle}deg)`,entry=`translate3d(${entryX}px,${y}px,0) rotate(${fromLeft?-2:2}deg)`;
        animations.push(card.animate([
          {transform:start,offset:0},{transform:start,offset:.05,easing:'cubic-bezier(.4,0,.3,1)'},
          {transform:entry,offset:.55},{transform:entry,offset:.59,easing:'cubic-bezier(.2,0,.35,1)'},
          {transform:`translate3d(${x}px,${y}px,0) rotate(${fromLeft?-2:2}deg)`,offset:1}
        ],options));
      });
      await Promise.allSettled(animations.map(a=>a.finished));
    }finally{cancel();}
  }};
}

export function bindReturnTidy({page,document,canPlay,createEffect,onIdle=()=>{},everyReturn=()=>false,now=Date.now}){
  let effect=null,away=false,leftAt=0;
  function cancel(notify=true){away=false;const previous=effect;effect=null;previous?.cancel();if(previous&&notify)onIdle();}
  function leave(){
    if(away)return;
    cancel(false);if(!canPlay())return;
    leftAt=now();away=true;
  }
  function enter(){
    if(document.visibilityState==='hidden'||!away)return;
    away=false;
    const awayMs=Math.max(0,now()-leftAt);
    if(everyReturn()||awayMs>=60*60*1000)play(awayMs);
  }
  async function play(awayMs=0){
    if(effect||document.visibilityState==='hidden'||!canPlay())return;
    let current;
    try{current=createEffect({awayMs});effect=current;await current.play();}catch{/* A decorative effect must not interrupt reading. */}
    finally{if(effect===current){effect=null;current?.cancel();onIdle();}}
  }
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')leave();else enter();});
  page.addEventListener('pagehide',leave);page.addEventListener('pageshow',event=>{if(event.persisted)enter();});
  for(const type of ['pointerdown','touchstart','wheel','keydown'])page.addEventListener(type,()=>cancel(),{capture:true,passive:true});
  return {play,cancel:({notify=true}={})=>cancel(notify),get active(){return Boolean(effect);}};
}

export const scopeEntryTiming={duration:320,easing:'cubic-bezier(.2,.7,.3,1)'};
export const scopeChangeTiming={duration:560,easing:'cubic-bezier(.22,.61,.36,1)'};

export function scopeTitlePose(index,position){
  const angle=(index-position)*42;
  const opacity=Math.abs(angle)>=90?0:Math.pow(Math.max(0,Math.cos(angle*Math.PI/180)),1.7);
  return {transform:`translateZ(-58px) rotateX(${-angle}deg) translateZ(58px)`,opacity};
}

// The next stack continues from the preview's release position.
export function riseStack(stage,{fromY,reducedMotion=false,timing=scopeEntryTiming}){
  if(reducedMotion||!stage.animate||fromY===0)return {finished:Promise.resolve(),cancel:()=>{}};
  const animation=stage.animate([{transform:`translate3d(0,${fromY}px,0)`},{transform:'translate3d(0,0,0)'}],{...timing,fill:'both'});
  return {finished:animation.finished.catch(()=>{}),cancel:()=>animation.cancel()};
}

export function exitStack(stage,{toY,reducedMotion=false,timing=scopeChangeTiming}){
  if(reducedMotion||!stage?.animate||!toY||stage.hidden||!stage.getBoundingClientRect||!stage.cloneNode)return {finished:Promise.resolve(),cancel:()=>{}};
  const rect=stage.getBoundingClientRect();
  if(!rect||rect.height<=0||rect.width<=0)return {finished:Promise.resolve(),cancel:()=>{}};
  const doc=stage.ownerDocument;
  const ghost=stage.cloneNode(true);
  if(ghost.removeAttribute)ghost.removeAttribute('id');
  for(const node of ghost.querySelectorAll?.('[id]')||[])node.removeAttribute('id');
  ghost.className=(ghost.className?ghost.className+' ':'')+'stack-exit-ghost';
  ghost.setAttribute?.('aria-hidden','true');
  ghost.style.position='fixed';
  ghost.style.top=rect.top+'px';
  ghost.style.left=rect.left+'px';
  ghost.style.width=rect.width+'px';
  ghost.style.height=rect.height+'px';
  ghost.style.margin='0';
  ghost.style.pointerEvents='none';
  ghost.style.zIndex='3';
  doc.body.append(ghost);
  const dip=toY>0?22:14;
  const animation=ghost.animate([
    {transform:'translate3d(0,0,0)',opacity:1,offset:0,easing:'cubic-bezier(.22,.61,.36,1)'},
    {transform:`translate3d(0,${dip}px,0)`,opacity:1,offset:.26,easing:'cubic-bezier(.4,0,.2,1)'},
    {transform:`translate3d(0,${toY}px,0)`,opacity:0,offset:1}
  ],{...timing,fill:'forwards'});
  const cancel=()=>{animation.cancel();ghost.remove();};
  return {finished:animation.finished.catch(()=>{}).finally(cancel),cancel};
}
