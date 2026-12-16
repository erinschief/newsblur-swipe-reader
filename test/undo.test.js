import {test} from 'node:test';
import assert from 'node:assert/strict';
import {animateUndoToast,animateUndoToastExit,createUndoToast,restoreUndoQueue,createUnreadWrites,createReadWrites} from '../public/undo.js';
import {requestFor,configureAuth,api} from '../public/newsblur.js';

function setup(onUndo=async()=>{}){
  let clock=0,next=0,allowed=true;const timers=new Map(),errors=[],region=new EventTarget();
  const button={hidden:true,disabled:false,offsetHeight:150,attributes:{},setAttribute(name,value){this.attributes[name]=value;},animate:()=>({finished:Promise.resolve(),cancel:()=>{}})},title={},subtitle={};
  const toast=createUndoToast({button,title,subtitle,region,onUndo,onError:e=>errors.push(e),canUndo:()=>allowed,now:()=>clock,schedule:(fn,ms)=>{const id=++next;timers.set(id,{fn,at:clock+ms});return id;},unschedule:id=>timers.delete(id)});
  return {toast,button,title,subtitle,errors,region,setNow:value=>clock=value,allow:value=>allowed=value,advance(ms){clock+=ms;for(const [id,item]of [...timers])if(item.at<=clock){timers.delete(id);item.fn();}}};
}
const record=(title='Marked as read')=>({title});
const story=(hash,day)=>({story_hash:hash,read_status:0,story_timestamp:day});

test('toast reuses the geocaching damped rise and roll and settles centered in about one second',()=>{
  let frames,options;animateUndoToast({offsetHeight:150,animate:(f,o)=>{frames=f;options=o;return {finished:Promise.resolve()};}});
  assert.equal(frames.length,121);assert.equal(frames[0].transform,'translate(-50%,215px) rotate(-11deg)');assert.equal(frames.at(-1).transform,'translate(-50%,0px) rotate(0deg)');assert.ok(options.duration>900&&options.duration<1000);assert.ok(frames.some(f=>/translate\(-50%,-/.test(f.transform)),'rise must overshoot rather than slide linearly');
  assert.equal(animateUndoToast({animate:()=>assert.fail()},true),null);
  let exitFrames,exitOptions;animateUndoToastExit({offsetHeight:150,animate:(f,o)=>{exitFrames=f;exitOptions=o;return {finished:Promise.resolve()};}});
  assert.equal(exitFrames[0].transform,'translate(-50%,0px) rotate(0deg)');
  assert.equal(exitFrames[1].transform,'translate(-50%,215px) rotate(5deg)');
  assert.equal(exitOptions.duration,220);
  let topFrames;animateUndoToastExit({offsetHeight:150,animate:f=>{topFrames=f;return {finished:Promise.resolve()};}},false,'top');
  assert.equal(topFrames[1].transform,'translate(-50%,-215px) rotate(-5deg)');
});

test('whole toast undoes once; the normal window lasts five seconds',async()=>{
  const calls=[],s=setup(async r=>calls.push(r));s.toast.show(record());assert.equal(s.button.hidden,false);assert.equal(s.title.textContent,'Marked as read');assert.equal(s.subtitle.textContent,'tap to undo');s.advance(4999);assert.equal(s.toast.active,true);await s.button.onclick({target:s.subtitle});assert.equal(calls.length,1);assert.equal(s.button.hidden,true);assert.equal(s.toast.active,false);
  const expired=setup(()=>assert.fail('expired action must not be undone'));expired.toast.show(record());expired.advance(5000);await Promise.resolve();assert.equal(expired.button.hidden,true);await expired.button.onclick();
});

test('expiration uses wall-clock time even when a suspended browser delays its timer',async()=>{
  const s=setup(()=>assert.fail());s.toast.show(record());s.setNow(7000);await s.button.onclick();assert.equal(s.toast.active,false);
  s.toast.show(record());s.setNow(13000);s.region.dispatchEvent(new Event('visibilitychange'));await Promise.resolve();assert.equal(s.button.hidden,true);
});

test('a newer successful swipe replaces the old record and timer',async()=>{
  const calls=[],s=setup(async r=>calls.push(r));const first=record(),second=record('Sent to bottom of deck');s.toast.show(first);s.advance(4000);s.toast.show(second);s.advance(1000);assert.equal(s.button.hidden,false);await s.button.onclick();assert.deepEqual(calls,[second]);
});

test('pending undo cannot be double-submitted or expire halfway through a request',async()=>{
  let finish,calls=0;const s=setup(()=>{calls++;return new Promise(resolve=>finish=resolve);});s.toast.show(record());const pending=s.button.onclick();assert.equal(s.button.disabled,true);await s.button.onclick();s.advance(8000);assert.equal(calls,1);assert.equal(s.toast.active,true);finish();await pending;assert.equal(s.toast.active,false);
});

test('a failed undo keeps the last action retryable and reports the failure',async()=>{
  let fail=true;const s=setup(async()=>{if(fail)throw Error('Cannot mark this story unread');});s.toast.show(record());await s.button.onclick();assert.equal(s.errors.length,1);assert.equal(s.button.hidden,false);assert.equal(s.subtitle.textContent,'tap to undo');assert.equal(s.button.disabled,false);fail=false;await s.button.onclick();assert.equal(s.toast.active,false);
});

test('busy gestures cannot undo a previous action or extend its window',async()=>{
  const s=setup(()=>assert.fail());s.toast.show(record());s.allow(false);await s.button.onclick();s.advance(5000);assert.equal(s.toast.active,false);
});

test('queue undo restores the card and prior deferred FIFO while retaining background arrivals',()=>{
  const a=story('A',1),b=story('B',2),c=story('C',3),d=story('D',4),consumed=new Set(['A','X']);
  const read=restoreUndoQueue({story:a,queue:[a,b,c],deferred:[]},[b,c,d],consumed);assert.deepEqual(read.stories.map(s=>s.story_hash),['A','B','C','D']);assert.deepEqual([...read.consumed],['X']);assert.equal(consumed.has('A'),true,'queue helper must not mutate input state');
  const defer=restoreUndoQueue({story:b,queue:[b,c,a],deferred:['A','B']},[c,d,a,b],new Set());assert.deepEqual(defer.stories.map(s=>s.story_hash),['B','C','D','A']);assert.deepEqual([...defer.deferred],['A','B']);assert.equal(new Set(defer.stories.map(s=>s.story_hash)).size,4);
});

test('mark-unread uses the documented fixed NewsBlur endpoint and surfaces provider refusal',async()=>{
  const request=requestFor('unread',{hash:'12:abc'});assert.equal(request.url,'https://www.newsblur.com/reader/mark_story_hash_as_unread');assert.equal(request.options.method,'POST');assert.equal(request.options.credentials,'omit');assert.equal(String(request.options.body),'story_hash=12%3Aabc');
  let calls=0;configureAuth({request:async()=>{calls++;return new Response(JSON.stringify({code:-1,message:'This story is too old to mark unread.'}),{status:200});}});await assert.rejects(api('unread',{hash:'12:abc'}),/too old/);assert.equal(calls,1);
});


test('background unread writes retain failures for retry and ignore disconnected-account completions',async()=>{
  const requests=[],errors=[];let changes=0;const writes=createUnreadWrites({send:hash=>new Promise((resolve,reject)=>requests.push({hash,resolve,reject})),onError:error=>errors.push(error),onChange:()=>changes++});
  const first=writes.add('A');await Promise.resolve();assert.equal(writes.pending,true);requests[0].reject(Error('Offline'));await first;assert.equal(writes.active,true);assert.equal(writes.failed,true);assert.equal(errors.length,1);
  const retry=writes.retry();await Promise.resolve();assert.equal(requests.length,2);requests[1].resolve();await retry;assert.equal(writes.active,false);
  const old=writes.add('A');await Promise.resolve();writes.clear();const before=changes;requests[2].reject(Error('Old account'));await old;assert.equal(errors.length,1);assert.equal(changes,before);assert.equal(writes.active,false);
});

test('different stories sync independently; later reads wait for unread and only supersede failure on success',async()=>{
  const requests=[];const writes=createUnreadWrites({send:hash=>new Promise((resolve,reject)=>requests.push({hash,resolve,reject}))});
  const a=writes.add('A'),b=writes.add('B');await Promise.resolve();assert.deepEqual(requests.map(r=>r.hash),['A','B']);let finished=false;const next=writes.beforeRead('A').then(()=>finished=true);await Promise.resolve();assert.equal(finished,false);
  requests[0].reject(Error('Failed unread'));await a;await next;assert.equal(writes.failed,true,'a failed read attempt must not discard the unsaved unread intent');await writes.retry();assert.equal(requests.length,2,'automatic retry must not send an unread write while a newer read is in flight');writes.readFailed('A');writes.readSucceeded('A');assert.equal(writes.failed,false);assert.equal(writes.active,true);requests[1].resolve();await b;assert.equal(writes.active,false);
});


test('clearing account state before a queued unread starts prevents sending it with another session',async()=>{
  let sends=0;const writes=createUnreadWrites({send:async()=>{sends++;}});const pending=writes.add('Old account story');writes.clear();await pending;assert.equal(sends,0);assert.equal(writes.active,false);
});

test('toast entrance uses fill none and dismissal cancels finished or rejected exit animations',async()=>{
  let entranceOptions;
  animateUndoToast({offsetHeight:150,animate:(_f,o)=>{entranceOptions=o;return {finished:Promise.resolve()};}});
  assert.equal(entranceOptions.fill,'none');

  let clock=0,next=0;const timers=new Map(),region=new EventTarget(),activeAnimations=new Set();
  let rejectNextExit=false;
  const button={
    hidden:true,disabled:false,offsetHeight:150,attributes:{},
    setAttribute(name,value){this.attributes[name]=value;},
    getAnimations(){return [...activeAnimations];},
    animate(){
      const anim={
        cancelled:false,
        finished:rejectNextExit?Promise.reject(new Error('Aborted')):Promise.resolve(),
        cancel(){this.cancelled=true;activeAnimations.delete(this);}
      };
      activeAnimations.add(anim);
      return anim;
    }
  };
  const toast=createUndoToast({
    button,title:{},subtitle:{},region,onUndo:async()=>{},now:()=>clock,
    schedule:(fn,ms)=>{const id=++next;timers.set(id,{fn,at:clock+ms});return id;},
    unschedule:id=>timers.delete(id)
  });

  // Normal expiration hides the button and cancels the fill-forwards exit animation.
  toast.show(record());
  clock+=5000;
  for(const [id,item]of [...timers]){timers.delete(item.id??id);item.fn();}
  await Promise.resolve();
  assert.equal(button.hidden,true);
  assert.equal(activeAnimations.size,0);

  // Rejected exit animation still hides the button and leaves no lingering animations.
  rejectNextExit=true;
  toast.show(record('Sent to bottom of deck'));
  clock+=5000;
  for(const [id,item]of [...timers]){timers.delete(id);item.fn();}
  await Promise.resolve();
  assert.equal(button.hidden,true);
  assert.equal(activeAnimations.size,0);

  // Expiring while the document is hidden skips the exit animation and hides immediately.
  rejectNextExit=false;
  let animateCalls=0;
  const hiddenButton={
    hidden:true,disabled:false,offsetHeight:150,attributes:{},
    setAttribute(name,value){this.attributes[name]=value;},
    animate(){animateCalls++;return {finished:Promise.resolve(),cancel(){}};}
  };
  const hiddenRegion=Object.assign(new EventTarget(),{visibilityState:'visible'});
  let hiddenClock=0;
  const hiddenToast=createUndoToast({
    button:hiddenButton,title:{},subtitle:{},region:hiddenRegion,onUndo:async()=>{},now:()=>hiddenClock,
    schedule:()=>1,unschedule:()=>{}
  });
  hiddenToast.show(record());
  assert.equal(animateCalls,1);
  hiddenRegion.visibilityState='hidden';
  hiddenClock=6000;
  hiddenRegion.dispatchEvent(new Event('visibilitychange'));
  assert.equal(hiddenButton.hidden,true);
  assert.equal(animateCalls,1,'hidden document must not start an exit animation');
});

test('createReadWrites dispatches synchronously, retries failures, and serializes Undo writes',async()=>{
  const calls=[];
  const deferred=new Map();
  let errors=0,changes=0;
  const reads=createReadWrites({
    send:hash=>{
      calls.push(hash);
      return new Promise((resolve,reject)=>deferred.set(hash+':'+calls.length,{resolve,reject}));
    },
    onError:()=>{errors++;},
    onChange:()=>{changes++;}
  });

  // Starts synchronously without waiting for microtasks
  reads.add('1:a');
  reads.add('1:a');
  assert.deepEqual(calls,['1:a']);
  assert.equal(reads.active,true);
  assert.equal(reads.pending,true);

  // Reject marks failed; retry re-sends and clears once resolved
  deferred.get('1:a:1').reject(new Error('Network down'));
  await Promise.resolve();await Promise.resolve();
  assert.equal(errors,1);
  assert.equal(reads.failed,true);
  assert.equal(reads.pending,false);

  const retryTask=reads.retry();
  assert.deepEqual(calls,['1:a','1:a']);
  deferred.get('1:a:2').resolve({ok:true});
  await retryTask;
  assert.equal(reads.active,false);
  assert.equal(reads.failed,false);

  // Undo waits for an in-flight read and cancels a failed read cleanly
  reads.add('1:b');
  let unreadWaited=true;
  const undoWait=reads.beforeUnread('1:b').then(()=>{unreadWaited=false;});
  await Promise.resolve();
  assert.equal(unreadWaited,true);
  deferred.get('1:b:3').reject(new Error('500'));
  await undoWait;
  assert.equal(unreadWaited,false);
  assert.equal(reads.active,false);
  assert.equal(reads.failed,false);

  // clear cancels in-flight rejections without triggering onError
  reads.add('1:c');
  reads.clear();
  deferred.get('1:c:4').reject(new Error('Aborted'));
  await Promise.resolve();await Promise.resolve();
  assert.equal(errors,2,'cancelled write must not invoke onError');
  assert.ok(changes>=3);
});

test('onDismiss fires on timer expiry and record replacement, but skips onUndo completion and clear',async()=>{
  let clock=0,next=0;const timers=new Map(),dismissed=[],undone=[];
  const region=new EventTarget();
  const button={hidden:true,disabled:false,offsetHeight:150,attributes:{},setAttribute(n,v){this.attributes[n]=v;},animate:()=>({finished:Promise.resolve(),cancel:()=>{}})};
  const toast=createUndoToast({
    button,title:{},subtitle:{},region,
    onUndo:async record=>{undone.push(record);},
    onDismiss:record=>dismissed.push(record),
    now:()=>clock,
    schedule:(fn,ms)=>{const id=++next;timers.set(id,{fn,at:clock+ms});return id;},
    unschedule:id=>timers.delete(id)
  });
  const advance=ms=>{clock+=ms;for(const [id,item]of [...timers])if(item.at<=clock){timers.delete(id);item.fn();}};

  const first={title:'Unfollowed feed',id:1};
  toast.show(first);
  advance(5000);
  assert.deepEqual(dismissed,[first],'firing timer invokes onDismiss once');

  const second={title:'Unfollowed feed',id:2},third={title:'Marked as read',id:3};
  toast.show(second);
  toast.show(third);
  assert.deepEqual(dismissed,[first,second],'replacing active toast invokes onDismiss for previous record');

  await button.onclick();
  assert.deepEqual(undone,[third]);
  assert.deepEqual(dismissed,[first,second],'successful undo must not fire onDismiss');

  const fourth={title:'Unfollowed feed',id:4};
  toast.show(fourth);
  toast.clear(false);
  advance(5000);
  assert.deepEqual(dismissed,[first,second],'clear(false) cancels pending record without invoking onDismiss');
});
