function savedFolder(value){
  if(typeof value!=='string'||!value.startsWith('folder:'))return '';
  try{
    const path=JSON.parse(value.slice('folder:'.length));
    return Array.isArray(path)&&path.length&&path.every(name=>typeof name==='string'&&name.length)?'folder:'+JSON.stringify(path):'';
  }catch{return '';}
}
export const SOCIAL_NETWORKS=['bluesky','instagram','mastodon','twitter','threads'];
function socialEmbedPreferences(value={}){
  const legacyMinimized=value.minimizeInstagram===true;
  const expandAll=value.expandSocial!==undefined?value.expandSocial===true:true;
  const raw=value.socialEmbeds&&typeof value.socialEmbeds==='object'?value.socialEmbeds:{};
  const networks={};
  for(const name of SOCIAL_NETWORKS){
    if(typeof raw[name]==='boolean')networks[name]=raw[name];
    else if(name==='instagram'&&legacyMinimized)networks[name]=false;
    else networks[name]=expandAll;
  }
  const expandSocial=value.expandSocial!==undefined?expandAll:Object.values(networks).every(Boolean);
  return {expandSocial,socialEmbeds:networks};
}
export function preferences(value={}){
  const width=Number(value.width);
  const {expandSocial,socialEmbeds}=socialEmbedPreferences(value);
  const linkPeekKey=typeof value.linkPeekKey==='string'?value.linkPeekKey.trim().slice(0,512):'';
  const spotifyClientId=typeof value.spotifyClientId==='string'?value.spotifyClientId.trim().slice(0,256):'';
  const spotifyClientSecret=typeof value.spotifyClientSecret==='string'?value.spotifyClientSecret.trim().slice(0,256):'';
  const inlineVideos=value.inlineVideos!==false;
  return {width:value.width!==null&&value.width!==''&&Number.isFinite(width)?Math.max(0,Math.min(100,Math.round(width/5)*5)):65,palette:['green','lire'].includes(value.palette)?value.palette:'green',theme:['system','light','dark'].includes(value.theme)?value.theme:'system',font:['serif','sans'].includes(value.font)?value.font:'serif',size:[16,18,20,22,24].includes(Number(value.size))?Number(value.size):18,spacing:['comfortable','compact'].includes(value.spacing)?value.spacing:'comfortable',arrowDirection:value.arrowDirection==='spatial'?'spatial':'swipe',newsletterView:value.newsletterView==='plain'?'plain':'html',inlineVideos,expandSocial,socialEmbeds,linkPeekKey,spotifyClientId,spotifyClientSecret,preTriage:value.preTriage===true,favoriteFirst:value.favoriteFirst===true,favoriteFolder:savedFolder(value.favoriteFolder)};
}
export function debugPreferences(value={}){return {tidyEveryReturn:value?.tidyEveryReturn===true};}
const backupPrefix='ONDECK1:';
const offlineChoices=['0','50','100','all'];
const syncGraceMs=15*60*1000;

function readBackup(text){
  const code=text.trim();
  if(!code.startsWith(backupPrefix)||code.length>8192)throw new Error('Paste a complete On Deck settings backup.');
  let data;
  try{data=JSON.parse(code.slice(backupPrefix.length));}catch{throw new Error('Paste a complete On Deck settings backup.');}
  const error='This backup contains invalid On Deck settings.';
  if(!data?.preferences||typeof data.debug?.tidyEveryReturn!=='boolean'||(data.offlineLimit!==undefined&&!offlineChoices.includes(data.offlineLimit))||
    typeof data.clientId!=='string'||data.clientId.length>512||/[\s<>]/.test(data.clientId))throw new Error(error);
  let instapaper=null;
  if(data.instapaper!==undefined&&data.instapaper!==null){
    if(typeof data.instapaper!=='object'||Array.isArray(data.instapaper))throw new Error(error);
    const relayUrl=typeof data.instapaper.relayUrl==='string'?data.instapaper.relayUrl.trim():'';
    const token=typeof data.instapaper.token==='string'?data.instapaper.token.trim():'';
    const folderId=data.instapaper.folderId===undefined?'home':String(data.instapaper.folderId);
    const validFolder=folderId==='home'||(Number.isSafeInteger(Number(folderId))&&Number(folderId)>0);
    if(!relayUrl||relayUrl.length>512||!token||token.length>4096||/[^\x21-\x7e]/.test(token)||!validFolder)throw new Error(error);
    instapaper={relayUrl,token,folderId};
  }
  const prefs=preferences(data.preferences);
  const addedPreferences=['newsletterView','inlineVideos','expandSocial','socialEmbeds','linkPeekKey','spotifyClientId','spotifyClientSecret','preTriage','favoriteFirst','favoriteFolder'];
  const sameValue=(key,a,b)=>key==='socialEmbeds'
    ?(b&&typeof b==='object'&&SOCIAL_NETWORKS.every(name=>a[name]===b[name]||(b[name]===undefined&&a[name]===prefs.expandSocial)))
    :a===b;
  if(Object.keys(prefs).some(key=>!sameValue(key,prefs[key],data.preferences[key])&&!(addedPreferences.includes(key)&&data.preferences[key]===undefined)))throw new Error(error);
  return {prefs,debug:debugPreferences(data.debug),offlineLimit:data.offlineLimit||'all',clientId:data.clientId,instapaper};
}

export function initSettings({storage,onRetry,onOpen=()=>{},onArrowDirectionChange=()=>{},onNewsletterViewChange=()=>{},onSocialDisplayChange=()=>{},onFavoriteFolderChange=()=>{},onPreTriageChange=()=>{},backup}){
  const $=id=>document.getElementById(id);let saved;
  try{saved=JSON.parse(storage.getItem('fieldnotes.preferences')||'{}');}catch{saved={};}
  let prefs=preferences(saved);
  const readingKeys=['palette','theme','font','size','spacing','width','newsletterView'];
  let debug;
  try{debug=debugPreferences(JSON.parse(storage.getItem('fieldnotes.debug')||'{}'));}catch{debug=debugPreferences();}
  $('debugTidyReturns').checked=debug.tidyEveryReturn;
  function saveDebug(){
    try{storage.setItem('fieldnotes.debug',JSON.stringify(debug));$('debugStatus').textContent='';return true;}
    catch{$('debugStatus').textContent='Applied for this session; this browser could not save the debug setting.';return false;}
  }
  $('debugTidyReturns').onchange=event=>{
    debug=debugPreferences({tidyEveryReturn:event.target.checked});saveDebug();
  };
  const dark=matchMedia('(prefers-color-scheme: dark)');
  function applySocialEmbeds(){
    const allSwitch=$('expandSocial');
    const values=SOCIAL_NETWORKS.map(name=>prefs.socialEmbeds[name]);
    const allOn=values.every(Boolean),anyOn=values.some(Boolean);
    if(allSwitch){
      allSwitch.checked=allOn;
      allSwitch.indeterminate=anyOn&&!allOn;
    }
    for(const name of SOCIAL_NETWORKS){
      const toggle=$('expandSocial-'+name);
      if(toggle)toggle.checked=prefs.socialEmbeds[name];
    }
    const keyInput=$('linkPeekKey');
    if(keyInput)keyInput.value=prefs.linkPeekKey;
    const spId=$('spotifyClientId'),spSecret=$('spotifyClientSecret');
    if(spId)spId.value=prefs.spotifyClientId;
    if(spSecret)spSecret.value=prefs.spotifyClientSecret;
    updateLinkPeekUsage();
    updateSpotifyApiStatus();
  }
  function apply(){
    const theme=prefs.theme==='system'?(dark.matches?'dark':'light'):prefs.theme;
    document.documentElement.dataset.theme=theme;
    document.documentElement.dataset.palette=prefs.palette;
    const chrome=prefs.palette==='lire'?(theme==='dark'?'#1f1f1f':'#f6f4f4'):(theme==='dark'?'#18221e':'#f6f3eb');
    document.querySelector?.('meta[name="theme-color"]')?.setAttribute('content',chrome);
    document.documentElement.style.setProperty('--reading-font',prefs.font==='serif'?'Georgia, serif':'system-ui, sans-serif');
    document.documentElement.style.setProperty('--reading-size',prefs.size+'px');
    document.documentElement.style.setProperty('--reading-leading',prefs.spacing==='compact'?'1.5':'1.75');
    document.documentElement.style.setProperty('--reader-gutter',(18-prefs.width*.12)+'px');
    document.documentElement.style.setProperty('--reader-inset',Number((26-prefs.width*.14).toFixed(1))+'px');
    document.documentElement.style.setProperty('--reader-max',(640+prefs.width*3.6)+'px');
    $('widthValue').textContent=prefs.width+'%';
    $('themeSummary').textContent=(prefs.palette==='lire'?'lire':'Green')+' · '+(prefs.theme==='system'?'System · ':'')+(theme==='dark'?'Dark':'Light');
    for(const key of readingKeys)$('pref-'+key).value=String(prefs[key]);
    if($('inlineVideos'))$('inlineVideos').checked=prefs.inlineVideos;
    if($('preTriage'))$('preTriage').checked=prefs.preTriage;
    applySocialEmbeds();
  }
  function savePreferences(){
    try{
      storage.setItem('fieldnotes.preferences',JSON.stringify(prefs));
      $('preferenceStatus').textContent='';
      return true;
    }catch{
      $('preferenceStatus').textContent='Changes apply now, but this browser could not save them.';
      return false;
    }
  }
  for(const key of readingKeys)$('pref-'+key).onchange=event=>{
    prefs=preferences({...prefs,[key]:event.target.value});apply();savePreferences();
    if(key==='newsletterView')onNewsletterViewChange();
  };
  if($('inlineVideos'))$('inlineVideos').onchange=event=>{
    prefs=preferences({...prefs,inlineVideos:event.target.checked});
    apply();savePreferences();onSocialDisplayChange();
  };
  if($('preTriage'))$('preTriage').onchange=event=>{
    const enabled=Boolean(event.target.checked);
    prefs=preferences({...prefs,preTriage:enabled});
    apply();savePreferences();onPreTriageChange(enabled);
  };
  if($('expandSocial'))$('expandSocial').onchange=event=>{
    const on=event.target.checked;
    const socialEmbeds=Object.fromEntries(SOCIAL_NETWORKS.map(name=>[name,on]));
    prefs=preferences({...prefs,expandSocial:on,socialEmbeds});
    applySocialEmbeds();savePreferences();onSocialDisplayChange();
  };
  for(const name of SOCIAL_NETWORKS){
    const toggle=$('expandSocial-'+name);
    if(toggle)toggle.onchange=event=>{
      const socialEmbeds={...prefs.socialEmbeds,[name]:event.target.checked};
      const expandSocial=Object.values(socialEmbeds).every(Boolean);
      prefs=preferences({...prefs,expandSocial,socialEmbeds});
      applySocialEmbeds();savePreferences();onSocialDisplayChange();
    };
  }
  const linkPeekUsageKey='fieldnotes.linkpeek-usage',defaultLinkPeekLimit=100;
  const parseHeaderInt=value=>value!==null&&value!==undefined&&String(value).trim()!==''&&Number.isFinite(Number(value))?Math.round(Number(value)):NaN;
  function readLinkPeekUsage(){
    const nowMs=Date.now();
    const today=new Date(nowMs).toISOString().slice(0,10);
    try{
      const saved=JSON.parse(storage.getItem(linkPeekUsageKey)||'null');
      const hasReset=Number.isFinite(saved?.resetAt)&&saved.resetAt>0;
      const activeWindow=saved&&(hasReset?nowMs<saved.resetAt:saved.day===today);
      if(activeWindow){
        const limit=Number.isFinite(saved.limit)&&saved.limit>0?Math.round(saved.limit):defaultLinkPeekLimit;
        const used=Number.isFinite(saved.used)&&saved.used>=0?Math.round(saved.used):0;
        return {day:today,used,limit,...(hasReset?{resetAt:saved.resetAt}:{})};
      }
    }catch{}
    return {day:today,used:0,limit:defaultLinkPeekLimit};
  }
  let linkPeekEditing=false,spotifyEditing=false;
  function updateLinkPeekUsage(){
    const usage=readLinkPeekUsage();
    const keySet=Boolean(prefs.linkPeekKey);
    if(!keySet)linkPeekEditing=false;
    const details=$('linkPeekApiDetails');
    if(details)details.dataset.connection=keySet?'connected':'disconnected';
    const summaryText=$('linkPeekStatusText');
    if(summaryText)summaryText.textContent=keySet?'Connected':'Not connected';
    const confirm=$('linkPeekApiStatus');
    if(confirm){
      confirm.dataset.state=keySet?'connected':'disconnected';
      confirm.textContent=keySet?'✓ LinkPeek API key saved and connected.':'';
    }
    const fields=$('linkPeekFields');
    if(fields)fields.hidden=keySet&&!linkPeekEditing;
    const editBtn=$('linkPeekEdit');
    if(editBtn){
      editBtn.hidden=!keySet;
      editBtn.textContent=linkPeekEditing?'Done':'Edit connection';
    }
    const steps=$('linkPeekSetupSteps');
    if(steps)steps.hidden=keySet;
    const status=$('linkPeekUsage');
    if(status){
      status.textContent=`API calls today: ${usage.used} / ${usage.limit} · GET /v1/preview (resets 00:00 UTC)`+(keySet?'':' · Add a key above to enable requests.');
    }
    return usage;
  }
  function recordLinkPeekUsage({increment=false,limit,remaining,reset}={}){
    const usage=readLinkPeekUsage();
    const parsedLimit=parseHeaderInt(limit),parsedRemaining=parseHeaderInt(remaining),parsedReset=parseHeaderInt(reset);
    if(Number.isFinite(parsedLimit)&&parsedLimit>0)usage.limit=parsedLimit;
    if(Number.isFinite(parsedReset)&&parsedReset>0){
      usage.resetAt=parsedReset<1e12?parsedReset*1000:parsedReset;
    }
    if(Number.isFinite(parsedRemaining)&&parsedRemaining>=0){
      usage.used=Math.max(0,usage.limit-parsedRemaining);
    }else if(increment){
      usage.used+=1;
    }
    try{storage.setItem(linkPeekUsageKey,JSON.stringify(usage));}catch{}
    return updateLinkPeekUsage();
  }
  const linkPeekInput=$('linkPeekKey'),linkPeekEditBtn=$('linkPeekEdit');
  if(linkPeekEditBtn){
    linkPeekEditBtn.onclick=()=>{
      linkPeekEditing=!linkPeekEditing;
      updateLinkPeekUsage();
      if(linkPeekEditing)linkPeekInput?.focus?.();
    };
  }
  if(linkPeekInput){
    linkPeekInput.value=prefs.linkPeekKey;
    const applyLinkPeekKey=event=>{
      const next=preferences({...prefs,linkPeekKey:event.target.value});
      const changed=next.linkPeekKey!==prefs.linkPeekKey;
      prefs=next;
      if(event.type==='change')linkPeekInput.value=prefs.linkPeekKey;
      if(event.type==='input'&&event.inputType&&event.inputType!=='insertFromPaste'&&prefs.linkPeekKey)linkPeekEditing=true;
      else if(event.type==='change'&&prefs.linkPeekKey)linkPeekEditing=false;
      if(changed){savePreferences();onSocialDisplayChange();}
      updateLinkPeekUsage();
    };
    linkPeekInput.oninput=applyLinkPeekKey;
    linkPeekInput.onchange=applyLinkPeekKey;
  }
  updateLinkPeekUsage();
  function updateSpotifyApiStatus(){
    const hasId=Boolean(prefs.spotifyClientId),hasSecret=Boolean(prefs.spotifyClientSecret);
    const ready=hasId&&hasSecret;
    if(!ready)spotifyEditing=false;
    const state=ready?'connected':(hasId||hasSecret)?'partial':'disconnected';
    const details=$('spotifyApiDetails');
    if(details)details.dataset.connection=state;
    const summaryText=$('spotifyStatusText');
    if(summaryText)summaryText.textContent=ready?'Connected':hasId?'Secret needed':hasSecret?'Client ID needed':'Not connected';
    const fields=$('spotifyFields');
    if(fields)fields.hidden=ready&&!spotifyEditing;
    const editBtn=$('spotifyEdit');
    if(editBtn){
      editBtn.hidden=!ready;
      editBtn.textContent=spotifyEditing?'Done':'Edit connection';
    }
    const steps=$('spotifySetupSteps');
    if(steps)steps.hidden=ready;
    const status=$('spotifyApiStatus');
    if(!status)return;
    status.dataset.state=state;
    status.textContent=ready
      ?'✓ Spotify API connected · song previews will open the album instead of auto-playing.'
      :hasId
        ?'Client ID saved · now paste your Client Secret below to finish connecting.'
        :hasSecret
          ?'Client Secret saved · now paste your Client ID above to finish connecting.'
          :'';
  }
  const spotifyEditBtn=$('spotifyEdit');
  if(spotifyEditBtn){
    spotifyEditBtn.onclick=()=>{
      spotifyEditing=!spotifyEditing;
      updateSpotifyApiStatus();
      if(spotifyEditing)$('spotifyClientId')?.focus?.();
    };
  }
  for(const [id,key] of [['spotifyClientId','spotifyClientId'],['spotifyClientSecret','spotifyClientSecret']]){
    const input=$(id);
    if(!input)continue;
    input.value=prefs[key];
    const applySpotifyField=event=>{
      const next=preferences({...prefs,[key]:event.target.value});
      const changed=next[key]!==prefs[key];
      prefs=next;
      if(event.type==='change')input.value=prefs[key];
      if(event.type==='input'&&event.inputType&&event.inputType!=='insertFromPaste'&&prefs.spotifyClientId&&prefs.spotifyClientSecret)spotifyEditing=true;
      else if(event.type==='change'&&prefs.spotifyClientId&&prefs.spotifyClientSecret)spotifyEditing=false;
      if(changed){savePreferences();onSocialDisplayChange();}
      updateSpotifyApiStatus();
    };
    input.oninput=applySpotifyField;
    input.onchange=applySpotifyField;
  }
  updateSpotifyApiStatus();
  const favoriteSwitch=$('favoriteFirst'),favoritePicker=$('favoriteFolder');
  let folderOptions=[];
  const favoriteFolder=()=>prefs.favoriteFirst?prefs.favoriteFolder:'';
  function applyFavoriteFolder(){
    favoriteSwitch.checked=prefs.favoriteFirst;
    favoritePicker.disabled=!prefs.favoriteFirst||!folderOptions.length;
    favoritePicker.value=folderOptions.some(row=>row.value===prefs.favoriteFolder)?prefs.favoriteFolder:'';
  }
  function updateFavoriteFolders(folders){
    if(folders.length===folderOptions.length&&folders.every((row,index)=>row.value===folderOptions[index].value&&row.label===folderOptions[index].label))return;
    folderOptions=folders;
    favoritePicker.replaceChildren(new Option('Choose a folder',''),...folders.map(row=>new Option(row.label,row.value)));
    applyFavoriteFolder();
  }
  function changeFavoriteFolder(change){
    const before=favoriteFolder();
    prefs=preferences({...prefs,...change});applyFavoriteFolder();savePreferences();
    if(before!==favoriteFolder())onFavoriteFolderChange();
  }
  favoriteSwitch.onchange=()=>changeFavoriteFolder({favoriteFirst:favoriteSwitch.checked});
  favoritePicker.onchange=()=>changeFavoriteFolder({favoriteFolder:favoritePicker.value});
  applyFavoriteFolder();
  const footer=$('readerActions');
  function applyArrowDirection(){
    const spatial=prefs.arrowDirection==='spatial';
    footer.dataset.arrowDirection=prefs.arrowDirection;
    $('arrows-swipe').checked=!spatial;
    $('arrows-spatial').checked=spatial;
    const first=$(spatial?'read':'share'),last=$(spatial?'share':'read');
    // Move the existing controls so keyboard order follows their visual order.
    if(footer.firstElementChild!==first){
      footer.prepend(first);
      footer.append(last);
    }
  }
  for(const direction of ['swipe','spatial'])$('arrows-'+direction).onchange=event=>{
    if(!event.target.checked||direction===prefs.arrowDirection)return;
    prefs=preferences({...prefs,arrowDirection:direction});
    applyArrowDirection();
    onArrowDirectionChange();
    savePreferences();
  };
  applyArrowDirection();
  $('pref-width').oninput=$('pref-width').onchange;
  dark.addEventListener('change',apply);apply();
  const cogOpenDelayMs=180;
  let settingsBackgroundScrollY=0,cogOpenTimer=null;
  const cogButtons=()=>[$('settingsButton'),$('resumeSettingsButton')].filter(Boolean);
  function setCogOpen(open){
    for(const button of cogButtons())button.classList?.toggle?.('cog-open',open);
  }
  function scrollSettingsToTop(){
    const dialog=$('settings');
    if(!dialog||!dialog.open)return;
    const reduced=typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
    const behavior=reduced?'auto':'smooth';
    if(typeof window!=='undefined'&&typeof window.scrollTo==='function')window.scrollTo({top:0,behavior});
    if((dialog.scrollTop||0)>0){
      if(typeof dialog.scrollTo==='function')dialog.scrollTo({top:0,behavior});
      else dialog.scrollTop=0;
    }
  }
  function openSettings({focus=true}={}){
    if(cogOpenTimer!==null){clearTimeout(cogOpenTimer);cogOpenTimer=null;}
    if(!$('settings')?.open&&typeof window!=='undefined')settingsBackgroundScrollY=Math.max(0,window.scrollY||0);
    setCogOpen(true);
    updateLinkPeekUsage();
    const dialog=$('settings');
    if(!dialog.open){
      if(typeof dialog.show==='function')dialog.show();
      else dialog.showModal?.();
    }
    if(typeof window!=='undefined')window.scrollTo?.(0,0);
    dialog.scrollTop=0;
    onOpen();
    if(focus)$('settingsTitle').focus({preventScroll:true});
  }
  function openSettingsWithCog(button){
    if($('settings')?.open)return;
    if(cogOpenTimer!==null){clearTimeout(cogOpenTimer);cogOpenTimer=null;}
    setCogOpen(true);
    button?.classList?.toggle?.('cog-open',true);
    const reduced=typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)')?.matches;
    if(reduced)openSettings();
    else cogOpenTimer=setTimeout(()=>{cogOpenTimer=null;openSettings();},cogOpenDelayMs);
  }
  $('settings')?.addEventListener?.('click',event=>{
    const dialog=$('settings');
    if(!dialog?.open)return;
    if(event.target?.closest?.('button,a,input,select,textarea,summary,label'))return;
    const header=event.target?.closest?.('.settings-header');
    if(header||(typeof event.clientY==='number'&&event.clientY<=56)){
      scrollSettingsToTop();
    }
  });
  $('settings')?.addEventListener?.('close',()=>{
    if(linkPeekEditing||spotifyEditing){linkPeekEditing=false;spotifyEditing=false;updateLinkPeekUsage();updateSpotifyApiStatus();}
    if(cogOpenTimer!==null){clearTimeout(cogOpenTimer);cogOpenTimer=null;}
    if(typeof window!=='undefined')window.scrollTo?.(0,settingsBackgroundScrollY);
    const closeCog=()=>setCogOpen(false);
    if(typeof requestAnimationFrame==='function')requestAnimationFrame(closeCog);
    else closeCog();
  });
  document.addEventListener?.('keydown',event=>{
    if(event.key==='Escape'&&$('settings')?.open){
      event.preventDefault?.();
      $('settings').close();
    }
  });
  $('settingsButton').onclick=()=>openSettingsWithCog($('settingsButton'));
  $('resumeSettingsButton').onclick=()=>openSettingsWithCog($('resumeSettingsButton'));
  $('closeSettings').onclick=()=>$('settings').close();
  $('retrySync').onclick=onRetry;
  if(backup){
    const {auth,getOfflineLimit,setOfflineLimit,getInstapaper,restoreInstapaper}=backup;
    const entry=$('backupCodeEntry'),field=$('settingsBackup'),status=$('backupStatus');
    const copy=$('copyBackup'),paste=$('restoreBackup'),restore=$('restorePastedBackup');
    function hideBackupCode(){entry.hidden=true;field.value='';restore.disabled=true;}
    function showBackupCode(value,readOnly){
      entry.hidden=false;field.value=value;field.readOnly=readOnly;
      restore.hidden=readOnly;restore.disabled=!value.trim();field.focus();
      if(readOnly)field.select();
    }
    field.oninput=()=>{restore.disabled=!field.value.trim();status.textContent='';};
    copy.onclick=async()=>{
      // Construct from explicit preferences, public client ID, and optional Instapaper settings.
      const instapaper=getInstapaper?.()||null;
      const code=backupPrefix+JSON.stringify({preferences:prefs,debug,offlineLimit:getOfflineLimit(),clientId:auth.getClientId(),...(instapaper?{instapaper}:{})});
      copy.disabled=paste.disabled=true;
      try{await navigator.clipboard.writeText(code);hideBackupCode();status.textContent='Settings backup copied.';}
      catch{
        showBackupCode(code,true);
        status.textContent='Copy the selected backup text.';
      }finally{copy.disabled=paste.disabled=false;}
    };
    function restoreBackupCode(code){
      let imported;
      let otherClient=false;
      try{
        imported=readBackup(code);
        if(imported.clientId){
          if(auth.hasSession())otherClient=imported.clientId!==auth.getClientId();
          else auth.setClientId(imported.clientId);
        }
      }catch(error){status.textContent=error.message;return;}
      const previousFavorite=favoriteFolder(),previousPreTriage=prefs.preTriage;
      prefs=imported.prefs;apply();applyArrowDirection();applyFavoriteFolder();onArrowDirectionChange();onNewsletterViewChange();onSocialDisplayChange();
      if(previousFavorite!==favoriteFolder())onFavoriteFolderChange();
      if(previousPreTriage!==prefs.preTriage)onPreTriageChange(prefs.preTriage);
      debug=imported.debug;$('debugTidyReturns').checked=debug.tidyEveryReturn;
      const preferencesSaved=savePreferences(),debugSaved=saveDebug(),offlineSaved=setOfflineLimit(imported.offlineLimit);
      if(imported.instapaper&&restoreInstapaper)restoreInstapaper(imported.instapaper);
      hideBackupCode();
      const messages=[preferencesSaved&&debugSaved&&offlineSaved?'Settings restored.':'Settings applied. Some changes could only be saved for this session.'];
      if(otherClient)messages.push('Disconnect the current NewsBlur account before restoring a different client ID.');
      else if(imported.clientId&&!auth.hasSession())messages.push('Your client ID is ready in Connect NewsBlur.');
      if(imported.instapaper&&restoreInstapaper)messages.push('Instapaper settings restored.');
      status.textContent=messages.join(' ');
    }
    paste.onclick=async()=>{
      copy.disabled=paste.disabled=true;
      let code;
      try{code=await navigator.clipboard.readText();}
      catch{
        showBackupCode(!entry.hidden&&!field.readOnly?field.value:'',false);
        status.textContent='Use your device’s Paste command in the backup code field.';
        return;
      }finally{copy.disabled=paste.disabled=false;}
      restoreBackupCode(code);
    };
    restore.onclick=()=>{
      if(paste.disabled||field.readOnly)return;
      restoreBackupCode(field.value);
      if(entry.hidden)paste.focus({preventScroll:true});
    };
  }
  let incompleteSince=null,syncIndicatorTimer=null;
  function connection(status){
    const {connected,issue,lastSync,syncing,pending=false}=status;
    const incomplete=connected&&(syncing||pending||!lastSync);
    if(incomplete)incompleteSince??=Date.now();
    else incompleteSince=null;
    if(syncIndicatorTimer!==null)clearTimeout(syncIndicatorTimer);
    syncIndicatorTimer=null;
    const remaining=incomplete?incompleteSince+syncGraceMs-Date.now():0;
    const overdue=incomplete&&remaining<=0;
    $('settingsButton').dataset.connection=!connected?'disconnected':issue||overdue?'issue':'connected';
    const newsBlur=$('newsBlurSettings');
    const newsBlurState=!connected?'disconnected':issue?'error':overdue?'issue':incomplete?'syncing':'connected';
    if(newsBlur)newsBlur.dataset.connection=newsBlurState;
    const newsBlurText=$('newsBlurStatusText');
    if(newsBlurText)newsBlurText.textContent=newsBlurState==='disconnected'?'Not connected':newsBlurState==='error'?'Sync failed':newsBlurState==='issue'?'Sync delayed':newsBlurState==='syncing'?'Syncing…':'Up to date';
    $('settingsButton').setAttribute('aria-label','Settings · '+(!connected?'NewsBlur not connected':issue?'NewsBlur connection issue':overdue?'NewsBlur sync incomplete':incomplete?'NewsBlur syncing':'NewsBlur connected'));
    $('loginStatus').textContent=connected?'Connected to NewsBlur':'Not connected · sample stories';
    $('syncStatus').textContent=issue||(overdue?'NewsBlur sync has been pending for 15 minutes or more.':syncing?'Checking for unread stories…':pending?'Changes are waiting to finish syncing with NewsBlur.':lastSync?'Last synced '+new Date(lastSync).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}):connected?'Waiting for first NewsBlur sync…':'');
    $('account').textContent=connected?'Disconnect NewsBlur':'Connect NewsBlur';
    $('retrySync').hidden=!connected;$('retrySync').disabled=syncing;
    if(incomplete&&!issue&&!overdue)syncIndicatorTimer=setTimeout(()=>connection(status),remaining);
  }
  const expandSocialEmbed=provider=>typeof prefs.socialEmbeds[provider]==='boolean'?prefs.socialEmbeds[provider]:prefs.expandSocial;
  const spotifyCredentials=()=>({clientId:prefs.spotifyClientId,clientSecret:prefs.spotifyClientSecret});
  return {open:openSettings,arrowDirection:()=>prefs.arrowDirection,newsletterView:()=>prefs.newsletterView,inlineVideos:()=>prefs.inlineVideos,preTriage:()=>prefs.preTriage,expandSocial:()=>prefs.expandSocial,expandSocialEmbed,linkPeekKey:()=>prefs.linkPeekKey,spotifyCredentials,recordLinkPeekUsage,updateLinkPeekUsage,favoriteFolder,updateFavoriteFolders,tidyEveryReturn:()=>debug.tidyEveryReturn,connection};
}
