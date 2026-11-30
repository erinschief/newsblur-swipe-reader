import {bindSheetDismissal} from './gestures.js';
import {tokenizeTitle,composePhrase,readFeedRules,ruleKey,trainingChanges,trainingSentiments,storyTrainingValues} from './training-rules.js';

export function bindTraining({document,request,canSave,onSaved,reducedMotion}){
  const $=id=>document.getElementById(id),dialog=$('training'),input=$('trainingPhrase');
  const sections={title:$('trainingTitleRules'),author:$('trainingAuthorRules'),tag:$('trainingTagRules')};
  let panel=null;
  const sheet=bindSheetDismissal({dialog,requestClose,close,reducedMotion,
    canDrag:()=>panel&&!panel.saving&&!panel.discarding,canBackdrop:()=>!panel?.discarding});

  function say(message='',error=false){
    const status=$('trainingStatus');
    status.textContent=message;
    status.classList.toggle('error',error);
  }
  function make(tag,text){
    const node=document.createElement(tag);
    if(text!==undefined)node.textContent=text;
    return node;
  }
  function icon(name){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const use=document.createElementNS('http://www.w3.org/2000/svg','use');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    use.setAttribute('href','#training-icon-'+name);
    svg.append(use);
    return svg;
  }
  function changes(){return trainingChanges(panel.baseline,panel.draft);}
  function renderStatus(){
    const dirty=changes().length>0;
    dialog.dataset.pending=panel.discarding?'discard':dirty?'save':'';
    $('trainingDirty').textContent=dirty?'Unsaved changes':'';
    $('saveTraining').disabled=!dirty||!panel.ready||panel.saving||panel.discarding||!canSave();
    $('trainingFields').disabled=!panel.ready||panel.saving||panel.discarding;
    $('closeTraining').disabled=panel.saving;
    $('trainingRetry').hidden=!panel.retry||panel.saving||panel.discarding;
    $('trainingDiscard').hidden=!panel.discarding;
    dialog.setAttribute('aria-busy',String(panel.loading||panel.saving));
  }
  function sentimentControls(value,active,onChange){
    const group=make('div');group.className='training-sentiments';
    const buttons=new Map();
    for(const [sentiment,label] of Object.entries(trainingSentiments)){
      const button=make('button');button.type='button';
      button.dataset.sentiment=sentiment;
      button.setAttribute('aria-label',label+': '+value);
      button.setAttribute('aria-pressed',String(active===sentiment));
      button.append(icon(sentiment));
      button.onclick=event=>onChange(sentiment,event.detail===0);
      buttons.set(sentiment,button);
      group.append(button);
    }
    return {group,buttons};
  }
  function clearComposer(){
    input.value='';
    panel.selected.clear();
    refreshComposer();
  }
  function stageTitle(sentiment,keyboard){
    const value=input.value.trim();
    if(!value)return;
    if(Array.from(value).length>255){say('Use a title phrase of 255 characters or fewer.',true);return;}
    // Use the saved spelling when an equivalent phrase is already present.
    const rule=[...panel.draft.values()].find(item=>item.type==='title'&&item.value.toLowerCase()===value.toLowerCase())
      ||{type:'title',value};
    const key=ruleKey('title',rule.value);
    panel.draft.set(key,{...rule,sentiment});
    panel.titleKeys.add(key);
    say();
    clearComposer();
    renderRows(key,sentiment,keyboard);
  }
  function refreshComposer(){
    panel.tokens.forEach((token,index)=>token.button.setAttribute('aria-pressed',String(panel.selected.has(index))));
    const value=input.value.trim();
    $('trainingPhraseActions').hidden=!value;
    // Update the button names in place so typing and token selection keep focus.
    for(const [sentiment,button] of panel.phraseButtons){
      button.setAttribute('aria-label',trainingSentiments[sentiment]+': '+value);
    }
  }
  function renderRows(focusKey,focusSentiment,keyboard=false){
    let focus;
    for(const [type,list] of Object.entries(sections)){
      list.replaceChildren();
      for(const key of panel.visible[type]){
        const rule=panel.draft.get(key);
        const row=make('div');row.className='training-rule';
        if(rule.sentiment)row.dataset.sentiment=rule.sentiment;
        const label=make('span',rule.value);label.className='training-rule-label';label.title=rule.value;
        const controls=sentimentControls(rule.value,rule.sentiment,(sentiment,byKeyboard)=>{
          panel.draft.set(key,{...rule,sentiment:rule.sentiment===sentiment?null:sentiment});
          say();
          renderRows(key,sentiment,byKeyboard);
        });
        if(key===focusKey)focus=controls.buttons.get(focusSentiment);
        row.append(icon('feed'),label,controls.group);
        list.append(row);
      }
      if(!list.children.length){
        // Title has its composer, so only absent story metadata needs a message.
        if(type!=='title')list.append(make('p',type==='tag'?'No story tags provided.':'No author provided.'));
      }
    }
    renderStatus();
    if(keyboard)focus?.focus({preventScroll:true});
  }
  function populate(baseline,keepTitleKeys=new Set()){
    panel.baseline=baseline;
    panel.draft=new Map(baseline);
    panel.titleKeys=new Set([...baseline].filter(([key,rule])=>rule.type==='title'&&
      (keepTitleKeys.has(key)||panel.title.toLowerCase().includes(rule.value.toLowerCase()))).map(([key])=>key));
    panel.visible={title:panel.titleKeys,author:new Set(),tag:new Set()};
    for(const type of ['author','tag']){
      for(const value of storyTrainingValues(panel.story,type)){
        const rule=baseline.get(ruleKey(type,value))||[...baseline.values()].find(item=>
          item.type===type&&item.value.toLowerCase()===value.toLowerCase())||{type,value,sentiment:null};
        const key=ruleKey(type,rule.value);
        panel.draft.set(key,rule);
        panel.visible[type].add(key);
      }
    }
    renderRows();
  }
  function readRules(current){
    return request('classifiers?feed='+encodeURIComponent(current.feed),undefined,{signal:current.controller.signal}).then(readFeedRules);
  }
  async function load(){
    const current=panel;
    if(!current||current.loading||current.saving)return;
    if(!canSave()){
      current.retry=true;
      say('Connect to NewsBlur to load this feed’s saved rules.',true);
      renderStatus();
      return;
    }
    current.loading=true;
    current.retry=false;
    say('Loading saved rules…');
    renderStatus();
    try{
      const baseline=await readRules(current);
      if(panel!==current)return;
      current.ready=true;
      populate(baseline);
      say();
    }catch(error){
      if(panel!==current)return;
      current.retry=true;
      say(error.message||'Could not load the rules. Try again.',true);
    }finally{
      if(panel===current){current.loading=false;renderStatus();}
    }
  }
  async function save(){
    const current=panel;
    if(!current?.ready||current.saving||current.discarding||!canSave())return;
    const requested=changes();
    if(!requested.length)return;
    current.saving=true;
    say('Saving to NewsBlur…');
    renderStatus();
    let failure;
    try{
      await request('save-classifiers',{feed:current.feed,changes:requested},{signal:current.controller.signal});
    }catch(error){failure=error;}
    try{
      // A read-back detects rejected or partially applied edits and makes retry idempotent.
      const verified=await readRules(current);
      if(panel!==current)return;
      const persisted=requested.some(rule=>(verified.get(ruleKey(rule.type,rule.value))?.sentiment||null)!==rule.before);
      const remaining=requested.filter(rule=>(verified.get(ruleKey(rule.type,rule.value))?.sentiment||null)!==rule.sentiment);
      current.savedRule ||= requested.some(rule=>rule.sentiment&&verified.get(ruleKey(rule.type,rule.value))?.sentiment===rule.sentiment);
      populate(verified,current.titleKeys);
      for(const rule of remaining){
        const key=ruleKey(rule.type,rule.value);
        current.draft.set(key,{type:rule.type,value:rule.value,sentiment:rule.sentiment});
        current.visible[rule.type].add(key);
      }
      if(!remaining.length&&!input.value.trim()&&!current.selected.size){
        sheet.dismiss(0,()=>{
          close();
          onSaved(current.feed,current.savedRule?current.story:null);
        });
        return;
      }
      if(persisted)onSaved(current.feed);
      if(!remaining.length){
        say('Rules saved. Choose a sentiment to add the unfinished phrase.');
        return;
      }
      renderRows();
      say(failure?.message||'NewsBlur did not save every rule. Review the edits and try again.',true);
    }catch(error){
      if(panel===current)say(failure?.message||'Could not verify the save with NewsBlur. Your edits are still here.',true);
    }finally{
      if(panel===current&&!sheet.leaving){current.saving=false;renderStatus();}
    }
  }
  function close(){
    panel?.controller.abort();
    panel=null;
    if(dialog.open)dialog.close();
    sheet.reset();
  }
  function requestClose(offset=0){
    if(!panel||panel.saving||sheet.leaving)return;
    if(panel.discarding){
      panel.discarding=false;
      renderStatus();
      $('closeTraining').focus({preventScroll:true});
      return;
    }
    if(changes().length||input.value.trim()||panel.selected.size){
      panel.discarding=true;
      renderStatus();
      $('keepTraining').focus({preventScroll:true});
    }else sheet.dismiss(offset);
  }
  function open(story,feed,{demo=false}={}){
    if(dialog.open||!dialog.showModal)return false;
    const title=story.story_title||'';
    panel={story,feed:String(story.story_feed_id),title,controller:new AbortController(),selected:new Set(),
      tokens:tokenizeTitle(title),ready:demo,baseline:new Map(),draft:new Map()};
    $('trainingFeedName').textContent=feed?.feed_title||story.publisher||'NewsBlur';
    $('trainingContent').scrollTop=0;
    const tokenList=$('trainingTokens');tokenList.replaceChildren();
    panel.tokens.forEach((token,index)=>{
      const button=make('button',token.text);button.type='button';
      button.onclick=()=>{
        if(panel.selected.has(index))panel.selected.delete(index);
        else panel.selected.add(index);
        input.value=composePhrase(title,panel.tokens,panel.selected);
        refreshComposer();
      };
      token.button=button;tokenList.append(button);
    });
    const phraseControls=sentimentControls('',null,stageTitle);
    panel.phraseButtons=phraseControls.buttons;
    $('trainingPhraseActions').replaceChildren(phraseControls.group);
    clearComposer();
    populate(new Map());
    dialog.showModal();
    $('trainingHeading').focus({preventScroll:true});
    if(demo)say('Connect NewsBlur in Settings to save training.');
    else load();
    return true;
  }

  input.oninput=()=>{if(panel){panel.selected.clear();refreshComposer();}};
  $('closeTraining').onclick=()=>requestClose();
  $('trainingRetry').onclick=load;
  $('saveTraining').onclick=save;
  $('discardTraining').onclick=()=>sheet.dismiss();
  $('keepTraining').onclick=()=>requestClose();
  dialog.addEventListener('close',()=>{if(!dialog.open&&panel)close();});
  return {open,close,get active(){return dialog.open;}};
}
