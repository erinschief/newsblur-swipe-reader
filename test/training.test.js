import {test} from 'node:test';
import assert from 'node:assert/strict';
import {composePhrase,tokenizeTitle,readFeedRules,readFeedMetadata,sortSiteKeys,ruleKey,trainingChanges,storyTrainingValues} from '../public/training-rules.js';
import {bindTraining} from '../public/training.js';
import {requestFor} from '../public/newsblur.js';
import {savedStory} from '../public/offline.js';

function fakeElement(tag,id=''){
  const listeners=new Map();
  const el={
    tagName:tag.toUpperCase(),id,className:'',hidden:false,disabled:false,open:false,value:'',placeholder:'',scrollTop:0,title:'',
    dataset:{},attributes:{},children:[],style:{},
    classList:{toggle(){},add(){},remove(){}},
    setAttribute(k,v){this.attributes[k]=String(v);},
    getAttribute(k){return this.attributes[k]??null;},
    append(...nodes){for(const n of nodes){n.parentElement=this;this.children.push(n);}},
    replaceChildren(...nodes){this.children=[];this.append(...nodes);},
    focus(){},
    showModal(){this.open=true;},
    close(){this.open=false;this.dispatchEvent({type:'close',target:this});},
    closest(sel){
      let cur=this;
      while(cur){
        if(sel.startsWith('.')&&cur.className.split(/\s+/).includes(sel.slice(1)))return cur;
        cur=cur.parentElement;
      }
      return null;
    },
    addEventListener(type,fn){
      if(!listeners.has(type))listeners.set(type,[]);
      listeners.get(type).push(fn);
    },
    dispatchEvent(event){
      for(const fn of listeners.get(event.type)||[])fn(event);
    },
    get textContent(){
      if(this._text!==undefined&&!this.children.length)return this._text;
      return this.children.map(c=>c.textContent).join('');
    },
    set textContent(v){this._text=String(v);this.children=[];}
  };
  return el;
}

function fakeTrainingDocument(){
  const ids=new Map();
  const ensure=id=>{
    if(!ids.has(id))ids.set(id,fakeElement('div',id));
    return ids.get(id);
  };
  const dialog=ensure('training');
  const content=ensure('trainingContent');
  dialog.append(content);
  const phraseWrap=fakeElement('div');
  phraseWrap.append(ensure('trainingPhrase'));
  return {
    getElementById:id=>ensure(id),
    createElement:tag=>fakeElement(tag),
    createElementNS:(_ns,tag)=>fakeElement(tag)
  };
}

test('title punctuation is selectable independently with exact contiguous spacing',()=>{
  const title='Binance:  Earn $10-$150 In Crypto For Depositing $100-$1,000';
  const tokens=tokenizeTitle(title);
  assert.deepEqual(tokens.map(token=>token.text),['Binance',':','Earn','$10','-','$150','In','Crypto','For','Depositing','$100','-','$1',',','000']);
  assert.equal(composePhrase(title,tokens,new Set([2,0,1])),'Binance:  Earn');
  assert.equal(composePhrase(title,tokens,new Set([5,3,4])),'$10-$150');
  assert.equal(composePhrase(title,tokens,new Set([14,0])),'Binance 000');
});

test('feed rules decode Hide and exclude regex and non-feed rules',()=>{
  const rules=readFeedRules({payload:{
    titles:{Deals:-2,'Foreign rule':1},authors:{Writer:1},tags:{crypto:-1},
    titles_scope:{'Foreign rule':{scope:'global'}},title_regex:{'.*':1}
  }});
  assert.equal(rules.get(ruleKey('title','Deals')).sentiment,'hide');
  assert.equal(rules.get(ruleKey('author','Writer')).sentiment,'like');
  assert.equal(rules.get(ruleKey('tag','crypto')).sentiment,'dislike');
  assert.equal(rules.size,3);
  assert.throws(()=>readFeedRules({payload:{}}),/did not return/);
  const draft=new Map(rules);
  const key=ruleKey('title','Deals');
  draft.set(key,{...draft.get(key),sentiment:null});
  assert.deepEqual(trainingChanges(rules,draft),[{type:'title',value:'Deals',sentiment:null,before:'hide'}]);
  draft.set(key,rules.get(key));
  assert.deepEqual(trainingChanges(rules,draft),[]);
});

test('training API sends documented repeated form fields scoped to one feed',()=>{
  const list=requestFor('classifiers?feed=42');
  assert.equal(list.url,'https://www.newsblur.com/classifier/42');
  const meta=requestFor('feed-metadata?feed=42');
  assert.equal(meta.url,'https://www.newsblur.com/reader/feed/42?limit=1&read_filter=all&include_hidden=true&include_story_content=false');
  assert.throws(()=>requestFor('feed-metadata?feed=../evil'),/cannot be trained/);
  const save=requestFor('save-classifiers',{feed:'42',changes:[
    {type:'title',value:'$10-$150',sentiment:'hide'},
    {type:'tag',value:'tech',sentiment:'like'},
    {type:'tag',value:'mobile',sentiment:'like'},
    {type:'author',value:'Writer',sentiment:null,before:'hide'}
  ]});
  assert.equal(save.url,'https://www.newsblur.com/classifier/save');
  assert.equal(save.options.method,'POST');
  assert.equal(save.options.credentials,'omit');
  assert.equal(save.options.body.get('feed_id'),'42');
  assert.equal(save.options.body.get('scope'),'feed');
  assert.equal(save.options.body.get('super_dislike_title'),'$10-$150');
  assert.deepEqual(save.options.body.getAll('like_tag'),['tech','mobile']);
  assert.equal(save.options.body.get('remove_super_dislike_author'),'Writer');
  assert.throws(()=>requestFor('classifiers?feed=../evil'),/cannot be trained/);
  assert.throws(()=>requestFor('save-classifiers',{feed:42,changes:[{type:'title_regex',value:'abc',sentiment:'like'}]}));
});

test('embedded story tags survive offline without using personal tags or inventing authors',()=>{
  const story={story_hash:'42:story',story_authors:'Unknown author',story_tags:['crypto','banking','crypto'],user_tags:['personal']};
  const saved=savedStory(story);
  assert.deepEqual(storyTrainingValues(saved,'tag'),['crypto','banking']);
  assert.deepEqual(storyTrainingValues(saved,'author'),[]);
  assert.equal(saved.user_tags,undefined);
});

test('feed metadata parses tag and author counts and sorts active rules first then by count descending',()=>{
  const meta=readFeedMetadata({
    feed_tags:[['swift',12],['design',15],['sponsored',3],['macos',4]],
    feed_authors:[['Unknown author',9],['Vidit Bhargava',8],['Guest',2]]
  });
  assert.equal(meta.tags.get('design'),15);
  assert.equal(meta.authors.has('Unknown author'),false);
  const baseline=new Map([
    [ruleKey('tag','design'),{type:'tag',value:'design',sentiment:'like'}],
    [ruleKey('tag','sponsored'),{type:'tag',value:'sponsored',sentiment:'hide'}]
  ]);
  const draft=new Map([
    ...baseline,
    [ruleKey('tag','swift'),{type:'tag',value:'swift',sentiment:null}],
    [ruleKey('tag','macos'),{type:'tag',value:'macos',sentiment:null}]
  ]);
  const sorted=sortSiteKeys(draft.keys(),baseline,draft,meta.tags).map(k=>draft.get(k).value);
  assert.deepEqual(sorted,['design','sponsored','swift','macos']);
});

test('training sheet defaults to story mode, switches to site mode with counts and sorting, and confirms unsaved changes before switching',async()=>{
  const document=fakeTrainingDocument();
  const dialog=document.getElementById('training');
  const requests=[];
  let savedPayload={titles:{Sponsored:-2},authors:{'Vidit Bhargava':1},tags:{design:1,sponsored:-2}};
  const request=(path,body)=>{
    requests.push({path,body});
    if(path==='classifiers?feed=42')return Promise.resolve({payload:structuredClone(savedPayload)});
    if(path==='feed-metadata?feed=42')return Promise.resolve({
      feed_tags:[['swift',12],['design',15],['sponsored',3],['macos',4]],
      feed_authors:[['Vidit Bhargava',8],['Guest Contributor',2]]
    });
    if(path==='save-classifiers'){
      for(const change of body.changes){
        const bucket=change.type==='title'?'titles':change.type==='author'?'authors':'tags';
        if(change.sentiment===null)delete savedPayload[bucket][change.value];
        else savedPayload[bucket][change.value]=change.sentiment==='like'?1:change.sentiment==='dislike'?-1:-2;
      }
      return Promise.resolve({result:'ok'});
    }
    return Promise.reject(new Error('unexpected '+path));
  };
  let savedFeeds=[];
  const training=bindTraining({document,request,canSave:()=>true,onSaved:feed=>savedFeeds.push(feed),reducedMotion:()=>true});
  const story={story_hash:'42:1',story_feed_id:42,story_title:'Thoughts on SkyDive',story_authors:'Vidit Bhargava',story_tags:['design']};
  assert.equal(training.open(story,{feed_title:'Pixel Posts'}),true);
  await new Promise(r=>setTimeout(r,0));

  // Defaults to story mode with tokens visible and no site metadata fetch yet.
  assert.equal(document.getElementById('trainingModeStory').getAttribute('aria-pressed'),'true');
  assert.equal(document.getElementById('trainingModeSite').getAttribute('aria-pressed'),'false');
  assert.equal(document.getElementById('trainingTokens').hidden,false);
  assert.equal(requests.some(r=>r.path.startsWith('feed-metadata')),false);

  // Switching to site mode hides story tokens, shows all site title rules, loads feed metadata, and renders sorted counts.
  document.getElementById('trainingModeSite').onclick();
  await new Promise(r=>setTimeout(r,0));
  assert.equal(document.getElementById('trainingModeSite').getAttribute('aria-pressed'),'true');
  assert.equal(document.getElementById('trainingTokens').hidden,true);
  assert.equal(document.getElementById('trainingTitleHint').hidden,true);
  assert.deepEqual(document.getElementById('trainingTitleRules').children.map(r=>r.children[1].textContent),['Sponsored']);
  assert.deepEqual(document.getElementById('trainingAuthorRules').children.map(r=>r.children[1].textContent),['Vidit Bhargava','Guest Contributor']);
  assert.deepEqual(
    document.getElementById('trainingTagRules').children.map(r=>r.children[1].textContent),
    ['design(x15)','sponsored(x3)','swift(x12)','macos(x4)']
  );

  // Edit an unenabled tag ('swift' -> Like), then try switching back to story mode: prompts confirmation.
  const swiftRow=document.getElementById('trainingTagRules').children[2];
  swiftRow.children[2].children[1].onclick({detail:1});
  document.getElementById('trainingModeStory').onclick();
  assert.equal(document.getElementById('trainingSwitch').hidden,false);
  assert.equal(dialog.dataset.pending,'discard');
  assert.equal(document.getElementById('trainingModeSite').getAttribute('aria-pressed'),'true');

  // Tapping the dimmed upper area inside the sheet dismisses confirmation and returns to editing in site mode.
  dialog.dispatchEvent({type:'click',target:document.getElementById('trainingContent'),preventDefault(){},stopPropagation(){}});
  assert.equal(document.getElementById('trainingSwitch').hidden,true);
  assert.equal(dialog.dataset.pending,'save');

  // Re-trigger switch and click Save changes: persists to NewsBlur and switches to story mode.
  document.getElementById('trainingModeStory').onclick();
  assert.equal(document.getElementById('trainingSwitch').hidden,false);
  document.getElementById('saveSwitchTraining').onclick();
  await new Promise(r=>setTimeout(r,0));
  assert.equal(savedPayload.tags.swift,1);
  assert.equal(savedFeeds.at(-1),'42');
  assert.equal(document.getElementById('trainingSwitch').hidden,true);
  assert.equal(document.getElementById('trainingModeStory').getAttribute('aria-pressed'),'true');
  assert.equal(document.getElementById('trainingTokens').hidden,false);

  // Edit in story mode, request switch to site, then Discard changes: reverts edit and switches to site mode.
  document.getElementById('trainingTagRules').children[0].children[2].children[0].onclick({detail:1});
  document.getElementById('trainingModeSite').onclick();
  assert.equal(document.getElementById('trainingSwitch').hidden,false);
  document.getElementById('discardSwitchTraining').onclick();
  assert.equal(document.getElementById('trainingSwitch').hidden,true);
  assert.equal(document.getElementById('trainingModeSite').getAttribute('aria-pressed'),'true');
  assert.equal(document.getElementById('trainingDirty').textContent,'');
  training.close();
});


