import {test} from 'node:test';
import assert from 'node:assert/strict';
import {libraryOptions,appendUnread,normalizeFeeds,unreadCount} from '../public/library.js';
import {preferences} from '../public/preferences.js';
import {pivotAt,swipeAngle} from '../public/motion.js';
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
test('swipe geometry follows the thumb at the top, middle and bottom of arbitrarily tall articles',()=>{
  for(const height of [700,3000,30000])for(const scroll of [0,height/2,height-500]){
    const top=-scroll,pivot=pivotAt(400,top,height);
    assert.equal(pivot,Math.min(height,400+scroll));
    for(const dx of [-180,-60,60,180]){
      const angle=swipeAngle(dx,800)*Math.PI/180;
      for(const screenY of [100,400,700]){
        const localY=screenY-top;
        if(localY<0||localY>height)continue;
        const horizontal=dx-(localY-pivot)*Math.sin(angle);
        assert.equal(Math.sign(horizontal),Math.sign(dx));
        assert.ok(Math.abs(horizontal-dx)<Math.abs(dx)/2,'visible text must track the drag regardless of total height');
      }
    }
  }
});
test('reading preferences are bounded and sanitized',()=>{
  assert.deepEqual(preferences({theme:'dark',font:'sans',size:'22',spacing:'compact'}),{theme:'dark',font:'sans',size:22,spacing:'compact'});
  assert.deepEqual(preferences({theme:'invalid',font:'url(x)',size:900,spacing:'oops'}),preferences());
});
test('NewsBlur newest refresh and oldest refill honor pagination parameters',()=>{
  const refresh=new URL(requestFor('stories?feed=1&order=newest&page=2').url);
  assert.equal(refresh.searchParams.get('order'),'newest');assert.equal(refresh.searchParams.get('page'),'2');assert.equal(refresh.searchParams.get('limit'),'100');
  assert.equal(new URL(requestFor('stories?feed=1&order=oldest').url).searchParams.get('order'),'oldest');
});
