import {tokenizeTitle,composePhrase,readFeedRules,ruleKey,trainingChanges,trainingSentiments,storyTrainingValues} from './training-rules.js';

export function bindTraining({document,request,canSave,onSaved,reducedMotion}){
  const $=id=>document.getElementById(id),dialog=$('training'),input=$('trainingPhrase');
  const sections={title:$('trainingTitleRules'),author:$('trainingAuthorRules'),tag:$('trainingTagRules')};
  let panel=null,drag=null,departure=null,backdropTap=null;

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
      populate(verified,current.titleKeys);
      for(const rule of remaining){
        const key=ruleKey(rule.type,rule.value);
        current.draft.set(key,{type:rule.type,value:rule.value,sentiment:rule.sentiment});
        current.visible[rule.type].add(key);
      }
      if(persisted)onSaved(current.feed);
      if(!remaining.length){
        if(!input.value.trim()&&!current.selected.size){close();return;}
        say('Rules saved. Choose a sentiment to add the unfinished phrase.');
        return;
      }
      renderRows();
      say(failure?.message||'NewsBlur did not save every rule. Review the edits and try again.',true);
    }catch(error){
      if(panel===current)say(failure?.message||'Could not verify the save with NewsBlur. Your edits are still here.',true);
    }finally{
      if(panel===current){current.saving=false;renderStatus();}
    }
  }
  function close(){
    panel?.controller.abort();
    panel=null;
    backdropTap=null;
    if(dialog.open)dialog.close();
    departure?.cancel();
    departure=null;
    resetDrag();
    dialog.classList.remove('training-interacting');
  }
  function dismiss(offset=0){
    if(departure)return;
    if(!dialog.animate||reducedMotion())return close();
    dialog.classList.add('training-interacting');
    departure=dialog.animate([{transform:`translateY(${offset}px)`},{transform:'translateY(100%)'}],
      {duration:190,easing:'ease-in',fill:'forwards'});
    departure.onfinish=close;
  }
  function requestClose(offset=0){
    if(!panel||panel.saving||departure)return;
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
    }else dismiss(offset);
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
  $('discardTraining').onclick=()=>dismiss();
  $('keepTraining').onclick=()=>requestClose();
  dialog.addEventListener('cancel',event=>{event.preventDefault();requestClose();});
  dialog.addEventListener('close',()=>{if(!dialog.open&&panel)close();});
  function resetDrag(){
    drag=null;
    dialog.style.transition='';
    dialog.style.transform='';
  }
  function isBackdrop(target,point){
    // The native backdrop retargets its pointer events to the dialog itself.
    if(target!==dialog)return false;
    const {left,right,top,bottom}=dialog.getBoundingClientRect();
    return point.clientX<left||point.clientX>right||point.clientY<top||point.clientY>bottom;
  }
  function startDrag(target,point,id,kind){
    if(!panel||panel.saving||panel.discarding||departure||drag||
      isBackdrop(target,point)||target.closest('.training-surface, button, input, textarea, select, a, label, [contenteditable]'))return;
    drag={id,kind,x:point.clientX,y:point.clientY,active:false};
  }
  function moveDrag(point,id,kind,event){
    if(drag?.kind!==kind||drag.id!==id)return;
    const dx=Math.abs(point.clientX-drag.x),dy=point.clientY-drag.y;
    if(!drag.active){
      if(dy<=0||dy<=dx*1.25){
        if(Math.max(dx,Math.abs(dy))>=8)resetDrag();
        return;
      }
      if(kind==='touch'&&!event.cancelable){resetDrag();return;}
      drag.active=true;
      dialog.classList.add('training-interacting');
      dialog.style.transition='none';
      if(kind==='pointer')dialog.setPointerCapture(id);
    }
    event.preventDefault();
    dialog.style.transform=`translateY(${Math.max(0,dy)}px)`;
  }
  function endDrag(point,id,kind){
    if(drag?.kind!==kind||drag.id!==id)return;
    const offset=drag.active&&point?point.clientY-drag.y:0;
    resetDrag();
    if(offset>=90)requestClose(offset);
  }
  dialog.addEventListener('touchstart',event=>{
    if(event.touches.length!==1){if(drag?.kind==='touch')resetDrag();return;}
    const point=event.changedTouches[0];
    startDrag(event.target,point,point.identifier,'touch');
  },{passive:true});
  dialog.addEventListener('touchmove',event=>{
    for(const point of event.changedTouches)moveDrag(point,point.identifier,'touch',event);
  },{passive:false});
  dialog.addEventListener('touchend',event=>{
    for(const point of event.changedTouches)endDrag(point,point.identifier,'touch');
  });
  dialog.addEventListener('touchcancel',event=>{
    for(const point of event.changedTouches)endDrag(null,point.identifier,'touch');
  });
  dialog.addEventListener('pointerdown',event=>{
    backdropTap=null;
    if(!event.isPrimary||event.button!==0)return;
    if(isBackdrop(event.target,event)){
      backdropTap={id:event.pointerId,x:event.clientX,y:event.clientY};
    }else if(event.pointerType!=='touch')startDrag(event.target,event,event.pointerId,'pointer');
  });
  function movedFromBackdrop(event){
    return Math.hypot(event.clientX-backdropTap.x,event.clientY-backdropTap.y)>10;
  }
  dialog.addEventListener('pointermove',event=>{
    if(backdropTap?.id===event.pointerId&&movedFromBackdrop(event))backdropTap=null;
    moveDrag(event,event.pointerId,'pointer',event);
  });
  dialog.addEventListener('click',event=>{
    const tapped=backdropTap&&!movedFromBackdrop(event)&&isBackdrop(event.target,event);
    backdropTap=null;
    if(tapped&&!panel?.discarding)requestClose();
  });
  dialog.addEventListener('pointerup',event=>endDrag(event,event.pointerId,'pointer'));
  for(const type of ['pointercancel','lostpointercapture','pointerleave']){
    dialog.addEventListener(type,event=>{
      if(type==='pointercancel'&&backdropTap?.id===event.pointerId)backdropTap=null;
      if(type!=='pointerleave'||!drag?.active)endDrag(null,event.pointerId,'pointer');
    });
  }
  return {open,close,get active(){return dialog.open;}};
}
