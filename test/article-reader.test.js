import {test} from 'node:test';
import assert from 'node:assert/strict';
import {articleSource,extractArticle,fetchArticle,raindropStory} from '../public/article-reader.js';
const paragraph='This is the actual article paragraph. It provides enough coherent words and punctuation for local extraction, without contacting a hosted parser. ';
const page='<html><head><title>Local article</title><base href="https://unrelated.example/"></head><body><nav>Menu</nav><article><h1>Local article</h1>'+('<p>'+paragraph+'</p>').repeat(10)+'<p><a href="/further">Further reading</a></p></article><script>throw new Error("must not execute")</script></body></html>';
test('Mozilla extraction runs locally and resolves links against the selected original',()=>{
  const result=extractArticle(page,'https://publisher.example/article');assert.equal(result.title,'Local article');assert.match(result.content,/actual article paragraph/);assert.match(result.content,/https:\/\/publisher.example\/further/);assert.doesNotMatch(result.content,/must not execute|<script/);assert.ok(result.length>500);
});
test('direct article fetching never sends account tokens, cookies or referrers',async()=>{
  const result=await fetchArticle('https://publisher.example/article',{fetchImpl:async(url,options)=>{
    assert.equal(url,'https://publisher.example/article');assert.equal(options.method,'GET');assert.equal(options.credentials,'omit');assert.equal(options.referrerPolicy,'no-referrer');assert.equal(options.redirect,'error');assert.equal(options.headers,undefined);
    return new Response(page,{headers:{'Content-Type':'text/html'}});
  }});assert.match(result.content,/actual article/);assert.equal(result.source,'publisher');
});
test('blocked browser access gives an honest import fallback, while unsafe and oversized sources are rejected',async()=>{
  await assert.rejects(fetchArticle('https://publisher.example/article',{fetchImpl:async()=>{throw Error('CORS');}}),/import a saved HTML/);
  for(const url of ['http://publisher.example','https://localhost/test','https://127.0.0.1/test','https://192.168.1.1/test','https://user:password@publisher.example/test'])assert.throws(()=>articleSource(url),/public HTTPS/);
  assert.throws(()=>extractArticle('x'.repeat(2*1024*1024+1),'https://publisher.example'),/2 MB/);
  await assert.rejects(fetchArticle('https://publisher.example',{fetchImpl:async()=>new Response('PDF',{headers:{'Content-Type':'application/pdf'}})}),/not an HTML/);
});
test('Raindrop story metadata uses the complete original collection path and escapes excerpts',()=>{
  const story=raindropStory({id:7,collectionId:13,title:'Article',link:'https://publisher.example/article',excerpt:'<script>bad</script>',created:'2026-11-29T00:00:00Z'},[{id:13,title:'Reading / Essays'}]);
  assert.equal(story.source,'raindrop');assert.equal(story.publisher,'Reading / Essays');assert.equal(story.story_hash,'raindrop:7');assert.match(story.story_content,/&lt;script&gt;/);assert.equal(story.articleReady,false);
});
