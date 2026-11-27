import {test} from 'node:test';
import assert from 'node:assert/strict';
import {storyScore,isVisible,eligibleStory,unreadBuckets,readVisibleWindow,publicationLabel,publicationDate} from '../public/visibility.js';
import {libraryOptions,appendUnread} from '../public/library.js';
import {requestFor} from '../public/newsblur.js';
test('visible unread excludes trained-negative and all muted subscription counts',()=>{
  const feeds={1:{ps:100,nt:189,ng:300,active:true},2:{ps:5,nt:100,ng:408,active:false}};
  const total=Object.values(feeds).reduce((n,f)=>n+f.ps+f.nt+f.ng,0);assert.equal(total,1102);
  const buckets=unreadBuckets(feeds);assert.deepEqual(buckets,{focused:100,neutral:189,hidden:300,muted:513,mutedFeeds:1,visible:289});
  const menu=libraryOptions([{All:[1,2]},{Muted:[2]}],feeds);assert.equal(menu.total,289);assert.deepEqual(menu.folders.map(f=>[f.title,f.count]),[['All',289]]);assert.deepEqual(menu.feeds.map(f=>f.feeds),[['1']]);
});
test('NewsBlur classifier precedence preserves likes and gives manual hides priority',()=>{
  assert.equal(storyScore({intelligence:{feed:-1,title:1}}),1);
  assert.equal(storyScore({intelligence:{feed:1,title:-1}}),-1);
  assert.equal(storyScore({intelligence:{title:-1,author:1}}),1);
  assert.equal(storyScore({intelligence:{title:1,prompt:-2}}),-2);
  assert.equal(storyScore({score:0,intelligence:{feed:-1}}),0,'server aggregate score is authoritative');
  assert.equal(isVisible({intelligence:{feed:-1}}),false);assert.equal(isVisible({intelligence:{title_regex:-1}}),false);
});
test('hidden articles are removed from incoming and previously buffered queues',()=>{
  const visible={story_hash:'visible',score:0};
  assert.deepEqual(appendUnread([{story_hash:'old-hidden',score:-1},visible],[{story_hash:'new-hidden',score:-2},{story_hash:'focus',score:1}]).map(s=>s.story_hash),['visible','focus']);
  assert.equal(eligibleStory({score:1,story_feed_id:1},{1:{active:false}}),false);
  assert.equal(eligibleStory({score:0,story_feed_id:1},{1:{active:true}}),true);
});
test('single-feed and river requests explicitly exclude hidden stories',()=>{
  for(const path of ['stories?feed=1','stories?feed=1&feed=2']){const u=new URL(requestFor(path).url);assert.equal(u.searchParams.get('include_hidden'),'false');assert.equal(u.searchParams.get('read_filter'),'unread');}
});
test('filtered short and empty pages do not stop a visible-story scan',async()=>{
  const calls=[];const pages=[{stories:[],has_more:true,hidden_stories_removed:100},{stories:[{story_hash:'one',score:0}],has_more:true},{stories:[{story_hash:'two',score:1}],has_more:false}];
  const result=await readVisibleWindow(async page=>{calls.push(page);return pages[page-1];});
  assert.deepEqual(calls,[1,2,3]);assert.deepEqual(result.stories.map(s=>s.story_hash),['one','two']);assert.equal(result.exhausted,true);
});
test('filtered pagination follows has_more until overlap, and reports continuation rather than false exhaustion',async()=>{
  const known=new Set(['known']);const result=await readVisibleWindow(async page=>({stories:page===2?[{story_hash:'known',score:0}]:[],has_more:true}),{known,scanToKnown:true});assert.equal(result.nextPage,3);
  const sparse=await readVisibleWindow(async()=>({stories:[],has_more:true}),{maxPages:2});assert.equal(sparse.more,true);assert.equal(sparse.nextPage,3);assert.equal(sparse.exhausted,false);
});
test('publication details prefer the authoritative timestamp and include date/time in local format',()=>{
  const story={story_timestamp:Date.parse('2026-11-22T18:45:00Z')/1000,story_date:'2020-01-01'};
  assert.equal(publicationDate(story).toISOString(),'2026-11-22T18:45:00.000Z');assert.match(publicationLabel(story,'en-US','UTC',new Date('2026-11-23T12:00:00Z')),/Nov 22, 2026.*6:45 PM/);
  assert.equal(publicationDate({story_date:'2026-11-22 18:45:00'}).toISOString(),'2026-11-22T18:45:00.000Z');assert.equal(publicationLabel({story_date:'invalid'}),'');
});

test('publication time appears only for today and yesterday, with abbreviated months',()=>{
  const now=new Date('2026-11-24T00:05:00Z'),label=date=>publicationLabel({story_date:date},'en-US','UTC',now);
  assert.match(label('2026-11-24T00:00:00Z'),/Nov 24, 2026.*12:00 AM/);
  assert.match(label('2026-11-23T00:01:00Z'),/Nov 23, 2026.*12:01 AM/);
  assert.equal(label('2026-11-22T23:59:00Z'),'Two days ago · Nov 22, 2026');
  assert.equal(label('2026-11-25T06:00:00Z'),'Tomorrow · Nov 25, 2026');
  const newYear=new Date('2027-01-01T12:00:00Z');
  assert.match(publicationLabel({story_date:'2026-12-31T15:30:00Z'},'en-US','UTC',newYear),/Dec 31, 2026.*3:30 PM/);
  assert.equal(publicationLabel({story_date:'2026-12-30T23:59:00Z'},'en-US','UTC',newYear),'Two days ago · Dec 30, 2026');
});
test('publication recency follows the local calendar across timezone and daylight-saving boundaries',()=>{
  assert.match(publicationLabel({story_date:'2026-11-22T09:00:00Z'},'en-US','America/Los_Angeles',new Date('2026-11-24T01:00:00Z')),/Nov 22, 2026.*1:00 AM/);
  assert.match(publicationLabel({story_date:'2026-11-01T04:30:00Z'},'en-US','America/New_York',new Date('2026-11-02T05:30:00Z')),/Nov 1, 2026.*12:30 AM/);
  assert.equal(publicationLabel({story_date:'2026-03-08T04:30:00Z'},'en-US','America/New_York',new Date('2026-03-09T04:30:00Z')),'Two days ago · Mar 7, 2026');
});

test('relative publication dates precede the actual date and recent publication time',()=>{
  assert.equal(publicationLabel({story_date:'2026-11-12T18:45:00Z'},'en-US','UTC',new Date('2026-11-26T12:00:00Z')),'Two weeks ago · Nov 12, 2026');
  assert.match(publicationLabel({story_date:'2026-11-24T06:45:00Z'},'en-US','UTC',new Date('2026-11-24T12:00:00Z')),/^Today · Nov 24, 2026.*6:45 AM$/);
  assert.match(publicationLabel({story_date:'2026-11-23T06:45:00Z'},'en-US','UTC',new Date('2026-11-24T12:00:00Z')),/^Yesterday · Nov 23, 2026.*6:45 AM$/);
  assert.equal(publicationLabel({story_date:'2026-09-24T06:45:00Z'},'en-US','UTC',new Date('2026-11-24T12:00:00Z')),'Two months ago · Sep 24, 2026');
});
