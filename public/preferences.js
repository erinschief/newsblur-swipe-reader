export function preferences(value={}){
  const width=Number(value.width);
  return {width:value.width!==null&&value.width!==''&&Number.isFinite(width)?Math.max(0,Math.min(100,Math.round(width/5)*5)):65,palette:['green','lire'].includes(value.palette)?value.palette:'green',theme:['system','light','dark'].includes(value.theme)?value.theme:'system',font:['serif','sans'].includes(value.font)?value.font:'serif',size:[16,18,20,22,24].includes(Number(value.size))?Number(value.size):18,spacing:['comfortable','compact'].includes(value.spacing)?value.spacing:'comfortable',arrowDirection:value.arrowDirection==='spatial'?'spatial':'swipe'};
}
export function debugPreferences(value={}){return {tidyEveryReturn:value?.tidyEveryReturn===true};}
export function initSettings({storage,onRetry,onArrowDirectionChange=()=>{}}){
  const $=id=>document.getElementById(id);let saved;
  try{saved=JSON.parse(storage.getItem('fieldnotes.preferences')||'{}');}catch{saved={};}
  let prefs=preferences(saved);
  let debug;
  try{debug=debugPreferences(JSON.parse(storage.getItem('fieldnotes.debug')||'{}'));}catch{debug=debugPreferences();}
  $('debugTidyReturns').checked=debug.tidyEveryReturn;
  $('debugTidyReturns').onchange=event=>{
    debug=debugPreferences({tidyEveryReturn:event.target.checked});
    try{storage.setItem('fieldnotes.debug',JSON.stringify(debug));$('debugStatus').textContent='';}catch{$('debugStatus').textContent='Applied for this session; this browser could not save the debug setting.';}
  };
  const dark=matchMedia('(prefers-color-scheme: dark)');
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
    for(const key of ['palette','theme','font','size','spacing','width'])$('pref-'+key).value=String(prefs[key]);
  }
  function savePreferences(){
    try{
      storage.setItem('fieldnotes.preferences',JSON.stringify(prefs));
      $('preferenceStatus').textContent='';
    }catch{
      $('preferenceStatus').textContent='Changes apply now, but this browser could not save them.';
    }
  }
  for(const key of ['palette','theme','font','size','spacing','width'])$('pref-'+key).onchange=event=>{
    prefs=preferences({...prefs,[key]:event.target.value});apply();savePreferences();
  };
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
  const about=$('aboutPopover');
  function hideAbout(){about.hidden=true;$('aboutButton').setAttribute('aria-expanded','false');}
  $('aboutButton').onclick=()=>{about.hidden=!about.hidden;$('aboutButton').setAttribute('aria-expanded',String(!about.hidden));if(!about.hidden)window.dispatchEvent(new Event('fieldnotes:about-open'));};
  document.addEventListener('click',event=>{if(!about.hidden&&!about.contains(event.target)&&!$('aboutButton').contains(event.target))hideAbout();});
  document.addEventListener('keydown',event=>{if(event.key==='Escape')hideAbout();});
  $('settingsButton').onclick=()=>{hideAbout();$('settings').showModal();$('settingsTitle').focus({preventScroll:true});};
  $('closeSettings').onclick=()=>$('settings').close();
  $('retrySync').onclick=onRetry;
  return {arrowDirection:()=>prefs.arrowDirection,tidyEveryReturn:()=>debug.tidyEveryReturn,connection({connected,issue,lastSync,syncing,pending=false}){
    const incomplete=syncing||pending||!lastSync;
    const state=!connected?'disconnected':issue||incomplete?'issue':'connected';
    $('settingsButton').dataset.connection=state;
    $('settingsButton').setAttribute('aria-label','Settings · '+(!connected?'NewsBlur not connected':issue?'NewsBlur connection issue':incomplete?'NewsBlur sync incomplete':'NewsBlur connected'));
    $('loginStatus').textContent=connected?'Connected to NewsBlur':'Not connected · sample stories';
    $('syncStatus').textContent=issue|| (syncing?'Checking for unread stories…':pending?'Changes are waiting to finish syncing with NewsBlur.':lastSync?'Last synced '+new Date(lastSync).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}):connected?'Waiting for first NewsBlur sync…':'');
    $('account').textContent=connected?'Disconnect NewsBlur':'Connect NewsBlur';
    $('retrySync').hidden=!connected;$('retrySync').disabled=syncing;
  }};
}
