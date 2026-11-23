import {paperTransform} from './deck.js';
// Article content only translates. The resting paper outline stays unchanged.
export function swipeTransform(dx){return `translate3d(${dx}px,${-Math.min(10,Math.abs(dx)*.04)}px,0) rotate(0deg)`;}
export function cardFrame({axis='horizontal',dx=0,dy=0,pose,height}){
  return {card:axis==='horizontal'?swipeTransform(dx):`translate3d(0,${dy}px,0) rotate(0deg)`,paper:paperTransform(pose,height)};
}
export function pivotAt(clientY,top,height){return Math.max(0,Math.min(height,clientY-top));}
export function swipeAway(card,action,dx,{width,height=800,reducedMotion=false,axis='horizontal',dy=0}){
  if(reducedMotion||!card.animate)return {finished:Promise.resolve(),cancel:()=>{}};
  const sign=action==='read'?1:-1,end=sign*Math.max(width*1.35,Math.abs(dx)+width);
  const vertical=axis==='up'||axis==='down';
  const start=vertical?`translate3d(0,${dy}px,0) rotate(0deg)`:swipeTransform(dx);
  const finish=axis==='down'?`translate3d(18px,${Math.max(140,dy)}px,0) rotate(0deg)`:axis==='up'?`translate3d(0,${-Math.max(height*1.25,Math.abs(dy)+height)}px,0) rotate(0deg)`:swipeTransform(end);
  const animation=card.animate([{transform:start,opacity:1},{transform:finish,opacity:0}],{duration:axis==='down'?180:260,easing:'cubic-bezier(.22,.7,.3,1)',fill:'forwards'});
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
    {transform:`translate3d(18px,${Math.max(140,dy)}px,0) rotate(0deg)`,opacity:1},
    {transform:targetTransform,opacity:1}
  ],{duration:320,easing:'cubic-bezier(.2,.75,.25,1)',fill:'forwards'});
  const cancel=()=>{animation.cancel();skin.remove();stage.classList.remove('tucking');};
  return {finished:animation.finished.catch(()=>{}).finally(cancel),cancel};
}

export function scatteredLayout(count,{width,height,turn=0}){
  const cardWidth=Math.min(178,Math.max(136,width*.44)),cardHeight=cardWidth*1.35;
  const positions=[[.01,.02],[.99,.2],[.38,.48],[.04,.98],[.98,.97],[.01,.5],[.64,.72],[.48,.03]];
  const left=12,top=Math.min(52,height*.09),spanX=Math.max(0,width-cardWidth-24),spanY=Math.max(0,height-cardHeight-top-12);
  return {width:cardWidth,height:cardHeight,cards:positions.slice(0,Math.min(8,count)).map(([x,y],i)=>({x:left+spanX*Math.max(0,Math.min(1,x+Math.sin(turn*2+i)*.12)),y:top+spanY*Math.max(0,Math.min(1,y+Math.cos(turn+i*3)*.1)),angle:(i%2?1:-1)*(5+(turn+i*3)%8)}))};
}

// Temporary title/author snapshots only. The real article and scroll never move.
export function scatterDeck(container,{stage,stories,width,height,turn=0,target,reducedMotion=false,schedule=setTimeout,unschedule=clearTimeout}){
  if(reducedMotion||!container.animate||!stories.length)return {play:()=>Promise.resolve(),cancel:()=>{}};
  const layout=scatteredLayout(stories.length,{width,height,turn}),doc=container.ownerDocument;
  const overlay=doc.createElement('div');overlay.className='return-tidy';overlay.setAttribute('aria-hidden','true');
  const cards=layout.cards.map((pose,i)=>{
    const card=doc.createElement('div'),skin=doc.createElement('div'),title=doc.createElement('h2'),author=doc.createElement('p');
    card.className='return-card';skin.className='return-card-paper';title.textContent=stories[i].story_title||'Untitled story';author.textContent=stories[i].story_authors||'Unknown author';
    card.style.width=layout.width+'px';card.style.height=layout.height+'px';card.style.transform=`translate3d(${pose.x}px,${pose.y}px,0)`;skin.style.transform=`rotate(${pose.angle}deg)`;
    card.append(skin,title,author);overlay.append(card);return {card,skin,pose};
  });
  container.append(overlay);
  let animations=[],timer=null,closed=false,playing=false;
  const cancel=()=>{if(closed)return;closed=true;if(timer!==null)unschedule(timer);animations.forEach(a=>a.cancel());overlay.remove();stage.classList.remove('return-collecting');};
  return {cancel,play:async()=>{
    if(closed||playing)return;playing=true;
    try{
      const rect=target(),x=Math.max(18,Math.min(width-layout.width-18,rect.left+(rect.width-layout.width)/2)),y=Math.max(76,Math.min(height-layout.height-24,rect.top+36));
      timer=schedule(()=>{if(!closed)stage.classList.add('return-collecting');},2650);
      cards.forEach(({card,skin,pose},i)=>{
        const delay=i*60,options={duration:3000-delay,delay,easing:'cubic-bezier(.45,0,.25,1)',fill:'forwards'};
        animations.push(card.animate([{transform:`translate3d(${pose.x}px,${pose.y}px,0) scale(1)`,opacity:1},{transform:`translate3d(${pose.x}px,${pose.y}px,0) scale(1)`,opacity:1,offset:.2},{transform:`translate3d(${x}px,${y}px,0) scale(.78)`,opacity:1,offset:.94},{transform:`translate3d(${x}px,${y}px,0) scale(.65)`,opacity:0}],options));
        animations.push(skin.animate([{transform:`rotate(${pose.angle}deg)`},{transform:'rotate(0deg)'}],options));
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
  async function enter(){
    if(document.visibilityState==='hidden'||!away)return;
    away=false;if(!canPlay()||(!everyReturn()&&now()-leftAt<=15*60*1000)){cancel();return;}
    let current;
    try{current=createEffect();effect=current;await current.play();}catch{/* A decorative effect must not interrupt reading. */}
    finally{if(effect===current){effect=null;current?.cancel();onIdle();}}
  }
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')leave();else enter();});
  page.addEventListener('pagehide',leave);page.addEventListener('pageshow',event=>{if(event.persisted)enter();});
  for(const type of ['pointerdown','touchstart','wheel','keydown'])page.addEventListener(type,()=>cancel(),{capture:true,passive:true});
  return {cancel:()=>cancel(),get active(){return Boolean(effect);}};
}
