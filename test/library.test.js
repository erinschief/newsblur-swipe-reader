import {test} from 'node:test';
import assert from 'node:assert/strict';
import {libraryOptions,appendUnread,normalizeFeeds,unreadCount,prioritizeFolder,placeResumedStory} from '../public/library.js';
import {preferences} from '../public/preferences.js';
import {pivotAt,swipeTransform} from '../public/motion.js';
import {requestFor} from '../public/newsblur.js';

test('folders sort alphabetically at each depth, count descendants once and hide empty folders',()=>{
  const feeds={'1':{feed_title:'Zulu',nt:2},'2':{feed_title:'alpha',ps:1,nt:3,ng:2},'3':{feed_title:'Empty',nt:0}};
  const folders=[{zoo:[1]},{Alpha:[1,1,{zebra:[2]},{beta:[3]},{Animals:[2]}]},{Empty:[3]}];
  const menu=libraryOptions(folders,feeds);
  assert.deepEqual(menu.folders.map(f=>[f.title,f.depth,f.count]),[['Alpha',0,6],['Animals',1,4],['zebra',1,4],['zoo',0,2]]);
  assert.deepEqual(menu.feeds.map(f=>f.title),['alpha','Zulu']);assert.equal(menu.total,6);assert.equal(unreadCount({nt:-1,ps:'3'}),3);
});
test('folder identities remain stable when unrelated folders are inserted',()=>{
  const feeds={1:{nt:1}};
  assert.equal(libraryOptions([{Z:[1]}],feeds).folders[0].value,libraryOptions([{A:[1]},{Z:[1]}],feeds).folders[1].value);
  assert.deepEqual(normalizeFeeds([{id:1,nt:2}]),{'1':{id:1,nt:2}});
});
test('background refresh preserves the active story object and ordering and appends newest arrivals',()=>{
  const current={story_hash:'current',body:'prepared body'},next={story_hash:'queued'};
  const merged=appendUnread([current,next],[{story_hash:'newest'},{story_hash:'current'},{story_hash:'read-elsewhere',read_status:1},{story_hash:'just-read'},{story_hash:'newest'}],new Set(['just-read']));
  assert.equal(merged[0],current);assert.equal(merged[1],next);assert.deepEqual(merged.map(s=>s.story_hash),['current','queued','newest']);
});
test('favorite folder priority includes other feeds and keeps deferred stories at the end',()=>{
  const queue=[
    {story_hash:'other',story_feed_id:'1'},
    {story_hash:'favorite-deferred',story_feed_id:'2'},
    {story_hash:'favorite',story_feed_id:'2'},
    {story_hash:'other-deferred',story_feed_id:'1'}
  ];
  const ordered=prioritizeFolder(queue,['2'],false,new Set(['favorite-deferred','other-deferred']));
  assert.deepEqual(ordered.map(story=>story.story_hash),['favorite','other','favorite-deferred','other-deferred']);
});
test('placeResumedStory places preferred folder articles under a started article and above an unstarted one',()=>{
  const blogA={story_hash:'blog-a',story_feed_id:'1'};
  const blogB={story_hash:'blog-b',story_feed_id:'1'};
  const blogDeferred={story_hash:'blog-def',story_feed_id:'1'};
  const fav1={story_hash:'fav-1',story_feed_id:'2'};
  const favDeferred={story_hash:'fav-def',story_feed_id:'2'};
  const queue=[blogA,blogB,fav1,blogDeferred,favDeferred];
  const deferred=new Set(['blog-def','fav-def']);

  assert.deepEqual(
    placeResumedStory(queue,blogA,{favoriteIds:['2'],startedReading:true,deferred}).map(s=>s.story_hash),
    ['blog-a','fav-1','blog-b','blog-def','fav-def']
  );
  assert.deepEqual(
    placeResumedStory(queue,blogA,{favoriteIds:['2'],startedReading:false,deferred}).map(s=>s.story_hash),
    ['fav-1','blog-a','blog-b','blog-def','fav-def']
  );
  assert.deepEqual(
    placeResumedStory([blogA,blogB,favDeferred],blogA,{favoriteIds:['2'],startedReading:false,deferred}).map(s=>s.story_hash),
    ['blog-a','blog-b','fav-def']
  );
  assert.deepEqual(
    placeResumedStory(queue,fav1,{favoriteIds:['2'],startedReading:false,deferred}).map(s=>s.story_hash),
    ['fav-1','blog-a','blog-b','blog-def','fav-def']
  );
});
test('text stays level and follows the thumb at every article height',()=>{
  for(const height of [700,3000,30000])for(const scroll of [0,height/2,height-500]){
    assert.equal(pivotAt(400,-scroll,height),Math.min(height,400+scroll));
    for(const dx of [-180,-60,60,180])assert.equal(swipeTransform(dx),`translate3d(${dx}px,${-Math.min(10,Math.abs(dx)*.04)}px,0) rotate(0deg)`);
  }
});
test('reading preferences are bounded and sanitized',()=>{
  assert.deepEqual(preferences({theme:'dark',font:'sans',size:'22',spacing:'compact'}),{width:65,palette:'green',theme:'dark',font:'sans',size:22,spacing:'compact',arrowDirection:'swipe',newsletterView:'html',inlineVideos:true,expandSocial:true,socialEmbeds:{bluesky:true,instagram:true,mastodon:true,twitter:true,threads:true},linkPeekKey:'',spotifyClientId:'',spotifyClientSecret:'',preTriage:false,favoriteFirst:false,favoriteFolder:''});
  assert.deepEqual(preferences({theme:'invalid',font:'url(x)',size:900,spacing:'oops'}),preferences());
});
test('all NewsBlur reading scopes enforce oldest-first while honoring pagination',()=>{
  const refresh=new URL(requestFor('stories?feed=1&order=newest&page=2').url);
  assert.equal(refresh.searchParams.get('order'),'oldest');assert.equal(refresh.searchParams.get('page'),'2');assert.equal(refresh.searchParams.get('limit'),'100');
  assert.equal(new URL(requestFor('stories?feed=1&order=oldest').url).searchParams.get('order'),'oldest');
  const newest=new URL(requestFor('newest-stories?feed=1&feed=2&page=1').url);
  assert.equal(newest.pathname,'/reader/river_stories');
  assert.equal(newest.searchParams.get('order'),'newest');
  assert.deepEqual(newest.searchParams.getAll('feeds'),['1','2']);
});


test('next unread scope follows picker order, wraps, skips empty/muted entries, and stays in its category',async()=>{
 const {nextUnreadScope}=await import('../public/library.js');
 const feeds={1:{feed_title:'Alpha',nt:2},2:{feed_title:'Beta',nt:0},3:{feed_title:'Gamma',nt:3},4:{feed_title:'Muted',nt:9,active:false}};
 const folders=[{Alpha:[1]},{Beta:[2]},{Gamma:[3]},{Muted:[4]}];
 assert.equal(nextUnreadScope(folders,feeds,'feed:2').value,'feed:3');assert.equal(nextUnreadScope(folders,feeds,'feed:3').value,'feed:1');assert.equal(nextUnreadScope(folders,feeds,'folder:'+JSON.stringify(['Beta'])).title,'Gamma');assert.equal(nextUnreadScope(folders,feeds,'all'),null);assert.equal(nextUnreadScope([{Beta:[2]}],{2:feeds[2],5:{feed_title:'Unfiled',nt:1}},'folder:'+JSON.stringify(['Beta'])).value,'feed:5');assert.equal(nextUnreadScope(folders,{...feeds,1:{nt:0},3:{nt:0}},'feed:2'),null);
});

test('article width defaults wider and accepts only bounded numeric slider values',()=>{
  assert.equal(preferences().width,65);assert.equal(preferences({width:'75'}).width,75);
  assert.equal(preferences({width:-10}).width,0);assert.equal(preferences({width:110}).width,100);
  for(const width of [null,'',NaN,Infinity,'invalid'])assert.equal(preferences({width}).width,65);
});
