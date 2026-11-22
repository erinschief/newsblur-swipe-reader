// Angle is based on the visible viewport, never the article's total height.
// With the pivot at the touch point, visible text can't reverse the drag direction.
export function swipeAngle(dx,height=800){return Math.max(-5,Math.min(5,Math.atan(dx/(Math.max(height,320)*3))*180/Math.PI));}
export function swipeTransform(dx,height=800){return `translate3d(${dx}px,0,0) rotate(${swipeAngle(dx,height)}deg)`;}
export function pivotAt(clientY,top,height){return Math.max(0,Math.min(height,clientY-top));}
export function swipeAway(card,action,dx,{width,height=800,reducedMotion=false}){
  if(reducedMotion||!card.animate)return {finished:Promise.resolve(),cancel:()=>{}};
  const sign=action==='read'?1:-1,end=sign*Math.max(width*1.35,Math.abs(dx)+width);
  const animation=card.animate([{transform:swipeTransform(dx,height),opacity:1},{transform:swipeTransform(end,height),opacity:0}],{duration:260,easing:'cubic-bezier(.22,.7,.3,1)',fill:'forwards'});
  return {finished:animation.finished.catch(()=>{}),cancel:()=>animation.cancel()};
}
