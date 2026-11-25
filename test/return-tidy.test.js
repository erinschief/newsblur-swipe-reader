import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scatteredLayout,scatterDeck,bindReturnTidy} from '../public/motion.js';

const flush=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
function scene(){
  const frames=[],pending=[],nodes=[],timers=[],cleared=[],classes=new Set();
  const doc={createElement:tag=>{
    const node={tag,style:{},children:[],attributes:{},append(...children){this.children.push(...children);},setAttribute(name,value){this.attributes[name]=value;},remove(){this.removed=true;},animate(keyframes,options){
      let finish,fail;const animation={finished:new Promise((resolve,reject)=>{finish=resolve;fail=reject;}),cancel:()=>{animation.cancelled=true;fail(Error('cancelled'));}};
      frames.push({keyframes,options,node,animation});pending.push(finish);return animation;
    }};nodes.push(node);return node;
  }};
  const container={animate:()=>{},ownerDocument:doc,overlays:[],append:node=>{container.overlays.push(node);if(!container.overlay)container.overlay=node;}};
  const stage={classList:{add:name=>classes.add(name),remove:name=>classes.delete(name)}};
  const stories=Array.from({length:8},(_,i)=>({story_title:'Title '+i,story_authors:'Author '+i,story_content:'DO NOT COPY BODY',story_permalink:'https://private.invalid/story'}));
  const options={stage,stories,width:390,height:844,target:()=>({left:20,top:-3000,width:350}),schedule:(fn,ms)=>{timers.push({fn,ms});return timers.length;},unschedule:id=>cleared.push(id)};
  return {container,stage,stories,options,frames,pending,nodes,timers,cleared,classes};
}
function lifecycle({debug=true}={}){
  const page=new EventTarget(),document=new EventTarget(),created=[];document.visibilityState='visible';let allowed=true,idles=0,clock=1000;
  const controller=bindReturnTidy({page,document,canPlay:()=>allowed,everyReturn:()=>debug,now:()=>clock,createEffect:()=>{
    let finish;const effect={plays:0,cancelled:false,play:()=>{effect.plays++;return new Promise(resolve=>finish=resolve);},cancel:()=>{effect.cancelled=true;finish?.();},finish:()=>finish?.()};created.push(effect);return effect;
  },onIdle:()=>idles++});
  const visibility=state=>{document.visibilityState=state;document.dispatchEvent(new Event('visibilitychange'));};
  const pageEvent=(name,persisted=false)=>{const event=new Event(name);event.persisted=persisted;page.dispatchEvent(event);};
  return {controller,created,visibility,pageEvent,allow:value=>allowed=value,advance:ms=>clock+=ms,setDebug:value=>debug=value,get idles(){return idles;}};
}

test('scatter uses bounded short portrait cards with varied paper angles, capped at eight',()=>{
  for(const [width,height]of [[320,568],[390,844],[1024,768]]){
    const result=scatteredLayout(100,{width,height,turn:2});assert.equal(result.cards.length,8);assert.ok(result.height>result.width);assert.ok(result.height<=241);
    for(const card of result.cards){assert.ok(card.x>=12&&card.x+result.width<=width-12);assert.ok(card.y>=0&&card.y+result.height<=height-12);assert.ok(Math.abs(card.angle)<=12);}
    assert.notDeepEqual(result.cards,scatteredLayout(8,{width,height,turn:3}).cards);
  }
});

test('return snapshots contain only titles/authors, rotate with their paper, and pause half a second before slipping behind the front card within 1.8 seconds',async()=>{
  const s=scene(),effect=scatterDeck(s.container,s.options),overlay=s.container.overlay;
  assert.equal(overlay.attributes['aria-hidden'],'true');assert.equal(overlay.children.length,8);assert.equal(s.frames.length,0,'snapshots wait for playback');
  for(let i=0;i<8;i++){const card=overlay.children[i];assert.equal(card.children.length,3);assert.equal(card.children[1].textContent,'Title '+i);assert.equal(card.children[2].textContent,'Author '+i);assert.match(card.style.transform,/rotate\(/);assert.equal(card.children[0].style.transform,undefined,'paper and text share the outer card rotation');}
  assert.equal(s.nodes.some(node=>node.textContent==='DO NOT COPY BODY'||node.tag==='img'||node.tag==='a'),false);
  const playing=effect.play();assert.equal(s.frames.length,8);assert.equal(s.timers.length,8);assert.ok(Math.abs(s.timers[0].ms-1013)<.001);s.timers[0].fn();assert.ok(s.classes.has('return-collecting'));assert.equal(s.container.overlays[1].children[0],overlay.children[0]);
  for(const frame of s.frames){assert.ok(frame.options.duration+frame.options.delay<=1800);assert.equal(frame.options.duration,900);assert.ok(frame.options.delay>=500);if(frame.node.className==='return-card')assert.ok(frame.keyframes.every(key=>/rotate\(/.test(key.transform)));}
  assert.equal(Math.max(...s.frames.map(f=>f.options.duration+f.options.delay)),1800);
  for(const frame of s.frames.filter(f=>f.node.className==='return-card')){const entry=frame.keyframes[2];assert.equal(entry.transform,frame.keyframes[3].transform,'layer changes while stationary outside the deck');assert.doesNotMatch(frame.keyframes.map(k=>k.transform).join(' '),/scale|opacity/);const entryX=Number(entry.transform.match(/translate3d\(([-\d.]+)px/)[1]);assert.ok(entryX+178<20||entryX>370,'card must fully clear the front paper before switching layers');}
  s.pending.forEach(finish=>finish());await playing;assert.equal(overlay.removed,true);assert.equal(s.classes.has('return-collecting'),false);assert.deepEqual(s.cleared,[1,2,3,4,5,6,7,8]);
});

test('cancelling before or during return cleans snapshots, timers, and raised deck layers',async()=>{
  const first=scene(),before=scatterDeck(first.container,first.options);before.cancel();await before.play();assert.equal(first.frames.length,0);assert.equal(first.container.overlay.removed,true);
  const second=scene(),during=scatterDeck(second.container,second.options),playing=during.play();second.timers[0].fn();during.cancel();await playing;
  assert.equal(second.container.overlay.removed,true);assert.ok(second.frames.every(frame=>frame.animation.cancelled));assert.equal(second.classes.has('return-collecting'),false);assert.deepEqual(second.cleared,[1,2,3,4,5,6,7,8]);
});

test('Reduce Motion, unavailable animation, and empty decks create no snapshots',async()=>{
  for(const overrides of [{reducedMotion:true},{stories:[]}]){const s=scene();await scatterDeck(s.container,{...s.options,...overrides}).play();assert.equal(s.nodes.length,0);}
  const s=scene();delete s.container.animate;await scatterDeck(s.container,s.options).play();assert.equal(s.nodes.length,0);
});

test('a fresh deck can play once and a visibility/BFCache return does not duplicate playback',async()=>{
  const s=lifecycle();s.pageEvent('pageshow');s.pageEvent('pageshow',true);s.visibility('visible');assert.equal(s.created.length,0);
  s.controller.play();s.controller.play();assert.equal(s.created.length,1);
  s.visibility('hidden');s.pageEvent('pagehide');assert.equal(s.controller.active,false);
  s.visibility('visible');s.pageEvent('pageshow',true);assert.equal(s.created.length,2);assert.equal(s.created[1].plays,1);s.created[1].finish();await flush();assert.equal(s.controller.active,false);assert.equal(s.idles,1);
});

test('busy/share/dialog/empty/reduced-motion gates prevent both snapshot creation and playback',async()=>{
  const s=lifecycle();s.allow(false);s.visibility('hidden');s.visibility('visible');assert.equal(s.created.length,0);
  s.allow(true);s.visibility('hidden');s.allow(false);s.visibility('visible');await flush();assert.equal(s.created.length,0);assert.equal(s.controller.active,false);
});

test('touching or scrolling dismisses a return immediately without replaying it',async()=>{
  for(const name of ['pointerdown','touchstart','wheel','keydown']){const s=lifecycle();s.visibility('hidden');s.visibility('visible');s.pageEvent(name);await flush();assert.equal(s.created[0].cancelled,true);assert.equal(s.controller.active,false);s.pageEvent('pageshow',true);assert.equal(s.created[0].plays,1);}
});

test('leaving mid-animation cannot let its late completion cancel the next return',async()=>{
  const s=lifecycle();s.visibility('hidden');s.visibility('visible');s.visibility('hidden');await flush();assert.equal(s.created.length,1);assert.equal(s.created[0].cancelled,true);assert.equal(s.controller.active,false);
  s.visibility('visible');assert.equal(s.created.length,2);assert.equal(s.created[1].cancelled,false);s.created[1].finish();await flush();assert.equal(s.controller.active,false);
});


test('normal returns require at least an hour away, including suspended time',async()=>{
  const s=lifecycle({debug:false});s.visibility('hidden');s.advance(60*60*1000-1);s.visibility('visible');await flush();assert.equal(s.created.length,0);
  s.visibility('hidden');s.advance(60*60*1000);s.visibility('visible');assert.equal(s.created.length,1);s.created[0].finish();await flush();
});

test('duplicate hide signals keep the original away timestamp; debug bypasses only the duration gate',async()=>{
  const s=lifecycle({debug:false});s.visibility('hidden');s.advance(40*60*1000);s.pageEvent('pagehide');s.advance(20*60*1000);s.visibility('visible');assert.equal(s.created.length,1);s.created[0].finish();await flush();
  s.setDebug(true);s.visibility('hidden');s.visibility('visible');assert.equal(s.created.length,2);s.created[1].finish();await flush();
  s.allow(false);s.visibility('hidden');s.visibility('visible');assert.equal(s.created.length,2,'debug never bypasses busy/share/reduced-motion safety gates');
});

test('a small phone scatter includes a card over the center of the article, not just its edges',()=>{
  const layout=scatteredLayout(8,{width:390,height:844,turn:2});assert.ok(layout.cards.some(p=>p.x<195&&p.x+layout.width>195&&p.y<422&&p.y+layout.height>422));
  const xs=layout.cards.map(p=>p.x),ys=layout.cards.map(p=>p.y);assert.ok(Math.max(...xs)-Math.min(...xs)>150);assert.ok(Math.max(...ys)-Math.min(...ys)>450);
});


test('returns beyond an hour scatter wider, while exactly one hour keeps the normal layout',()=>{
  const normal=scatteredLayout(8,{width:390,height:844,turn:2});assert.deepEqual(normal,scatteredLayout(8,{width:390,height:844,turn:2,awayMs:3600000}));
  const messy=scatteredLayout(8,{width:390,height:844,turn:2,awayMs:3600001});assert.notDeepEqual(messy.cards,normal.cards);assert.ok(messy.cards.some(p=>p.x<0||p.x+messy.width>390||p.y+messy.height>844));assert.ok(Math.max(...messy.cards.map(p=>Math.abs(p.angle)))>12);
});
