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
  const container={animate:()=>{},ownerDocument:doc,append:node=>container.overlay=node};
  const stage={classList:{add:name=>classes.add(name),remove:name=>classes.delete(name)}};
  const stories=Array.from({length:8},(_,i)=>({story_title:'Title '+i,story_authors:'Author '+i,story_content:'DO NOT COPY BODY',story_permalink:'https://private.invalid/story'}));
  const options={stage,stories,width:390,height:844,target:()=>({left:20,top:-3000,width:350}),schedule:(fn,ms)=>{timers.push({fn,ms});return timers.length;},unschedule:id=>cleared.push(id)};
  return {container,stage,stories,options,frames,pending,nodes,timers,cleared,classes};
}
function lifecycle(){
  const page=new EventTarget(),document=new EventTarget(),created=[];document.visibilityState='visible';let allowed=true,idles=0;
  const controller=bindReturnTidy({page,document,canPlay:()=>allowed,createEffect:()=>{
    let finish;const effect={plays:0,cancelled:false,play:()=>{effect.plays++;return new Promise(resolve=>finish=resolve);},cancel:()=>{effect.cancelled=true;finish?.();},finish:()=>finish?.()};created.push(effect);return effect;
  },onIdle:()=>idles++});
  const visibility=state=>{document.visibilityState=state;document.dispatchEvent(new Event('visibilitychange'));};
  const pageEvent=(name,persisted=false)=>{const event=new Event(name);event.persisted=persisted;page.dispatchEvent(event);};
  return {controller,created,visibility,pageEvent,allow:value=>allowed=value,get idles(){return idles;}};
}

test('scatter uses bounded short portrait cards with varied paper angles, capped at six',()=>{
  for(const [width,height]of [[320,568],[390,844],[1024,768]]){
    const result=scatteredLayout(100,{width,height,turn:2});assert.equal(result.cards.length,6);assert.ok(result.height>result.width);assert.ok(result.height<=216);
    for(const card of result.cards){assert.ok(card.x>=18&&card.x+result.width<=width-18);assert.ok(card.y>=0&&card.y+result.height<=height-24);assert.ok(Math.abs(card.angle)<=9);}
    assert.notDeepEqual(result.cards,scatteredLayout(6,{width,height,turn:3}).cards);
  }
});

test('hidden snapshots contain only titles/authors, stay level, and all collect within 500 ms',async()=>{
  const s=scene(),effect=scatterDeck(s.container,s.options),overlay=s.container.overlay;
  assert.equal(overlay.attributes['aria-hidden'],'true');assert.equal(overlay.children.length,6);assert.equal(s.frames.length,0,'no animation while away');
  for(let i=0;i<6;i++){const card=overlay.children[i];assert.equal(card.children.length,3);assert.equal(card.children[1].textContent,'Title '+i);assert.equal(card.children[2].textContent,'Author '+i);assert.doesNotMatch(card.style.transform,/rotate/);}
  assert.equal(s.nodes.some(node=>node.textContent==='DO NOT COPY BODY'||node.tag==='img'||node.tag==='a'),false);
  const playing=effect.play();assert.equal(s.frames.length,12);assert.equal(s.timers[0].ms,300);s.timers[0].fn();assert.ok(s.classes.has('return-collecting'));
  for(const frame of s.frames){assert.equal(frame.options.duration+frame.options.delay,500);if(frame.node.className==='return-card')assert.doesNotMatch(frame.keyframes.map(k=>k.transform).join(' '),/rotate/);}
  s.pending.forEach(finish=>finish());await playing;assert.equal(overlay.removed,true);assert.equal(s.classes.has('return-collecting'),false);assert.deepEqual(s.cleared,[1]);
});

test('cancelling before or during return cleans snapshots, timers, and raised deck layers',async()=>{
  const first=scene(),before=scatterDeck(first.container,first.options);before.cancel();await before.play();assert.equal(first.frames.length,0);assert.equal(first.container.overlay.removed,true);
  const second=scene(),during=scatterDeck(second.container,second.options),playing=during.play();second.timers[0].fn();during.cancel();await playing;
  assert.equal(second.container.overlay.removed,true);assert.ok(second.frames.every(frame=>frame.animation.cancelled));assert.equal(second.classes.has('return-collecting'),false);assert.deepEqual(second.cleared,[1]);
});

test('Reduce Motion, unavailable animation, and empty decks create no snapshots',async()=>{
  for(const overrides of [{reducedMotion:true},{stories:[]}]){const s=scene();await scatterDeck(s.container,{...s.options,...overrides}).play();assert.equal(s.nodes.length,0);}
  const s=scene();delete s.container.animate;await scatterDeck(s.container,s.options).play();assert.equal(s.nodes.length,0);
});

test('cold loads stay still; visibility/BFCache return plays once and clears active state',async()=>{
  const s=lifecycle();s.pageEvent('pageshow');s.pageEvent('pageshow',true);s.visibility('visible');assert.equal(s.created.length,0);
  s.visibility('hidden');s.pageEvent('pagehide');assert.equal(s.created.length,1);assert.equal(s.created[0].plays,0);assert.equal(s.controller.active,true);
  s.visibility('visible');s.pageEvent('pageshow',true);assert.equal(s.created[0].plays,1);s.created[0].finish();await flush();assert.equal(s.controller.active,false);assert.equal(s.idles,1);
});

test('busy/share/dialog/empty/reduced-motion gates prevent both snapshot creation and playback',async()=>{
  const s=lifecycle();s.allow(false);s.visibility('hidden');s.visibility('visible');assert.equal(s.created.length,0);
  s.allow(true);s.visibility('hidden');s.allow(false);s.visibility('visible');await flush();assert.equal(s.created[0].plays,0);assert.equal(s.created[0].cancelled,true);assert.equal(s.controller.active,false);
});

test('touching or scrolling dismisses a return immediately without replaying it',async()=>{
  for(const name of ['pointerdown','touchstart','wheel','keydown']){const s=lifecycle();s.visibility('hidden');s.visibility('visible');s.pageEvent(name);await flush();assert.equal(s.created[0].cancelled,true);assert.equal(s.controller.active,false);s.pageEvent('pageshow',true);assert.equal(s.created[0].plays,1);}
});

test('leaving mid-animation cannot let its late completion cancel the next return',async()=>{
  const s=lifecycle();s.visibility('hidden');s.visibility('visible');s.visibility('hidden');await flush();assert.equal(s.created.length,2);assert.equal(s.created[0].cancelled,true);assert.equal(s.controller.active,true);assert.equal(s.created[1].cancelled,false);
  s.visibility('visible');s.created[1].finish();await flush();assert.equal(s.controller.active,false);
});
