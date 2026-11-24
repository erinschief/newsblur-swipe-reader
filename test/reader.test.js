import {test} from 'node:test';
import assert from 'node:assert/strict';
import {direction,releaseAction,commitAction,folderOptions,excerpt,readingTimeLabel} from '../public/logic.js';
import {api,requestFor} from '../public/newsblur.js';
import {createApp} from '../server.js';
test('direction lock protects native scrolling and threshold requires release distance',()=>{assert.equal(direction(4,2),null);assert.equal(direction(20,80),'vertical');assert.equal(direction(80,20),'horizontal');assert.equal(releaseAction(107,'horizontal'),null);assert.equal(releaseAction(-108,'horizontal'),'share');assert.equal(releaseAction(108,'horizontal'),'read');assert.equal(releaseAction(180,'vertical'),null);});
test('share cancellation and failure never mark or advance',async()=>{for(const name of ['AbortError','NotAllowedError']){let calls=[];await assert.rejects(commitAction('share',{share:async()=>{throw Object.assign(new Error('failed'),{name});},mark:async()=>calls.push('mark'),advance:()=>calls.push('advance')}));assert.deepEqual(calls,[]);}});
test('successful handoff precedes read, which precedes advancing',async()=>{let calls=[];await commitAction('share',{share:async()=>calls.push('share'),mark:async()=>calls.push('mark'),advance:()=>calls.push('advance')});assert.deepEqual(calls,['share','mark','advance']);});
test('read failure preserves current story',async()=>{let advanced=false;await assert.rejects(commitAction('read',{mark:async()=>{throw Error('offline');},advance:()=>advanced=true}));assert.equal(advanced,false);});
test('folders include descendants and excerpt heuristic requests short text',()=>{assert.deepEqual(folderOptions([{Design:[1,{Cities:[2]}]}]),[{label:'Design',feeds:['1','2']},{label:'Design / Cities',feeds:['2']}]);assert.equal(excerpt({story_content:'<p>Short excerpt</p>'}),true);});
test('static server rejects all former authentication routes',async()=>{const server=createApp();await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;try{assert.equal((await fetch(base+'/api/feeds')).status,410);assert.equal((await fetch(base+'/.env')).status,404);assert.equal((await fetch(base+'/api/login',{method:'POST',headers:{Origin:'https://evil.example'},body:'{}'})).status,410);const home=await fetch(base);assert.equal(home.status,200);assert.equal((await fetch(base+'/index.html')).status,200);assert.equal((await fetch(base+'/library.js')).status,200);assert.match(home.headers.get('content-security-policy'),/frame-ancestors 'none'/);assert.match(await home.text(),/Fieldnotes/);}finally{await new Promise(r=>server.close(r));}});

test('protected request routes exclude password login and never rely on cross-site cookies',()=>{
  for(const [path,body] of [['feeds'],['probe'],['stories?feed=1&feed=2'],['text?hash=1%3Aabc'],['story?hash=1%3Aabc'],['read',{hash:'1:abc'}]]){
    const {url,options}=requestFor(path,body);
    assert.equal(new URL(url).origin,'https://www.newsblur.com');assert.equal(options.credentials,'omit');assert.equal(options.cache,'no-store');assert.equal(options.headers?.Cookie,undefined);
  }
  assert.throws(()=>requestFor('login',{username:'test',password:'secret'}),/Unsupported/);
  assert.throws(()=>requestFor('logout',{}),/Unsupported/);
  assert.throws(()=>requestFor('https://evil.example/steal'),/Unsupported/);
});

test('reading estimates use 225 words per minute, round up and omit empty bodies',()=>{
  assert.equal(readingTimeLabel(''), '');assert.equal(readingTimeLabel(' \n\t '), '');
  assert.equal(readingTimeLabel('A short article.'), '~1 min read');
  assert.equal(readingTimeLabel('word '.repeat(225)), '~1 min read');
  assert.equal(readingTimeLabel('word '.repeat(226)), '~2 min read');
  assert.equal(readingTimeLabel('word\n'.repeat(1125)), '~5 min read');
});
