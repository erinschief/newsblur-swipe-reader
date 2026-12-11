const BLOCK_SELECTOR='p,li,blockquote,h1,h2,h3,h4,h5,h6,figcaption,dd,dt,td,th,pre';
const EXCLUDED_SELECTOR='button,input,textarea,select,[contenteditable]:not([contenteditable="false"]),.footnote-reference';

export function encodeTextFragmentTerm(value){
  return encodeURIComponent(value).replace(/-/g,'%2D');
}

function normalizeWhitespace(value){
  return String(value||'').replace(/[\u00a0\s]+/g,' ').trim();
}

function splitLines(value){
  return String(value||'')
    .split(/\r?\n+/)
    .map(line=>normalizeWhitespace(line))
    .filter(Boolean);
}

function takeWords(text,count,fromEnd=false){
  const words=normalizeWhitespace(text).split(' ').filter(Boolean);
  if(!words.length)return '';
  return (fromEnd?words.slice(-count):words.slice(0,count)).join(' ');
}

export function buildTextFragmentUrl(baseUrl,selectionText,{prefix='',suffix=''}={}){
  if(!baseUrl)return '';
  let parsed;
  try{parsed=new URL(baseUrl);}catch{return '';}
  if(!['http:','https:'].includes(parsed.protocol))return '';
  const lines=splitLines(selectionText);
  if(!lines.length)return '';

  let directive='';
  const singleLine=lines.length===1?lines[0]:'';
  const words=singleLine?singleLine.split(' '):[];

  if(lines.length>1||(singleLine.length>200&&words.length>=10)){
    const start=takeWords(lines[0],5,false);
    const end=takeWords(lines[lines.length-1],5,true);
    if(!start||!end)return '';
    directive=`${encodeTextFragmentTerm(start)},${encodeTextFragmentTerm(end)}`;
  }else{
    const parts=[];
    const needsContext=singleLine.length<=24||words.length<=3;
    const cleanPrefix=needsContext?takeWords(prefix,3,true):'';
    const cleanSuffix=needsContext?takeWords(suffix,3,false):'';
    if(cleanPrefix)parts.push(`${encodeTextFragmentTerm(cleanPrefix)}-`);
    parts.push(encodeTextFragmentTerm(singleLine));
    if(cleanSuffix)parts.push(`-${encodeTextFragmentTerm(cleanSuffix)}`);
    directive=parts.join(',');
  }

  const withoutHash=parsed.href.split('#')[0];
  const baseHash=parsed.hash.replace(/:~:[\s\S]*$/,'').replace(/^#/,'');
  return `${withoutHash}#${baseHash}:~:text=${directive}`;
}

function closestElement(node){
  if(!node)return null;
  return node.nodeType===1?node:node.parentElement||null;
}

export function isSelectionInside(range,root){
  if(!range||range.collapsed||!root)return false;
  const start=closestElement(range.startContainer);
  const end=closestElement(range.endContainer);
  if(!start||!end)return false;
  if(!root.contains(start)||!root.contains(end))return false;
  if(start.closest?.(EXCLUDED_SELECTOR)||end.closest?.(EXCLUDED_SELECTOR))return false;
  return true;
}

export function extractSelectionContext(range,root){
  if(!range||!root)return {prefix:'',suffix:''};
  const common=closestElement(range.commonAncestorContainer);
  const block=common?.closest?.(BLOCK_SELECTOR);
  if(!block||!root.contains(block))return {prefix:'',suffix:''};
  const doc=block.ownerDocument;
  if(!doc?.createRange)return {prefix:'',suffix:''};
  try{
    const before=doc.createRange();
    before.selectNodeContents(block);
    before.setEnd(range.startContainer,range.startOffset);
    const after=doc.createRange();
    after.selectNodeContents(block);
    after.setStart(range.endContainer,range.endOffset);
    return {
      prefix:normalizeWhitespace(before.toString()),
      suffix:normalizeWhitespace(after.toString())
    };
  }catch{
    return {prefix:'',suffix:''};
  }
}

export function selectionRect(range){
  if(!range)return null;
  const rawRects=Array.from(range.getClientRects?.()||[]).filter(r=>r&&(r.width>0||r.height>0));
  const fallback=range.getBoundingClientRect?.();
  const rects=rawRects.length?rawRects:(fallback&&(fallback.width>0||fallback.height>0)?[fallback]:[]);
  if(!rects.length)return null;

  let top=Infinity,bottom=-Infinity,left=Infinity,right=-Infinity;
  for(const rect of rects){
    if(rect.top<top)top=rect.top;
    if(rect.bottom>bottom)bottom=rect.bottom;
    if(rect.left<left)left=rect.left;
    if(rect.right>right)right=rect.right;
  }

  let firstLeft=Infinity,firstRight=-Infinity,lastLeft=Infinity,lastRight=-Infinity;
  for(const rect of rects){
    if(Math.abs(rect.top-top)<8){
      if(rect.left<firstLeft)firstLeft=rect.left;
      if(rect.right>firstRight)firstRight=rect.right;
    }
    if(Math.abs(rect.bottom-bottom)<8){
      if(rect.left<lastLeft)lastLeft=rect.left;
      if(rect.right>lastRight)lastRight=rect.right;
    }
  }
  const anchorX=Number.isFinite(firstLeft)&&Number.isFinite(firstRight)
    ?(firstLeft+firstRight)/2
    :(left+right)/2;
  const lastLineAnchorX=Number.isFinite(lastLeft)&&Number.isFinite(lastRight)
    ?(lastLeft+lastRight)/2
    :anchorX;

  return {top,bottom,left,right,width:right-left,height:bottom-top,anchorX,lastLineAnchorX};
}

export function positionSelectionPill(rect,pillSize,viewport,options={}){
  if(!rect||!pillSize||!viewport)return null;
  if(rect.bottom<viewport.top||rect.top>viewport.bottom)return null;
  const gap=typeof options==='number'?options:(options.gap??10);
  const preferBelow=typeof options==='object'&&Boolean(options.preferBelow);
  const avoidNativeMenu=typeof options==='object'&&Boolean(options.avoidNativeMenu);
  const nativeMenuAboveClearance=typeof options==='object'?(options.nativeMenuAboveClearance??options.nativeMenuClearance??82):82;
  const nativeMenuBelowClearance=typeof options==='object'?(options.nativeMenuBelowClearance??options.nativeMenuClearance??65):65;
  const width=Math.max(1,pillSize.width||0);
  const height=Math.max(1,pillSize.height||0);
  const maxLeft=Math.max(viewport.left,viewport.right-width);
  const clampLeft=x=>Math.max(viewport.left,Math.min(maxLeft,x-width/2));
  const clampTop=y=>Math.max(viewport.top,Math.min(Math.max(viewport.top,viewport.bottom-height),y));

  const aboveTop=rect.top-height-gap;
  const belowTop=rect.bottom+gap;
  const fitsAbove=aboveTop>=viewport.top;
  const fitsBelow=belowTop+height<=viewport.bottom;

  if(avoidNativeMenu){
    const viewportHeight=Math.max(1,viewport.bottom-viewport.top);
    const topZone=typeof options==='object'&&options.nativeMenuThreshold!=null
      ?options.nativeMenuThreshold
      :Math.round(viewportHeight*0.52);
    const spaceAbove=rect.top-viewport.top;
    // In the upper half of the viewport, iOS can place its native edit menu
    // below the selection; stack our pill cleanly below the native bar.
    if(spaceAbove<topZone){
      return {left:clampLeft(rect.lastLineAnchorX??rect.anchorX),top:clampTop(rect.bottom+nativeMenuBelowClearance),placement:'below'};
    }
    if(fitsBelow){
      return {left:clampLeft(rect.lastLineAnchorX??rect.anchorX),top:belowTop,placement:'below'};
    }
    return {left:clampLeft(rect.anchorX),top:clampTop(rect.top-height-nativeMenuAboveClearance),placement:'above'};
  }

  if(preferBelow){
    if(fitsBelow){
      return {left:clampLeft(rect.lastLineAnchorX??rect.anchorX),top:belowTop,placement:'below'};
    }
    if(fitsAbove){
      return {left:clampLeft(rect.anchorX),top:aboveTop,placement:'above'};
    }
    return {left:clampLeft(rect.lastLineAnchorX??rect.anchorX),top:clampTop(viewport.bottom-height),placement:'below'};
  }

  if(fitsAbove){
    return {left:clampLeft(rect.anchorX),top:aboveTop,placement:'above'};
  }
  if(fitsBelow){
    return {left:clampLeft(rect.lastLineAnchorX??rect.anchorX),top:belowTop,placement:'below'};
  }
  return {left:clampLeft(rect.anchorX),top:viewport.top,placement:'above'};
}

export function recenterPillLeft(centerX,width,viewport){
  if(!Number.isFinite(centerX)||!viewport)return null;
  const pillWidth=Math.max(1,width||0);
  const maxLeft=Math.max(viewport.left,viewport.right-pillWidth);
  return Math.max(viewport.left,Math.min(maxLeft,centerX-pillWidth/2));
}
