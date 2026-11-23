// Pixel-based paper corners keep the same visual offset on short and long cards.
// Rotating the whole article would rotate the text and amplify edge drift.
const shapes=[
  [7,2,2,6,6,1,1,6], [2,6,7,1,1,6,7,2],
  [5,1,1,7,7,3,2,5], [1,5,6,2,2,7,6,1],
  [6,3,3,1,1,5,5,7], [3,1,5,5,7,1,1,4]
];
function polygon(a){return `polygon(${a[0]}px ${a[1]}px,calc(100% - ${a[2]}px) ${a[3]}px,calc(100% - ${a[4]}px) calc(100% - ${a[5]}px),${a[6]}px calc(100% - ${a[7]}px))`;}
export function deckLayout(turn){
  const n=((turn%shapes.length)+shapes.length)%shapes.length;
  return {top:polygon(shapes[n]),back:[1,2,3].map((layer)=>({shape:polygon(shapes[(n+layer*2)%shapes.length]),x:((n+layer)%2?1:-1)*(layer+2),y:layer*4}))};
}
export function paperTilt(dx,viewportHeight,paperHeight){
  const desired=Math.atan(dx/(Math.max(320,viewportHeight)*3))*180/Math.PI;
  const bounded=Math.atan(10/Math.max(100,paperHeight))*180/Math.PI;
  return Math.max(-bounded,Math.min(bounded,desired));
}
