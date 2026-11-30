import {test} from 'node:test';
import assert from 'node:assert/strict';
import {articleSource,extractArticle,fetchArticle,raindropStory,raindropScopes} from '../public/article-reader.js';
const paragraph='This is the actual article paragraph. It provides enough coherent words and punctuation for local extraction, without contacting a hosted parser. ';
const page='<html><head><title>Local article</title><base href="https://unrelated.example/"></head><body><nav>Menu</nav><article><h1>Local article</h1>'+('<p>'+paragraph+'</p>').repeat(10)+'<p><a href="/further">Further reading</a></p></article><script>throw new Error("must not execute")</script></body></html>';
test('Defuddle extraction runs locally and resolves links against the selected original',()=>{
  const result=extractArticle(page,'https://publisher.example/article');assert.equal(result.title,'Local article');assert.match(result.content,/actual article paragraph/);assert.match(result.content,/https:\/\/publisher.example\/further/);assert.doesNotMatch(result.content,/must not execute|<script/);assert.ok(result.length>500);
});
test('direct article fetching never sends account tokens, cookies or referrers',async()=>{
  const result=await fetchArticle('https://publisher.example/article',{fetchImpl:async(url,options)=>{
    assert.equal(url,'https://publisher.example/article');assert.equal(options.method,'GET');assert.equal(options.credentials,'omit');assert.equal(options.referrerPolicy,'no-referrer');assert.equal(options.redirect,'follow');assert.equal(options.headers,undefined);
    return new Response(page,{headers:{'Content-Type':'text/html'}});
  }});assert.match(result.content,/actual article/);assert.equal(result.source,'publisher');
});
test('blocked browser access gives a browser fallback, while unsafe and oversized sources are rejected',async()=>{
  await assert.rejects(fetchArticle('https://publisher.example/article',{fetchImpl:async()=>{throw Error('CORS');}}),/Open in browser/);
  for(const url of ['http://publisher.example','https://localhost/test','https://127.0.0.1/test','https://192.168.1.1/test','https://user:password@publisher.example/test'])assert.throws(()=>articleSource(url),/public HTTPS/);
  assert.throws(()=>extractArticle('x'.repeat(2*1024*1024+1),'https://publisher.example'),/2 MB/);
  await assert.rejects(fetchArticle('https://publisher.example',{fetchImpl:async()=>new Response('PDF',{headers:{'Content-Type':'application/pdf'}})}),/not an HTML/);
});
test('Raindrop story metadata uses the complete original collection path and escapes excerpts',()=>{
  const story=raindropStory({id:7,collectionId:13,title:'Article',link:'https://publisher.example/article',excerpt:'<script>bad</script>',created:'2026-11-29T00:00:00Z'},[{id:13,title:'Reading / Essays'}]);
  assert.equal(story.source,'raindrop');assert.equal(story.publisher,'Reading / Essays');assert.equal(story.story_hash,'raindrop:7');assert.match(story.story_content,/&lt;script&gt;/);assert.equal(story.articleReady,false);
});

test('Raindrop folder scopes preserve hierarchy, subtree counts, empty children and exclude unrelated trees',()=>{
  const state={connected:true,collectionId:'12',nested:true,collections:[{id:12,title:'Reading',parentId:null},{id:13,title:'Reading / Essays',parentId:12},{id:14,title:'Reading / Essays / Long reads',parentId:13},{id:15,title:'Reading / Empty',parentId:12},{id:20,title:'Other',parentId:null}],snapshot:{items:[{collectionId:12},{collectionId:13},{collectionId:14},{collectionId:20}]}};
  const rows=raindropScopes(state);assert.deepEqual(rows.map(row=>row.value),['raindrop','raindrop:15','raindrop:13','raindrop:14']);assert.equal(rows[0].count,4);assert.equal(rows.find(row=>row.value==='raindrop:13').count,2);assert.equal(rows.find(row=>row.value==='raindrop:14').depth,2);assert.equal(rows.find(row=>row.value==='raindrop:15').count,0);
  state.nested=false;assert.equal(raindropScopes(state).find(row=>row.value==='raindrop:13').count,null);
});

test('publisher redirects retain credential-free fetching and resolve article links against the final URL',async()=>{
  const result=await fetchArticle('https://publisher.example/old-link',{fetchImpl:async(url,options)=>{
    assert.equal(options.redirect,'follow');assert.equal(options.credentials,'omit');assert.equal(options.referrerPolicy,'no-referrer');assert.equal(options.headers,undefined);
    const response=new Response(page.replace('href="/further"','href="further"'),{headers:{'Content-Type':'text/html'}});
    Object.defineProperty(response,'url',{value:'https://www.publisher.example/articles/final'});return response;
  }});
  assert.equal(result.url,'https://www.publisher.example/articles/final');assert.match(result.content,/https:\/\/www.publisher.example\/articles\/further/);
});
test('redirected responses with non-public or insecure final URLs are rejected before reading their body',async()=>{
  for(const finalUrl of ['http://publisher.example/article','https://127.0.0.1/private','https://user:password@publisher.example/article']){
    let read=false;const response={ok:true,url:finalUrl,headers:new Headers({'Content-Type':'text/html'}),text:async()=>{read=true;return page;}};
    await assert.rejects(fetchArticle('https://publisher.example/article',{fetchImpl:async()=>response}),/public HTTPS/);assert.equal(read,false);
  }
});

test('Defuddle extracts author metadata and tolerates malformed HTML without running scripts or contacting services',()=>{
  const html='<html><head><title>Inert article</title><meta name="author" content="Test Writer"></head><body><main><h1>Inert article</h1>'+('<p>'+paragraph).repeat(10)+'<img src="https://unrequested.example/track"><iframe src="https://unrequested.example/frame"></iframe><script>globalThis.defuddlePageExecuted=true</script></main>';
  const before=globalThis.defuddlePageExecuted,result=extractArticle(html,'https://publisher.example/article');
  assert.equal(result.byline,'Test Writer');assert.equal(result.parser,'defuddle');assert.equal(result.parserVersion,'0.19.13');assert.match(result.content,/actual article paragraph/);assert.doesNotMatch(result.content,/<script|defuddlePageExecuted/);assert.equal(globalThis.defuddlePageExecuted,before);
});
