// Keep the article in the document so cancelling a share preserves scroll/layout.
export function swipeAway(card,action,dx,{width,reducedMotion=false}){
  if(reducedMotion||!card.animate)return {finished:Promise.resolve(),cancel:()=>{}};
  const sign=action==='read'?1:-1;
  const end=sign*Math.max(width*1.35,Math.abs(dx)+width);
  const animation=card.animate([
    {transform:`translate3d(${dx}px,0,0) rotate(${dx/65}deg)`,opacity:1},
    {transform:`translate3d(${end}px,0,0) rotate(${sign*16}deg)`,opacity:0}
  ],{duration:260,easing:'cubic-bezier(.22,.7,.3,1)',fill:'forwards'});
  return {finished:animation.finished.catch(()=>{}),cancel:()=>animation.cancel()};
}
