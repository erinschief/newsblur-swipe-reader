import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOfflineLibrary,oldestUnread,collectOfflineWindow,savedStory,offlineLimit,cachedImageSizes} from '../public/offline.js';
const feeds={1:{feed_title:'One',active:true,nt:100},2:{feed_title:'Muted',active:false,nt:5}};
const story=(i,extra={})=>({story_hash:'1:'+i,story_feed_id:'1',story_timestamp:1000+i,story_title:'Title '+i,story_content:'Feed body '+i,read_status:0,...extra});
function setup(seed){
 let stored=seed&&structuredClone(seed),clock=10000,next=0,fail=false;const timers=new Map();
 const backend={load:async()=>stored&&structuredClone(stored),save:async value=>{if(fail)throw Error('Quota exceeded');stored=structuredClone(value);},clear:async()=>{stored=undefined;}};
 const make=()=>createOfflineLibrary({backend,now:()=>clock,schedule:(fn,ms)=>{const id=++next;timers.set(id,{fn,at:clock+ms});return id;},unschedule:id=>timers.delete(id)});
 return {library:make(),make,backend,get stored(){return stored;},fail:()=>fail=true,advance(ms){clock+=ms;for(const [id,timer]of [...timers])if(timer.at<=clock){timers.delete(id);timer.fn();}}};
}
test('only the oldest 50 unique, active, trained-visible unread stories are retained',()=>{
 const input=Array.from({length:80},(_,i)=>story(80-i));input.push(story(0,{score:-1}),story(-1,{story_feed_id:'2'}),story(-2,{read_status:1}),story(1));
 const result=oldestUnread(input,feeds);assert.equal(result.length,50);assert.equal(result[0].story_hash,'1:1');assert.equal(result.at(-1).story_hash,'1:50');assert.equal(new Set(result.map(s=>s.story_hash)).size,50);
});
test('offline settings keep 100 or all and zero clears bodies while retaining queued reads',async()=>{
 const s=setup(),pool=Array.from({length:125},(_,i)=>story(i));
 let checkpoint;
 s.backend.saveReadingStory=async value=>{checkpoint=value;};
 const library=s.library;
 assert.deepEqual(['0','50','100','all',null].map(offlineLimit),[0,50,100,Infinity,50]);
 await library.setLimit(100);
 library.reconcile(pool,{feeds,folders:[]});
 assert.equal(library.count,100);
 assert.equal(library.list().at(-1).story_hash,'1:99');
 await library.setLimit('all');
 library.reconcile(pool,{feeds,folders:[]});
 assert.equal(library.count,125);
 await library.saveReadingStory(pool[0]);
 await library.markRead(pool[0],{queueWrite:true});
 assert.equal(s.stored.holds.length,1);
 assert.equal(checkpoint.story_hash,'1:0');
 await library.setLimit(0);
 assert.equal(checkpoint,null);
 assert.equal(s.stored.stories.length,0);
 assert.equal(s.stored.holds.length,0);
 assert.equal(library.pending,1);
 assert.equal(library.storageUsage().total.bytes,0);
 await library.restore(pool[0],{queueWrite:true});
 assert.equal(library.count,0);
 assert.equal(library.pending,0);
});
test('download storage estimates use UTF-8 and include shared measurable images once per total',async()=>{
 const s=setup(),shared='https://images.example/shared',opaque='https://images.example/opaque';
 await s.library.setLimit('all');
 const pool=Array.from({length:120},(_,i)=>story(i,{body:'Résumé 📰',image_urls:[shared,...(i>=50?[opaque]:[])]}));
 s.library.reconcile(pool,{feeds,folders:[]});
 const sizes=await cachedImageSizes(new Map(),{open:async()=>({
   keys:async()=>[{url:shared},{url:opaque},{url:'https://app.example/__article_images__'}],
   match:async request=>request.url===shared?new Response('12345'):{type:'opaque'}
 })});
 const estimates=s.library.storageUsage(sizes);
 const sum=count=>s.library.list().slice(0,count).reduce((bytes,item)=>bytes+Buffer.byteLength(JSON.stringify(item)),5);
 assert.deepEqual(estimates,{total:{bytes:sum(120),unknownImages:1},oldest50:{bytes:sum(50),unknownImages:0},oldest100:{bytes:sum(100),unknownImages:1},oldest1000:{bytes:sum(120),unknownImages:1}});
});
test('a complete authoritative window removes stories read elsewhere and retains prepared bodies',async()=>{
 const s=setup(),a=story(1,{body:'Extracted body',offlineReady:true});s.library.reconcile([a,story(2)],{feeds,folders:[{Folder:[1]}]});await s.library.commit();
 s.library.reconcile([story(1),story(3)],{feeds,folders:[]});await s.library.commit();assert.deepEqual(s.stored.stories.map(s=>s.story_hash),['1:1','1:3']);assert.equal(s.stored.stories[0].body,'Extracted body');
 s.library.reconcile([story(1,{story_content:'Changed feed body'})],{feeds,folders:[]});assert.equal(s.library.list()[0].body,undefined,'changed feed content must be re-extracted');
});
test('an exhausted folder check drops missing saved articles only in its own feeds',async()=>{
 const s=setup(),outside=story(3,{story_feed_id:'3'});
 s.library.reconcile([story(1),story(2,{body:'Ready',offlineReady:true}),outside],{feeds:{...feeds,3:{active:true,nt:1}},folders:[]});
 s.library.dropMissing(new Set(['1']),new Set(['1:2']));await s.library.commit();
 assert.deepEqual(s.stored.stories.map(item=>item.story_hash),['1:2','1:3']);
 assert.equal(s.stored.stories[0].body,'Ready');
});
test('hidden-heavy pagination carries partial scans and never labels a budget-limited scan authoritative',async()=>{
 const result=await collectOfflineWindow(async page=>({stories:[story(page)],has_more:true}),{feeds,maxPages:2});assert.equal(result.complete,false);assert.equal(result.nextPage,3);
 const completed=await collectOfflineWindow(async page=>({stories:[story(page)],has_more:false}),{feeds,previous:result.stories,startPage:result.nextPage});assert.equal(completed.complete,true);assert.equal(completed.exhausted,true);assert.deepEqual(completed.stories.map(s=>s.story_hash),['1:1','1:2','1:3']);
 const full=await collectOfflineWindow(async()=>({stories:Array.from({length:100},(_,i)=>story(i)),has_more:true}),{feeds});assert.equal(full.complete,true);assert.equal(full.exhausted,false);assert.equal(full.stories.length,50);
});
test('all downloads continue past the first 100 and stop when NewsBlur reports its final page',async()=>{
 const pages=[];
 const result=await collectOfflineWindow(async page=>{
   pages.push(page);
   return {stories:Array.from({length:70},(_,i)=>story((page-401)*70+i)),has_more:page===401};
 },{feeds,startPage:401,limit:Infinity});
 assert.deepEqual(pages,[401,402]);
 assert.equal(result.stories.length,140);
 assert.equal(result.exhausted,true);
});
test('prepared bodies and image references survive a new library instance',async()=>{
 const s=setup();s.library.reconcile([story(1)],{feeds,folders:[]});s.library.updateStory(story(1,{body:'Full text',offlineReady:true,offlineImages:['https://image.example/1.jpg']}));await s.library.commit();const reopened=s.make();await reopened.load();assert.equal(reopened.ready,1);assert.equal(reopened.list()[0].body,'Full text');assert.deepEqual(reopened.images(),['https://image.example/1.jpg']);
});
test('read data and images remain through the full undo window, then are pruned',async()=>{
 const s=setup(),a=story(1,{body:'Full body',offlineReady:true,image_urls:['https://image.example/a.jpg']});s.library.reconcile([a],{feeds,folders:[]});await s.library.markRead(a);assert.equal(s.library.count,0);assert.equal(s.stored.holds.length,1);s.advance(300);s.library.retainForUndo(a);s.advance(4999);assert.equal(s.library.images().length,1);s.advance(1);await s.library.commit();assert.equal(s.stored.holds.length,0);assert.equal(s.library.images().length,0);
});
test('offline read and undo cancel an unsent read while restoring from the retained article',async()=>{
 const s=setup(),a=story(1,{body:'Ready',offlineReady:true});s.library.reconcile([a],{feeds,folders:[]});await s.library.markRead(a,{queueWrite:true});assert.equal(s.library.pending,1);assert.equal(s.stored.pending[0].action,'read');await s.library.restore(a,{queueWrite:true});assert.equal(s.library.pending,0);assert.equal(s.library.count,1);assert.equal(s.library.list()[0].body,'Ready');assert.equal(s.stored.holds.length,0);
});
test('offline writes survive reload and are flushed before reconciliation',async()=>{
 const s=setup(),a=story(1);s.library.reconcile([a],{feeds,folders:[]});await s.library.markRead(a,{queueWrite:true});const reopened=s.make();await reopened.load();const calls=[];await reopened.flush(async(action,hash)=>calls.push([action,hash]));assert.deepEqual(calls,[['read','1:1']]);assert.equal(s.stored.pending.length,0);
});
test('undo during an in-flight read sends unread afterward, and failed sends remain retryable',async()=>{
 const s=setup(),a=story(1);s.library.reconcile([a],{feeds,folders:[]});await s.library.markRead(a,{queueWrite:true});let finish;const calls=[];const flushing=s.library.flush(async(action)=>{calls.push(action);if(action==='read')await new Promise(resolve=>finish=resolve);});await s.library.restore(a,{queueWrite:true});finish();await flushing;assert.deepEqual(calls,['read','unread']);assert.equal(s.library.pending,0);
 await s.library.markRead(a,{queueWrite:true});await assert.rejects(s.library.flush(async()=>{throw Error('Offline');}),/Offline/);assert.equal(s.library.pending,1);await s.library.flush(async()=>{});assert.equal(s.library.pending,0);
});
test('storage failure does not commit an offline read or leave a write queued accidentally',async()=>{
 const s=setup(),a=story(1);s.library.reconcile([a],{feeds,folders:[]});await s.library.commit();s.fail();await assert.rejects(s.library.markRead(a,{queueWrite:true}),/Quota/);assert.equal(s.library.count,1);assert.equal(s.library.pending,0);assert.match(s.library.error,/save offline/);
});
test('disconnect clearing is ordered after pending saves and cannot resurrect private articles',async()=>{
 const s=setup();s.library.reconcile([story(1)],{feeds,folders:[]});const save=s.library.commit();await s.library.clear();await save;assert.equal(s.stored,undefined);assert.equal(s.library.count,0);assert.equal(s.library.pending,0);
});
test('credentials and unapproved image URLs are excluded from article records',()=>{
 const saved=savedStory({...story(1),accessToken:'secret',password:'secret',session:'secret'});assert.equal(saved.accessToken,undefined);assert.equal(saved.password,undefined);assert.equal(saved.session,undefined);
 const s=setup();s.library.reconcile([story(1,{image_urls:['https://ok.example/a','http://no.example/a','https://user:password@private.example/a','https://www.newsblur.com/reader/feeds']})],{feeds,folders:[]});assert.deepEqual(s.library.images(),['https://ok.example/a']);
});

test('a new read supersedes a failed queued unread while preserving other offline changes',async()=>{
 const s=setup(),a=story(1),b=story(2);s.library.reconcile([a,b],{feeds,folders:[]});await s.library.restore(a,{queueWrite:true});await s.library.markRead(b,{queueWrite:true});await assert.rejects(s.library.flush(async()=>{throw Error('Too old');}),/Too old/);await s.library.beforeRead(a.story_hash);assert.equal(s.library.pending,1);assert.equal(s.stored.pending[0].hash,b.story_hash);
});

test('newsletter identity and sender address survive offline reload',async()=>{
 const s=setup();s.library.reconcile([story(1)],{feeds:{1:{feed_title:'Newsletter',active:true,nt:1,feed_address:'newsletter:123:sender@example.test'}},folders:[]});await s.library.commit();
 const reopened=await s.make().load();assert.equal(reopened.feeds['1'].is_newsletter,true);assert.equal(reopened.feeds['1'].feed_address,'newsletter:123:sender@example.test');
});

test('hydrate, reconcile, and insert-enabled updateStory preserve cover, lead, and publisher headline metadata while invalidating edited stories',async()=>{
 const s=setup();
 const prepared=story(1,{
  story_permalink:'https://blog.example/post-1',
  body:'<p>Full extracted body</p>',
  offlineReady:true,
  coverVerified:true,
  rejectedCovers:['blog.example/seo.png'],
  leadImage:'https://blog.example/hero.jpg',
  leadImageVerified:true,
  leadImageChecked:true,
  publisherHeadline:{url:'https://target.example/story',title:'Target'},
  publisherHeadlineChecked:true,
  offlineImages:['https://blog.example/hero.jpg']
 });
 s.library.updateStory(prepared,{insert:true});
 assert.equal(s.library.count,1,'insert:true caches prepared stories not yet reconciled');
 assert.equal(s.library.get('1:1')?.coverVerified,true);

 // Incoming fresh API object with identical feed content is hydrated with all cached metadata.
 const [hydrated]=s.library.hydrate([story(1,{story_permalink:'https://blog.example/post-1'})]);
 assert.equal(hydrated.body,'<p>Full extracted body</p>');
 assert.equal(hydrated.offlineReady,true);
 assert.equal(hydrated.coverVerified,true);
 assert.deepEqual(hydrated.rejectedCovers,['blog.example/seo.png']);
 assert.equal(hydrated.leadImage,'https://blog.example/hero.jpg');
 assert.equal(hydrated.leadImageChecked,true);
 assert.deepEqual(hydrated.publisherHeadline,{url:'https://target.example/story',title:'Target'});
 assert.equal(hydrated.publisherHeadlineChecked,true);

 // Reconcile also preserves coverVerified/rejectedCovers even when offlineReady is false.
 s.library.updateStory(story(2,{story_permalink:'https://blog.example/post-2',coverVerified:true,rejectedCovers:['blog.example/banner.png'],offlineReady:false}),{insert:true});
 s.library.reconcile([story(1,{story_permalink:'https://blog.example/post-1'}),story(2,{story_permalink:'https://blog.example/post-2'})],{feeds,folders:[]});
 const two=s.library.get('1:2');
 assert.equal(two.coverVerified,true);
 assert.deepEqual(two.rejectedCovers,['blog.example/banner.png']);

 // Changed feed content invalidates cached full text and cover verification.
 const [stale]=s.library.hydrate([story(1,{story_permalink:'https://blog.example/post-1',story_content:'Updated feed body'})]);
 assert.equal(stale.body,undefined);
 assert.equal(stale.coverVerified,undefined);
 assert.equal(stale.publisherHeadlineChecked,undefined);

 // A story pending read is never re-inserted by updateStory({insert:true}).
 await s.library.markRead(story(2),{queueWrite:true});
 s.library.updateStory(story(2,{body:'Late prepare',offlineReady:true}),{insert:true});
 assert.equal(s.library.list().some(item=>item.story_hash==='1:2'),false);
});

