import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {debugPreferences} from '../public/preferences.js';

async function settings(storage,{dark=false,backup,clipboard,reducedMotion=false,initialScrollY=0}={}){
  const nodes=new Map(),get=id=>{
    if(!nodes.has(id)){
      const classes=new Set();
      nodes.set(id,{
        value:'',checked:false,dataset:{},scrollTop:0,listeners:{},
        focus(){this.focused=true;},select(){this.selected=true;},
        show(){this.open=true;this.shownNonModal=true;},
        showModal(){this.open=true;this.shownModal=true;},
        close(){this.open=false;this.listeners.close?.forEach(fn=>fn());},
        addEventListener(name,fn){(this.listeners[name] ||= []).push(fn);},
        scrollTo({top}){this.scrollTop=top;},
        setAttribute:()=>{},
        classList:{
          add:(...names)=>names.forEach(n=>classes.add(n)),
          remove:(...names)=>names.forEach(n=>classes.delete(n)),
          toggle:(name,force)=>{const on=force===undefined?!classes.has(name):Boolean(force);if(on)classes.add(name);else classes.delete(name);return on;},
          contains:name=>classes.has(name)
        }
      });
    }
    return nodes.get(id);
  };
  get('backupCodeEntry').hidden=true;
  const footer=get('readerActions');
  footer.children=[get('share'),get('footerHint'),get('read')];
  Object.defineProperty(footer,'firstElementChild',{get:()=>footer.children[0]});
  footer.prepend=node=>{footer.children=[node,...footer.children.filter(child=>child!==node)];};
  footer.append=node=>{footer.children=[...footer.children.filter(child=>child!==node),node];};
  let onAppearanceChange=()=>{};
  const media={matches:dark,addEventListener:(name,fn)=>{onAppearanceChange=fn;}};
  const chrome={setAttribute:(name,value)=>{chrome[name]=value;}};
  const properties={},timers=new Map();let now=1000,counter=0;
  const setTimeout=(callback,ms)=>{const id=++counter;timers.set(id,{callback,at:now+ms});return id;};
  const clearTimeout=id=>timers.delete(id);
  const advanceTime=ms=>{now+=ms;for(const [id,timer] of timers)if(timer.at<=now){timers.delete(id);timer.callback();}};
  class Clock extends Date{static now(){return now;}}
  const scrollCalls=[],page={scrollY:initialScrollY,scrollTo(x,y){const top=(x&&typeof x==='object')?x.top:y;scrollCalls.push(x&&typeof x==='object'?x:{top});page.scrollY=top;}};
  const matchMedia=query=>query==='(prefers-reduced-motion: reduce)'?{matches:reducedMotion}:media;
  const context={Date:Clock,setTimeout,clearTimeout,requestAnimationFrame:fn=>fn(),window:page,storage,backup,navigator:{clipboard},document:{getElementById:get,documentElement:{dataset:{},style:{setProperty:(name,value)=>{properties[name]=value;}}},querySelector:()=>chrome,addEventListener:()=>{}},matchMedia};
  const source=(await readFile(new URL('../public/preferences.js',import.meta.url),'utf8')).replace(/^export /gm,'');
  const api=vm.runInNewContext(source+'\ninitSettings({storage,onRetry:()=>{},backup})',context);
  return {api,get,page,scrollCalls,properties,advanceTime,root:context.document.documentElement,chrome,setDark:value=>{media.matches=value;onAppearanceChange();}};
}

test('debug override defaults off and persists only a boolean device preference',async()=>{
  for(const value of [undefined,null,{}, {tidyEveryReturn:'true'},{tidyEveryReturn:1}])assert.equal(debugPreferences(value).tidyEveryReturn,false);
  const saved=new Map(),storage={getItem:key=>saved.get(key)||null,setItem:(key,value)=>saved.set(key,value)};
  const first=await settings(storage);assert.equal(first.api.tidyEveryReturn(),false);assert.equal(first.get('debugTidyReturns').checked,false);
  first.get('debugTidyReturns').onchange({target:{checked:true}});assert.equal(first.api.tidyEveryReturn(),true);assert.deepEqual([...saved.keys()],['fieldnotes.debug']);assert.deepEqual(JSON.parse(saved.get('fieldnotes.debug')),{tidyEveryReturn:true});
  const reloaded=await settings(storage);assert.equal(reloaded.get('debugTidyReturns').checked,true);assert.equal(reloaded.api.tidyEveryReturn(),true);
  reloaded.get('debugTidyReturns').onchange({target:{checked:false}});assert.equal((await settings(storage)).api.tidyEveryReturn(),false);
});

test('blocked device storage still allows a session-only debug toggle and explains it',async()=>{
  const s=await settings({getItem:()=>{throw Error('blocked');},setItem:()=>{throw Error('blocked');}});
  s.get('debugTidyReturns').onchange({target:{checked:true}});assert.equal(s.api.tidyEveryReturn(),true);assert.match(s.get('debugStatus').textContent,/this session/);
});


test('Green is the default; both palettes honor system and explicit appearance and persist locally',async()=>{
  const saved=new Map(),storage={getItem:key=>saved.get(key)||null,setItem:(key,value)=>saved.set(key,value)};
  const s=await settings(storage);assert.equal(s.root.dataset.palette,'green');assert.equal(s.root.dataset.theme,'light');assert.equal(s.chrome.content,'#f6f3eb');
  s.setDark(true);assert.equal(s.root.dataset.theme,'dark');assert.equal(s.chrome.content,'#18221e');
  s.get('pref-palette').onchange({target:{value:'lire'}});assert.equal(s.root.dataset.palette,'lire');assert.equal(s.root.dataset.theme,'dark');assert.equal(s.chrome.content,'#1f1f1f');
  s.setDark(false);assert.equal(s.root.dataset.theme,'light');assert.equal(s.chrome.content,'#f6f4f4');
  s.get('pref-theme').onchange({target:{value:'dark'}});s.setDark(false);assert.equal(s.root.dataset.theme,'dark');assert.equal(s.get('themeSummary').textContent,'lire · Dark');
  const reloaded=await settings(storage);assert.equal(reloaded.root.dataset.palette,'lire');assert.equal(reloaded.root.dataset.theme,'dark');
  reloaded.get('pref-palette').onchange({target:{value:'green'}});assert.equal(reloaded.root.dataset.theme,'dark');assert.equal(reloaded.chrome.content,'#18221e');
  reloaded.get('pref-theme').onchange({target:{value:'light'}});reloaded.setDark(true);assert.equal(reloaded.root.dataset.theme,'light');
  assert.deepEqual([...saved.keys()],['fieldnotes.preferences']);
});
test('existing appearance choices migrate to Green and unavailable storage does not block palette changes',async()=>{
  const old=await settings({getItem:key=>key==='fieldnotes.preferences'?JSON.stringify({theme:'dark',font:'sans',size:22}):null,setItem:()=>{}});
  assert.equal(old.root.dataset.palette,'green');assert.equal(old.root.dataset.theme,'dark');assert.equal(old.get('pref-font').value,'sans');assert.equal(old.get('pref-size').value,'22');
  const s=await settings({getItem:()=>{throw Error('blocked');},setItem:()=>{throw Error('blocked');}});
  s.get('pref-palette').onchange({target:{value:'lire'}});assert.equal(s.root.dataset.palette,'lire');assert.match(s.get('preferenceStatus').textContent,/could not save/);
});

test('article width updates live, persists locally and applies equally after reload',async()=>{
  const saved=new Map(),storage={getItem:key=>saved.get(key)||null,setItem:(key,value)=>saved.set(key,value)};
  const s=await settings(storage);assert.equal(s.get('pref-width').value,'65');
  s.get('pref-width').oninput({target:{value:'100'}});assert.equal(s.properties['--reader-gutter'],'6px');assert.equal(s.properties['--reader-inset'],'12px');assert.equal(s.get('widthValue').textContent,'100%');
  const reload=await settings(storage);assert.equal(reload.get('pref-width').value,'100');assert.equal(reload.properties['--reader-inset'],'12px');
  reload.get('pref-width').oninput({target:{value:'0'}});assert.equal(reload.properties['--reader-gutter'],'18px');assert.equal(reload.properties['--reader-inset'],'26px');
});
test('both Settings buttons rotate cog, open non-modal dialog after 180ms, focus heading, and restore cog and scroll on close',async()=>{
  for(const id of ['settingsButton','resumeSettingsButton']){
    const s=await settings({getItem:()=>null,setItem:()=>{}},{initialScrollY:420});
    s.get(id).onclick();
    assert.equal(s.get('settingsButton').classList.contains('cog-open'),true);
    assert.equal(s.get('resumeSettingsButton').classList.contains('cog-open'),true);
    assert.notEqual(s.get('settings').open,true,'delays opening 180ms for cog rotation');
    s.advanceTime(180);
    assert.equal(s.get('settings').open,true);
    assert.equal(s.get('settings').shownNonModal,true);
    assert.equal(s.get('settingsTitle').focused,true);
    assert.equal(s.get('closeSettings').focused,undefined);
    assert.equal(s.page.scrollY,0);
    s.get('closeSettings').onclick();
    assert.equal(s.get('settings').open,false);
    assert.equal(s.page.scrollY,420);
    assert.equal(s.get('settingsButton').classList.contains('cog-open'),false);
    assert.equal(s.get('resumeSettingsButton').classList.contains('cog-open'),false);
  }
});

test('settings dot waits 15 minutes during a continuous sync and clears on completion',async()=>{
  const s=await settings({getItem:()=>null,setItem:()=>{}});
  const state=()=>s.get('settingsButton').dataset.connection;
  const grace=15*60*1000;
  s.api.connection({connected:false});
  assert.equal(state(),'disconnected');
  s.api.connection({connected:true,lastSync:0,syncing:true});
  assert.equal(state(),'connected');
  assert.match(s.get('syncStatus').textContent,/Checking for unread stories/);
  s.advanceTime(grace-1);
  s.api.connection({connected:true,lastSync:0,pending:true});
  assert.equal(state(),'connected');
  s.advanceTime(1);
  assert.equal(state(),'issue','the dot changes without a refresh when the wait reaches 15 minutes');
  assert.match(s.get('syncStatus').textContent,/15 minutes/);
  s.api.connection({connected:true,lastSync:1});
  assert.equal(state(),'connected');
  s.api.connection({connected:true,lastSync:1,syncing:true});
  s.advanceTime(grace-1);
  assert.equal(state(),'connected','a later sync gets a fresh grace period');
  s.api.connection({connected:true,lastSync:2});
  s.advanceTime(1);
  assert.equal(state(),'connected','a completed sync cancels its pending warning');
});

test('settings dot shows sync failures immediately and returns to red on disconnect',async()=>{
  const s=await settings({getItem:()=>null,setItem:()=>{}});
  const state=()=>s.get('settingsButton').dataset.connection;
  s.api.connection({connected:true,lastSync:1,syncing:true,issue:'Offline'});
  assert.equal(state(),'issue');
  assert.equal(s.get('syncStatus').textContent,'Offline');
  s.api.connection({connected:false});
  s.advanceTime(15*60*1000);
  assert.equal(state(),'disconnected');
});

test('arrow direction defaults to swipe and persists spatial placement with the original footer controls',async()=>{
  const saved=new Map(),storage={getItem:key=>saved.get(key)||null,setItem:(key,value)=>saved.set(key,value)};
  // A preference file saved before the arrow control was added.
  saved.set('fieldnotes.preferences',JSON.stringify({size:22}));
  const first=await settings(storage);
  assert.equal(first.api.arrowDirection(),'swipe');
  assert.equal(first.get('arrows-swipe').checked,true);
  const footer=first.get('readerActions');
  assert.deepEqual(footer.children,[first.get('share'),first.get('footerHint'),first.get('read')]);
  first.get('arrows-spatial').onchange({target:{checked:true}});
  assert.equal(footer.dataset.arrowDirection,'spatial');
  assert.deepEqual(footer.children,[first.get('read'),first.get('footerHint'),first.get('share')]);
  const reopened=await settings(storage);
  assert.equal(reopened.get('arrows-spatial').checked,true);
  assert.equal(reopened.get('readerActions').firstElementChild,reopened.get('read'));
  assert.equal(reopened.get('pref-size').value,'22');
  reopened.get('arrows-swipe').onchange({target:{checked:true}});
  assert.equal(reopened.get('readerActions').firstElementChild,reopened.get('share'));
});

test('clipboard backup round-trips settings and the public client ID without exposing a text field or session data',async()=>{
  const source=new Map([['fieldnotes.oauth.tokens','private-session'],['fieldnotes.readingPosition','private-reading-position']]);
  const store=map=>({getItem:key=>map.get(key)||null,setItem:(key,value)=>map.set(key,value)});
  let copied;
  const first=await settings(store(source),{
    clipboard:{writeText:async value=>{copied=value;}},
    backup:{auth:{getClientId:()=> 'public-client'},getOfflineLimit:()=> 'all'}
  });
  first.get('pref-palette').onchange({target:{value:'lire'}});
  first.get('arrows-spatial').onchange({target:{checked:true}});
  first.get('debugTidyReturns').onchange({target:{checked:true}});
  await first.get('copyBackup').onclick();
  assert.match(copied,/^ONDECK1:/);
  assert.doesNotMatch(copied,/private-session|private-reading-position|oauth.tokens/);
  const saved=new Map();let activeId='',offline='50';
  const restored=await settings(store(saved),{clipboard:{readText:async()=> '  '+copied+'\n'},backup:{
    auth:{getClientId:()=>activeId,hasSession:()=>false,setClientId:id=>{activeId=id;}},
    setOfflineLimit:value=>{offline=value;return true;}
  }});
  await restored.get('restoreBackup').onclick();
  assert.equal(restored.root.dataset.palette,'lire');
  assert.equal(restored.api.arrowDirection(),'spatial');
  assert.equal(restored.get('debugTidyReturns').checked,true);
  assert.equal(JSON.parse(saved.get('fieldnotes.preferences')).palette,'lire');
  assert.equal(JSON.parse(saved.get('fieldnotes.debug')).tidyEveryReturn,true);
  assert.equal(offline,'all');
  assert.equal(activeId,'public-client');
  assert.equal(restored.get('backupCodeEntry').hidden,true);
  assert.equal(restored.get('settingsBackup').value,'');
  assert.equal(restored.get('backupStatus').textContent,'Settings restored. Your client ID is ready in Connect NewsBlur.');
});

test('clipboard denial reveals manual entry and restoring a foreign public ID preserves an active session',async()=>{
  const s=await settings({getItem:()=>null,setItem:()=>{}},{backup:{
    auth:{hasSession:()=>true,getClientId:()=> 'existing-client',setClientId(){assert.fail('A connected account must be preserved');}},
    getOfflineLimit:()=> '50',setOfflineLimit:()=>true
  }});
  await s.get('copyBackup').onclick();
  const field=s.get('settingsBackup'),code=field.value;
  assert.equal(field.selected,true,'the backup stays available if clipboard access is blocked');
  assert.equal(s.get('backupCodeEntry').hidden,false);
  assert.equal(field.readOnly,true);
  await s.get('restoreBackup').onclick();
  assert.equal(field.readOnly,false);
  assert.equal(field.value,'');
  assert.equal(s.get('restorePastedBackup').disabled,true);
  field.value='ONDECK1:{';field.oninput();s.get('restorePastedBackup').onclick();
  assert.match(s.get('backupStatus').textContent,/complete On Deck/);
  assert.equal(s.root.dataset.palette,'green');
  field.value=code.replace('existing-client','other-client').replace('green','lire');
  field.oninput();s.get('restorePastedBackup').onclick();
  assert.equal(s.root.dataset.palette,'lire');
  assert.equal(s.get('backupCodeEntry').hidden,true);
  assert.match(s.get('backupStatus').textContent,/Disconnect the current NewsBlur account/);
});

test('Settings backup round-trips Instapaper relay URL, token, and folderId',async()=>{
  const mem=()=>{const map=new Map();return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)};};
  let copied='',restoredInstapaper=null;
  const instapaperData={relayUrl:'https://ondeck-instapaper-relay.example.workers.dev',token:'ip-secret-token',folderId:'42'};
  const exporter=await settings(mem(),{
    clipboard:{writeText:async text=>{copied=text;}},
    backup:{auth:{getClientId:()=>'',hasSession:()=>false,setClientId:()=>{}},getOfflineLimit:()=>'all',setOfflineLimit:()=>true,getInstapaper:()=>instapaperData}
  });
  await exporter.get('copyBackup').onclick();
  assert.ok(copied.startsWith('ONDECK1:'));
  assert.match(copied,/ondeck-instapaper-relay\.example\.workers\.dev/);
  assert.match(copied,/ip-secret-token/);

  const importer=await settings(mem(),{
    clipboard:{readText:async()=>copied},
    backup:{auth:{getClientId:()=>'',hasSession:()=>false,setClientId:()=>{}},getOfflineLimit:()=>'all',setOfflineLimit:()=>true,restoreInstapaper:data=>{restoredInstapaper=data;}}
  });
  await importer.get('restoreBackup').onclick();
  assert.deepEqual({...restoredInstapaper},instapaperData);
  assert.match(importer.get('backupStatus').textContent,/Instapaper settings restored\./);
});

test('connected account settings and Add Feed start collapsed while remaining settings stay expanded',async()=>{
  const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
  const settingsDialog=html.match(/<dialog id="settings"[\s\S]*?<\/dialog>/)?.[0]||'';
  assert.ok(settingsDialog,'settings dialog should exist');

  const newsBlurTag=settingsDialog.match(/<details id="newsBlurSettings"[^>]*>/)?.[0]||'';
  assert.ok(newsBlurTag,'NewsBlur settings should be a <details> section');
  assert.doesNotMatch(newsBlurTag,/\bopen\b/,'NewsBlur settings should start collapsed');

  const addFeedTag=settingsDialog.match(/<details id="addFeedSection"[^>]*>/)?.[0]||'';
  assert.ok(addFeedTag,'Add Feed should be a <details> subsection');
  assert.doesNotMatch(addFeedTag,/\bopen\b/,'Add Feed should start collapsed');

  const raindropTag=settingsDialog.match(/<details id="raindropSettings"[^>]*>/)?.[0]||'';
  assert.ok(raindropTag,'Raindrop settings should be a <details> section');
  assert.doesNotMatch(raindropTag,/\bopen\b/,'Raindrop settings should start collapsed');

  const newsBlurSection=settingsDialog.match(/<details id="newsBlurSettings"[\s\S]*?<\/details>/)?.[0]||'';
  assert.ok(newsBlurSection.includes('id="account"'),'NewsBlur settings should contain account controls');
  assert.ok(!newsBlurSection.includes('id="addFeedSection"'),'Add Feed should be broken out from NewsBlur settings');
  assert.ok(!newsBlurSection.includes('id="filterSummary"'),'training filter summary should be removed');
  assert.match(newsBlurSection,/<button id="retrySync"[^>]*>Sync and refresh<\/button>/);
  assert.ok(newsBlurSection.indexOf('id="retrySync"')<newsBlurSection.indexOf('id="account"'),'Disconnect button should sit below Sync and refresh');

  const raindropSection=settingsDialog.match(/<details id="raindropSettings"[\s\S]*?<\/details>/)?.[0]||'';
  assert.match(raindropSection,/<button id="raindropSync" type="button">Sync and refresh<\/button>/);
  assert.ok(raindropSection.indexOf('id="raindropSync"')<raindropSection.indexOf('id="raindropDisconnect"'));
  for(const removed of ['id="raindropRead"','id="raindropRefreshCollections"','id="raindropSaved"','id="raindropLibrary"','id="raindropBookmarks"']){
    assert.ok(!raindropSection.includes(removed),`Raindrop should omit ${removed}`);
  }

  assert.match(settingsDialog,/<h3 id="connectedAppsTitle">Connected Accounts<\/h3>/);

  const instapaperTag=settingsDialog.match(/<details id="instapaperSettings"[^>]*>/)?.[0]||'';
  assert.ok(instapaperTag,'Instapaper settings should be a <details> section');
  assert.doesNotMatch(instapaperTag,/\bopen\b/,'Instapaper settings should start collapsed');

  const instapaperSection=settingsDialog.match(/<details id="instapaperSettings"[\s\S]*?<\/details>/)?.[0]||'';
  assert.match(instapaperSection,/<label for="instapaperFolder">Folder to sync<\/label>/);
  assert.match(instapaperSection,/<select id="instapaperFolder"><option value="home">Inbox<\/option><\/select>/);
  assert.match(instapaperSection,/<button id="instapaperSync" type="button">Sync and refresh<\/button>/);

  const newsBlurIndex=settingsDialog.indexOf('id="newsBlurSettings"');
  const newsBlurCloseIndex=settingsDialog.indexOf('</details>',newsBlurIndex);
  const addFeedIndex=settingsDialog.indexOf('id="addFeedSection"');
  const instapaperIndex=settingsDialog.indexOf('id="instapaperSettings"');
  const raindropIndex=settingsDialog.indexOf('id="raindropSettings"');
  const appearanceIndex=settingsDialog.indexOf('<h3>Appearance</h3>');
  assert.ok(newsBlurIndex<newsBlurCloseIndex&&newsBlurCloseIndex<addFeedIndex&&addFeedIndex<instapaperIndex&&instapaperIndex<raindropIndex&&raindropIndex<appearanceIndex,'Add Feed should sit directly underneath NewsBlur, followed by Instapaper, Raindrop, and the remaining settings');

  for(const heading of ['Appearance','Reading layout','Social embeds','Reading order','Debug','Settings backup']){
    assert.match(settingsDialog,new RegExp(`<section class="settings-section"[^>]*>\\s*<h3[^>]*>${heading}<\\/h3>`));
  }
  assert.doesNotMatch(settingsDialog,/<h3>Offline reading<\/h3>/);
  assert.doesNotMatch(settingsDialog,/id="offlineLimit"/);

  const debugSection=settingsDialog.match(/<h3>Debug<\/h3>[\s\S]*?<\/section>/)?.[0]||'';
  for(const id of ['offlineStatus','offlineStorage','offlineStorageBreakdown','offlineStorage50Row','offlineStorage100Row','offlineStorage1000Row','accountStorageBreakdown','debugNewsBlurStats','debugInstapaperStats','debugRaindropStats']){
    assert.ok(debugSection.includes(`id="${id}"`),`Debug section should contain ${id}`);
  }

  assert.match(settingsDialog,/id="newsBlurSettings"[^>]*data-connection="disconnected"/);
  assert.match(settingsDialog,/id="raindropSettings"[^>]*data-connection="disconnected"/);
  assert.match(settingsDialog,/id="instapaperSettings"[^>]*data-connection="disconnected"/);
  assert.equal((settingsDialog.match(/class="account-status-dot"/g)||[]).length,5);
  assert.match(settingsDialog,/<div class="add-feed-actions">[\s\S]*?id="findFeedLink"[\s\S]*?id="pasteFeedUrl"[\s\S]*?<\/div>/);

  const selects=settingsDialog.match(/<select\b[^>]*>/g)||[];
  const wrappedSelects=settingsDialog.match(/<div class="move-feed-field">\s*<select\b[^>]*>/g)||[];
  assert.equal(selects.length,wrappedSelects.length,'every dropdown in Settings should use the .move-feed-field style');

  assert.match(settingsDialog,/<p id="lastUpdatedNote">Last updated <time id="lastUpdatedTime"/);
  assert.match(settingsDialog,/Made by erin with help from Codex and Gemini\./);
});

test('NewsBlur account section indicator reflects disconnected, syncing, connected, overdue, and failed states',async()=>{
  const s=await settings({getItem:()=>null,setItem:()=>{}});
  const status=()=>s.get('newsBlurSettings').dataset.connection;
  const label=()=>s.get('newsBlurStatusText').textContent;
  s.api.connection({connected:false});
  assert.equal(status(),'disconnected');assert.equal(label(),'Not connected');
  s.api.connection({connected:true,lastSync:0,syncing:true});
  assert.equal(status(),'syncing');assert.equal(label(),'Syncing…');
  s.advanceTime(15*60*1000);
  assert.equal(status(),'issue');assert.equal(label(),'Sync delayed');
  s.api.connection({connected:true,lastSync:1,syncing:false,issue:'Sync failed'});
  assert.equal(status(),'error');assert.equal(label(),'Sync failed');
  s.api.connection({connected:true,lastSync:2,syncing:false});
  assert.equal(status(),'connected');assert.equal(label(),'Up to date');
});

test('social embed toggles support universal and per-network expansion and migrate legacy minimizeInstagram',async()=>{
  const saved=new Map(),storage={getItem:key=>saved.get(key)||null,setItem:(key,value)=>saved.set(key,value)};
  const first=await settings(storage);
  assert.equal(first.api.expandSocial(),true);
  assert.equal(first.api.expandSocialEmbed('bluesky'),true);
  assert.equal(first.api.expandSocialEmbed('instagram'),true);
  assert.equal(first.get('expandSocial').checked,true);
  assert.equal(first.get('expandSocial').indeterminate,false);

  // Turning off one network keeps others expanded and marks universal switch indeterminate
  first.get('expandSocial-instagram').onchange({target:{checked:false}});
  assert.equal(first.api.expandSocialEmbed('instagram'),false);
  assert.equal(first.api.expandSocialEmbed('bluesky'),true);
  assert.equal(first.get('expandSocial').checked,false);
  assert.equal(first.get('expandSocial').indeterminate,true);

  // Universal toggle off collapses all networks
  first.get('expandSocial').onchange({target:{checked:false}});
  assert.equal(first.api.expandSocialEmbed('bluesky'),false);
  assert.equal(first.api.expandSocialEmbed('instagram'),false);
  assert.equal(first.get('expandSocial-bluesky').checked,false);

  const reloaded=await settings(storage);
  assert.equal(reloaded.api.expandSocialEmbed('bluesky'),false);
  assert.equal(reloaded.api.expandSocialEmbed('instagram'),false);

  // Legacy minimizeInstagram migrates cleanly to instagram=false while keeping other networks expanded
  const migrated=await settings({getItem:key=>key==='fieldnotes.preferences'?JSON.stringify({minimizeInstagram:true}):null,setItem:()=>{}});
  assert.equal(migrated.api.expandSocialEmbed('instagram'),false);
  assert.equal(migrated.api.expandSocialEmbed('bluesky'),true);

  // LinkPeek API key persists in preferences and is exported/restored with Settings backups
  const keyStore=new Map(),keyStorage={getItem:k=>keyStore.get(k)||null,setItem:(k,v)=>keyStore.set(k,v),removeItem:k=>keyStore.delete(k)};
  let copiedBackup='';
  const backupDeps={auth:{getClientId:()=>'',hasSession:()=>false,setClientId:()=>{}},getOfflineLimit:()=>'50',setOfflineLimit:()=>true};
  const withKey=await settings(keyStorage,{clipboard:{writeText:async text=>{copiedBackup=text;}},backup:backupDeps});
  assert.equal(withKey.api.linkPeekKey(),'');
  withKey.get('linkPeekKey').onchange({target:{value:'  lp_test_key_123  '}});
  assert.equal(withKey.api.linkPeekKey(),'lp_test_key_123');
  assert.equal(JSON.parse(keyStore.get('fieldnotes.preferences')).linkPeekKey,'lp_test_key_123');
  assert.equal((await settings(keyStorage)).api.linkPeekKey(),'lp_test_key_123');

  await withKey.get('copyBackup').onclick();
  assert.match(copiedBackup,/^ONDECK1:/);
  assert.equal(JSON.parse(copiedBackup.slice('ONDECK1:'.length)).preferences.linkPeekKey,'lp_test_key_123');

  const restoredStore=new Map(),restoredStorage={getItem:k=>restoredStore.get(k)||null,setItem:(k,v)=>restoredStore.set(k,v)};
  const restoredWithKey=await settings(restoredStorage,{clipboard:{readText:async()=>copiedBackup},backup:backupDeps});
  await restoredWithKey.get('restoreBackup').onclick();
  assert.equal(restoredWithKey.api.linkPeekKey(),'lp_test_key_123');
  assert.equal(restoredWithKey.get('linkPeekKey').value,'lp_test_key_123');
});

test('Add Feed puts confirmation after rename at the bottom and LinkPeek counter tracks calls and UTC/reset limits',async()=>{
  const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
  assert.match(html,/<details id="linkPeekApiDetails" class="social-preview-key"[^>]*>\s*<summary>[\s\S]*?LinkPeek API[\s\S]*?<\/summary>/);
  const addFeedSection=html.match(/<details id="addFeedSection"[\s\S]*?<\/details>/)?.[0]||'';
  const formEnd=addFeedSection.indexOf('</form>',addFeedSection.indexOf('id="addFeedForm"'));
  const renameEnd=addFeedSection.indexOf('</form>',addFeedSection.indexOf('id="renameAddedFeedForm"'));
  const statusPos=addFeedSection.indexOf('id="addFeedStatus"');
  assert.ok(formEnd>0&&renameEnd>formEnd&&statusPos>renameEnd,'Add Feed confirmation should sit after both Add Feed and Rename forms');

  const store=new Map(),storage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)};
  const fixedNow=Date.UTC(2026,11,15,23,50,0);
  const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,{value:'',checked:false,dataset:{},focus(){},select(){},show(){this.open=true;},showModal(){this.open=true;},setAttribute:()=>{},classList:{toggle:()=>{}}});return nodes.get(id);};
  const footer=get('readerActions');
  footer.children=[get('share'),get('footerHint'),get('read')];
  Object.defineProperty(footer,'firstElementChild',{get:()=>footer.children[0]});
  footer.prepend=n=>{footer.children=[n,...footer.children.filter(c=>c!==n)];};
  footer.append=n=>{footer.children=[...footer.children.filter(c=>c!==n),n];};
  let now=fixedNow;
  class Clock extends Date{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
  const context={Date:Clock,setTimeout:()=>1,clearTimeout:()=>{},storage,navigator:{},document:{getElementById:get,documentElement:{dataset:{},style:{setProperty:()=>{}}},querySelector:()=>({setAttribute:()=>{}}),addEventListener:()=>{}},matchMedia:()=>({matches:false,addEventListener:()=>{}})};
  const source=(await readFile(new URL('../public/preferences.js',import.meta.url),'utf8')).replace(/^export /gm,'');
  const api=vm.runInNewContext(source+'\ninitSettings({storage,onRetry:()=>{}})',context);

  assert.match(get('linkPeekUsage').textContent,/0 \/ 100 · GET \/v1\/preview.*Add a key above/);
  get('linkPeekKey').onchange({target:{value:'lp_live'}});
  assert.doesNotMatch(get('linkPeekUsage').textContent,/Add a key above/);
  api.recordLinkPeekUsage({increment:true});
  assert.match(get('linkPeekUsage').textContent,/1 \/ 100/);
  api.recordLinkPeekUsage({limit:100,remaining:null});
  api.recordLinkPeekUsage({limit:100,remaining:''});
  assert.match(get('linkPeekUsage').textContent,/1 \/ 100/,'missing or empty remaining headers must not reset usage to full quota');
  api.recordLinkPeekUsage({limit:100,remaining:93});
  assert.match(get('linkPeekUsage').textContent,/7 \/ 100/);
  now+=20*60*1000;
  api.updateLinkPeekUsage();
  assert.match(get('linkPeekUsage').textContent,/0 \/ 100/,'counter resets on new UTC day');
  const resetEpochSec=Math.floor((now+5*60*1000)/1000);
  api.recordLinkPeekUsage({limit:100,remaining:98,reset:resetEpochSec});
  assert.match(get('linkPeekUsage').textContent,/2 \/ 100/);
  now+=5*60*1000;
  api.updateLinkPeekUsage();
  assert.match(get('linkPeekUsage').textContent,/0 \/ 100/,'counter resets once X-RateLimit-Reset passes');
});

test('Settings opens in normal document flow, header taps scroll to top, and closing restores background scroll',async()=>{
  const s=await settings({getItem:()=>null,setItem:()=>{}},{reducedMotion:true,initialScrollY:640});
  const settingsDialog=s.get('settings');
  s.get('settingsButton').onclick();
  assert.equal(settingsDialog.open,true);
  assert.equal(settingsDialog.shownNonModal,true);
  assert.equal(settingsDialog.shownModal,undefined);
  assert.equal(s.page.scrollY,0,'opening Settings scrolls window to top for native iOS status-bar scroll-to-top');

  s.page.scrollY=480;
  settingsDialog.scrollTop=320;
  s.scrollCalls.length=0;
  settingsDialog.listeners.click.forEach(fn=>fn({clientY:24,target:{closest:sel=>sel==='.settings-header'?{}:null}}));
  assert.equal(s.page.scrollY,0,'tapping header scrolls window to top');
  assert.equal(settingsDialog.scrollTop,0,'tapping header also resets dialog scrollTop');
  assert.deepEqual(JSON.parse(JSON.stringify(s.scrollCalls)),[{top:0,behavior:'auto'}]);

  settingsDialog.close();
  assert.equal(settingsDialog.open,false);
  assert.equal(s.page.scrollY,640,'closing Settings restores background article scroll offset');
});


