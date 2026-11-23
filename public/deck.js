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
export function paperTilt(dx,viewportHeight){return Math.max(-4.5,Math.min(4.5,Math.atan(dx/(Math.max(320,viewportHeight)*2.1))*180/Math.PI));}
export function paperTransform(pose,height,dx=0,viewportHeight=800){
  const angle=pose.angle+paperTilt(dx,viewportHeight);
  const lean=pose.lean+Math.max(-12,Math.min(12,dx*.08));
  return `matrix(1,${Math.tan(angle*Math.PI/180)},${lean/Math.max(100,height)},1,${pose.x},${pose.y})`;
}
