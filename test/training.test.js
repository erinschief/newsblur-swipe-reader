import {test} from 'node:test';
import assert from 'node:assert/strict';
import {composePhrase,tokenizeTitle,readFeedRules,ruleKey,trainingChanges,storyTrainingValues} from '../public/training-rules.js';
import {requestFor} from '../public/newsblur.js';
import {savedStory} from '../public/offline.js';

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
