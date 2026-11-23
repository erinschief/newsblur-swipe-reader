// Rounded rectangles are sheared rather than rotating a whole long article.
// Top/bottom edges can visibly fan without making side drift grow with height.
const poses=[
  {angle:.8,lean:-8},{angle:-.9,lean:9},{angle:1.1,lean:-10},
  {angle:-.7,lean:7},{angle:.65,lean:-7},{angle:-1.05,lean:10}
];
export function deckLayout(turn){
  const n=((turn%poses.length)+poses.length)%poses.length;
  return {top:{...poses[n],x:0,y:0},back:[1,2,3].map(layer=>({angle:((n+layer)%2?1:-1)*(1.5+layer*.65),lean:((n+layer)%2?-1:1)*(10+layer*3),x:((n+layer)%2?1:-1)*(3+layer*2),y:[-12,8,-19][layer-1]}))};
}
export function paperTransform(pose,height){
  // The resting outline rides with the article. Never reshape its border as
  // the finger changes direction: only the parent card translates.
  return `matrix(1,${Math.tan(pose.angle*Math.PI/180)},${pose.lean/Math.max(100,height)},1,${pose.x},${pose.y})`;
}
