import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {
  buildTextFragmentUrl,
  encodeTextFragmentTerm,
  extractSelectionContext,
  isSelectionInside,
  positionSelectionPill,
  recenterPillLeft,
  selectionRect
} from '../public/selection-link.js';

test('encodeTextFragmentTerm encodes hyphens and commas required by text-fragment syntax',()=>{
  assert.equal(encodeTextFragmentTerm('well-known, fast'), 'well%2Dknown%2C%20fast');
});

test('buildTextFragmentUrl builds exact text-fragment links and preserves existing hashes',()=>{
  assert.equal(
    buildTextFragmentUrl('https://example.com/post','A walk without a destination makes space'),
    'https://example.com/post#:~:text=A%20walk%20without%20a%20destination%20makes%20space'
  );
  assert.equal(
    buildTextFragmentUrl('https://example.com/post#section-2','well-known phrase, really'),
    'https://example.com/post#section-2:~:text=well%2Dknown%20phrase%2C%20really'
  );
  assert.equal(
    buildTextFragmentUrl('https://example.com/post#intro:~:text=old','new highlighted passage here'),
    'https://example.com/post#intro:~:text=new%20highlighted%20passage%20here'
  );
});

test('buildTextFragmentUrl adds short prefix/suffix context only for brief selections',()=>{
  assert.equal(
    buildTextFragmentUrl('https://example.com/post','quiet pleasure',{
      prefix:'There is a certain kind of',
      suffix:'that comes with slowing down today'
    }),
    'https://example.com/post#:~:text=certain%20kind%20of-,quiet%20pleasure,-that%20comes%20with'
  );
  assert.equal(
    buildTextFragmentUrl('https://example.com/post','There is a different kind of attention that comes with slowing down',{
      prefix:'Ignored prefix',
      suffix:'Ignored suffix'
    }),
    'https://example.com/post#:~:text=There%20is%20a%20different%20kind%20of%20attention%20that%20comes%20with%20slowing%20down'
  );
});

test('buildTextFragmentUrl uses textStart,textEnd for multi-paragraph and long selections',()=>{
  assert.equal(
    buildTextFragmentUrl(
      'https://example.com/post',
      'First paragraph begins with clear words here.\n\nSecond paragraph ends with final memorable words.'
    ),
    'https://example.com/post#:~:text=First%20paragraph%20begins%20with%20clear,ends%20with%20final%20memorable%20words.'
  );

  const longPassage='One two three four five '.repeat(12)+'alpha beta gamma delta epsilon';
  assert.equal(
    buildTextFragmentUrl('https://example.com/post',longPassage),
    'https://example.com/post#:~:text=One%20two%20three%20four%20five,alpha%20beta%20gamma%20delta%20epsilon'
  );
});

test('buildTextFragmentUrl rejects empty selections and non-web URLs',()=>{
  assert.equal(buildTextFragmentUrl('https://example.com/post','   \n\t '), '');
  assert.equal(buildTextFragmentUrl('javascript:alert(1)','hello world'), '');
  assert.equal(buildTextFragmentUrl('','hello world'), '');
});

test('selectionRect anchors horizontally to the first and last selected lines',()=>{
  const range={
    getClientRects:()=>[
      {top:200,bottom:220,left:180,right:340,width:160,height:20},
      {top:224,bottom:244,left:20,right:300,width:280,height:20}
    ]
  };
  const rect=selectionRect(range);
  assert.equal(rect.top,200);
  assert.equal(rect.bottom,244);
  assert.equal(rect.anchorX,260);
  assert.equal(rect.lastLineAnchorX,160);
});

test('positionSelectionPill places above or below selection, flips near edges, clamps horizontally, and hides off-screen',()=>{
  const viewport={top:48,bottom:800,left:12,right:378};
  const pill={width:190,height:32};

  const above=positionSelectionPill({top:220,bottom:244,left:100,right:260,anchorX:180},pill,viewport);
  assert.deepEqual(above,{left:85,top:178,placement:'above'});

  const belowPreferred=positionSelectionPill(
    {top:220,bottom:244,left:100,right:260,anchorX:260,lastLineAnchorX:160},
    pill,
    viewport,
    {preferBelow:true,gap:14}
  );
  assert.deepEqual(belowPreferred,{left:65,top:258,placement:'below'});

  const flippedAboveNearBottom=positionSelectionPill(
    {top:740,bottom:770,left:100,right:260,anchorX:180,lastLineAnchorX:160},
    pill,
    viewport,
    {preferBelow:true,gap:14}
  );
  assert.deepEqual(flippedAboveNearBottom,{left:85,top:694,placement:'above'});

  const clampedLeft=positionSelectionPill({top:220,bottom:244,left:10,right:50,anchorX:30},pill,viewport);
  assert.deepEqual(clampedLeft,{left:12,top:178,placement:'above'});

  const clampedRight=positionSelectionPill({top:220,bottom:244,left:340,right:370,anchorX:355},pill,viewport);
  assert.deepEqual(clampedRight,{left:188,top:178,placement:'above'});

  const below=positionSelectionPill({top:60,bottom:84,left:100,right:260,anchorX:180},pill,viewport);
  assert.deepEqual(below,{left:85,top:94,placement:'below'});

  const offscreen=positionSelectionPill({top:-80,bottom:20,left:100,right:260,anchorX:180},pill,viewport);
  assert.equal(offscreen,null);
});

test('positionSelectionPill avoids iOS native edit menu with top/bottom stacking and middle opposite-side placement',()=>{
  const viewport={top:48,bottom:800,left:12,right:378};
  const pill={width:190,height:32};
  const opts={preferBelow:true,avoidNativeMenu:true,gap:14};

  // Upper half (spaceAbove=320 < 391): iOS menu can appear below, pill stacks below it (+65).
  assert.deepEqual(
    positionSelectionPill({top:368,bottom:392,left:100,right:260,anchorX:200,lastLineAnchorX:160},pill,viewport,opts),
    {left:65,top:457,placement:'below'}
  );

  // Very top edge (spaceAbove=12 < 391): pill stacks below the native menu (+65).
  assert.deepEqual(
    positionSelectionPill({top:60,bottom:84,left:100,right:260,anchorX:200,lastLineAnchorX:160},pill,viewport,opts),
    {left:65,top:149,placement:'below'}
  );

  // Lower middle (spaceAbove=432 >= 391): iOS menu is above, pill sits directly below (+14).
  assert.deepEqual(
    positionSelectionPill({top:480,bottom:504,left:100,right:260,anchorX:200,lastLineAnchorX:160},pill,viewport,opts),
    {left:65,top:518,placement:'below'}
  );

  // Bottom edge (spaceAbove=692 >= 391, spaceBelow=20): iOS menu is above, pill stacks above it (-82).
  assert.deepEqual(
    positionSelectionPill({top:740,bottom:780,left:100,right:260,anchorX:200,lastLineAnchorX:160},pill,viewport,opts),
    {left:105,top:626,placement:'above'}
  );
});

test('recenterPillLeft centers the shorter confirmation pill on the original popup center and clamps to viewport',()=>{
  const viewport={left:12,right:378};
  // Original pill left=85, width=190 -> centerX=180; narrower Copied pill width=86 -> left=137.
  assert.equal(recenterPillLeft(180,86,viewport),137);
  // Clamps cleanly near left and right edges.
  assert.equal(recenterPillLeft(30,86,viewport),12);
  assert.equal(recenterPillLeft(360,86,viewport),292);
});

test('isSelectionInside accepts article body text and rejects footnote pills, buttons, and outside nodes',()=>{
  const {document}=parseHTML('<div id="cardContent"><p>Hello <a class="footnote-reference">1</a> world</p><button>Retry</button></div><p id="outside">Outside</p>');
  const root=document.getElementById('cardContent');
  const p=root.querySelector('p');
  const fn=root.querySelector('.footnote-reference');
  const btn=root.querySelector('button');
  const outside=document.getElementById('outside');

  assert.equal(isSelectionInside({collapsed:false,startContainer:p.firstChild,endContainer:p.lastChild},root),true);
  assert.equal(isSelectionInside({collapsed:true,startContainer:p.firstChild,endContainer:p.firstChild},root),false);
  assert.equal(isSelectionInside({collapsed:false,startContainer:fn.firstChild,endContainer:fn.firstChild},root),false);
  assert.equal(isSelectionInside({collapsed:false,startContainer:btn.firstChild,endContainer:btn.firstChild},root),false);
  assert.equal(isSelectionInside({collapsed:false,startContainer:outside.firstChild,endContainer:outside.firstChild},root),false);
  assert.deepEqual(extractSelectionContext({collapsed:false,commonAncestorContainer:p.firstChild},root),{prefix:'',suffix:''});
});
