import {bindSheetDismissal} from './gestures.js';
import {tokenizeTitle,composePhrase,readFeedRules,readFeedMetadata,sortSiteKeys,ruleKey,trainingChanges,trainingSentiments,storyTrainingValues} from './training-rules.js';

export function bindTraining({document,request,canSave,onSaved,reducedMotion}){
  const $=id=>document.getElementById(id),dialog=$('training'),input=$('trainingPhrase');
  const sections={title:$('trainingTitleRules'),author:$('trainingAuthorRules'),tag:$('trainingTagRules')};
  let panel=null;
  const confirming=()=>Boolean(panel&&(panel.discarding||panel.pendingMode));
  const sheet=bindSheetDismissal({dialog,requestClose,close,reducedMotion,
    canDrag:()=>panel&&!panel.saving&&!confirming(),canBackdrop:()=>!confirming()});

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
  function isDirty(){return Boolean(changes().length||input.value.trim()||panel.selected.size);}
  function countFor(type,value){
    if(panel.mode!=='site'||type!=='tag')return 0;
    const map=panel.siteMeta?.tags;
    if(!map)return 0;
    if(map.has(value))return map.get(value)||0;
    const lower=value.toLowerCase();
    for(const [name,count] of map){
      if(name.toLowerCase()===lower)return count||0;
    }
    return 0;
  }
  function syncModeChrome(){
    const isSite=panel.mode==='site';
    const hint=$('trainingTitleHint');
    if(hint)hint.hidden=isSite;
    $('trainingTokens').hidden=isSite;
    input.placeholder=isSite?'Enter a title phrase…':'Select words or enter a phrase…';
    $('trainingFields').setAttribute?.('aria-label',isSite?'Site training':'Story training');
    $('trainingModeStory')?.setAttribute?.('aria-pressed',String(!isSite));
    $('trainingModeSite')?.setAttribute?.('aria-pressed',String(isSite));
  }
  function renderStatus(){
    const dirty=changes().length>0;
    const pendingConfirm=confirming();
    dialog.dataset.pending=pendingConfirm?'discard':dirty?'save':'';
    $('trainingDirty').textContent=dirty?'Unsaved changes':'';
    $('saveTraining').disabled=!dirty||!panel.ready||panel.saving||pendingConfirm||!canSave();
    $('trainingFields').disabled=!panel.ready||panel.saving||pendingConfirm;
    $('closeTraining').disabled=panel.saving;
    $('trainingRetry').hidden=!panel.retry||panel.saving||pendingConfirm;
    $('trainingDiscard').hidden=!panel.discarding;
    const switchPrompt=$('trainingSwitch');
    if(switchPrompt){
      switchPrompt.hidden=!panel.pendingMode;
      const saveSwitch=$('saveSwitchTraining'),discardSwitch=$('discardSwitchTraining');
      if(saveSwitch){
        saveSwitch.hidden=!dirty||!panel.ready||!canSave();
        saveSwitch.disabled=panel.saving;
      }
      if(discardSwitch)discardSwitch.disabled=panel.saving;
    }
    const storyBtn=$('trainingModeStory'),siteBtn=$('trainingModeSite');
    if(storyBtn)storyBtn.disabled=panel.saving;
    if(siteBtn)siteBtn.disabled=panel.saving;
    dialog.setAttribute('aria-busy',String(panel.loading||panel.saving||panel.siteMetaLoading));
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
  function visibleKeys(type){
    if(panel.mode!=='site')return [...panel.visible[type]];
    const keys=[];
    for(const [key,rule] of panel.draft){
      if(rule.type!==type)continue;
      if(type==='title'&&!panel.baseline.has(key)&&!rule.sentiment&&!panel.titleKeys.has(key))continue;
      keys.push(key);
    }
    const counts=type==='tag'?panel.siteMeta.tags:type==='author'?panel.siteMeta.authors:new Map();
    return sortSiteKeys(keys,panel.baseline,panel.draft,counts);
  }
  function renderRows(focusKey,focusSentiment,keyboard=false){
    let focus;
    const isSite=panel.mode==='site';
    for(const [type,list] of Object.entries(sections)){
      list.replaceChildren();
      const keys=visibleKeys(type);
      for(const key of keys){
        const rule=panel.draft.get(key);
        const row=make('div');row.className='training-rule';
        if(rule.sentiment)row.dataset.sentiment=rule.sentiment;
        const count=countFor(type,rule.value);
        const label=make('span');label.className='training-rule-label';label.title=rule.value;
        if(count>0){
          const text=make('span',rule.value);text.className='training-rule-text';
          const badge=make('span',`(x${count})`);badge.className='training-rule-count';
          label.append(text,badge);
        }else{
          label.textContent=rule.value;
        }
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
        if(type==='title'){
          if(isSite)list.append(make('p','No saved title rules for this site.'));
        }else{
          list.append(make('p',isSite
            ?(type==='tag'?'No site tags found yet.':'No site authors found yet.')
            :(type==='tag'?'No story tags provided.':'No author provided.')));
        }
      }
    }
    input.parentElement?.classList?.toggle?.('is-first',isSite&&!sections.title.children.length);
    renderStatus();
    if(keyboard)focus?.focus({preventScroll:true});
  }
  function mergeSiteMetadata(meta){
    panel.siteMeta=meta;
    for(const [type,map] of [['author',meta.authors],['tag',meta.tags]]){
      for(const name of map.keys()){
        const existing=[...panel.draft.values()].find(item=>item.type===type&&item.value.toLowerCase()===name.toLowerCase());
        if(!existing){
          panel.draft.set(ruleKey(type,name),{type,value:name,sentiment:null});
        }
      }
    }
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
    mergeSiteMetadata(panel.siteMeta);
    renderRows();
  }
  function readRules(current){
    return request('classifiers?feed='+encodeURIComponent(current.feed),undefined,{signal:current.controller.signal}).then(readFeedRules);
  }
  async function loadSiteMetadata(){
    const current=panel;
    if(!current||current.siteMetaLoaded||current.siteMetaLoading||!canSave())return;
    current.siteMetaLoading=true;
    renderStatus();
    try{
      const data=await request('feed-metadata?feed='+encodeURIComponent(current.feed),undefined,{signal:current.controller.signal});
      if(panel!==current)return;
      current.siteMetaLoaded=true;
      mergeSiteMetadata(readFeedMetadata(data));
      renderRows();
    }catch{
      // Degrade cleanly to active rules + current story metadata if feed metadata is unavailable.
    }finally{
      if(panel===current){current.siteMetaLoading=false;renderStatus();}
    }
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
      if(current.mode==='site')loadSiteMetadata();
    }catch(error){
      if(panel!==current)return;
      current.retry=true;
      say(error.message||'Could not load the rules. Try again.',true);
    }finally{
      if(panel===current){current.loading=false;renderStatus();}
    }
  }
  function switchMode(nextMode){
    panel.mode=nextMode;
    panel.pendingMode=null;
    panel.discarding=false;
    $('trainingContent').scrollTop=0;
    syncModeChrome();
    renderRows();
    if(nextMode==='site')loadSiteMetadata();
  }
  function requestMode(nextMode){
    if(!panel||panel.saving||sheet.leaving||panel.mode===nextMode)return;
    panel.discarding=false;
    if(isDirty()){
      panel.pendingMode=nextMode;
      renderStatus();
      const saveSwitch=$('saveSwitchTraining');
      (saveSwitch&&!saveSwitch.hidden?saveSwitch:$('discardSwitchTraining'))?.focus?.({preventScroll:true});
      return;
    }
    switchMode(nextMode);
  }
  async function save({nextMode=null}={}){
    const current=panel;
    if(!current?.ready||current.saving||(current.discarding&&!nextMode)||!canSave())return;
    const requested=changes();
    if(!requested.length)return;
    current.saving=true;
    current.pendingMode=null;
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
        if(nextMode){
          onSaved(current.feed);
          current.saving=false;
          say();
          switchMode(nextMode);
          return;
        }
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
  function resumeEditing(){
    if(!panel||panel.saving||!confirming())return;
    panel.discarding=false;
    panel.pendingMode=null;
    renderStatus();
  }
  function requestClose(offset=0){
    if(!panel||panel.saving||sheet.leaving)return;
    if(panel.pendingMode){
      panel.pendingMode=null;
      renderStatus();
      return;
    }
    if(panel.discarding){
      panel.discarding=false;
      renderStatus();
      $('closeTraining').focus({preventScroll:true});
      return;
    }
    if(isDirty()){
      panel.discarding=true;
      renderStatus();
      $('keepTraining').focus({preventScroll:true});
    }else sheet.dismiss(offset);
  }
  function open(story,feed,{demo=false}={}){
    if(dialog.open||!dialog.showModal)return false;
    const title=story.story_title||'';
    panel={story,feed:String(story.story_feed_id),title,controller:new AbortController(),selected:new Set(),
      tokens:tokenizeTitle(title),ready:demo,baseline:new Map(),draft:new Map(),mode:'story',pendingMode:null,
      siteMeta:{tags:new Map(),authors:new Map()},siteMetaLoaded:false,siteMetaLoading:false};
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
    syncModeChrome();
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
  $('saveTraining').onclick=()=>save();
  $('discardTraining').onclick=()=>sheet.dismiss();
  $('keepTraining').onclick=()=>requestClose();
  const storyModeBtn=$('trainingModeStory'),siteModeBtn=$('trainingModeSite');
  if(storyModeBtn)storyModeBtn.onclick=()=>requestMode('story');
  if(siteModeBtn)siteModeBtn.onclick=()=>requestMode('site');
  const saveSwitchBtn=$('saveSwitchTraining'),discardSwitchBtn=$('discardSwitchTraining');
  if(saveSwitchBtn)saveSwitchBtn.onclick=()=>{if(panel?.pendingMode)save({nextMode:panel.pendingMode});};
  if(discardSwitchBtn)discardSwitchBtn.onclick=()=>{
    if(!panel?.pendingMode)return;
    const target=panel.pendingMode;
    clearComposer();
    populate(panel.baseline);
    say();
    switchMode(target);
  };
  dialog.addEventListener('click',event=>{
    if(!panel||panel.saving||!confirming())return;
    if(event.target===dialog||event.target?.closest?.('.training-bottom'))return;
    event.preventDefault?.();
    event.stopPropagation?.();
    resumeEditing();
  },true);
  dialog.addEventListener('close',()=>{if(!dialog.open&&panel)close();});
  return {open,close,get active(){return dialog.open;}};
}

