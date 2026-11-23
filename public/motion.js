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
