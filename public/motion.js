// Article content only translates. Paper-edge tilt is handled separately.
export function swipeTransform(dx){return `translate3d(${dx}px,${-Math.min(10,Math.abs(dx)*.04)}px,0) rotate(0deg)`;}
export function pivotAt(clientY,top,height){return Math.max(0,Math.min(height,clientY-top));}
export function swipeAway(card,action,dx,{width,height=800,reducedMotion=false,axis='horizontal',dy=0}){
  if(reducedMotion||!card.animate)return {finished:Promise.resolve(),cancel:()=>{}};
  const sign=action==='read'?1:-1,end=sign*Math.max(width*1.35,Math.abs(dx)+width);
  const vertical=axis==='up'||axis==='down';
  const start=vertical?`translate3d(0,${dy}px,0) rotate(0deg)`:swipeTransform(dx);
  const finish=vertical?`translate3d(0,${(axis==='up'?-1:1)*Math.max(height*1.25,Math.abs(dy)+height)}px,0) rotate(0deg)`:swipeTransform(end);
  const animation=card.animate([{transform:start,opacity:1},{transform:finish,opacity:0}],{duration:260,easing:'cubic-bezier(.22,.7,.3,1)',fill:'forwards'});
  return {finished:animation.finished.catch(()=>{}),cancel:()=>animation.cancel()};
}
