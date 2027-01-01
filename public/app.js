import {bindTraining} from './training.js';
import {bindImageViewer} from './image-viewer.js';
import {createOfflineLibrary,collectOfflineWindow,OFFLINE_LIMIT,offlineLimit,cachedImageSizes,estimateSnapshotBytes,formatDownloadSuccess} from './offline.js';
import {api,configureAuth} from './newsblur.js';
import {createAuth} from './auth.js';
import {bindRaindrop} from './raindrop-settings.js';
import {bindInstapaper} from './instapaper-settings.js';
import {extractArticle,fetchArticle,raindropStory,raindropScopes,instapaperStory,instapaperScopes} from './article-reader.js';
import {swipeAway,pivotAt,tuckUnderDeck,cardFrame,scatterDeck,bindReturnTidy,riseStack,exitStack,scopeEntryTiming,scopeChangeTiming,scopeTitlePose,bindStackCount,createPreTriageOverlay,createPreTriageStore,relativeTimeLabel} from './motion.js';
import {deckLayout,paperTransform} from './deck.js';
import {bindFocusInput,bindSheetDismissal,bindSwipe,bindEdgeOpen,bindNativePickerHold,bindNativePickerOptions,bindSelectionDismissal,openingEdge,atArticleEnd,atArticleTop} from './gestures.js';
import {buildTextFragmentUrl,extractSelectionContext,isSelectionInside,positionSelectionPill,recenterPillLeft,selectionRect} from './selection-link.js';
import {threshold,excerpt,feedText,closingReadingPrompt,commitAction,emptyFeedState,readingTimeLabel,readingTimeMinutes,readingProgressLabel,articleAuthor,articleUrl,archiveArticleUrl,feedHomepage,newsletterSenderAddress,decodeStoryTitle,decodeHtmlEntities,articleImageKey,inlineEmojiText,isGeneratedArticleImage,isAuthorPortraitImage,flickrImage,isXkcdComicImage,isNewsletter,feedAddress,isExplicitFeedUrl,shortFeedUrl,formatFolderBreadcrumb,newsletterImageSource,articleImageCandidates,shortPostKind,blueskyDestination,untitledPostHeading} from './logic.js';
import {appendUnread,libraryOptions,feedFolderPaths,normalizeFeeds,unreadCount,sendToBottom,nextUnreadScope,prioritizeFolder,placeResumedStory} from './library.js';
import {eligibleStory,storyScore,readVisibleWindow,publicationDate,publicationLabel,storyDetailsSeparator} from './visibility.js';
import {saveUpdateResume,takeUpdateResume,saveReadingPosition,loadReadingPosition,clearReadingPosition,createScrollToTopTracker,createReadLaterBookmarkStore,findBookmarkGap,resolveBookmarkAnchor,createBookmarkMarker,snapScrollYToParagraphBreak} from './resume.js';
import {initSettings} from './preferences.js';
import {createUndoToast,restoreUndoQueue,createUnreadWrites,createReadWrites} from './undo.js';
const $=id=>document.getElementById(id),card=$('card'),content=$('cardContent'),paper=$('cardPaper'),stage=$('stage'),picker=$('picker'),status=$('status'),nextCard=$('nextCard'),nextContent=$('nextContent'),nextPaper=$('nextPaper');
const scopePickerOptions=bindNativePickerOptions(picker,()=>window.dispatchEvent(new Event('fieldnotes:idle')));
const updateStackCount=bindStackCount({document,number:$('count'),digits:$('countDigits'),caption:$('countLabel'),
  reducedMotion:()=>matchMedia('(prefers-reduced-motion: reduce)').matches});
const clearPointerFocus=bindFocusInput(document);
function readerStatus(message,announceOnly=false){status.classList.toggle('sr-only',announceOnly);status.textContent=message;}
const imageViewer=bindImageViewer({
  dialog:$('imageViewer'),image:$('viewerImage'),closeButton:$('closeImageViewer'),page:window,
  reducedMotion:()=>matchMedia('(prefers-reduced-motion: reduce)').matches
});
$('imageViewer').addEventListener('close',()=>window.dispatchEvent(new Event('fieldnotes:idle')));
const deviceStorage={getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value),removeItem:key=>localStorage.removeItem(key)};
let raindropSyncing=false,raindropRestored=false,raindropScopeKey='';
let instapaperSyncing=false,instapaperRestored=false,instapaperScopeKey='',pendingInstapaperArchive=null;
const instapaperArchiveWrites=(()=>{
  const entries=new Map();
  function start(record){
    const id=record.instapaperArchive.item.id;
    const entry={record,error:null,task:null,cancelled:false};
    entries.set(id,entry);
    instapaperSettings?.refresh?.();
    let request;
    try{request=Promise.resolve(instapaperSettings.service.archiveRemote(record.instapaperArchive));}
    catch(error){request=Promise.reject(error);}
    entry.task=request.then(()=>{
      if(entries.get(id)===entry){entries.delete(id);instapaperSettings?.refresh?.();window.dispatchEvent(new Event('fieldnotes:idle'));}
    },error=>{
      if(entries.get(id)===entry&&!entry.cancelled){
        entry.error=error;
        if(isInstapaperScope()){issue=error.message;readerStatus(issue);}
        instapaperSettings?.refresh?.();
        window.dispatchEvent(new Event('fieldnotes:idle'));
      }
    });
    return entry.task;
  }
  return {
    add:record=>entries.get(record.instapaperArchive.item.id)?.task||start(record),
    retry(){return Promise.all([...entries].filter(([,entry])=>entry.error&&!entry.cancelled).map(([,entry])=>start(entry.record)));},
    wait(){return Promise.all([...entries.values()].filter(entry=>!entry.cancelled).map(entry=>entry.task.catch(()=>{})));},
    clear(){for(const entry of entries.values())entry.cancelled=true;entries.clear();},
    get active(){return entries.size>0;},
    get pending(){return [...entries.values()].some(entry=>!entry.error&&!entry.cancelled);},
    get failed(){return [...entries.values()].some(entry=>entry.error&&!entry.cancelled);}
  };
})();
function commitPendingInstapaperArchive(record=pendingInstapaperArchive){
  if(!record||record.committed||!record.instapaperArchive)return;
  record.committed=true;
  if(pendingInstapaperArchive===record)pendingInstapaperArchive=null;
  instapaperArchiveWrites.add(record);
}
async function flushInstapaperArchives(){
  if(pendingInstapaperArchive)commitPendingInstapaperArchive();
  if(instapaperArchiveWrites.failed)await instapaperArchiveWrites.retry();
  if(instapaperArchiveWrites.active)await instapaperArchiveWrites.wait();
  if(instapaperArchiveWrites.failed)throw new Error('Could not archive a bookmark in Instapaper. Check your connection and retry.');
}
function clearInstapaperArchives(){
  if(pendingInstapaperArchive){pendingInstapaperArchive.committed=true;pendingInstapaperArchive=null;}
  instapaperArchiveWrites.clear();
}
const raindropSettings=bindRaindrop({document,storage:deviceStorage,onIdle:()=>window.dispatchEvent(new Event('fieldnotes:idle')),onChange:onRaindropChanged,onOpen:openRaindrop,canDownload:()=>!window.fieldnotesUpdate?.active,canSync:()=>!busy&&!gestureActive&&!raindropSyncing,page:window});
const instapaperSettings=bindInstapaper({document,storage:deviceStorage,onIdle:()=>window.dispatchEvent(new Event('fieldnotes:idle')),onChange:onInstapaperChanged,onBeforeSync:flushInstapaperArchives,onDisconnect:clearInstapaperArchives,canDownload:()=>!window.fieldnotesUpdate?.active,canSync:()=>!busy&&!gestureActive&&!instapaperSyncing&&!pendingInstapaperArchive&&!instapaperArchiveWrites.active,hasPendingArchive:()=>Boolean(pendingInstapaperArchive)||instapaperArchiveWrites.pending,hasArchiveError:()=>instapaperArchiveWrites.failed,page:window});
const auth=createAuth({storage:deviceStorage,baseUrl:new URL('./',location.href).href});
configureAuth(auth);
let demo=true,stories=[],feeds={},rawFolders=[],menu={folders:[],feeds:[],total:0};
let selected='all',scopeFeeds=[],busy=false,dragging=false,version=0,syncing=false,syncAgain=false,openingShuffle=false,syncTask=null,syncController=null;
let scanningMore=false,gestureActive=false,scopeChecked=false,returnTidy=null,undoToast=null,edgeAwaitingTap=false,navigationSaved=false,navigationInProgress=false,returningHome=false,edgeOpenTimer=null,edgeArticleUrl='';
let countHasBaseline=false;
let newsBlurPickerTask=null,lastNewsBlurMetadata=0,loadingNewsBlurCache=false;
let appUpdating=Boolean(window.fieldnotesUpdate?.active);const articleRequests=new Set(),warmedImages=new Set();
let trainingKeepHash=null,addingFeed=false,feedLinkOpen=false;
let offlineDownloading=false,offlineDownloadAgain=false,offlineScan=null,offlineScanError='',initialReconcile=true,imageTimer=null,imagePlan=0;
let imageSizes=new Map(),measuringImages=false,unreadRevision=0;
const scopeDialDragLimit=.8;
let scopeDial=null;
let completedScope=null,completionPull=0,completionTarget=null,completionDirection='up',scopePreview=null,scopePreviewToken=0,scopePreviewTop=0,pendingScopeEnter=null,scopeEntryAnimation=null,scopeExitAnimation=null,scopePreviewHideTimer=null,instapaperManualBaseline=null,instapaperBrowserReturnHash=null,instapaperSwitchTimer=null;
let deckPose=deckLayout(0),previewStory=null,pendingBody=null;
let issue='',lastSync=0,dx=0,dy=0,pullDistance=0,dragAxis='horizontal',frame=0,paperHeight=800,pullAnchor=0,topAnchor=0,horizontalAnchor=0,deckTurn=0;
let paintedCardY=0;
const prepared=new Map(),consumed=new Set(),deferred=new Set(),renderedBodies=new WeakMap(),readingBadges=new WeakMap(),fullTextButtons=new WeakMap();
const storyThumbnails=new WeakMap(),imageFeedBodies=new WeakMap(),comicAltText=new WeakMap(),linkPosts=new WeakMap(),newsletterButtons=new WeakMap();
const articleLeadRequests=new Map(),archivedPageRequests=new Map(),publisherHeadlines=new WeakMap(),publisherHeadlineChecks=new WeakMap(),authorPortraitCache=new WeakMap();
let allScopeStart=[];
const recentScopeStarts=new Map();
const updateStorage={getItem:key=>sessionStorage.getItem(key),setItem:(key,value)=>sessionStorage.setItem(key,value),removeItem:key=>sessionStorage.removeItem(key)};
const savedReadingPosition=loadReadingPosition(deviceStorage);
let resume=takeUpdateResume(updateStorage)||(savedReadingPosition&&{...savedReadingPosition,fromCheckpoint:true}),resumeScroll=null,preparing=0;
let liveReadingPosition=null,pendingReadingScroll=null,pendingBookmarkScrollHash=null,resumeBannerHash=null,coldTidyPending=true,coldTidyOpenedAt=document.visibilityState==='hidden'?null:Date.now();
const readLaterBookmarks=createReadLaterBookmarkStore(deviceStorage);
let resumedLaunchHash=null,resetShuffling=false,resetShuffleHold=false,resetShuffleTimer=null,readingCheckpointTimer=null,checkpointStory=null,checkpointBody,checkpointQueue='';
if(window.history&&'scrollRestoration' in window.history)window.history.scrollRestoration='manual';
const offline=createOfflineLibrary({limit:Infinity,onChange:()=>{
  updateOfflineStatus();updateConnection();window.dispatchEvent(new Event('fieldnotes:idle'));
  if(imageTimer===null)imageTimer=setTimeout(()=>{imageTimer=null;updateOfflineStorage();syncOfflineImages().then(updateOfflineStorage);},500);
}});
function storageAmount(bytes){
  const [scale,unit]=bytes>=1000000000?[1000000000,'GB']:bytes>=1000000?[1000000,'MB']:bytes>=1000?[1000,'KB']:[1,'B'];
  return (bytes/scale).toLocaleString(undefined,{maximumFractionDigits:1})+' '+unit;
}
function bookmarkAccountStats(state){
  if(!state?.connected)return {bytes:0,label:'Not connected'};
  if(!state.snapshot)return {bytes:0,label:'0 B · Not synced'};
  const items=Array.isArray(state.snapshot.items)?state.snapshot.items:[];
  const bytes=estimateSnapshotBytes(state.snapshot);
  let saved=0,failed=0;
  for(const item of items){
    if(item?.article?.content)saved++;
    else if(item?.articleFailed)failed++;
  }
  return {bytes,label:`${storageAmount(bytes)} · ${formatDownloadSuccess({saved,failed,total:items.length})}`};
}
function showOfflineStorage(){
  const {total,oldest50,oldest100,oldest1000}=offline.storageUsage(imageSizes);
  const count=offline.count,show50=count>=50,show100=count>=100,show1000=count>=1000;
  const ip=bookmarkAccountStats(instapaperState());
  const rd=bookmarkAccountStats(raindropState());
  const nbList=offline.list();
  let nbSaved=0,nbFailed=0;
  for(const story of nbList){
    if(story?.offlineReady)nbSaved++;
    else if(story?.textFailed)nbFailed++;
  }
  const nbUnread=Object.values(feeds).reduce((n,feed)=>n+unreadCount(feed),0);
  const nbStatus=nbList.length
    ?formatDownloadSuccess({saved:nbSaved,failed:nbFailed,total:nbList.length})
    :(syncing||Boolean(newsBlurPickerTask))?'Syncing…'
    :!(lastSync||lastNewsBlurMetadata)?'Not synced'
    :nbUnread===0?'All caught up (0)'
    :`${nbUnread} unread`;
  const nbLabel=!auth.hasSession()&&!nbList.length
    ?'Not connected'
    :`${storageAmount(total.bytes)} · ${nbStatus}`;
  $('offlineStorage').textContent='Estimated article storage: '+storageAmount(total.bytes+ip.bytes+rd.bytes);
  $('offlineStorageBreakdown').hidden=!show50;
  $('offlineStorage50Row').hidden=!show50;
  $('offlineStorage50').textContent=storageAmount(oldest50.bytes);
  $('offlineStorage100Row').hidden=!show100;
  $('offlineStorage100').textContent=storageAmount(oldest100.bytes);
  $('offlineStorage1000Row').hidden=!show1000;
  $('offlineStorage1000').textContent=storageAmount(oldest1000.bytes);
  if($('debugNewsBlurStats'))$('debugNewsBlurStats').textContent=nbLabel;
  if($('debugInstapaperStats'))$('debugInstapaperStats').textContent=ip.label;
  if($('debugRaindropStats'))$('debugRaindropStats').textContent=rd.label;
  $('offlineStorageNote').hidden=!total.unknownImages;
}
function updateOfflineStorage(){
  const count=offline.count,show50=count>=50,show100=count>=100,show1000=count>=1000;
  $('offlineStorageBreakdown').hidden=!show50;
  $('offlineStorage50Row').hidden=!show50;
  $('offlineStorage100Row').hidden=!show100;
  $('offlineStorage1000Row').hidden=!show1000;
  if(!$('settings').open)return;
  showOfflineStorage();
  if(measuringImages)return;
  measuringImages=true;
  cachedImageSizes(imageSizes).then(sizes=>{imageSizes=sizes;if($('settings').open)showOfflineStorage();}).catch(()=>{}).finally(()=>{measuringImages=false;});
}
const resumeSettingsButton=$('resumeSettingsButton');
const settingsHoldMs=550,settingsSpinMs=550,settingsSpinOpenMs=300,settingsHoldMoveTolerance=24;
const settingsHoldState=new Map();
function openAddFeedSettings(){
  refreshReaderViewport({relayout:false});
  dismissResumeBanner();
  if(!$('settings').open){
    if(settings.open)settings.open({focus:false});
    else $('settingsButton').onclick?.();
  }
  queueMicrotask(updateOfflineStorage);
  updateAddFeedFolders();
  updateAddFeed();
  $('newsBlurSettings').open=true;
  $('addFeedSection').open=true;
  $('addFeedSection').scrollIntoView?.({block:'start'});
  $('addFeedHeading')?.focus?.({preventScroll:true});
}
function clearSettingsHoldState(button,state){
  if(state.holdTimer!==null){clearTimeout(state.holdTimer);state.holdTimer=null;}
  state.start=null;state.pointerId=null;
  button?.classList?.remove('holding');
}
function cancelSettingsHold({clearSpin=false}={}){
  for(const [button,state] of settingsHoldState){
    clearSettingsHoldState(button,state);
    if(clearSpin){
      if(state.spinTimer!==null){clearTimeout(state.spinTimer);state.spinTimer=null;}
      if(state.openTimer!==null){clearTimeout(state.openTimer);state.openTimer=null;}
      button?.classList?.remove('spinning');
      state.triggered=false;
    }
  }
}
for(const button of [$('settingsButton'),resumeSettingsButton]){
  if(!button)continue;
  const state={holdTimer:null,spinTimer:null,openTimer:null,start:null,pointerId:null,triggered:false};
  settingsHoldState.set(button,state);
  button.addEventListener?.('pointerdown',event=>{
    if((event.button||0)>0||busy||gestureActive||appUpdating)return;
    clearSettingsHoldState(button,state);
    state.triggered=false;
    state.start={x:event.clientX||0,y:event.clientY||0};
    state.pointerId=event.pointerId??null;
    button.classList?.add('holding');
    state.holdTimer=setTimeout(()=>{
      state.holdTimer=null;state.start=null;state.pointerId=null;
      state.triggered=true;
      button.classList?.remove('holding');
      if(state.spinTimer!==null){clearTimeout(state.spinTimer);state.spinTimer=null;}
      if(state.openTimer!==null){clearTimeout(state.openTimer);state.openTimer=null;}
      button.classList?.remove('spinning');
      void button.offsetWidth;
      button.classList?.add('spinning');
      state.spinTimer=setTimeout(()=>{state.spinTimer=null;button.classList?.remove('spinning');},settingsSpinMs);
      const reduced=Boolean(matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
      if(reduced){
        openAddFeedSettings();
      }else{
        state.openTimer=setTimeout(()=>{state.openTimer=null;openAddFeedSettings();},settingsSpinOpenMs);
      }
    },settingsHoldMs);
  });
  button.addEventListener?.('pointermove',event=>{
    if(!state.start)return;
    if(state.pointerId!==null&&event.pointerId!==undefined&&event.pointerId!==state.pointerId)return;
    if(Math.hypot((event.clientX||0)-state.start.x,(event.clientY||0)-state.start.y)>settingsHoldMoveTolerance)clearSettingsHoldState(button,state);
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture']){
    button.addEventListener?.(type,()=>clearSettingsHoldState(button,state));
  }
  button.addEventListener?.('contextmenu',event=>event.preventDefault());
  button.addEventListener?.('click',event=>{
    if(state.triggered){
      state.triggered=false;
      event.preventDefault();
      event.stopImmediatePropagation?.();
      return;
    }
    refreshReaderViewport({relayout:false});
    queueMicrotask(updateOfflineStorage);
  },{capture:true});
}
function updateOfflineStatus(){
  const progress=!offline.enabled?'Offline article storage is unavailable in this browser.':
    !offline.limit?'Automatic downloads are off.':demo?'Connect to NewsBlur to download unread articles.':
    `${offline.ready} of ${offline.count} saved articles ready offline.${offlineScan?' Finding unread articles…':''}`;
  $('offlineStatus').textContent=[progress,offline.pending?`${offline.pending} read changes waiting to sync.`:'',offline.error||offlineScanError].filter(Boolean).join(' ');
}
async function syncOfflineImages(){
  const controller=navigator.serviceWorker?.controller;if(!controller||typeof MessageChannel==='undefined')return;
  const urls=offline.images();if(appUpdating&&urls.length)return;const channel=new MessageChannel(),plan=++imagePlan;
  const accepted=await new Promise(resolve=>{const timer=setTimeout(()=>{channel.port1.close();resolve(false);},3000);channel.port1.onmessage=()=>{clearTimeout(timer);channel.port1.close();resolve(true);};controller.postMessage({type:'ARTICLE_IMAGES',urls},[channel.port2]);});
  if(!accepted||plan!==imagePlan)return;
  const approved=new Set(urls);for(const url of warmedImages)if(!approved.has(url))warmedImages.delete(url);
  const pending=urls.filter(url=>!warmedImages.has(url));
  let index=0;await Promise.all([0,1].map(async()=>{while(index<pending.length&&plan===imagePlan&&!appUpdating&&navigator.onLine){const url=pending[index++];warmedImages.add(url);await new Promise(resolve=>{const image=new Image(),timer=setTimeout(()=>{warmedImages.delete(url);resolve();},10000);image.onload=()=>{clearTimeout(timer);resolve();};image.onerror=()=>{warmedImages.delete(url);clearTimeout(timer);resolve();};image.referrerPolicy='no-referrer';image.src=url;});}}));
}
function offlineImageUrls(s){
  const post=linkPost(s),email=newsletterBody(s),kind=shortPostKind(s,feeds[s.story_feed_id]),authors=storyAuthorNames(s);
  const coverUrls=(s.image_urls||[]).filter(url=>!isRejectedStoryCover(s,url))
    .map(url=>articleImageCandidates(url,s.story_permalink,s.secure_image_urls)[0]||url);
  const lead=s.leadImageVerified?s.leadImage:'';
  const urls=post||email||kind||isSubstackStory(s)?[]:[lead,...coverUrls].filter(Boolean)
    .filter(url=>!isStoryAuthorPortraitUrl(s,url,authors));
  const bodies=post?[[s.story_content,post.sourceUrl]]:[[storyBodyHtml(s,kind),s.story_permalink]];
  for(const [html,base] of bodies){
    if(!html)continue;
    const doc=new DOMParser().parseFromString(html,'text/html');
    if(kind||/bsky\.app/i.test(html))normalizePostMedia(doc,base,kind);
    cleanArticleControls(doc,base,email?newsletterView(s):undefined,authors);
    if(email)normalizeNewsletterImages(doc,base,s.secure_image_urls);
    else normalizeArticleImages(doc,base,s.secure_image_urls);
    for(const image of doc.querySelectorAll?.('img[src]')||[]){const url=webUrl(image.getAttribute('src'),base);if(url)urls.push(url.href);}
  }
  return [...new Set(urls)].filter(url=>{try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password&&
    !isGeneratedArticleImage(url)&&!isStoryAuthorPortraitUrl(s,url,authors);}catch{return false;}});
}

async function downloadOffline(){
  if(offlineDownloading){offlineDownloadAgain=true;return;}
  if(!offline.enabled||!offline.limit||appUpdating||!navigator.onLine||demo)return;
  offlineDownloading=true;
  const limit=offline.limit,seen=new Set(),pool=[];
  for(const story of [...stories,...offline.list()]){
    if(!story?.story_hash||seen.has(story.story_hash)||isBookmarkStory(story)||story.ephemeralDebug)continue;
    seen.add(story.story_hash);
    pool.push(story);
  }
  let index=0;
  try{
    await Promise.all([0,1].map(async()=>{
      while(index<pool.length&&!appUpdating&&navigator.onLine&&!demo&&limit===offline.limit){
        const story=pool[index++];
        if(!storyNeedsOfflineWork(story))continue;
        await prepare(story);
        if(appUpdating||!navigator.onLine||demo||limit!==offline.limit)break;
        await Promise.all([loadArticleLead(story),discoverPublisherHeadline(story)]);
      }
    }));
    await offline.commit();
  }catch(error){updateOfflineStatus();}
  finally{offlineDownloading=false;window.dispatchEvent(new Event('fieldnotes:idle'));if(offlineDownloadAgain){offlineDownloadAgain=false;queueMicrotask(downloadOffline);}}
}
let writeFlushTimer=null,writeFlushDelay=0;
function scheduleWriteFlushRetry(){
  if(writeFlushTimer!==null||demo||!offline.enabled||!offline.pending||!auth.hasSession())return;
  writeFlushDelay=Math.min(60000,writeFlushDelay?writeFlushDelay*2:2000);
  writeFlushTimer=setTimeout(()=>{writeFlushTimer=null;flushPendingWrites();},writeFlushDelay);
}
async function flushOfflineWrites(){
  if(!offline.pending)return;
  try{
    // A request that hangs while the network changes must not wedge the queue.
    await offline.flush(async(action,hash)=>{await api(action,{hash},(typeof AbortSignal!=='undefined'&&AbortSignal.timeout?{signal:AbortSignal.timeout(15000)}:{}));if(action==='read')consumed.add(hash);else consumed.delete(hash);});
    writeFlushDelay=0;
  }catch(error){scheduleWriteFlushRetry();throw error;}
}
// Saves reads and undos queued offline as soon as the connection is back. This
// runs independently of sync() so a hung or busy sync can never hold them back.
async function flushPendingWrites(){
  if(demo||appUpdating||!navigator.onLine||!offline.enabled||!offline.pending||!auth.hasSession())return false;
  const queued=offline.pending;
  try{await flushOfflineWrites();}catch{return false;}
  if(queued&&!offline.pending){
    if(issue.startsWith('Offline'))issue='';
    updateConnection();
    readerStatus('Back online · saved offline changes to NewsBlur.',true);
    if(!syncing&&!busy&&!gestureActive)sync();
  }
  return true;
}
function stopOfflineScan(){offlineScan?.abort();offlineScan=null;}
async function fillOffline({previous=[],startPage=1,revision=unreadRevision}={}){
  if(!offline.enabled||!offline.limit||offlineScan||appUpdating||demo||!navigator.onLine)return;
  const controller=new AbortController(),limit=offline.limit,ids=Object.keys(feeds).filter(id=>unreadCount(feeds[id])>0);
  const libraryFeeds=feeds,folders=rawFolders,startingRevision=unreadRevision;
  if(revision!==startingRevision){previous=[];startPage=1;}
  offlineScan=controller;offlineScanError='';updateOfflineStatus();
  try{
    for(;;){
      const result=ids.length?await collectOfflineWindow(page=>fetchScopePage(ids,page,controller.signal),
        {feeds:libraryFeeds,excluded:consumed,previous,startPage,limit,maxPages:4}):{stories:[],complete:true};
      if(controller.signal.aborted||appUpdating||demo||limit!==offline.limit)return;
      offline.reconcile(result.stories,{feeds,folders,excluded:consumed,complete:result.complete&&startingRevision===unreadRevision});
      downloadOffline();
      if(result.complete)return;
      previous=result.stories;startPage=result.nextPage;
    }
  }catch(error){if(!controller.signal.aborted&&error.name!=='AbortError')offlineScanError=error.message||'Could not finish downloading unread articles.';}
  finally{if(offlineScan===controller){offlineScan=null;updateOfflineStatus();}}
}
const readWrites=createReadWrites({
  send:hash=>{
    if(!(offline.enabled&&offline.pending)&&!unreadWrites.active)return api('read',{hash});
    return (async()=>{
      if(offline.enabled&&offline.pending)await offline.beforeRead(hash);
      const waitedUnread=unreadWrites.active?await unreadWrites.beforeRead(hash):false;
      try{
        const result=await api('read',{hash});
        if(waitedUnread)unreadWrites.readSucceeded(hash);
        return result;
      }catch(error){
        if(waitedUnread)unreadWrites.readFailed(hash);
        throw error;
      }
    })();
  },
  onError:error=>{
    noteIssue(new Error('Marked read on this device, but NewsBlur has not saved it: '+error.message+' Retry in Settings.'));
    readerStatus(issue);
  },
  onChange:()=>{
    if(!readWrites.active&&!unreadWrites.active&&issue.startsWith('Marked read on this device'))issue='';
    updateConnection();
    window.dispatchEvent(new Event('fieldnotes:idle'));
    if(!readWrites.active&&!unreadWrites.active&&!demo&&!busy&&syncAgain){syncAgain=false;sync();}
  }
});
const unreadWrites=createUnreadWrites({send:async hash=>{if(readWrites.active)await readWrites.beforeUnread(hash);if(offline.enabled){await offline.commit();await flushOfflineWrites();return;}return api('unread',{hash});},
  onError:error=>{noteIssue(new Error('Undo is applied on this device, but NewsBlur has not saved it: '+error.message+' Retry in Settings.'));readerStatus(issue);},
  onChange:()=>{if(!unreadWrites.active&&status.textContent==='Action undone · syncing with NewsBlur…')readerStatus('Action undone · saved to NewsBlur.',true);updateConnection();window.dispatchEvent(new Event('fieldnotes:idle'));if(!unreadWrites.active&&!readWrites.active&&!demo&&!busy)sync();}
});
function retryUnread(){flushPendingWrites().catch(()=>{});if(!readWrites.active&&!unreadWrites.active&&!unfollowWrites.active)return sync();return Promise.all([readWrites.retry(),unreadWrites.retry(),unfollowWrites.retry()]);}
let pendingUnfollow=null;
const unfollowWrites=(()=>{
  const entries=new Map();
  function start(record){
    const key=record.feedId;
    const entry={record,error:null,task:null,cancelled:false};entries.set(key,entry);
    let request;
    try{
      request=(async()=>{
        if(record.storyHash){
          const hash=record.storyHash;
          await api('read',{hash}).then(()=>{record.storyHash='';},()=>{});
        }
        while(record.folders.length){
          const folder=record.folders[0];
          await api('delete-feed',{feed:record.feedId,folder});
          record.folders.shift();
        }
      })();
    }catch(error){request=Promise.reject(error);}
    entry.task=request.then(()=>{
      if(entries.get(key)===entry){entries.delete(key);onUnfollowChange();}
    },error=>{
      if(entries.get(key)===entry&&!entry.cancelled){
        entry.error=error;
        noteIssue(new Error('Unfollowed locally, but NewsBlur has not saved it: '+error.message+' Retry in Settings.'));
        readerStatus(issue);
        onUnfollowChange();
      }
    });
    return entry.task;
  }
  function onUnfollowChange(){
    if(!unfollowWrites.active&&!readWrites.active&&!unreadWrites.active&&issue.startsWith('Unfollowed locally'))issue='';
    updateConnection();
    window.dispatchEvent(new Event('fieldnotes:idle'));
    if(!unfollowWrites.active&&!readWrites.active&&!unreadWrites.active&&!demo&&!busy)sync();
  }
  return {
    add:record=>entries.get(record.feedId)?.task||start(record),
    retry(){return Promise.all([...entries].filter(([,entry])=>entry.error&&!entry.cancelled).map(([,entry])=>start(entry.record)));},
    clear(){for(const entry of entries.values())entry.cancelled=true;entries.clear();},
    get active(){return entries.size>0;},
    get failed(){return [...entries.values()].some(entry=>entry.error);}
  };
})();
function commitPendingUnfollow(record=pendingUnfollow){
  if(!record||record.committed)return;
  record.committed=true;
  if(pendingUnfollow===record)pendingUnfollow=null;
  unfollowWrites.add(record);
}
const preTriageStore=createPreTriageStore(deviceStorage);
let preTriageOverlay=null,preTriageAway=false,preTriageLeftAt=0,preTriageCheckToken=0,preTriageChecking=false,preTriageColdPending=true;
function markStoryTriaged(story){
  if(!story||isBookmarkStory(story)||demo||!story.story_hash)return false;
  story.triaged=true;
  for(const pool of [stories,allScopeStart]){
    for(const item of pool||[]){
      if(item?.story_hash===story.story_hash)item.triaged=true;
    }
  }
  preTriageStore.markTriaged([story]);
  return true;
}
function allKnownNewsBlurHashes(){
  const hashes=new Set(consumed);
  if(!isBookmarkScope()&&!demo)for(const story of stories)if(story?.story_hash)hashes.add(story.story_hash);
  for(const story of allScopeStart)if(story?.story_hash)hashes.add(story.story_hash);
  if(offline.enabled)for(const story of offline.list())if(story?.story_hash)hashes.add(story.story_hash);
  return [...hashes];
}
function handlePreTriageToggle(enabled){
  if(enabled){
    // Seed with all currently known unread items so retroactive backlog never appears in pre-triage.
    if(!demo&&auth.hasSession())preTriageStore.seed(allKnownNewsBlurHashes());
  }else if(preTriageOverlay?.active){
    preTriageOverlay.cancel();
  }
}
const settings=initSettings({storage:deviceStorage,onRetry:retryUnread,onOpen:updateOfflineStorage,onArrowDirectionChange:updateCompletionLabels,
  onNewsletterViewChange:refreshNewsletterView,onSocialDisplayChange:refreshSocialEmbeds,onFavoriteFolderChange:changeFavoriteReadingOrder,
  onPreTriageChange:handlePreTriageToggle,
  backup:{auth,getOfflineLimit:()=>'all',setOfflineLimit:()=>true,getInstapaper:()=>instapaperSettings.exportBackup?.()||null,restoreInstapaper:data=>instapaperSettings.restoreBackup?.(data)}});
bindNativePickerHold($('favoriteFolder'));
const training=bindTraining({document,request:api,canSave:()=>!demo&&auth.hasSession(),onSaved:refreshTrainedFeed,
  reducedMotion:()=>matchMedia('(prefers-reduced-motion: reduce)').matches});
$('training').addEventListener('close',()=>window.dispatchEvent(new Event('fieldnotes:idle')));

const moveDialog=$('moveFeed'),moveFolder=$('moveFeedFolder'),moveStatus=$('moveFeedStatus'),unfollowButton=$('unfollowFeed');
let movingFeed=null,movingStoryHash='',moveSaving=false,unfollowConfirming=false;
function resetUnfollowConfirm(){
  unfollowConfirming=false;
  unfollowButton.textContent='Unfollow feed';
  delete unfollowButton.dataset.confirming;
}
moveDialog.addEventListener?.('click',event=>{
  if(!event.target?.closest?.('#unfollowFeed'))resetUnfollowConfirm();
});
const moveSheet=bindSheetDismissal({dialog:moveDialog,requestClose:requestMoveClose,close:closeMoveFeed,
  canDrag:()=>movingFeed&&!moveSaving,reducedMotion:()=>matchMedia('(prefers-reduced-motion: reduce)').matches});
bindNativePickerHold(moveFolder);
$('closeMoveFeed').onclick=()=>requestMoveClose();
moveDialog.addEventListener('close',()=>{
  if(!moveDialog.open&&movingFeed)closeMoveFeed();
  window.dispatchEvent(new Event('fieldnotes:idle'));
});
function closeMoveFeed(){
  resetUnfollowConfirm();
  movingFeed=null;movingStoryHash='';
  if(moveDialog.open)moveDialog.close();
  moveSheet.reset();
}
function requestMoveClose(offset=0){
  if(movingFeed&&!moveSaving)moveSheet.dismiss(offset);
}
function folderChoices(){
  return libraryOptions(rawFolders,feeds,{includeEmpty:true}).folders;
}
const folderIndent=depth=>'\u00a0\u00a0\u00a0'.repeat(depth);
function fillFolderPicker(select,rootLabel,folders=folderChoices()){
  select.replaceChildren(new Option(rootLabel,'[]'));
  for(const folder of folders){
    const key=folder.value.slice('folder:'.length);
    select.append(new Option(folderIndent(folder.depth)+folder.title,key));
  }
}
function setMoveChoices(){
  const paths=feedFolderPaths(rawFolders,movingFeed);
  fillFolderPicker(moveFolder,'No folder');
  if(paths.length>1){
    const prompt=new Option('Choose a folder','');prompt.disabled=true;
    moveFolder.prepend(prompt);moveFolder.value='';
  }else moveFolder.value=JSON.stringify(paths[0]||[]);
}
function openMoveFeed(story){
  if(!moveDialog.showModal||moveDialog.open||movingFeed)return;
  resetUnfollowConfirm();
  movingFeed=String(story.story_feed_id);
  movingStoryHash=story.story_hash||'';
  $('moveFeedName').textContent=feeds[movingFeed]?.feed_title||story.publisher||'NewsBlur';
  setMoveChoices();
  moveFolder.disabled=demo;
  unfollowButton.disabled=demo;
  moveStatus.textContent=demo?'Connect NewsBlur in Settings to move feeds.':'';
  refreshReaderViewport({relayout:false});
  moveDialog.showModal();
  $('moveFeedTitle').focus({preventScroll:true});
}
moveFolder.onchange=async()=>{
  resetUnfollowConfirm();
  if(!movingFeed||!moveFolder.value||demo||moveSaving||moveSheet.leaving)return;
  const feed=movingFeed,key=moveFolder.value,from=feedFolderPaths(rawFolders,feed),to=JSON.parse(key);
  if(from.length===1&&JSON.stringify(from[0])===key)return;
  moveSaving=true;moveFolder.disabled=true;unfollowButton.disabled=true;
  moveDialog.dataset.pending='save';moveStatus.textContent='Moving feed…';
  try{
    if(!navigator.onLine)throw new Error('Reconnect to move this feed.');
    if(key!=='[]'&&!folderChoices().some(folder=>folder.value==='folder:'+key))throw new Error('That folder has changed. Choose it again.');
    const result=await api('move-feed',{feed,from,to});
    if(movingFeed!==feed)return;
    const paths=Array.isArray(result.folders)?feedFolderPaths(result.folders,feed):[];
    if(paths.length!==1||JSON.stringify(paths[0])!==key)throw new Error('NewsBlur did not confirm the move. Check the folder and try again.');
    closeMoveFeed();
    applyMovedFolders(result.folders);
  }catch(error){
    if(movingFeed===feed){
      setMoveChoices();
      moveStatus.textContent=error.message;
      if(navigator.onLine)sync().then(()=>{if(movingFeed===feed&&!moveSaving)setMoveChoices();});
    }
  }finally{
    moveSaving=false;moveFolder.disabled=demo;unfollowButton.disabled=demo;delete moveDialog.dataset.pending;
  }
};
function removeFeedFromFolders(nodes,feedId){
  const target=String(feedId);
  if(!Array.isArray(nodes))return [];
  const next=[];
  for(const item of nodes){
    if(item&&typeof item==='object'&&!Array.isArray(item)){
      const updated={};
      for(const [name,children] of Object.entries(item))updated[name]=removeFeedFromFolders(children,target);
      next.push(updated);
    }else if(String(item)!==target)next.push(item);
  }
  return next;
}
unfollowButton.onclick=async()=>{
  if(!movingFeed||demo||moveSaving||moveSheet.leaving)return;
  if(!navigator.onLine){resetUnfollowConfirm();moveStatus.textContent='Reconnect to unfollow this feed.';return;}
  if(!unfollowConfirming){
    unfollowConfirming=true;
    unfollowButton.textContent='Tap again to confirm';
    unfollowButton.dataset.confirming='true';
    moveStatus.textContent='';
    return;
  }
  if(pendingUnfollow)commitPendingUnfollow();
  const feed=movingFeed,storyHash=movingStoryHash,feedName=feeds[feed]?.feed_title||$('moveFeedName').textContent||'feed';
  const paths=feedFolderPaths(rawFolders,feed);
  const folders=paths.length?[...new Set(paths.map(path=>path.at(-1)||''))]:[''];
  const currentStory=stories[0]?.story_hash===storyHash&&String(stories[0]?.story_feed_id)===feed?stories[0]:null;
  const unfollowRecord={
    type:'unfollow',
    title:'Unfollowed feed',
    feedId:feed,
    feedName,
    feedEntry:feeds[feed]?structuredClone(feeds[feed]):undefined,
    folders,
    rawFolders:structuredClone(rawFolders),
    stories:stories.slice(),
    allScopeStart:allScopeStart.slice(),
    consumed:new Set(consumed),
    deferred:new Set(deferred),
    selected,
    scopeFeeds:scopeFeeds.slice(),
    deckTurn,
    scrollY:window.scrollY,
    demo,
    story:currentStory,
    storyHash:currentStory?storyHash:'',
    nodes:Array.from(content.childNodes||content.children),
    offlineStories:offline.list().filter(item=>String(item.story_feed_id)===feed),
    committed:false
  };
  closeMoveFeed();
  if(unfollowRecord.story&&eligibleStory(unfollowRecord.story,feeds)){
    await act('read',0,{refill:false,localOnly:true,showUndo:false});
  }
  version++;syncAgain=false;syncController?.abort();stopOfflineScan();scanningMore=false;
  delete feeds[feed];
  rawFolders=removeFeedFromFolders(rawFolders,feed);
  recentScopeStarts.clear();
  allScopeStart=allScopeStart.filter(story=>String(story.story_feed_id)!==feed);
  scopePreviewToken++;scopePreview=null;$('scopePreview').hidden=true;
  for(const story of stories)if(String(story.story_feed_id)===feed)prepared.delete(story.story_hash);
  stories=stories.filter(story=>String(story.story_feed_id)!==feed);
  if(selected==='feed:'+feed){selected='all';scopeFeeds=[];completedScope=null;}
  else if(selected.startsWith('folder:')){
    scopeFeeds=folderChoices().find(folder=>folder.value===selected)?.feeds||[];
  }
  stories=appendUnread(stories,localScopeStart(selected,selected==='all'?Object.keys(feeds):scopeFeeds),consumed,deferred);
  offline.reconcile([],{feeds,folders:rawFolders,excluded:consumed,complete:false});
  options();
  if((stories[0]?.story_hash||'')!==card.dataset.storyHash||!stories.length){
    scrollReaderTo(0);render();
  }else applyDeck();
  pendingUnfollow=unfollowRecord;
  undoToast.show(unfollowRecord);
  readerStatus('Unfollowed '+feedName+'.',true);
};
function applyMovedFolders(folders){
  version++;syncAgain=false;syncController?.abort();stopOfflineScan();
  rawFolders=folders;recentScopeStarts.clear();scanningMore=false;
  scopePreviewToken++;scopePreview=null;$('scopePreview').hidden=true;
  if(selected.startsWith('folder:')){
    const previous=scopeFeeds;
    scopeFeeds=folderChoices().find(folder=>folder.value===selected)?.feeds||[];
    if(previous.length!==scopeFeeds.length||previous.some(id=>!scopeFeeds.includes(id))){
      undoToast.clear(false);
      stories=stories.filter(story=>scopeFeeds.includes(String(story.story_feed_id)));
      stories=appendUnread(stories,localScopeStart(selected,scopeFeeds),consumed,deferred);
    }
  }
  offline.reconcile([],{feeds,folders,excluded:consumed,complete:false});
  options();
  if((stories[0]?.story_hash||'')!==card.dataset.storyHash){
    scrollReaderTo(0);render();
  }else applyDeck();
  sync();
}

const editFeedDialog=$('editFeed'),editFeedInput=$('editFeedTitle'),editFeedStatus=$('editFeedStatus'),emailSuffix=' 📧';
const appendFeedEmail=$('appendFeedEmail'),saveFeedTitle=$('saveFeedTitle');
let editingFeed=null,feedTitleSaving=false,placeFeedCaretAtEnd=false;
const editFeedSheet=bindSheetDismissal({dialog:editFeedDialog,requestClose:requestEditFeedClose,close:closeEditFeed,
  canDrag:()=>editingFeed&&!feedTitleSaving,reducedMotion:()=>matchMedia('(prefers-reduced-motion: reduce)').matches});
function closeEditFeed(){
  editingFeed=null;
  if(editFeedDialog.open)editFeedDialog.close();
  editFeedSheet.reset();
}
function requestEditFeedClose(offset=0){
  if(editingFeed&&!feedTitleSaving)editFeedSheet.dismiss(offset);
}
function updateEditFeedControls(){
  const title=editFeedInput.value.trim(),disabled=!editingFeed||demo||feedTitleSaving;
  editFeedInput.disabled=disabled;
  appendFeedEmail.disabled=disabled||!title||title.endsWith('📧')||title.length+emailSuffix.length>255;
  saveFeedTitle.disabled=disabled||!title||title.length>255||title===editingFeed?.title;
}
function openEditFeed(story){
  if(!editFeedDialog.showModal||editFeedDialog.open||editingFeed)return;
  const id=String(story.story_feed_id),title=feeds[id]?.feed_title||story.publisher||'';
  editingFeed={id,title};
  editFeedInput.value=title;
  editFeedStatus.textContent=demo?'Connect NewsBlur in Settings to edit feed titles.':'';
  updateEditFeedControls();
  refreshReaderViewport({relayout:false});
  editFeedDialog.showModal();
  $('editFeedHeading').focus({preventScroll:true});
}
function feedCaretAtEnd(){
  const end=editFeedInput.value.length;
  editFeedInput.setSelectionRange(end,end);
}
editFeedInput.onfocus=feedCaretAtEnd;
editFeedInput.onpointerdown=()=>{placeFeedCaretAtEnd=document.activeElement!==editFeedInput;};
editFeedInput.onclick=()=>{if(placeFeedCaretAtEnd)feedCaretAtEnd();placeFeedCaretAtEnd=false;};
editFeedInput.oninput=()=>{editFeedStatus.textContent='';updateEditFeedControls();};
appendFeedEmail.onclick=()=>{
  if(appendFeedEmail.disabled)return;
  editFeedInput.value=editFeedInput.value.trimEnd()+emailSuffix;
  feedCaretAtEnd();editFeedInput.oninput();
};
$('closeEditFeed').onclick=()=>requestEditFeedClose();
editFeedDialog.addEventListener('close',()=>{
  if(!editFeedDialog.open&&editingFeed)closeEditFeed();
  window.dispatchEvent(new Event('fieldnotes:idle'));
});
async function saveNewsBlurFeedTitle(id,title){
  if(!navigator.onLine)throw new Error('Reconnect to save this feed title.');
  const result=await api('rename-feed',{feed:id,title});
  if(result.code!==1)throw new Error('NewsBlur did not confirm the new title. Try again.');
  if(syncController){version++;syncAgain=true;syncController.abort();}
  const feed=feeds[id];
  if(feed)feed.feed_title=title;
  offline.reconcile([],{feeds,folders:rawFolders,excluded:consumed,complete:false});
  options();
  for(const [target,story] of [[content,stories[0]],[nextContent,previewStory],[$('scopePreviewContent'),scopePreview?.stories[0]]]){
    if(String(story?.story_feed_id)===id)refreshStoryByline(target,story);
  }
  if(resumeBannerHash===stories[0]?.story_hash&&String(stories[0]?.story_feed_id)===id){
    $('resumeBannerByline').textContent=[articleAuthor(stories[0],feed),title].filter(Boolean).join(storyDetailsSeparator);
  }
  applyDeck();
}
$('editFeedForm').onsubmit=async event=>{
  event.preventDefault();
  if(!editingFeed||saveFeedTitle.disabled||editFeedSheet.leaving)return;
  const draft=editingFeed,title=editFeedInput.value.trim();
  feedTitleSaving=true;editFeedDialog.dataset.pending='save';
  editFeedStatus.textContent='Saving title…';updateEditFeedControls();
  try{
    await saveNewsBlurFeedTitle(draft.id,title);
    if(editingFeed===draft)closeEditFeed();
  }catch(error){if(editingFeed===draft)editFeedStatus.textContent=error.message;}
  finally{feedTitleSaving=false;delete editFeedDialog.dataset.pending;updateEditFeedControls();}
};

async function refreshTrainedFeed(feedId,trainedStory){
  // Preserve the open card for the read action and rebuild the trained feed's
  // queue from fresh scores afterward.
  trainingKeepHash=stories[0]?.story_hash||null;
  const markTrained=trainedStory&&trainedStory.story_hash===trainingKeepHash&&
    card.dataset.storyHash===trainingKeepHash&&!appUpdating&&!navigationInProgress;
  stories=stories.filter((story,index)=>index===0||String(story.story_feed_id)!==feedId);
  offline.invalidateFeed(feedId);
  allScopeStart=[];recentScopeStarts.clear();
  stopOfflineScan();scanningMore=false;
  scopePreview=null;scopePreviewToken++;
  version++;
  if(markTrained){syncAgain=false;syncController?.abort();}
  applyDeck();
  if(markTrained)await act('read',0,{refill:false});
  sync();
}

undoToast=createUndoToast({button:$('undoToast'),title:$('undoTitle'),subtitle:$('undoSubtitle'),region:document,onUndo:undoAction,
  onDismiss:record=>{
    if(record?.type==='unfollow')commitPendingUnfollow(record);
    else if(record?.instapaperArchive)commitPendingInstapaperArchive(record);
  },
  canUndo:()=>!busy&&!gestureActive&&!$('settings').open&&!$('login').open,
  onError:error=>{if(!isBookmarkScope()&&!demo)noteIssue(error);readerStatus(error.message||'Could not undo. Tap the notification to retry.');},
  onIdle:()=>window.dispatchEvent(new Event('fieldnotes:idle')),reducedMotion:()=>matchMedia('(prefers-reduced-motion: reduce)').matches
});
const topScroll=createScrollToTopTracker();
let suppressReturnAfterRead=false;
const returnPositionToast=createUndoToast({
  button:$('returnPositionToast'),title:$('returnPositionTitle'),subtitle:$('returnPositionSubtitle'),
  placement:'top',actionLabel:'tap to return',region:document,
  reducedMotion:()=>matchMedia('(prefers-reduced-motion: reduce)').matches,
  onUndo:({hash,y})=>{if(hash===card.dataset.storyHash&&hash===stories[0]?.story_hash&&!busy)scrollReaderTo(y);}
});
let bookmarkBannerOfferHash=null;
const bookmarkBanner=(()=>{
  const el=$('bookmarkReturnBanner'),btn=$('bookmarkReturnButton');
  let activeHash=null,startScrollY=0,leavingTimer=null,jumping=false,suppressClick=false;
  let pid=null,startY=0,lastY=0,lastT=0,dy=0,vy=0;

  function clearLeaveTimer(){if(leavingTimer!==null){clearTimeout(leavingTimer);leavingTimer=null;}}
  function resetDragStyle(){
    el?.classList?.remove('is-dragging');
    if(el?.style){el.style.transform='';el.style.opacity='';}
  }
  function dismiss({animate=true}={}){
    clearLeaveTimer();
    const wasVisible=Boolean(activeHash)||(el&&!el.hidden);
    activeHash=null;
    pid=null;dy=0;vy=0;
    if(!el)return;
    el.classList.remove('is-entering','is-dragging');
    if(el.style){el.style.transform='';el.style.opacity='';}
    if(!wasVisible){el.hidden=true;return;}
    const reduced=matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if(!animate||reduced||document.visibilityState==='hidden'){
      el.classList.remove('is-leaving');
      el.hidden=true;
      return;
    }
    el.classList.add('is-leaving');
    leavingTimer=setTimeout(()=>{
      leavingTimer=null;
      if(!activeHash){el.classList.remove('is-leaving');el.hidden=true;}
    },240);
  }
  function show(hash){
    if(!el||!hash)return;
    clearLeaveTimer();
    activeHash=hash;
    jumping=false;
    startScrollY=Math.max(0,window.scrollY||0);
    suppressClick=false;
    el.classList.remove('is-leaving','is-dragging');
    resetDragStyle();
    const reduced=matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if(!reduced)el.classList.add('is-entering');
    el.hidden=false;
    if(!reduced)requestAnimationFrame(()=>{if(activeHash===hash)el.classList.remove('is-entering');});
  }

  el?.addEventListener?.('pointerdown',event=>{
    if(!activeHash||(event.button!==undefined&&event.button>0))return;
    pid=event.pointerId;
    startY=lastY=event.clientY;
    lastT=Date.now();
    dy=0;vy=0;
    try{el.setPointerCapture?.(pid);}catch{}
  });
  el?.addEventListener?.('pointermove',event=>{
    if(pid!==event.pointerId||!activeHash)return;
    const nowT=Date.now();
    const rawDy=event.clientY-startY;
    const dt=Math.max(8,nowT-lastT);
    vy=(event.clientY-lastY)/dt;
    lastY=event.clientY;lastT=nowT;
    dy=Math.max(0,rawDy);
    if(dy>4){
      el.classList.add('is-dragging');
      if(el.style){
        el.style.transform=`translate(-50%, ${dy}px)`;
        el.style.opacity=String(Math.max(0.2,1-dy/110));
      }
    }
  });
  function onPointerEnd(event){
    if(pid!==event.pointerId)return;
    const moved=dy,vel=vy;
    pid=null;dy=0;vy=0;
    try{el.releasePointerCapture?.(event.pointerId);}catch{}
    if(!activeHash){resetDragStyle();return;}
    if(moved>=36||(vel>=0.35&&moved>12)){
      suppressClick=true;
      bookmarkBannerOfferHash=null;
      dismiss({animate:true});
      return;
    }
    if(moved>=10)suppressClick=true;
    resetDragStyle();
  }
  el?.addEventListener?.('pointerup',onPointerEnd);
  el?.addEventListener?.('pointercancel',onPointerEnd);

  btn?.addEventListener?.('click',()=>{
    if(suppressClick){suppressClick=false;return;}
    const hash=activeHash;
    if(!hash)return;
    bookmarkBannerOfferHash=null;
    dismiss({animate:true});
    jumping=true;
    jumpToStoryBookmark(hash);
    setTimeout(()=>{jumping=false;},450);
  });

  return {
    show,
    dismiss,
    onScroll(y){
      if(!activeHash||jumping)return;
      if(y>startScrollY+24){
        bookmarkBannerOfferHash=null;
        dismiss({animate:true});
      }
    },
    get active(){return Boolean(activeHash);},
    get hash(){return activeHash;}
  };
})();
function syncStoryBookmarkMarker(body,story){
  if(!body||!story)return null;
  for(const existing of Array.from(body.querySelectorAll?.('.reader-bookmark-marker')||[]))existing.remove?.();
  if(!isBookmarkStory(story))return null;
  const entry=readLaterBookmarks.get(story.story_hash);
  if(!entry)return null;
  const resolved=resolveBookmarkAnchor(body,entry);
  if(!resolved?.anchor)return null;
  const marker=createBookmarkMarker(document,{blockIndex:resolved.blockIndex});
  if(typeof resolved.anchor.after==='function')resolved.anchor.after(marker);
  else{
    const parent=resolved.anchor.parentElement||body;
    const idx=parent.children?.indexOf?.(resolved.anchor)??-1;
    if(idx>=0&&Array.isArray(parent.children))parent.children.splice(idx+1,0,marker);
    else parent.append?.(marker);
  }
  return marker;
}
function jumpToStoryBookmark(hash){
  if(!hash||card.dataset.storyHash!==hash||stories[0]?.story_hash!==hash||busy)return false;
  const body=Array.from(content.children).find(node=>node.className==='body');
  const marker=body?.querySelector?.('.reader-bookmark-marker');
  if(!marker)return false;
  const rect=marker.getBoundingClientRect?.();
  const barH=$('statusBarBackdrop')?.offsetHeight||0;
  const inset=(barH>0&&barH<120?barH:0)+48;
  const behavior=window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches?'auto':'smooth';
  if(rect&&Number.isFinite(rect.top)&&typeof window.scrollTo==='function'){
    const targetY=Math.max(0,Math.round((window.scrollY||0)+rect.top-inset));
    if(behavior==='smooth'&&window.scrollTo.length!==2)window.scrollTo({top:targetY,behavior});
    else window.scrollTo(0,targetY);
    topScroll.reset(targetY);
  }else marker.scrollIntoView?.({block:'center',behavior});
  return true;
}
function maybeOfferBookmarkReturn(story,body){
  if(!story||!isBookmarkStory(story)||card.dataset.storyHash!==story.story_hash)return false;
  if(!readLaterBookmarks.has(story.story_hash))return false;
  if(resumeScroll!==null||pendingReadingScroll)return false;
  const marker=body?.querySelector?.('.reader-bookmark-marker');
  if(!marker)return false;
  const rect=marker.getBoundingClientRect?.();
  const viewportHeight=window.visualViewport?.height||window.innerHeight||800;
  if((window.scrollY||0)>0&&rect&&Number.isFinite(rect.top)&&rect.top<=viewportHeight*0.5)return false;
  bookmarkBanner.show(story.story_hash);
  return true;
}
function scrollReaderTo(y){
  window.scrollTo(0,y);
  topScroll.reset(window.scrollY);
}
for(const type of ['touchstart','touchend','touchcancel','pointerdown','wheel','keydown']){
  window.addEventListener(type,()=>{
    if(type!=='touchend'&&type!=='touchcancel')suppressReturnAfterRead=false;
    topScroll.input();
  },{capture:true,passive:true});
}
window.addEventListener('scroll',()=>{
  if($('settings')?.open)return;
  if(stage.classList.contains('resume-shuffle')&&!deckTopVisible())updateRefresh();
  const y=window.scrollY;
  bookmarkBanner.onScroll(y);
  const previous=topScroll.observe(y);
  if(y>2&&returnPositionToast.active)returnPositionToast.clear(false);
  const hash=card.dataset.storyHash;
  if(previous===null||!hash||hash!==stories[0]?.story_hash||busy||gestureActive||pendingReadingScroll||suppressReturnAfterRead||
      document.visibilityState==='hidden'||$('settings').open||$('login').open)return;
  dismissResumeBanner();
  returnPositionToast.show({title:'Return to position?',hash,y:previous});
},{passive:true});
function updateConnection(){
  settings.connection({connected:auth.hasSession(),issue:issue||(unreadWrites.failed?'Undo is still waiting to save to NewsBlur. Retry in Settings.':readWrites.failed?'Marked read on this device, but NewsBlur has not saved it. Retry in Settings.':unfollowWrites.failed?'Unfollowed locally, but NewsBlur has not saved it. Retry in Settings.':''),lastSync:lastSync||lastNewsBlurMetadata,syncing:syncing||Boolean(newsBlurPickerTask),pending:scanningMore||syncAgain||offline.pending>0||unreadWrites.active||readWrites.active||Boolean(pendingUnfollow)||unfollowWrites.active});
  updateAddFeed();
}
function noteIssue(error){issue=error.message||'NewsBlur is unavailable. Please retry.';updateConnection();}
const sample=[['The quiet pleasure of taking the long way home','Maya Chen','The Everyday','Life'],['What a city can learn from its trees','Oliver Reed','Common Ground','Design'],['A small observatory, a very big sky','Nora Ellis','The Everyday','Life']].map(([title,author,publisher,folder],i)=>({story_hash:'sample:'+i,story_feed_id:String(i%2+1),story_title:title,story_authors:author,publisher,folder,story_date:'2026-11-20T09:00:00Z',story_permalink:'https://example.com/?story='+i,story_content:`<p>There is a different kind of attention that comes with slowing down. On an ordinary morning, the familiar can become something worth looking at again.</p><h2>Room to notice</h2>${Array.from({length:7},(_,j)=>`<p>${['A walk without a destination makes space for small discoveries: light moving across a wall, the rhythm of a neighborhood, a garden just beyond the pavement.','The best ideas often begin with a simple question. What would change if we made a little more room for curiosity in the everyday?','These quiet observations add up. Over time, they become a way of understanding the places we share and the people who make them feel like home.'][j%3]}</p>`).join('')}`}));
// Rebuild remote HTML using a small allowlist; never attach remote nodes or attributes.
const footnotes=new WeakMap(),inAppAnchors=new WeakMap(),sourceVideoLinks=new WeakMap(),sourcePostLinks=new WeakMap(),sourceSocialCards=new WeakMap(),postVideoLinks=new WeakMap(),postSocialCards=new WeakMap();
const articleTags=new Set(['P','BR','H2','H3','H4','BLOCKQUOTE','UL','OL','LI','STRONG','B','EM','I','SUP','A','IMG','FIGURE','FIGCAPTION','PRE','CODE','HR']);
const droppedTags=new Set(['SCRIPT','STYLE','IFRAME','OBJECT','FORM','SVG','MATH']);

const footnoteLists=new WeakMap(),inlineFootnoteCounts=new WeakMap(),copyAnchors=new WeakMap(),sourceFeedUrls=new WeakMap(),asteriskFootnotes=new WeakMap();
const footnoteContainerSelector='section.footnotes, div.footnotes, aside.footnotes, ol.footnotes, ul.footnotes, [role="doc-endnotes"], [data-footnotes], #footnotes, .footnote-list, .endnotes';
function isFeedLikeUrl(url){
  if(!url)return false;
  return /\.(?:xml|rss|atom|rdf|json)$/i.test(url.pathname)||
    /\/(?:feeds?|rss|atom|syndication)(?:\/|$)/i.test(url.pathname)||
    /^(?:feeds?|rss)\./i.test(url.hostname);
}
function isSameDocumentFragment(rawHref,url,base,source){
  if(!url?.hash)return false;
  if(String(rawHref||'').trim().startsWith('#'))return true;
  let article=null;
  try{article=new URL(base);}catch{}
  if(article&&samePost(url,article))return true;
  const feedUrls=source?sourceFeedUrls.get(source):null;
  if(feedUrls?.some(feedUrl=>samePost(url,feedUrl)))return true;
  if(isFeedLikeUrl(url))return true;
  return Boolean(article&&publisherHost(url)===publisherHost(article)&&url.pathname==='/');
}
function decodeFragmentId(hash){
  const raw=String(hash||'').replace(/^#/,'');
  if(!raw)return '';
  try{return decodeURIComponent(raw);}catch{return raw;}
}
function footnoteMarkerLabel(text){
  const trimmed=String(text||'').trim();
  if(!trimmed)return '';
  const unwrapped=trimmed.match(/^[\[(]\s*([^\]()]+?)\s*[\])]$/);
  if(unwrapped&&/^(?:\d{1,3}|[*†‡§¶#]|[a-z])$/i.test(unwrapped[1]))return unwrapped[1];
  return trimmed;
}
function isFootnoteBacklink(node){
  if(node?.nodeType!==1||node.tagName!=='A')return false;
  if(node.getAttribute('role')==='doc-backlink')return true;
  const cls=node.getAttribute('class')||'';
  if(/(?:^|\s)(?:footnote-?back(?:ref|link)?|reversefootnote|backref|backlink|fn-?back|footnote-number)(?=\s|$)/i.test(cls))return true;
  const rawHref=(node.getAttribute('href')||'').trim();
  const hashIndex=rawHref.indexOf('#');
  const hash=hashIndex>=0?rawHref.slice(hashIndex+1):'';
  if(hash&&(
    /^(?:user-content-)?(?:fn[-_:]?ref|fnr|footnote[-_:]?(?:ref|anchor)|cite[-_:]?ref|noteref|_?ftnref)(?:[-_:]|\d|$)/i.test(hash)||
    /(?:^|[-_:])(?:fn[-_:]?ref|fnr|footnote[-_:]?(?:ref|anchor)|backref)[-_:]?\d/i.test(hash)||
    /^fn\d+.*[-_:]ref$/i.test(hash)
  ))return true;
  const text=node.textContent.trim();
  return Boolean(hash&&/^(?:[↩↵↑⤴⇧⏎⮐▴▲\uFE0E\uFE0F\s]+|back(?:\s+to\s+(?:text|article|post))?)$/iu.test(text));
}
function footnoteListItems(source){
  if(!source?.body?.querySelectorAll)return [];
  if(footnoteLists.has(source))return footnoteLists.get(source);
  let items=[];
  for(const container of source.body.querySelectorAll(footnoteContainerSelector)){
    const listItems=Array.from(container.querySelectorAll('li'));
    if(listItems.length){items=listItems;break;}
    const blocks=Array.from(container.children||[]).filter(child=>/^(?:P|DIV|DD)$/.test(child.tagName)&&child.textContent.trim());
    if(blocks.length){items=blocks;break;}
  }
  if(!items.length){
    const last=Array.from(source.body.querySelectorAll('ol')).at(-1);
    if(last){
      const prev=last.previousElementSibling;
      const hasDivider=prev?.tagName==='HR'||(/^H[1-6]$/.test(prev?.tagName||'')&&/^(?:footnotes?|notes?|endnotes?)$/i.test(prev.textContent.trim()));
      const listItems=Array.from(last.children||[]).filter(child=>child.tagName==='LI');
      const looksLikeNotes=listItems.length>0&&(
        listItems.some(li=>/^(?:user-content-)?(?:fn|ftn|_ftn|footnote|endnote|note)/i.test(li.getAttribute('id')||'')||
          Array.from(li.querySelectorAll('a[href]')).some(isFootnoteBacklink))||
        (hasDivider&&(!last.nextElementSibling||!last.nextElementSibling.nextElementSibling))
      );
      if(looksLikeNotes)items=listItems;
    }
  }
  footnoteLists.set(source,items);
  return items;
}
function findFootnoteTargetById(source,id){
  const lookup=key=>{
    const hit=source.getElementById?.(key)||source.getElementsByName?.(key)?.[0]||null;
    if(hit||!source.body?.querySelector)return hit;
    try{return source.body.querySelector(`[name="${key.replace(/["\\]/g,'\\$&')}"]`);}catch{return null;}
  };
  const direct=lookup(id);
  if(direct)return direct;
  const variants=[
    id.replace(/^user-content-/i,''),
    'user-content-'+id,
    id.includes(':')?id.replace(/:/g,'-'):id.replace(/-/g,':')
  ];
  for(const candidate of variants){
    if(candidate&&candidate!==id){
      const hit=lookup(candidate);
      if(hit)return hit;
    }
  }
  return null;
}
function findFootnote(link,url,base,source){
  if(!url.hash||!source||isFootnoteBacklink(link))return null;
  const enclosingNotes=link.closest?.(footnoteContainerSelector+', .footnote, [role="doc-footnote"]');
  if(enclosingNotes&&typeof enclosingNotes==='object')return null;
  const rawHref=(link.getAttribute('href')||'').trim();
  if(!isSameDocumentFragment(rawHref,url,base,source))return null;
  const id=decodeFragmentId(url.hash);
  if(!id)return null;
  const cls=link.getAttribute('class')||'';
  const rel=link.getAttribute('rel')||'';
  const linkId=link.getAttribute('id')||'';
  const text=link.textContent.trim();
  const explicit=link.getAttribute('role')==='doc-noteref'||
    Boolean(link.hasAttribute?.('data-footnote-ref')||link.hasAttribute?.('data-fn'))||
    /\bfootnote\b/i.test(rel)||
    /(?:^|\s)(?:footnote(?:[-_](?:ref|link|anchor|num|number))?|fn[-_]?ref|noteref|endnote[-_]?ref|citation)(?=\s|$)/i.test(cls)||
    Boolean(link.closest?.('sup'))||
    /^(?:user-content-)?(?:fn|ftn|_ftn|footnote|endnote|note|cite_note|f|n)(?:[-_:]|\d)/i.test(id)||
    /(?:^|[-_:])(?:fn|ftn|footnote|endnote)[-_:]?\d/i.test(id)||
    /^(?:user-content-)?(?:fn[-_:]?ref|fnr|footnote[-_:]?(?:ref|anchor)|cite[-_:]?ref|noteref|_?ftnref)/i.test(linkId);
  const shortMarker=/^(?:[\[(]\s*)?(?:\d{1,3}|[*†‡§¶#])(?:\s*[\])])?$/.test(text);
  if(!explicit&&!shortMarker)return null;
  let target=findFootnoteTargetById(source,id);
  let fromList=false;
  if(!target&&explicit){
    const items=footnoteListItems(source);
    const ordinal=Number(text.match(/\d+/)?.[0]||id.match(/(?:fn|ftn|footnote|endnote|note)[-_:]?(\d+)/i)?.[1]||id.match(/(\d+)$/)?.[1]||0);
    if(ordinal>=1&&ordinal<=items.length){target=items[ordinal-1];fromList=true;}
  }
  if(!target||target===link||target.contains?.(link))return null;
  if(!explicit&&!fromList){
    const inFootnotes=Boolean(target.closest?.(footnoteContainerSelector+', .footnote, [role="doc-footnote"]'))||
      footnoteListItems(source).includes(target.closest?.('li')||target);
    if(!inFootnotes)return null;
  }
  let note=target.closest?.('li, dd, p, .footnote, .endnote, [role="doc-footnote"], [role="note"]')||target;
  if(note.contains?.(link))return null;
  if(!note.textContent.trim()){
    const next=note.nextElementSibling||target.nextElementSibling;
    if(next&&/^(?:P|DIV|LI|DD|BLOCKQUOTE)$/.test(next.tagName)&&!next.contains?.(link)&&next.textContent.trim())note=next;
  }
  if(note===source.body||note.tagName==='BODY'||((note.tagName==='OL'||note.tagName==='UL')&&note.querySelectorAll?.('li').length>1)||!note.textContent.trim())return null;
  return note;
}
function recordAnchorTarget(anchors,node,el){
  if(!anchors||!el||!el.tagName)return;
  for(const attr of ['id','name']){
    const value=node.getAttribute?.(attr)?.trim();
    if(value&&!anchors.targets.has(value))anchors.targets.set(value,el);
  }
}
function resolveInAppAnchors(anchors,base){
  if(!anchors?.pending.length)return;
  const lookupTarget=id=>{
    if(anchors.targets.has(id))return anchors.targets.get(id);
    for(const candidate of [id.replace(/^user-content-/i,''),'user-content-'+id,id.includes(':')?id.replace(/:/g,'-'):id.replace(/-/g,':')]){
      if(candidate&&anchors.targets.has(candidate))return anchors.targets.get(candidate);
    }
    return null;
  };
  for(const entry of anchors.pending){
    let target=lookupTarget(entry.id);
    if(!target&&entry.isBacklink&&entry.sourceNode){
      const note=entry.sourceNode.closest?.('li, dd, p, .footnote, .endnote, [role="doc-footnote"], [role="note"]');
      if(note&&anchors.noteToRef.has(note))target=anchors.noteToRef.get(note);
    }
    if(target){
      inAppAnchors.set(entry.link,target);
      try{entry.link.href=new URL('#'+encodeURIComponent(entry.id),base).href;}catch{}
    }else if(entry.isBacklink&&entry.fromFeed){
      // Never let a broken RSS feed-XML backlink navigate out to raw XML.
      inAppAnchors.set(entry.link,null);
    }
  }
}
function isFootnoteHeadingNode(node){
  const tag=(node?.tagName||'').toUpperCase();
  return /^H[1-6]$/.test(tag)&&/^(?:footnotes?|notes?|endnotes?)$/i.test(node.textContent.trim());
}
function isEmptyTextNode(node){
  return Boolean(node&&!node.tagName&&!String(node.textContent||'').trim());
}
function collapseArticleFootnotes(out,anchors){
  if(!anchors?.footnoteBlocks.size||!anchors.noteToRef.size)return;
  const children=Array.from(out.childNodes||out.children||[]);
  const marked=children.map((node,index)=>anchors.footnoteBlocks.has(node)?index:-1).filter(index=>index>=0);
  if(!marked.length)return;
  let start=marked[0],end=marked.at(-1);
  for(let i=start;i<=end;i++){
    const node=children[i],tag=(node?.tagName||'').toUpperCase();
    if(anchors.footnoteBlocks.has(node)||isEmptyTextNode(node)||tag==='HR'||isFootnoteHeadingNode(node))continue;
    start=marked.at(-1);
    while(start>0){
      const prev=children[start-1],prevTag=(prev?.tagName||'').toUpperCase();
      if(anchors.footnoteBlocks.has(prev)||isEmptyTextNode(prev)||prevTag==='HR'||isFootnoteHeadingNode(prev))start--;
      else break;
    }
    break;
  }
  const trailing=children.slice(end+1).every(isEmptyTextNode);
  const explicit=marked.some(i=>i>=start&&i<=end&&anchors.explicitFootnoteBlocks.has(children[i]));
  if(!trailing&&!explicit)return;
  let outerStart=start;
  while(outerStart>0){
    const prev=children[outerStart-1],prevTag=(prev?.tagName||'').toUpperCase();
    if(isEmptyTextNode(prev)||prevTag==='HR'||isFootnoteHeadingNode(prev)){outerStart--;continue;}
    break;
  }
  let innerStart=start;
  while(innerStart<=end){
    const node=children[innerStart],tag=(node?.tagName||'').toUpperCase();
    if(isEmptyTextNode(node)||tag==='HR'||isFootnoteHeadingNode(node)){innerStart++;continue;}
    break;
  }
  const bodyNodes=children.slice(innerStart,end+1);
  if(!bodyNodes.some(node=>node.textContent?.trim()))return;

  const details=document.createElement('details');
  details.className='article-footnotes';
  const summary=document.createElement('summary');
  const label=document.createElement('span');
  label.textContent='Footnotes';
  summary.append(label);
  const count=anchors.noteToRef.size;
  if(count>0){
    const badge=document.createElement('span');
    badge.className='article-footnotes-count';
    badge.textContent=String(count);
    summary.append(badge);
  }
  details.append(summary,...bodyNodes);
  out.replaceChildren(...children.slice(0,outerStart),details,...children.slice(end+1));
}
function isInlineFootnoteNode(node){
  if(node?.nodeType!==1)return false;
  const tag=node.tagName,cls=node.getAttribute('class')||'',role=node.getAttribute('role')||'';
  const text=node.textContent.trim();
  if(!text||text.length>2500||node.querySelector?.('h1,h2,h3'))return false;
  const isSidenote=/(?:^|\s)[^\s]*(?:sidenote|marginnote|inline-footnote|footnote(?:[-_]+(?:content|text|body|note|popup|tooltip)))(?=\s|$)/i.test(cls);
  const isInlineFootnote=/(?:^|\s)footnote(?=\s|$)/i.test(cls)&&Boolean(node.closest?.('p, li, blockquote, dd'));
  if((tag==='SPAN'||tag==='ASIDE'||tag==='SMALL')&&(isSidenote||isInlineFootnote||(role==='doc-footnote'&&Boolean(node.closest?.('p, li, blockquote, dd'))))){
    return !node.closest?.(footnoteContainerSelector+', .footnote');
  }
  if(tag==='DETAILS'&&/(?:^|\s)(?:footnote|sidenote|endnote)(?=\s|$)/i.test(cls)){
    return Boolean(node.querySelector?.('summary'));
  }
  return false;
}
function inlineDataFootnote(node){
  const raw=node?.getAttribute?.('data-footnote-content');
  if(!raw||!raw.trim()||!(node.tagName==='BUTTON'||node.tagName==='A'))return null;
  const parsed=new DOMParser().parseFromString(raw,'text/html');
  return parsed.body?.textContent?.trim()?parsed.body:null;
}
function nextInlineFootnoteNumber(source){
  const count=(inlineFootnoteCounts.get(source)||0)+1;
  inlineFootnoteCounts.set(source,count);
  return String(count);
}
function configureFootnoteReference(el,note,base,label,options){
  footnotes.set(el,options?{note,base,...options}:{note,base});
  el.className='footnote-reference';
  el.setAttribute('aria-haspopup','dialog');
  el.setAttribute('aria-controls','footnotePopup');
  el.setAttribute('aria-expanded','false');
  if(label)el.setAttribute('aria-label','Footnote '+label);
}
function stripLeadingAsterisk(container){
  const kids=Array.from(container?.childNodes||container?.children||[]);
  for(let i=0;i<kids.length;i++){
    const child=kids[i];
    const tag=(child?.tagName||'').toUpperCase();
    if(!tag){
      const text=String(child?.textContent||'');
      if(!text.trim())continue;
      if(/^\s*\*(?!\*)/.test(text)){
        child.textContent=text.replace(/^\s*\*[\s\u00A0]*/,'');
        return true;
      }
      return false;
    }
    if(tag==='SUP'&&child.textContent.trim()==='*'){
      kids.splice(i,1);
      if(kids[i]&&!kids[i].tagName){
        kids[i].textContent=String(kids[i].textContent||'').replace(/^[\s\u00A0]+/,'');
      }
      container.replaceChildren(...kids);
      return true;
    }
    if(/^(?:EM|I|STRONG|B|SPAN|SMALL|P)$/.test(tag)){
      const stripped=stripLeadingAsterisk(child);
      if(stripped){
        if(!child.textContent.trim()){
          kids.splice(i,1);
          if(kids[i]&&!kids[i].tagName){
            kids[i].textContent=String(kids[i].textContent||'').replace(/^[\s\u00A0]+/,'');
          }
          container.replaceChildren(...kids);
        }
        return true;
      }
      if(child.textContent.trim())return false;
    }
    if(child.textContent?.trim())return false;
  }
  return false;
}
function isAsteriskDefinitionBlock(node){
  if(node?.nodeType!==1)return false;
  const tag=(node.tagName||'').toUpperCase();
  if(!/^(?:P|DIV|SMALL|FOOTER|ASIDE|BLOCKQUOTE)$/.test(tag))return false;
  if(node.getAttribute?.('data-reader-hidden-note')==='1')return false;
  if(node.closest?.('ul, ol, table, pre, code, '+footnoteContainerSelector+', .footnote, [role="doc-footnote"]'))return false;
  if(node.querySelector?.('h1,h2,h3,pre'))return false;
  if(Array.from(node.querySelectorAll?.('a[href]')||[]).some(isFootnoteBacklink))return false;
  const text=node.textContent.trim();
  if(!/^\*(?!\*)/.test(text)||text.length>2500)return false;
  if(/^\*(?:\s*\*)+$/.test(text)||/^\*\s+\*/.test(text))return false;
  const body=text.replace(/^\*[\s\u00A0]*/,'');
  if(body.length<2||!/[\p{L}\p{N}]/u.test(body))return false;
  let isSupMarker=false,first=node;
  while(first){
    const kids=Array.from(first.childNodes||[]);
    const next=kids.find(child=>child.nodeType===3?child.textContent.trim():child.nodeType===1&&!droppedTags.has((child.tagName||'').toUpperCase())&&child.textContent.trim());
    if(!next)break;
    if(next.nodeType===3)break;
    const nextTag=(next.tagName||'').toUpperCase();
    if(nextTag==='A'||nextTag==='CODE'||nextTag==='PRE')return false;
    if(nextTag==='SUP'&&next.textContent.trim()==='*'){isSupMarker=true;break;}
    if(/^(?:EM|I|STRONG|B|SPAN|SMALL|P)$/.test(nextTag)){first=next;continue;}
    break;
  }
  if(!isSupMarker&&/^\*[^\s*][^*]*\*/.test(text))return false;
  return true;
}
function findTrailingAsteriskNote(source){
  if(!source?.body)return null;
  const isIgnorable=node=>{
    if(!node)return true;
    if(node.nodeType===3)return !node.textContent.trim();
    if(node.nodeType!==1)return true;
    const tag=(node.tagName||'').toUpperCase();
    if(droppedTags.has(tag)||node.getAttribute?.('data-reader-hidden-note')==='1')return true;
    return !node.textContent.trim()&&!node.querySelector?.('img');
  };
  const lastMeaningfulChild=parent=>{
    const kids=Array.from(parent?.childNodes||[]);
    for(let i=kids.length-1;i>=0;i--){
      if(!isIgnorable(kids[i]))return kids[i];
    }
    return null;
  };
  const prevMeaningfulSibling=node=>{
    const parent=node?.parentNode;
    if(!parent)return null;
    const kids=Array.from(parent.childNodes||[]);
    const idx=kids.indexOf(node);
    for(let i=idx-1;i>=0;i--){
      if(!isIgnorable(kids[i]))return kids[i];
    }
    return null;
  };
  const blockChildRe=/^(?:P|DIV|BLOCKQUOTE|UL|OL|H[1-6]|HR|SECTION|ARTICLE|MAIN|FOOTER|ASIDE|FIGURE|TABLE|PRE)$/;
  let current=lastMeaningfulChild(source.body);
  let depth=0;
  while(current&&current.nodeType===1&&depth<6){
    const tag=(current.tagName||'').toUpperCase();
    if(current.matches?.(footnoteContainerSelector+', .footnote, [role="doc-footnote"]'))return null;
    if(/^(?:DIV|ARTICLE|SECTION|MAIN|FOOTER|ASIDE)$/.test(tag)){
      const hasBlockChild=Array.from(current.childNodes||[]).some(
        child=>child.nodeType===1&&blockChildRe.test((child.tagName||'').toUpperCase())
      );
      if(hasBlockChild){
        const next=lastMeaningfulChild(current);
        if(next&&next!==current){current=next;depth++;continue;}
      }
    }
    break;
  }
  if(!isAsteriskDefinitionBlock(current))return null;
  // Reject plain-text bullet lists (consecutive trailing "* item" paragraphs).
  const prev=prevMeaningfulSibling(current);
  const prevText=prev?.nodeType===1?prev.textContent.trim():'';
  if(prevText&&/^\*(?!\*)/.test(prevText)&&!/^\*(?:\s*\*)+$/.test(prevText))return null;
  return current;
}
function findAsteriskCallouts(source,noteBlock){
  const supRefs=new Set(),textRefs=new Map(),blockCache=new Map();
  const skipTags=new Set(['CODE','PRE','KBD','SAMP','VAR','A']);
  const calloutPrevRe=/[\p{L}\p{N}.,;:!?)"'”’\]%‰°]/u;
  const calloutNextRe=/[\s.,;:!?)"'”’\]—–-]/;
  const pairedEmphasisRe=/(?:^|[\s(["'“‘])(\*[^\s*](?:[^*\n]*[^\s*])?\*)(?=$|[\s.,;:!?)"'”’\]])/g;
  const getBlockInfo=block=>{
    if(blockCache.has(block))return blockCache.get(block);
    let text='';
    const offsets=new Map();
    const collect=node=>{
      if(!node||node===noteBlock)return;
      if(node.nodeType===3){
        offsets.set(node,text.length);
        text+=node.textContent;
        return;
      }
      if(node.nodeType!==1)return;
      const tag=(node.tagName||'').toUpperCase();
      if(droppedTags.has(tag)||node.getAttribute?.('data-reader-hidden-note')==='1')return;
      if(tag==='BR'){text+='\n';return;}
      for(const child of node.childNodes||[])collect(child);
    };
    collect(block);
    const excluded=new Set();
    pairedEmphasisRe.lastIndex=0;
    let match;
    while((match=pairedEmphasisRe.exec(text))!==null){
      const start=match.index+match[0].length-match[1].length;
      const end=start+match[1].length-1;
      excluded.add(start);
      excluded.add(end);
    }
    const info={text,offsets,excluded};
    blockCache.set(block,info);
    return info;
  };
  let reachedNote=false;
  const walk=node=>{
    if(!node||reachedNote)return;
    if(node===noteBlock){reachedNote=true;return;}
    if(node.nodeType===3){
      const value=node.textContent;
      if(!value||!value.includes('*'))return;
      const block=node.parentElement?.closest?.('p, li, blockquote, dd, td, th, figcaption, div, h1, h2, h3, h4, h5, h6')||source.body;
      const {text,offsets,excluded}=getBlockInfo(block);
      const baseOffset=offsets.get(node);
      if(baseOffset===undefined)return;
      const hits=[];
      for(let i=0;i<value.length;i++){
        if(value[i]!=='*')continue;
        const globalIdx=baseOffset+i;
        if(excluded.has(globalIdx))continue;
        const prevChar=globalIdx>0?text[globalIdx-1]:'';
        const nextChar=globalIdx+1<text.length?text[globalIdx+1]:'';
        if(prevChar==='*'||nextChar==='*')continue;
        if(!prevChar||!calloutPrevRe.test(prevChar))continue;
        if(nextChar&&!calloutNextRe.test(nextChar))continue;
        if(nextChar==='.'&&globalIdx+2<text.length&&/[\p{L}\p{N}]/u.test(text[globalIdx+2]))continue;
        hits.push(i);
      }
      if(hits.length)textRefs.set(node,hits);
      return;
    }
    if(node.nodeType!==1)return;
    const tag=(node.tagName||'').toUpperCase();
    if(droppedTags.has(tag)||skipTags.has(tag)||node.getAttribute?.('data-reader-hidden-note')==='1')return;
    if(node.matches?.(footnoteContainerSelector+', .footnote, [role="doc-footnote"]'))return;
    if(tag==='SUP'&&node.textContent.trim()==='*'&&!node.querySelector?.('a')){
      supRefs.add(node);
      return;
    }
    for(const child of node.childNodes||[])walk(child);
  };
  walk(source.body);
  return {supRefs,textRefs};
}
function detectAsteriskFootnote(source){
  const note=findTrailingAsteriskNote(source);
  if(!note)return null;
  const {supRefs,textRefs}=findAsteriskCallouts(source,note);
  if(!supRefs.size&&!textRefs.size)return null;
  return {note,supRefs,textRefs};
}
function imageDescription(image){
  const alt=image.getAttribute('alt')?.trim(),title=image.getAttribute('title')?.trim();
  return [alt,title].find(text=>text&&!/^(?:image|photo|picture|alt)$/i.test(text))||'';
}
function isImageCaption(node){
  if(node.tagName==='SMALL')return /^(?:illustration|photo(?:graph)?|image)(?: credit)?:\s+.{1,140}$/i.test(node.textContent.trim());
  if(!['DIV','P','SPAN'].includes(node.tagName)||node.querySelector?.('img,figure'))return false;
  return (node.getAttribute('itemprop')||'').split(/\s+/).includes('caption')||
    /(?:^|\s)(?:caption|(?:image|photo|figure|media)-?caption|wp-caption-text)(?=\s|$)/i.test(node.getAttribute('class')||'');
}
const newsletterLayoutTags=new Set(['DIV','TABLE','THEAD','TBODY','TFOOT','TR','TD','TH',
  'CAPTION','COLGROUP','COL','H1','H5','H6','SPAN','CENTER','SMALL','SUB','U','S','STRIKE','FONT','DL','DT','DD']);
const emailPresentation=/^(?:background(?:-color|-image|-position|-size|-repeat)?|border(?:-(?:top|right|bottom|left))?(?:-(?:color|style|width))?|border-(?:radius|collapse|spacing|(?:top|bottom)-(?:left|right)-radius)|font(?:-family|-size|-style|-weight|-variant)?|line-height|letter-spacing|word-spacing|color|text-(?:align|decoration(?:-line|-color|-style)?|indent|transform|shadow)|vertical-align|(?:min-|max-)?(?:width|height)|(?:margin|padding)(?:-(?:top|right|bottom|left))?|display|float|clear|white-space|word-break|overflow-wrap|direction|table-layout|box-sizing|box-shadow|opacity|list-style-type)$/;
const emailStyleFunctions=new Set(['rgb','rgba','hsl','hsla','linear-gradient','radial-gradient','calc','min','max','clamp']);

let inlineStyleParser=null;
function articleInlineStyle(node){
  const declarations=node.getAttribute('style');
  if(!declarations)return null;
  // Parse in detached CSSOM so the page CSP can keep blocking raw inline styles.
  const style=(inlineStyleParser ||= document.createElement('span').style);
  style.cssText='';
  style.cssText=declarations;
  return style;
}
function isNewsletterDataTable(table){
  if(!table||table.tagName!=='TABLE')return false;
  for(const nested of table.querySelectorAll?.('table')||[]){
    if(nested===table)continue;
    if((nested.querySelectorAll?.('tr')?.length||0)>=2||(nested.querySelectorAll?.('td, th')?.length||0)>=2)return false;
  }
  const rows=Array.from(table.querySelectorAll?.('tr')||[]).filter(tr=>!tr.closest?.('table')||tr.closest('table')===table);
  if(rows.length<2)return false;
  const rowCells=rows.map(tr=>Array.from(tr.children||[]).filter(c=>c.tagName==='TD'||c.tagName==='TH'));
  const rowCounts=rowCells.map(list=>list.length);
  if(Math.max(0,...rowCounts)<2)return false;
  const cells=rowCells.flat();
  const hasContentText=cells.some(cell=>{
    const clone=cell.cloneNode?.(true);
    if(clone){
      for(const link of clone.querySelectorAll?.('a')||[])link.remove?.();
      return /[\p{L}\p{N}]/u.test(clone.textContent||'');
    }
    return !cell.querySelector?.('a, img')&&/[\p{L}\p{N}]/u.test(cell.textContent||'');
  });
  if(!hasContentText)return false;
  if(table.querySelector?.('thead, th'))return true;
  if(rowCounts.filter(count=>count>=3).length>=2)return true;
  const numericPattern=/^\s*(?:[$€£¥+-]?\d[\d,.]*%?|n\/a|—|-)\s*$/i;
  const numericCells=cells.filter(cell=>numericPattern.test(cell.textContent||''));
  const hasDigitCell=numericCells.some(cell=>/\d/.test(cell.textContent||''));
  if(numericCells.length>=2&&hasDigitCell)return true;
  if(hasDigitCell){
    const hasBar=cells.some(cell=>[cell,...(cell.querySelectorAll?.('[bgcolor],[style]')||[])].some(el=>{
      const bg=el.getAttribute?.('bgcolor')?.trim()||'';
      const style=el.getAttribute?.('style')||'';
      const hasBg=Boolean((bg&&!/^transparent$/i.test(bg))||/background(?:-color)?\s*:\s*(?!transparent\b|none\b)[^;]+/i.test(style));
      const hasWidth=Boolean(el.getAttribute?.('width')?.trim()||/(?:^|;)\s*width\s*:\s*[^;]+/i.test(style));
      return hasBg&&hasWidth;
    }));
    if(hasBar)return true;
  }
  return false;
}
function applyEmailPresentation(source,target,{preserveTableWidth=false}={}){
  const style=target.style;
  const legacyLength=name=>{
    const value=source.getAttribute(name)?.trim();
    return /^\d{1,4}(?:\.\d+)?%?$/.test(value||'')?value.replace(/(\d)$/,'$1px'):'';
  };
  const width=legacyLength('width'),height=legacyLength('height');
  if(width)style.width=width;
  if(height)style.height=height;
  const align=source.getAttribute('align');
  if(align==='center'&&target.tagName==='TABLE')style.marginInline='auto';
  else if(align)style.textAlign=align;
  const valign=source.getAttribute('valign'),color=source.getAttribute('bgcolor');
  if(valign)style.verticalAlign=valign;
  if(color)style.backgroundColor=color;
  if(target.tagName==='TABLE'){
    for(const name of ['border','cellpadding','cellspacing']){
      const value=source.getAttribute(name);
      if(/^\d{1,2}$/.test(value||''))target.setAttribute(name,value);
    }
  }
  if(target.tagName==='FONT')for(const name of ['color','face','size']){
    const value=source.getAttribute(name);
    if(value)target.setAttribute(name,value);
  }
  const inline=articleInlineStyle(source);
  for(const property of Array.from(inline||[])){
    const value=inline.getPropertyValue(property);
    // Use browser-parsed declarations. Exclude external resources, custom CSS,
    // and properties that could position email content outside the card.
    if(!emailPresentation.test(property)||/[\\]/.test(value)||
       Array.from(value.matchAll(/([\w-]+)\(/g),match=>match[1].toLowerCase()).some(name=>!emailStyleFunctions.has(name)))continue;
    if(property==='display'&&/^(?:contents|list-item)$/.test(value))continue;
    if(property==='min-width'&&value!=='0px'&&value!=='0')continue;
    style.setProperty(property,value);
  }
  if(target.tagName==='IMG'||(target.tagName==='TABLE'&&!preserveTableWidth)){
    if(style.width&&CSS.supports('width',`min(100%, ${style.width})`))style.width=`min(100%, ${style.width})`;
    if(style.maxWidth&&CSS.supports('max-width',`min(100%, ${style.maxWidth})`))style.maxWidth=`min(100%, ${style.maxWidth})`;
  }
}

const sectionBoxTags=new Set(['ARTICLE','ASIDE','DIV','SECTION','TABLE','TD']);
const sectionBorderSides=['Top','Right','Bottom','Left'];
function isBoxedArticleSection(node){
  if(!sectionBoxTags.has(node.tagName))return false;
  const style=articleInlineStyle(node),legacyBorder=node.tagName==='TABLE'&&Number(node.getAttribute('border'))>0;
  if(!style&&!legacyBorder)return false;
  const visibleColor=color=>color!=='transparent'&&!/^rgba\(.*[,/]\s*0(?:\.0+)?\s*\)$/i.test(color);
  const bordered=legacyBorder||sectionBorderSides.every(side=>{
    const width=style[`border${side}Width`];
    return /^(?:solid|dashed|dotted|double|groove|ridge|inset|outset)$/.test(style[`border${side}Style`])&&
      (['thin','medium','thick'].includes(width)||parseFloat(width)>0)&&visibleColor(style[`border${side}Color`]);
  });
  const color=style?.backgroundColor||node.getAttribute('bgcolor');
  const roundedPanel=style&&color&&visibleColor(color)&&parseFloat(style.borderTopLeftRadius)>0&&
    sectionBorderSides.some(side=>parseFloat(style['padding'+side])>0);
  return Boolean((bordered||roundedPanel)&&node.querySelector('p,h1,h2,h3,h4,h5,h6,li')&&node.textContent.trim());
}
function appendSectionDivider(parent){
  const rule=document.createElement('hr');
  rule.className='article-section-divider';
  parent.append(rule);
}
function mergeSectionDividers(fragment){
  if(!fragment.querySelectorAll?.('.article-section-divider').length)return;
  const walker=document.createTreeWalker(fragment,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT);
  const generated=node=>node.classList.contains('article-section-divider');
  let previous=null;
  const redundant=[];
  // Flatten layout wrappers when comparing the boundaries, including nested email tables.
  for(let node=walker.nextNode();node;node=walker.nextNode()){
    if(node.nodeName==='HR'){
      if(previous&&generated(node))redundant.push(node);
      else{
        if(previous&&generated(previous))redundant.push(previous);
        previous=node;
      }
    }else if((node.nodeType===3&&node.textContent.trim())||(node.nodeName==='IMG'&&node.hasAttribute('src')))previous=null;
  }
  for(const node of redundant)node.remove();
}

function inlineFootnoteSiblingLabel(node){
  let prev=node.previousElementSibling;
  if(prev?.tagName==='INPUT')prev=prev.previousElementSibling;
  if(prev&&((prev.tagName==='LABEL'&&/(?:^|\s)(?:margin-toggle|sidenote-number)(?=\s|$)/i.test(prev.getAttribute('class')||''))||
     (prev.tagName==='SPAN'&&/(?:^|\s)modern-footnotes-footnote(?=\s|$)/i.test(prev.getAttribute('class')||'')))){
    const label=footnoteMarkerLabel(prev.textContent);
    if(label&&!/^[⊕+ⓘ?]$/.test(label))return label;
  }
  return '';
}
function appendInlineFootnotePill(parent,note,base,source,label,options){
  const el=document.createElement('a');
  const id=nextInlineFootnoteNumber(source);
  const text=label||id;
  try{el.href=new URL('#footnote-'+id,base).href;}catch{el.href='#footnote-'+id;}
  el.target='_self';el.rel='noopener noreferrer';
  configureFootnoteReference(el,note,base,text,options);
  el.append(document.createTextNode(text));
  parent.append(el);
  return el;
}
function copyArticleNode(node,parent,base,source,descriptions,newsletter,secureImages,newsletterLinks=false){
  const anchors=source?copyAnchors.get(source):null;
  const asterisk=source&&!newsletter?asteriskFootnotes.get(source):null;
  if(node.nodeType===3){
    const offsets=asterisk?.textRefs.get(node);
    if(offsets?.length){
      const value=node.textContent;
      let cursor=0;
      for(const index of offsets){
        if(index>cursor)parent.append(document.createTextNode(value.slice(cursor,index)));
        const pill=appendInlineFootnotePill(parent,asterisk.note,base,source,'*',{stripLeadingAsterisk:true});
        if(anchors&&!anchors.noteToRef.has(asterisk.note))anchors.noteToRef.set(asterisk.note,pill);
        cursor=index+1;
      }
      if(cursor<value.length)parent.append(document.createTextNode(value.slice(cursor)));
      return;
    }
    parent.append(document.createTextNode(node.textContent));return;
  }
  if(node.nodeType!==1||droppedTags.has(node.tagName))return;
  if(source&&node.getAttribute?.('data-reader-hidden-note')==='1')return;
  if(node.tagName==='IMG'){
    const emoji=inlineEmojiText({className:node.getAttribute('class'),alt:node.getAttribute('alt'),
      src:node.getAttribute('src')||node.getAttribute('data-src')});
    if(emoji){parent.append(document.createTextNode(emoji));return;}
  }
  if(!source&&(isFootnoteBacklink(node)||(node.tagName==='SUP'&&Array.from(node.childNodes).some(isFootnoteBacklink)&&
    Array.from(node.childNodes).every(child=>child.nodeType===3?!child.textContent.trim():isFootnoteBacklink(child)))))return;
  if(source&&!newsletter&&$('footnotePopup').showPopover){
    if(asterisk?.supRefs.has(node)){
      const pill=appendInlineFootnotePill(parent,asterisk.note,base,source,'*',{stripLeadingAsterisk:true});
      if(anchors&&!anchors.noteToRef.has(asterisk.note))anchors.noteToRef.set(asterisk.note,pill);
      return;
    }
    if(node.tagName==='LABEL'&&/(?:^|\s)(?:margin-toggle|sidenote-number)(?=\s|$)/i.test(node.getAttribute('class')||''))return;
    if(node.tagName==='SPAN'&&/(?:^|\s)modern-footnotes-footnote(?=\s|$)/i.test(node.getAttribute('class')||'')&&
       isInlineFootnoteNode(node.nextElementSibling))return;
    const dataNote=inlineDataFootnote(node);
    if(dataNote){
      appendInlineFootnotePill(parent,dataNote,base,source,footnoteMarkerLabel(node.textContent));
      return;
    }
    if(isInlineFootnoteNode(node)){
      const summary=node.tagName==='DETAILS'?node.querySelector('summary'):null;
      const label=footnoteMarkerLabel(node.getAttribute('data-footnote-number')||summary?.textContent||inlineFootnoteSiblingLabel(node));
      const note=summary?{childNodes:Array.from(node.childNodes).filter(child=>child!==summary)}:node;
      appendInlineFootnotePill(parent,note,base,source,label);
      return;
    }
  }
  const isRootParent=Boolean(anchors?.root&&parent===anchors.root);
  const rootChildren=isRootParent?(anchors.root.childNodes||anchors.root.children):null;
  const rootStart=rootChildren?rootChildren.length:0;
  const isFootnoteNote=Boolean(anchors&&anchors.noteToRef.has(node));
  const isExplicitFootnoteContainer=Boolean(anchors&&!newsletter&&node.matches?.(footnoteContainerSelector));
  const footnoteBlocksBefore=anchors?anchors.footnoteBlocks.size:0;
  const section=source&&newsletter!=='html'&&isBoxedArticleSection(node);
  if(section)appendSectionDivider(parent);
  let el=parent,isDataTable=false;
  let customFootnoteLabel=null;
  if(node.tagName==='VIDEO'){
    const sources=[];
    const directSrc=webUrl(node.getAttribute('src'),base);
    if(directSrc?.protocol==='https:')sources.push({src:directSrc.href,type:node.getAttribute('type')||''});
    for(const child of node.querySelectorAll?.('source[src]')||[]){
      const srcUrl=webUrl(child.getAttribute('src'),base);
      if(srcUrl?.protocol==='https:')sources.push({src:srcUrl.href,type:child.getAttribute('type')||''});
    }
    const chosen=sources.find(item=>/mp4/i.test(item.type)||/\.mp4(?:$|[?#])/i.test(item.src))||sources[0];
    if(!chosen)return;
    const renderInline=settings?.inlineVideos?settings.inlineVideos()!==false:true;
    if(!renderInline){
      const link=document.createElement('a');
      link.className='article-video-link';
      link.href=chosen.src;
      link.target='_self';
      link.rel='noopener noreferrer';
      link.textContent='View embedded video';
      if(parent.tagName==='P'||parent.tagName==='LI'){
        parent.append(link);
      }else{
        const p=document.createElement('p');
        p.append(link);
        parent.append(p);
      }
      return;
    }
    const videoEl=document.createElement('video');
    videoEl.className='article-video';
    videoEl.controls=true;
    videoEl.playsInline=true;
    videoEl.setAttribute('playsinline','');
    videoEl.preload='none';
    if(node.hasAttribute('loop'))videoEl.loop=true;
    if(node.hasAttribute('muted')||node.hasAttribute('autoplay'))videoEl.muted=true;
    const posterUrl=webUrl(node.getAttribute('poster'),base);
    if(posterUrl?.protocol==='https:')videoEl.poster=posterUrl.href;
    (videoEl.dataset ||= {}).videoSrc=chosen.src;
    if(chosen.type)videoEl.dataset.videoType=chosen.type;
    parent.append(videoEl);
    return;
  }
  const video=sourceVideoLinks.get(node),postLink=sourcePostLinks.get(node),social=sourceSocialCards.get(node);
  if(source&&newsletter!=='html'&&isImageCaption(node)){
    el=document.createElement('span');el.className='article-caption';parent.append(el);
  }else if(articleTags.has(node.tagName)||newsletter==='html'&&newsletterLayoutTags.has(node.tagName)||newsletter&&node.tagName==='DIV'){
    isDataTable=Boolean(newsletter==='html'&&node.tagName==='TABLE'&&!parent.closest?.('.newsletter-table-scroll')&&isNewsletterDataTable(node));
    const imageSrc=node.tagName==='IMG'
      ?newsletter?newsletterImageSource(node.getAttribute('src'),base):articleImageCandidates(node.getAttribute('src'),base,secureImages)[0]||webUrl(node.getAttribute('src'),base)?.href
      :null;
    if(node.tagName==='IMG'&&(!imageSrc||isGeneratedArticleImage(imageSrc)))return;
    el=document.createElement(social&&!shouldExpandSocial(social.provider)?'A':node.tagName);
    if(node.tagName==='UL'&&newsletter!=='html'){
      const cls=node.getAttribute('class')||'';
      const items=node.querySelectorAll?.('li')||[];
      const tagLinks=node.querySelectorAll?.('a[rel~="tag"]')||[];
      if(/\btag-list\b/i.test(cls)||(items.length>=2&&tagLinks.length===items.length))el.className='article-tag-list';
    }
    if(newsletter==='html')applyEmailPresentation(node,el,{preserveTableWidth:isDataTable});
    if(node.tagName==='PRE'&&newsletter!=='html')(el.dataset ||= {}).swipeIgnore='true';
    if(newsletter==='html'&&['TD','TH'].includes(node.tagName)){
      el.colSpan=Math.max(1,Math.min(12,Number(node.getAttribute('colspan'))||1));
      el.rowSpan=Math.max(1,Math.min(30,Number(node.getAttribute('rowspan'))||1));
    }
    if(node.tagName==='A'||node.tagName==='IMG'){
      const attribute=node.tagName==='A'?'href':'src';
      const raw=node.tagName==='IMG'?imageSrc:node.getAttribute(attribute);
      if(raw)try{
        const url=new URL(raw,base);
        if(url.protocol==='https:'||url.protocol==='http:'||node.tagName==='IMG'&&newsletter&&url.protocol==='data:'){
          if(node.tagName==='A'){
            el.href=url.href;el.target='_self';el.rel='noopener noreferrer';
            const note=findFootnote(node,url,base,source);
            if(note&&$('footnotePopup').showPopover){
              try{el.href=new URL(url.hash,base).href;}catch{}
              const label=footnoteMarkerLabel(node.textContent);
              configureFootnoteReference(el,note,base,label||node.textContent.trim());
              if(anchors&&!anchors.noteToRef.has(note))anchors.noteToRef.set(note,el);
              if(label&&!Array.from(node.childNodes).some(child=>child.nodeType===1&&child.tagName==='IMG')){
                customFootnoteLabel=label;
              }
            }else if(anchors&&url.hash&&isSameDocumentFragment(raw,url,base,source)){
              const id=decodeFragmentId(url.hash);
              if(id)anchors.pending.push({link:el,id,isBacklink:isFootnoteBacklink(node),sourceNode:node,fromFeed:isFeedLikeUrl(url)});
            }
          }else{
            const description=imageDescription(node)||descriptions?.get(articleImageKey(url.href))||'';
            el.src=url.href;el.loading='lazy';el.referrerPolicy='no-referrer';el.alt=description;
            if(description)el.title=description;
            const viewerSrc=articleImageViewerSrc.get(node)||upscaleCdnImageUrl(url.href)||'';
            if(viewerSrc&&viewerSrc!==url.href)el.dataset.viewerSrc=viewerSrc;
            const styleAttr=node.getAttribute('style')||'';
            const styleWidth=Number(styleAttr.match(/(?:^|;)\s*(?:max-)?width\s*:\s*(\d+(?:\.\d+)?)px/i)?.[1]||0);
            const styleHeight=Number(styleAttr.match(/(?:^|;)\s*(?:max-)?height\s*:\s*(\d+(?:\.\d+)?)px/i)?.[1]||0);
            const width=Number(node.getAttribute('width'))||styleWidth,height=Number(node.getAttribute('height'))||styleHeight;
            if(newsletter&&width>1&&width<=4096&&height>1&&height<=4096){el.width=Math.round(width);el.height=Math.round(height);}
            const linkedAnchor=node.closest?.('a[href]');
            const nearestAnchor=parent.closest?.('a');
            const outputAnchor=nearestAnchor&&Boolean(nearestAnchor.href||nearestAnchor.getAttribute?.('href'))?nearestAnchor:null;
            const linkUrl=linkedAnchor&&webUrl(linkedAnchor.getAttribute('href'),base);
            const socialNameRe=/\b(?:facebook|twitter|x|instagram|mastodon|fosstodon|bluesky|bsky|youtube|tiktok|threads|linkedin|pinterest|reddit|discord|github|rss|telegram|whatsapp|matrix|twitch)\b/i;
            const socialHostRe=/(?:^|\.)(?:facebook\.com|fb\.com|twitter\.com|x\.com|instagram\.com|mastodon\.|fosstodon\.org|bsky\.app|youtube\.com|youtu\.be|tiktok\.com|threads\.net|threads\.com|linkedin\.com|pinterest\.|reddit\.com|discord\.gg|discord\.com|discordapp\.com|github\.com|t\.me|whatsapp\.com)$/i;
            const imgFile=url.pathname.split('/').pop()||'';
            const isSocialLinkTarget=Boolean(linkUrl&&socialHostRe.test(linkUrl.hostname)&&!(linkedAnchor?.textContent||'').trim());
            const isSocialIcon=Boolean(
              (isSocialLinkTarget&&(socialNameRe.test(description)||socialNameRe.test(imgFile)||width>0&&width<=64||height>0&&height<=64))||
              ((socialNameRe.test(description)||socialNameRe.test(imgFile))&&(width>0&&width<=64||height>0&&height<=64||/(?:icon|logo|badge|social|512|256|128|64|48|36|32)\b/i.test(imgFile)))
            );
            const secondary=isSocialIcon||width>0&&width<240||height>0&&height<=64||/\b(?:logo|icon)\b/i.test(description);
            if(secondary&&newsletter!=='html'){
              el.className=isSocialIcon?'article-image-small article-image-social-icon':'article-image-small';
              if(isSocialIcon){
                el.style.maxWidth='28px';
                el.style.maxHeight='28px';
              }else{
                if(width>0)el.style.maxWidth=`min(100%, ${Math.min(220,Math.round(width))}px)`;
                if(height>0&&!(width>0))el.style.maxHeight=Math.min(220,Math.round(height))+'px';
              }
            }else if(isSocialIcon&&newsletter==='html'){
              el.style.maxWidth='28px';
              el.style.maxHeight='28px';
              el.style.width='auto';
              el.style.height='auto';
            }
            if(newsletter)el.addEventListener('error',()=>{collapseDeadArticleImage(el);},{once:true});
            else{
              const fallback=articleImageFallbacks.get(node)||articleImageCandidates(node.getAttribute('src'),base,secureImages)[1]||'';
              el.addEventListener('error',()=>{
                if(fallback&&fallback!==el.src&&el.dataset.fallbackTried!=='1'){
                  el.dataset.fallbackTried='1';
                  el.src=fallback;
                  return;
                }
                collapseDeadArticleImage(el);
              });
            }
            if(source&&isXkcdComicImage(url.href))comicAltText.set(el,[node.getAttribute('title')?.trim(),el.alt.trim()]);
            const directImage=linkUrl&&isDirectImageLink(linkUrl,url.href);
            const hasPageLink=Boolean(linkUrl&&!directImage);
            if(source&&!isSocialIcon&&!(secondary&&hasPageLink&&outputAnchor)){
              makeArticleImage(el,Boolean(outputAnchor||linkedAnchor));
              if(hasPageLink&&!secondary){
                (el.dataset ||= {}).imageLinkUrl=linkUrl.href;
              }
            }
          }
        }
      }catch{/* Leave malformed URLs inactive. */}
    }
    if(video)formatVideoLink(el,video);
    if(postLink!==undefined)formatSourceLink(el,node.textContent,postLink);
    if(social){
      if(shouldExpandSocial(social.provider))formatSocialCard(el,social);
      else formatCompactSocialLink(el,social);
    }
    if(customFootnoteLabel!==null)el.append(document.createTextNode(customFootnoteLabel));
    const isGifImage=el.tagName==='IMG'&&!el.classList.contains('article-image-small')&&newsletter!=='html'&&/\.gif(?:$|[?#])/i.test(el.getAttribute?.('src')||el.src||'');
    const linkedImagePageUrl=el.tagName==='IMG'?el.dataset?.imageLinkUrl||'':'';
    if(isDataTable){
      const wrapper=document.createElement('div');
      wrapper.className='newsletter-table-scroll';
      (wrapper.dataset ||= {}).swipeIgnore='true';
      wrapper.append(el);
      parent.append(wrapper);
    }else if(isGifImage||linkedImagePageUrl){
      const frame=document.createElement('span');
      frame.className=isGifImage?'gif-frame image-overlay-frame':'image-overlay-frame';
      const controls=document.createElement('span');
      controls.className='image-overlay-controls';
      frame.append(el);
      if(isGifImage){
        const still=document.createElement('canvas');
        still.className='gif-still';
        still.setAttribute('aria-hidden','true');
        const toggle=document.createElement('button');
        toggle.type='button';
        toggle.className='gif-toggle';
        toggle.setAttribute('aria-label','Pause GIF');
        toggle.setAttribute('aria-pressed','false');
        (toggle.dataset ||= {}).swipeIgnore='true';
        const pauseSvg='<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
        const playSvg='<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg>';
        toggle.innerHTML=pauseSvg;
        toggle.addEventListener('click',event=>{
          event.preventDefault();
          event.stopPropagation();
          const paused=frame.dataset.gifPaused==='true';
          if(!paused){
            const w=el.naturalWidth||el.clientWidth||300,h=el.naturalHeight||el.clientHeight||200;
            still.width=w;still.height=h;
            try{still.getContext?.('2d')?.drawImage(el,0,0,w,h);}catch{/* Ignore canvas errors in non-browser test DOMs. */}
            frame.dataset.gifPaused='true';
            toggle.setAttribute('aria-label','Play GIF');
            toggle.setAttribute('aria-pressed','true');
            toggle.innerHTML=playSvg;
          }else{
            delete frame.dataset.gifPaused;
            toggle.setAttribute('aria-label','Pause GIF');
            toggle.setAttribute('aria-pressed','false');
            toggle.innerHTML=pauseSvg;
          }
        });
        frame.append(still);
        controls.append(toggle);
      }
      if(linkedImagePageUrl){
        const linkButton=document.createElement('button');
        linkButton.type='button';
        linkButton.className='image-link-button';
        const host=publisherHost(webUrl(linkedImagePageUrl));
        linkButton.setAttribute('aria-label',host?'Open link on '+host:'Open embedded link');
        linkButton.title=linkedImagePageUrl;
        (linkButton.dataset ||= {}).imageLinkUrl=linkedImagePageUrl;
        linkButton.dataset.swipeIgnore='true';
        linkButton.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
        linkButton.addEventListener('click',event=>{
          event.preventDefault();
          event.stopPropagation();
          followReaderUrl(linkedImagePageUrl);
        });
        controls.append(linkButton);
      }
      frame.append(controls);
      parent.append(frame);
      el.addEventListener?.('load',()=>{syncImageOverlay(el,frame,newsletter);});
      if(el.complete&&el.naturalWidth>0)syncImageOverlay(el,frame,newsletter);
    }else{
      if(el.tagName==='IMG'&&el.src){
        el.addEventListener?.('load',()=>{syncImageOverlay(el,null,newsletter);});
        if(el.complete&&el.naturalWidth>0)syncImageOverlay(el,null,newsletter);
      }
      parent.append(el);
    }
  }
  if(anchors)recordAnchorTarget(anchors,node,el);
  const prevTop=anchors?anchors.currentRootChild:null;
  if(isRootParent&&el!==parent)anchors.currentRootChild=el;
  if(isFootnoteNote&&anchors.currentRootChild)anchors.footnoteBlocks.add(anchors.currentRootChild);
  const finishFootnoteTracking=()=>{
    if(anchors)anchors.currentRootChild=prevTop;
    if(!rootChildren)return;
    const markExplicit=isExplicitFootnoteContainer&&anchors.footnoteBlocks.size>footnoteBlocksBefore;
    if(isFootnoteNote||markExplicit){
      for(let i=rootStart;i<rootChildren.length;i++){
        anchors.footnoteBlocks.add(rootChildren[i]);
        if(markExplicit)anchors.explicitFootnoteBlocks.add(rootChildren[i]);
      }
    }
  };
  if(video||postLink!==undefined||social||customFootnoteLabel!==null){finishFootnoteTracking();return;}
  if(source&&node.tagName==='SUP'&&$('footnotePopup').showPopover){
    const kids=Array.from(node.childNodes),elements=kids.filter(child=>child.nodeType===1);
    if(elements.length===1&&elements[0].tagName==='A'&&kids.length>1&&kids.every(child=>child===elements[0]||(child.nodeType===3&&/^[\s[\]()]*$/.test(child.textContent)))){
      const raw=elements[0].getAttribute('href'),linkUrl=raw?webUrl(raw,base):null;
      if(linkUrl&&findFootnote(elements[0],linkUrl,base,source)){
        copyArticleNode(elements[0],el,base,source,descriptions,newsletter,secureImages,newsletterLinks);
        if(section)appendSectionDivider(parent);
        finishFootnoteTracking();
        return;
      }
    }
  }
  for(const child of node.childNodes)copyArticleNode(child,el,base,source,descriptions,newsletter,secureImages,newsletterLinks);
  if(isDataTable){
    const rows=Array.from(el.querySelectorAll?.('tr')||[]).filter(tr=>!tr.closest?.('table')||tr.closest('table')===el);
    const maxCols=Math.max(0,...rows.map(tr=>Array.from(tr.children||[]).filter(c=>c.tagName==='TD'||c.tagName==='TH').length));
    for(const cell of el.querySelectorAll?.('td, th')||[]){
      if(cell.closest?.('table')&&cell.closest('table')!==el)continue;
      const text=cell.textContent.replace(/\s+/g,' ').trim();
      if(text&&text.length<=16&&(/^[\s$€£¥+-]*\d[\d,./:%\s-]*%?$/.test(text)||(cell.tagName==='TH'&&text.length<=12))){
        cell.classList?.add('newsletter-cell-nowrap');
      }
    }
    const rawWidth=node.getAttribute('width')?.trim()||'';
    const styleWidth=el.style.width?.trim()||'';
    const pxMatch=(/^\d+(?:\.\d+)?$/.test(rawWidth)?rawWidth:styleWidth.match(/^(\d+(?:\.\d+)?)px$/i)?.[1])||'';
    const explicitPx=Number(pxMatch)||0;
    const minWidth=Math.min(640,Math.max(explicitPx,maxCols>=3?Math.max(460,maxCols*110):380));
    if(!el.style.minWidth)el.style.minWidth=minWidth+'px';
  }
  if(section)appendSectionDivider(parent);
  finishFootnoteTracking();
}
function removeTumblrImageLabels(source,base){
  const labels=new Set(source.body.querySelectorAll?.('.tmblr-alt-text-helper')||[]);
  // Some extracted Tumblr markup has lost the helper's class but retained its label.
  let isTumblr=false;
  try{isTumblr=/(?:^|\.)tumblr\.com$/.test(new URL(base).hostname);}catch{/* Keep generic captions for an invalid article URL. */}
  if(isTumblr)for(const figure of source.body.querySelectorAll?.('figure')||[]){
    if(figure.querySelector('img'))for(const child of figure.childNodes){
      if(child.textContent?.trim()==='ALT'&&!child.querySelector?.('.tmblr-alt-text-helper'))labels.add(child);
    }
  }
  for(const label of labels)if(label.textContent.trim()==='ALT')label.remove();
  return labels.size>0;
}
function storyAuthorNames(story){
  const value=String(articleAuthor(story,feeds[story.story_feed_id])||story.story_authors||'').trim();
  if(!value||/^(?:unknown(?: author)?|n\/?a)$/i.test(value))return [];
  return [...new Set(value.split(/\s*(?:,|;|\s&\s|\sand\s)\s*/i).map(name=>name.trim()).filter(name=>name.length>2))];
}
function authorImageContext(image){
  const parts=[];
  for(let node=image,depth=0;node&&depth<5;node=node.parentElement,depth++){
    if(node.tagName)parts.push(node.tagName);
    for(const name of ['class','id','itemprop','rel','aria-label','data-testid','data-author','role','href']){
      const value=node.getAttribute?.(name);
      if(value)parts.push(value);
    }
    if(typeof node.className==='string'&&node.className)parts.push(node.className);
  }
  return parts.join(' ');
}
function isAuthorPortraitElement(image,authors=[]){
  const src=image?.getAttribute?.('src')||image?.getAttribute?.('data-src')||
    image?.getAttribute?.('data-original')||image?.src||'';
  return isAuthorPortraitImage({
    src,alt:image?.getAttribute?.('alt')||'',title:image?.getAttribute?.('title')||'',
    context:authorImageContext(image),authors
  });
}
function authorPortraitRemovalTarget(image,body){
  let fallback=image;
  for(let node=image,depth=0;node&&node!==body&&depth<5;node=node.parentElement,depth++){
    const metadata=[node.getAttribute?.('class'),node.getAttribute?.('id'),node.getAttribute?.('itemprop'),
      node.getAttribute?.('rel'),node.getAttribute?.('data-testid'),node.getAttribute?.('aria-label'),
      node.getAttribute?.('href')].filter(Boolean).join(' ');
    if(/(?:^|[\\/._\s-])(?:authors?|byline|profile|avatar|headshot|contributors?|writers?)(?=$|[\\/._\s-])/i.test(metadata))return node;
    if(node!==image&&['FIGURE','P','LI'].includes(node.tagName))fallback=node;
  }
  return fallback;
}
function storyAuthorPortraitKeys(story){
  if(!story||typeof story!=='object')return new Set();
  const authors=storyAuthorNames(story),cached=authorPortraitCache.get(story);
  if(cached&&cached.body===story.body&&cached.content===story.story_content&&cached.names===authors.join('|'))return cached.keys;
  const keys=new Set();
  for(const html of new Set([story.body,story.story_content].filter(value=>typeof value==='string'&&value.trim()))){
    try{
      const doc=new DOMParser().parseFromString(html,'text/html');
      for(const image of doc.querySelectorAll?.('img')||doc.body?.querySelectorAll?.('img')||[]){
        if(!isAuthorPortraitElement(image,authors))continue;
        const value=image.getAttribute?.('src')||image.getAttribute?.('data-src')||image.getAttribute?.('data-original');
        const url=value&&webUrl(value,story.story_permalink);
        const key=url&&articleImageKey(url.href);
        if(key)keys.add(key);
      }
    }catch{/* An unreadable fragment must not prevent the article from rendering. */}
  }
  authorPortraitCache.set(story,{body:story.body,content:story.story_content,names:authors.join('|'),keys});
  return keys;
}
function isStoryAuthorPortraitUrl(story,value,authors=storyAuthorNames(story),keys=storyAuthorPortraitKeys(story)){
  return isAuthorPortraitImage({src:value,authors})||keys.has(articleImageKey(value));
}
function removeAuthorPortraits(body,authors=[]){
  for(const image of body.querySelectorAll?.('img')||[]){
    if(!isAuthorPortraitElement(image,authors))continue;
    authorPortraitRemovalTarget(image,body).remove?.();
  }
}
function storyFeedUrls(story){
  const feed=story?feeds[story.story_feed_id]:null;
  return [webUrl(feed?.feed_address),webUrl(feed?.feed_link)].filter(Boolean);
}
function clean(html,base=stories[0]?.story_permalink||location.href,descriptions,edit,newsletter,secureImages,kind,coverUrl,authors=[],feedUrls=[],newsletterLinks=false){
  const source=new DOMParser().parseFromString(html||'','text/html');
  if(feedUrls?.length)sourceFeedUrls.set(source,feedUrls);
  const anchors={root:null,targets:new Map(),noteToRef:new Map(),pending:[],footnoteBlocks:new Set(),explicitFootnoteBlocks:new Set(),currentRootChild:null};
  copyAnchors.set(source,anchors);
  const preserveImageOrder=edit?.(source)===true;
  if(kind||/(?:bsky\.app|youtu\.be|youtube(?:-nocookie)?\.com|ytimg\.com|vimeo\.com|data-vimeo-(?:id|url)|data-embed-src|data-youtube-id|music\.apple\.com|open\.spotify\.com|soundcloud\.com|bandcamp\.com|instagram\.com|instagr\.am|instagram-media|twitter\.com|x\.com|twitter-tweet|threads\.net|threads\.com|text-post-media|mastodon-embed|bluesky-embed|data-provider=)/i.test(html||''))normalizePostMedia(source,base,kind);
  removeTumblrImageLabels(source,base);
  cleanArticleControls(source,base,newsletter,authors);
  if(newsletter){normalizeNewsletterImages(source,base,secureImages);labelNewsletterImageLinks(source,base);}
  else{
    normalizeArticleImages(source,base,secureImages);
    if($('footnotePopup').showPopover){
      const asteriskNote=detectAsteriskFootnote(source);
      if(asteriskNote)asteriskFootnotes.set(source,asteriskNote);
    }
  }
  const out=document.createDocumentFragment();
  if(newsletter==='html'){
    const email=document.createElement('div');email.className='newsletter-email';
    const layout=document.createElement('div');layout.className='newsletter-email-layout';
    const message=document.createElement('div');
    applyEmailPresentation(source.body,message);
    for(const node of source.body.childNodes)copyArticleNode(node,message,base,source,descriptions,newsletter,secureImages,newsletterLinks);
    resolveInAppAnchors(anchors,base);
    layout.append(message);email.append(layout);out.append(email);
    let imageFitPending=false;
    email.addEventListener('load',()=>{
      if(imageFitPending)return;
      imageFitPending=true;
      requestAnimationFrame(()=>{imageFitPending=false;fitNewsletter(email,true);});
    },true);
    requestAnimationFrame(()=>fitNewsletter(email));
    return out;
  }
  anchors.root=out;
  for(const node of source.body.childNodes)copyArticleNode(node,out,base,source,descriptions,newsletter,secureImages,newsletterLinks);
  resolveInAppAnchors(anchors,base);
  collapseArticleFootnotes(out,anchors);
  mergeSectionDividers(out);
  if(!newsletter&&!kind)keepFlickrRenditions(out,coverUrl);
  const images=Array.from(out.querySelectorAll?.('img[src]:not(.post-video-thumbnail,.post-social-image)')||[]);
  if(!newsletter&&!kind&&!preserveImageOrder)promoteTrailingLead(out,images.at(-1));
  for(const image of images){
    const block=articleImageBlock(out,image);
    if(block&&!block.textContent.trim())image.classList.add('article-image-preview');
  }
  stitchAdjacentImages(out);
  trimLeadingEmptyNodes(out);
  return out;
}
function trimLeadingEmptyNodes(root){
  const isBlankText=text=>!String(text||'').replace(/[\s\u00a0\u200b\ufeff]+/g,'');
  const isEmptyLeadNode=node=>{
    if(!node)return false;
    if(node.nodeType===3)return isBlankText(node.textContent);
    if(node.nodeType!==1)return false;
    if(node.tagName==='BR')return true;
    if(node.matches?.('img,video,iframe,hr,svg,figure,table,pre,details'))return false;
    if(node.querySelector?.('img,video,iframe,hr,svg,figure,table,pre,details'))return false;
    return isBlankText(node.textContent);
  };
  while(root.firstChild&&isEmptyLeadNode(root.firstChild))root.firstChild.remove();
  const first=root.firstChild;
  if(!first||first.nodeType!==1)return;
  if(/^(?:P|DIV|BLOCKQUOTE|H[1-6])$/.test(first.tagName)){
    while(first.firstChild&&isEmptyLeadNode(first.firstChild)){
      first.firstChild.remove();
    }
  }else if(first.tagName==='PRE'){
    let target=first;
    while(target.firstChild&&target.firstChild.nodeType===1&&/^(?:CODE|SPAN)$/.test(target.firstChild.tagName))target=target.firstChild;
    if(target.firstChild?.nodeType===3){
      target.firstChild.textContent=target.firstChild.textContent.replace(/^(?:[ \t]*\r?\n)+/,'');
    }
  }
}

const newsletterWidths=new WeakMap();
function fitNewsletter(email,force=false){
  const available=email?.clientWidth;
  if(!available||!force&&newsletterWidths.get(email)===available)return;
  newsletterWidths.set(email,available);
  const layout=email.firstElementChild;
  layout.style.removeProperty('width');
  layout.style.removeProperty('zoom');
  const natural=layout.scrollWidth;
  if(natural>available+1){
    layout.style.width=natural+'px';
    // Zoom affects layout height along with the visual scale, so the page can
    // still scroll naturally to the next article action below the email.
    layout.style.zoom=String(available/Math.max(natural,layout.scrollWidth));
  }
}

function webUrl(value,base){
  if(typeof value!=='string'||!value.trim())return null;
  try{
    const url=new URL(value,base);
    return ['https:','http:'].includes(url.protocol)&&!url.username&&!url.password?url:null;
  }catch{return null;}
}
function isSubstackStory(story){
  const permalink=webUrl(story.story_permalink),feed=feeds[story.story_feed_id];
  if([permalink,webUrl(story.id),webUrl(feed?.feed_address),webUrl(feed?.feed_link)].some(url=>url&&/(?:^|\.)substack\.com$/.test(url.hostname)))return true;
  // Publications can use their own domain while retaining Substack's post path and image hosting.
  const cover=story.image_urls?.[0],host=webUrl(cover)?.hostname;
  return permalink?.pathname.startsWith('/p/')&&(host==='substackcdn.com'||host==='cdn.substack.com'||
    articleImageKey(cover).startsWith('substack-post-media.s3.amazonaws.com/public/images/'));
}
function isNewsletterSource(story,feed={}){
  if(isNewsletter(story,feed)||isSubstackStory(story))return true;
  if(String(feed?.feed_title||'').includes('📧'))return true;
  const permalink=webUrl(story?.story_permalink);
  const coverHost=webUrl(story?.image_urls?.[0])?.hostname||'';
  if(permalink?.pathname?.startsWith('/p/')&&/^(?:media\.beehiiv\.com|beehiiv-images-production\.s3\.amazonaws\.com)$/i.test(coverHost))return true;
  return [permalink,webUrl(story?.id),webUrl(feed?.feed_address),webUrl(feed?.feed_link)].some(url=>
    url&&/(?:^|\.)(?:substack\.com|beehiiv\.com|buttondown\.(?:email|com)|mailchi\.mp|campaign-archive\.com|convertkit\.com|kit\.com|ghost\.io|revue\.co|paragraph\.xyz|mirror\.xyz)$/i.test(url.hostname)
  );
}
function isDirectImageLink(linkUrl,imageHref){
  if(!linkUrl)return false;
  const targetKey=articleImageKey(linkUrl.href),imageKey=imageHref?articleImageKey(imageHref):'';
  if(targetKey&&imageKey&&targetKey===imageKey)return true;
  if(/\.(?:avif|gif|jpe?g|png|webp|svg|bmp)$/i.test(linkUrl.pathname))return true;
  return /(?:^|\.)substackcdn\.com$/i.test(linkUrl.hostname)&&/^\/image\//i.test(linkUrl.pathname);
}
function isClickRedirectUrl(linkUrl){
  if(!linkUrl)return false;
  if(/(?:^|\.)(?:link\.mail\.beehiiv\.com|awstrack\.me|mandrillapp\.com|sendgrid\.net|list-manage\.com|mlsend\.com|convertkit-mail\d*\.com|hubspotlinks\.com|createsend\d*\.com|klclick\d*\.com|customeriomail\.com|rs6\.net|email\.mg\.|clicks?\.|links?\.|tracking\.|trk\.)/i.test(linkUrl.hostname))return true;
  return /^\/(?:ls\/click|track\/click|click\/|ss\/c\/|c\/e\/|redirect\/|CL0\/|f\/a\/|u\/click)/i.test(linkUrl.pathname);
}
function publisherHost(url){return url?.hostname.replace(/^www\./i,'');}
function samePost(a,b){
  return a&&b&&publisherHost(a)===publisherHost(b)&&a.pathname.replace(/\/$/,'')===b.pathname.replace(/\/$/,'')&&a.search===b.search;
}
const linkingTo=/^\s*(?:📎|🔗)?\s*linking to\s+/iu;
function linkPost(story){
  const feed=feeds[story.story_feed_id]||{},homepage=feedHomepage(feed),cached=linkPosts.get(story);
  if(cached?.homepage===homepage)return cached.post;
  let post=null;
  const html=story.story_content||'',target=webUrl(story.story_permalink),home=webUrl(homepage);
  const quoted=/<blockquote\b/i.test(html);
  if(target&&!shortPostKind(story,feed)&&!isNewsletter(story,feed)&&(quoted||/linking to\s/i.test(html))&&(!home||publisherHost(home)!==publisherHost(target))){
    const doc=new DOMParser().parseFromString(html,'text/html');
    const guid=webUrl(story.id);
    const links=Array.from(doc.body.querySelectorAll?.('a[href]')||[],link=>({
      url:webUrl(link.getAttribute('href'),homepage||target.href),
      rel:link.getAttribute('rel')||'',
      label:link.textContent.trim()
    }));
    // Prefer the source permalink by URL identity, not its visible label.
    // Feed readers and publishers vary the label and may omit its symbol.
    const sourceLink=links.find(({url})=>url&&samePost(url,guid))||
      links.find(({url,rel})=>url&&/\bbookmark\b/i.test(rel)&&
        publisherHost(url)!==publisherHost(target)&&home&&publisherHost(url)===publisherHost(home));
    const bookmark=sourceLink?.url||links.find(({url,rel,label})=>
      url&&publisherHost(url)!==publisherHost(target)&&
      (/\bbookmark\b/i.test(rel)||/^[\p{P}\p{S}\s]*(?:permalink|original(?:\s+post)?|source(?:\s+post)?)[\p{P}\p{S}\s]*$/iu.test(label))&&
      (home?publisherHost(url)===publisherHost(home):samePost(url,guid)))?.url;
    // A link post can identify the target with a quote or an explicit opening attribution.
    const source=bookmark||(publisherHost(guid)===publisherHost(home)?guid:null);
    const opening=doc.body.firstElementChild;
    const announced=opening?.tagName==='P'&&linkingTo.test(opening.textContent)&&
      Array.from(opening.querySelectorAll('a[href]')).some(link=>samePost(webUrl(link.getAttribute('href'),target.href),target));
    if(source&&publisherHost(source)!==publisherHost(target)&&(announced||quoted)){
      post={sourceUrl:source.href,targetUrl:target.href,targetHost:publisherHost(target)};
    }
  }
  linkPosts.set(story,{homepage,post});
  return post;
}
function isPublisherHeadlineCandidate(story){
  if(!story||isBookmarkStory(story))return false;
  const feed=feeds[story.story_feed_id]||{},homepage=feedHomepage(feed),source=webUrl(story.story_permalink);
  const home=webUrl(homepage),guid=webUrl(story.id),content=story.story_content||'';
  return Boolean(source&&/<blockquote\b/i.test(content)&&!shortPostKind(story,feed)&&!isNewsletter(story,feed)&&
    (home&&publisherHost(home)===publisherHost(source)||guid&&samePost(guid,source)));
}
function parsePublisherHeadline(html,story){
  const source=webUrl(story?.story_permalink);
  if(!source||typeof html!=='string'||!html.trim())return null;
  const doc=new DOMParser().parseFromString(html,'text/html');
  const heading=doc.querySelector?.('h1')||doc.body?.querySelector?.('h1');
  const anchor=heading?.querySelector?.('a[href]')||heading?.closest?.('a[href]');
  if(!anchor)return null;
  const target=webUrl(anchor.getAttribute('href'),source.href);
  if(!target||publisherHost(target)===publisherHost(source))return null;
  const normalize=value=>String(value||'').replace(/[⇢→↗➜]\s*$/u,'').replace(/\s+/g,' ').trim().toLocaleLowerCase();
  const title=String(anchor.textContent||heading.textContent||'').replace(/[⇢→↗➜]\s*$/u,'').replace(/\s+/g,' ').trim();
  if(!title||normalize(story.story_title)&&normalize(story.story_title)!==normalize(title))return null;
  return {url:target.href,title};
}
function discoverPublisherHeadline(story){
  if(!story||isBookmarkStory(story))return Promise.resolve(null);
  hydrateFromOffline(story);
  if(story.publisherHeadlineChecked){
    if(story.publisherHeadline)publisherHeadlines.set(story,story.publisherHeadline);
    return Promise.resolve(story.publisherHeadline||null);
  }
  if(!isPublisherHeadlineCandidate(story))return Promise.resolve(null);
  const feed=feeds[story.story_feed_id]||{},homepage=feedHomepage(feed),source=webUrl(story.story_permalink),content=story.story_content||'';
  const cached=publisherHeadlineChecks.get(story);
  if(cached?.homepage===homepage&&cached.id===story.id&&cached.permalink===story.story_permalink&&cached.content===story.story_content)return cached.promise;
  // BirchTree-style link posts already have a citation in the feed body and are
  // promoted by promoteOpeningCitation. Only inspect the publisher page when
  // the outbound headline link is absent from that opening citation.
  const feedDoc=new DOMParser().parseFromString(content,'text/html');
  const opening=feedDoc.body?.firstElementChild;
  if(opening?.tagName==='P'&&opening.nextElementSibling?.tagName==='BLOCKQUOTE'){
    promoteOpeningCitation(feedDoc,source.href);
    const link=opening.querySelector('a[href]');
    if(link&&sourcePostLinks.has(link)){
      const none=Promise.resolve(null);
      story.publisherHeadline=null;story.publisherHeadlineChecked=true;
      syncPreparedStory(story);
      publisherHeadlineChecks.set(story,{homepage,id:story.id,permalink:story.story_permalink,content:story.story_content,promise:none});
      return none;
    }
  }
  if(!navigator.onLine&&!demo)return Promise.resolve(null);
  const entry={homepage,id:story.id,permalink:story.story_permalink,content:story.story_content,promise:null};
  entry.promise=(async()=>{
    try{
      const html=await fetchArchivedPage(story);
      if(typeof html!=='string'||!html.trim())return null;
      const result=parsePublisherHeadline(html,story);
      story.publisherHeadline=result;
      story.publisherHeadlineChecked=true;
      if(result)publisherHeadlines.set(story,result);
      syncPreparedStory(story);
      return result;
    }catch{
      if(publisherHeadlineChecks.get(story)===entry)publisherHeadlineChecks.delete(story);
      return null;
    }
  })();
  publisherHeadlineChecks.set(story,entry);
  return entry.promise;
}

function removeLinkPostNavigation(doc,post){
  const source=webUrl(post.sourceUrl),target=webUrl(post.targetUrl);
  for(const paragraph of Array.from(doc.body.children||[])){
    if(paragraph.tagName!=='P')continue;
    const links=Array.from(paragraph.querySelectorAll('a[href]'));
    if(!links.length||!links.every(link=>{
      const url=webUrl(link.getAttribute('href'),source.href);
      return samePost(url,source)||samePost(url,target);
    }))continue;
    const text=paragraph.cloneNode(true);
    for(const link of text.querySelectorAll('a'))link.remove();
    if(!/[\p{L}\p{N}]/u.test(text.textContent)||/^\s*(?:📎|🔗)?\s*linking to\s*$/iu.test(text.textContent))paragraph.remove();
  }
}
function promoteOpeningCitation(doc,base){
  const opening=doc.body.firstElementChild;
  if(opening?.tagName!=='P'||opening.nextElementSibling?.tagName!=='BLOCKQUOTE')return;
  const links=opening.querySelectorAll('a[href]');
  if(links.length!==1||opening.querySelector('img,iframe,br'))return;
  const [link]=links;
  const target=webUrl(link.getAttribute('href'),base),title=link.textContent.trim();
  if(!target||publisherHost(target)===publisherHost(webUrl(base))||mediaDestination(target.href)||!title||
    /^(?:https?:\/\/|www\.)/i.test(title))return;
  const before=doc.createRange();before.selectNodeContents(opening);before.setEndBefore(link);
  const after=doc.createRange();after.selectNodeContents(opening);after.setStartAfter(link);
  const credit=before.toString().trim();
  if(after.toString().trim()||credit&&!/^[\p{L}\p{M}][\p{L}\p{M}\s.,’'&–-]{0,99}:$/u.test(credit))return;
  sourcePostLinks.set(link,credit.slice(0,-1).trim()||publisherHost(target));
  opening.replaceChildren(link);
}
function mediaDestination(value,base){
  const url=webUrl(value,base);
  if(!url)return null;
  const host=publisherHost(url);
  const youtube=['youtube.com','youtube-nocookie.com','m.youtube.com','music.youtube.com'].includes(host);
  const videoId=youtube?(url.pathname.match(/^\/(?:embed|shorts|live|v|e)\/([\w-]{11})\/?$/)?.[1]||
    (/^\/watch\/?$/.test(url.pathname)?url.searchParams.get('v'):null)):
    host==='youtu.be'?url.pathname.replace(/^\/|\/$/g,''):null;
  if(/^[\w-]{11}$/.test(videoId||''))return {url:youtubeWatchUrl(videoId),label:'Watch on YouTube',videoId,provider:'youtube'};
  const vimeoMatch=host==='player.vimeo.com'
    ?url.pathname.match(/^\/video\/(\d+)(?:\/([0-9a-f]{6,32}))?\/?$/i)
    :host==='vimeo.com'
      ?url.pathname.match(/^\/(?:(?:video|manage\/videos)\/|channels\/[^/]+\/|groups\/[^/]+\/videos\/|(?:album|showcase)\/\d+\/video\/|ondemand\/[^/]+\/)?(\d+)(?:\/([0-9a-f]{6,32}))?\/?$/i)
      :null;
  if(vimeoMatch){
    const rawHash=vimeoMatch[2]||url.searchParams.get('h')||'';
    const hash=/^[0-9a-f]{6,32}$/i.test(rawHash)?rawHash:'';
    return {url:vimeoWatchUrl(vimeoMatch[1],hash),label:'Watch on Vimeo',videoId:vimeoMatch[1],provider:'vimeo',...(hash?{hash}:{})};
  }
  if(host==='music.apple.com'){
    const trackId=url.searchParams.get('i');
    const albumMatch=url.pathname.match(/\/(?:album|song)\/[^/]+\/(\d+)/i)||url.pathname.match(/\/(?:album|song)\/(\d+)/i);
    const lookupId=(trackId&&/^\d+$/.test(trackId)?trackId:'')||(albumMatch?.[1]||'');
    if(lookupId){
      return {url:url.href,label:'Listen on Apple Music',videoId:lookupId,provider:'apple-music',mediaKind:'music'};
    }
  }
  if(host==='open.spotify.com'){
    const spMatch=url.pathname.match(/^\/(?:embed\/)?(?:intl-[a-z-]+\/)?(track|album|playlist|episode)\/([A-Za-z0-9]+)/i);
    if(spMatch){
      const spType=spMatch[1].toLowerCase(),spId=spMatch[2];
      return {url:`https://open.spotify.com/${spType}/${spId}`,label:'Listen on Spotify',videoId:`${spType}:${spId}`,provider:'spotify',mediaKind:'music',spotifyType:spType,spotifyId:spId};
    }
  }
  if(host==='w.soundcloud.com'&&/^\/player\/?$/i.test(url.pathname)){
    const targetParam=url.searchParams.get('url')||'';
    const targetUrl=webUrl(targetParam);
    if(targetUrl){
      return {url:targetUrl.href,label:'Listen on SoundCloud',videoId:targetUrl.href,provider:'soundcloud',mediaKind:'music'};
    }
  }
  if(host==='soundcloud.com'){
    const parts=url.pathname.split('/').filter(Boolean);
    if(parts.length>=2&&!/^(?:discover|stream|upload|search|charts|stations|pages|terms-of-use|you|messages|notifications|settings)$/i.test(parts[0])){
      return {url:url.href,label:'Listen on SoundCloud',videoId:url.href,provider:'soundcloud',mediaKind:'music'};
    }
  }
  if(host==='bandcamp.com'&&/^\/EmbeddedPlayer\//i.test(url.pathname)){
    return {url:url.href,label:'Listen on Bandcamp',videoId:url.href,provider:'bandcamp',mediaKind:'music'};
  }
  if(host.endsWith('.bandcamp.com')){
    const bcMatch=url.pathname.match(/^\/(track|album)\/([^/]+)\/?$/i);
    if(bcMatch){
      const slug=decodeURIComponent(bcMatch[2]).replace(/[-_]+/g,' ').trim();
      const artist=host.replace(/\.bandcamp\.com$/i,'');
      const title=slug?slug.replace(/\b\w/g,c=>c.toUpperCase()):'Listen on Bandcamp';
      return {url:url.href,label:title,channel:artist,videoId:url.href,provider:'bandcamp',mediaKind:'music'};
    }
  }
  const bluesky=blueskyDestination(url);
  if(bluesky==='post'){
    let path=url.pathname;
    try{path=decodeURIComponent(path);}catch{}
    const post=path.match(/^\/profile\/([^/]+)\/post\/([\w-]+)\/?$/);
    if(post){
      const [,actor,rkey]=post;
      return {
        url:`https://bsky.app/profile/${actor}/post/${rkey}`,
        label:'View post on Bluesky',
        social:{provider:'bluesky',actor,rkey,author:actor.startsWith('did:')?'':'@'+actor}
      };
    }
  }
  if(bluesky)return {url:url.href,label:'View profile on Bluesky'};
  if(host==='embed.bsky.app'){
    let path=url.pathname;
    try{path=decodeURIComponent(path);}catch{}
    const post=path.match(/^\/embed\/(?:at:\/\/)?([^/]+)\/app\.bsky\.feed\.post\/([\w-]+)\/?$/);
    if(post){
      const [,actor,rkey]=post;
      return {
        url:`https://bsky.app/profile/${actor}/post/${rkey}`,
        label:'View post on Bluesky',
        social:{provider:'bluesky',actor,rkey,author:actor.startsWith('did:')?'':'@'+actor}
      };
    }
  }
  if(host==='instagram.com'||host==='instagr.am'){
    const match=url.pathname.match(/^(?:\/([a-z0-9._]{1,30}))?\/(p|reels?|tv)\/([\w-]+)(?:\/embed(?:\/captioned)?)?\/?$/i);
    if(match){
      const [,user,type,shortcode]=match;
      const segment=type.toLowerCase()==='reels'?'reel':type.toLowerCase();
      return {
        url:`https://www.instagram.com/${segment}/${shortcode}/`,
        label:'View post on Instagram',
        social:{
          provider:'instagram',
          shortcode,
          author:user&&!/^(?:p|reels?|tv|explore|stories|accounts|about)$/i.test(user)?'@'+user:''
        }
      };
    }
  }
  if((host==='iframely.net'||host==='cdn.iframe.ly')&&url.searchParams.get('url')){
    return mediaDestination(url.searchParams.get('url'),base);
  }
  if(host==='twitframe.com'&&url.searchParams.get('url')){
    return mediaDestination(url.searchParams.get('url'),base);
  }
  if(host==='platform.twitter.com'||host==='platform.x.com'){
    const id=url.searchParams.get('id')?.trim();
    if(id&&/^\d+$/.test(id)){
      return {
        url:`https://x.com/i/status/${id}`,
        label:'View post on X',
        social:{provider:'twitter',statusId:id,author:''}
      };
    }
  }
  if(['twitter.com','x.com','mobile.twitter.com','mobile.x.com'].includes(host)){
    const match=url.pathname.match(/^\/(?:i\/web|([a-z0-9_]{1,30}))\/status(?:es)?\/(\d+)(?:\/(?:photo|video)\/\d+)?\/?$/i);
    if(match){
      const [,rawUser,statusId]=match;
      const user=rawUser&&rawUser.toLowerCase()!=='i'?rawUser:'';
      return {
        url:user?`https://x.com/${user}/status/${statusId}`:`https://x.com/i/status/${statusId}`,
        label:'View post on X',
        social:{provider:'twitter',statusId,author:user?'@'+user:''}
      };
    }
  }
  if(host==='threads.net'||host==='threads.com'){
    const match=url.pathname.match(/^\/@([a-z0-9._]{1,30})\/post\/([\w-]+)\/?$/i);
    if(match){
      const [,user,shortcode]=match;
      return {
        url:`https://www.threads.net/@${user}/post/${shortcode}`,
        label:'View post on Threads',
        social:{provider:'threads',shortcode,author:'@'+user}
      };
    }
  }
  const mastodonPost=url.pathname.match(/^\/@([a-z0-9._-]+)\/(\d{6,})(?:\/embed)?\/?$/i)||
    url.pathname.match(/^\/users\/([a-z0-9._-]+)\/statuses\/(\d{6,})(?:\/embed)?\/?$/i);
  if(mastodonPost&&host!=='threads.net'&&host!=='threads.com'&&host!=='tiktok.com'&&host!=='youtube.com'){
    const [,user,statusId]=mastodonPost;
    return {
      url:`https://${host}/@${user}/${statusId}`,
      label:'View post on Mastodon',
      social:{provider:'mastodon',host,statusId,author:`@${user}@${host}`}
    };
  }
  return null;
}
function youtubeWatchUrl(videoId){return 'https://www.youtube.com/watch?v='+videoId;}
function vimeoWatchUrl(videoId,hash){return 'https://vimeo.com/'+videoId+(hash?'/'+hash:'');}
const videoFrames='iframe[src],iframe[data-src],iframe[data-lazy-src],oembed[url]';
const videoFigures='figure[data-provider="youtube"][data-url],figure[data-provider="vimeo"][data-url]';
const socialFigures='figure[data-provider="bluesky"][data-url],figure[data-provider="instagram"][data-url],figure[data-provider="mastodon"][data-url],figure[data-provider="twitter"][data-url],figure[data-provider="threads"][data-url]';
const socialQuotes='blockquote.bluesky-embed,blockquote.instagram-media,blockquote.twitter-tweet,blockquote.mastodon-embed,blockquote.text-post-media';
const vimeoEmbeds='[data-vimeo-url],[data-vimeo-id]';
const socialProviders={
  bluesky:{
    name:'Bluesky',
    fallback:'View post on Bluesky',
    badge:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5.2 3.3C7.9 5.3 10.8 9.4 12 11.7c1.2-2.3 4.1-6.4 6.8-8.4 2-1.5 5.2-2.6 5.2 1 0 .7-.4 6.1-.7 7-.9 3-4.1 3.8-7 3.3 5 .8 6.3 3.6 3.5 6.4-5.2 5.3-7.5-1.3-8.1-3-.1-.3-.2-.5-.2-.5s-.1.2-.2.5c-.6 1.7-2.9 8.3-8.1 3-2.8-2.8-1.5-5.6 3.5-6.4-2.9.5-6.1-.3-7-3.3-.3-.9-.7-6.3-.7-7 0-3.6 3.2-2.5 5.2-1Z"/></svg>'
  },
  instagram:{
    name:'Instagram',
    fallback:'View post on Instagram',
    badge:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="20" height="20" rx="5"/><circle cx="12" cy="12" r="4.5"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg>'
  },
  mastodon:{
    name:'Mastodon',
    fallback:'View post on Mastodon',
    badge:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M21.3 14c-.3 1.5-2.6 3.2-5.3 3.5-1.4.2-2.8.3-4.3.3-2.4-.1-4.3-.6-4.3-.6v.7c.3 2.4 2.4 2.5 4.3 2.6 2 .1 3.7-.5 3.7-.5l.1 1.8s-1.4.7-3.8.9c-1.4.1-3.1 0-5-.6-4.2-1.1-5-5.6-5.1-10.1V9.5C1.6 4.7 4.8 3.3 4.8 3.3 6.4 2.5 9.1 2.2 12 2.2h.1c2.9 0 5.6.3 7.2 1.1 0 0 3.2 1.4 3.2 6.2 0 0 0 3.5-.5 4.5ZM18 9.8c0-1.1-.3-2-.9-2.6-.6-.6-1.4-1-2.4-1-1.2 0-2.1.5-2.7 1.4l-.6 1-.6-1c-.6-.9-1.5-1.4-2.7-1.4-1 0-1.8.4-2.4 1-.6.6-.9 1.5-.9 2.6v5.3h2.1V9.9c0-1.1.5-1.6 1.4-1.6 1 0 1.5.7 1.5 2v2.9h2.1v-2.9c0-1.3.5-2 1.5-2 .9 0 1.4.5 1.4 1.6v5.2H18V9.8Z"/></svg>'
  },
  twitter:{
    name:'X',
    fallback:'View post on X',
    badge:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>'
  },
  threads:{
    name:'Threads',
    fallback:'View post on Threads',
    badge:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12a7 7 0 1 0-7 7c2.8 0 5-1.4 5.8-3.7"/><path d="M15.5 12c0-2-1.4-3.3-3.5-3.3-2 0-3.5 1.3-3.5 3.3s1.5 3.3 3.5 3.3c1.6 0 2.9-.8 3.3-2.2.3-1 .2-2.2.2-3.1"/></svg>'
  },
  social:{
    name:'Social post',
    fallback:'View post',
    badge:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>'
  }
};
function shouldExpandSocial(provider){
  return settings.expandSocialEmbed?settings.expandSocialEmbed(provider):true;
}
function embeddedMediaDestination(node,base){
  const direct=mediaDestination(node.getAttribute('src')||node.getAttribute('url'),base)||
    mediaDestination(node.getAttribute('data-src')||node.getAttribute('data-lazy-src')||node.getAttribute('data-url')||node.getAttribute('data-vimeo-url'),base);
  if(direct){
    if(direct.provider==='bandcamp'&&/\/EmbeddedPlayer\//i.test(direct.url||'')){
      const innerHref=node.querySelector?.('a[href*=".bandcamp.com/"]')?.getAttribute?.('href')||
        (node.textContent||'').match(/href=["'](https?:\/\/[^"']+\.bandcamp\.com\/(?:album|track)\/[^"']+)["']/i)?.[1]||'';
      const canonical=innerHref?mediaDestination(innerHref,base):null;
      if(canonical?.provider==='bandcamp'&&canonical.videoId)return canonical;
    }
    return direct;
  }
  const vimeoId=node.getAttribute('data-vimeo-id')?.trim();
  return /^\d+$/.test(vimeoId||'')?mediaDestination(vimeoWatchUrl(vimeoId),base):null;
}
const socialBoilerplate=/^(?:view (?:this (?:post|reel|photo|video|tweet)|more) on (?:instagram|bluesky|x|twitter|threads|mastodon)|view all (?:\d[\d,]* )?comments?|add a comment\.{0,3}|log in|sign up|follow|following|more|like|comment|share|save|reply|repost|liked by .+|\d[\d,.]*[km]? likes?|\d[\d,.]*[km]? comments?|\d[\d,.]*[km]? replies?|\d[\d,.]*[km]? reposts?)$/i;
const socialSharedBy=/^a (?:post|reel|video|photo) shared by\s+(.+?)(?:\s+on\s+[a-z]{3,9}\s+\d{1,2},\s+\d{4}.*)?$/i;
const socialDashAttribution=/^[—–-]\s*(.+?)(?:\s+(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+\d{4}|\d{4}-\d{2}-\d{2}).*)?$/i;
function extractSocialEmbed(node,base,fallbackDestination=null){
  let destination=fallbackDestination;
  if(!destination){
    const rawUri=node.getAttribute?.('data-bluesky-uri')||node.getAttribute?.('data-instgrm-permalink')||node.getAttribute?.('data-url')||node.getAttribute?.('src')||node.getAttribute?.('url');
    const at=rawUri?.match(/^at:\/\/(did:[\w:.-]+)\/app\.bsky\.feed\.post\/([\w-]+)$/);
    const candidate=at?`https://bsky.app/profile/${at[1]}/post/${at[2]}`:rawUri;
    destination=mediaDestination(candidate,base);
    if(!destination?.social){
      for(const link of node.querySelectorAll?.('a[href]')||[]){
        const found=mediaDestination(link.getAttribute('href'),base);
        if(found?.social){destination=found;break;}
      }
    }
  }
  if(!destination?.social)return null;
  const meta=destination.social;
  const provider=meta.provider||'social';
  const info=socialProviders[provider]||socialProviders.social;
  const images=[],seen=new Set();
  for(const img of node.querySelectorAll?.('img')||[]){
    if(inlineEmojiText(img))continue;
    const width=Number(img.getAttribute('width')),height=Number(img.getAttribute('height'));
    if((width>0&&width<=48)&&(height>0&&height<=48))continue;
    const src=webUrl(img.getAttribute('src')||img.getAttribute('data-src'),base);
    if(!src||src.protocol!=='https:'||seen.has(src.href)||previewGenericImage.test(src.href)||/\/emoji\/|twemoji|abs-0\.twimg\.com\/emoji/i.test(src.href))continue;
    seen.add(src.href);
    images.push({src:src.href,alt:img.getAttribute('alt')?.trim()||''});
  }
  for(const video of node.querySelectorAll?.('video[poster]')||[]){
    const src=webUrl(video.getAttribute('poster'),base);
    if(!src||src.protocol!=='https:'||seen.has(src.href))continue;
    seen.add(src.href);
    images.push({src:src.href,alt:video.getAttribute('aria-label')?.trim()||'',kind:'video'});
  }
  let author=node.getAttribute?.('data-author')?.trim()||node.getAttribute?.('data-username')?.trim()||'';
  const paragraphs=[];
  for(const block of node.querySelectorAll?.('p,figcaption')||[]){
    if(block.closest?.('[class*="comment"],ul,ol'))continue;
    const text=block.textContent.replace(/\s+/g,' ').trim();
    if(!text||socialBoilerplate.test(text))continue;
    const shared=text.match(socialSharedBy);
    if(shared){if(!author)author=shared[1].trim();continue;}
    const dashed=text.match(socialDashAttribution);
    if(dashed){if(!author)author=dashed[1].trim();continue;}
    if(/^(?:https?:\/\/)?(?:www\.)?(?:instagram\.com|instagr\.am|bsky\.app|twitter\.com|x\.com|threads\.net|threads\.com)\/\S+$/i.test(text))continue;
    const cleaned=text.replace(/\s*pic\.twitter\.com\/\S+/gi,'').replace(/\s*\[image or embed\]\s*/gi,' ').replace(/\s+/g,' ').trim();
    if(cleaned&&!paragraphs.includes(cleaned))paragraphs.push(cleaned);
  }
  if(!author){
    const trailing=[...(node.childNodes||[])].filter(child=>!(child.nodeType===1&&['P','FIGCAPTION','UL','OL','IMG'].includes(child.tagName))).map(child=>child.textContent||'').join('').replace(/\s+/g,' ').trim();
    const dashed=trailing.match(socialDashAttribution);
    if(dashed)author=dashed[1].trim();
  }
  if(!author){
    for(const link of node.querySelectorAll?.('a[href]')||[]){
      const href=webUrl(link.getAttribute('href'),base);
      if(!href)continue;
      const h=publisherHost(href);
      if(provider==='instagram'&&(h==='instagram.com'||h==='instagr.am')){
        const profile=href.pathname.match(/^\/([a-z0-9._]{1,30})\/?$/i)?.[1];
        if(profile&&!/^(?:p|reel|reels|tv|explore|stories|accounts|about)$/i.test(profile)){
          const label=link.textContent.replace(/\s+/g,' ').trim();
          author=label&&!socialBoilerplate.test(label)?label:'@'+profile;
          break;
        }
      }else if(provider==='bluesky'&&h==='bsky.app'){
        const profile=href.pathname.match(/^\/profile\/([^/]+)\/?$/i)?.[1];
        if(profile&&!profile.startsWith('did:')){
          const label=link.textContent.replace(/\s+/g,' ').trim();
          author=label&&!socialBoilerplate.test(label)?label:'@'+profile;
          break;
        }
      }
    }
  }
  if(!author)author=meta.author||info.name;
  const rawTitle=node.getAttribute?.('data-caption')?.trim()||node.getAttribute?.('title')?.trim()||'';
  const titleCaption=rawTitle&&!/^(?:instagram|bluesky|mastodon|twitter|x|threads)(?:\s+(?:embed|post|reel|video|photo|tweet))?$/i.test(rawTitle)?rawTitle:'';
  const description=paragraphs.join('\n\n')||titleCaption;
  return {...meta,provider,url:destination.url,author,description,images};
}
const videoLineBoundary='br,hr,p,div,li,ul,ol,section,article,blockquote,figure,figcaption,h1,h2,h3,h4,h5,h6,table,td,th,body';
function videoLineEdge(node,side){
  for(let current=node;current&&!current.matches?.(videoLineBoundary);current=current.parentElement){
    for(let sibling=current[side];sibling;sibling=sibling[side]){
      if(sibling.nodeType!==1&&sibling.nodeType!==3)continue;
      if(sibling.matches?.(videoLineBoundary))return true;
      if(sibling.textContent.trim()||sibling.matches?.('a,img,iframe,oembed')||sibling.querySelector?.('a,img,iframe,oembed'))return false;
    }
  }
  return true;
}
const genericVideoTitle=/^(?:(?:YouTube|Vimeo)(?:\s+(?:video|embed))?(?:\s+player)?|(?:embedded\s+)?video(?:\s+player)?)$/i;
function extractVideoEmbedMetadata(node,destination,base){
  const container=node.tagName==='FIGURE'?null:node.closest?.('figure');
  const sources=container?[node,container]:[node];
  if(!destination.title){
    for(const el of sources){
      for(const attr of ['title','data-title','data-video-title','aria-label']){
        const value=el.getAttribute?.(attr)?.replace(/\s+/g,' ').trim();
        if(value&&!genericVideoTitle.test(value)){destination.title=value;break;}
      }
      if(destination.title)break;
    }
  }
  if(!destination.channel){
    for(const el of sources){
      for(const attr of ['data-channel','data-author','data-author-name']){
        const value=el.getAttribute?.(attr)?.replace(/\s+/g,' ').trim();
        if(value){destination.channel=value;break;}
      }
      if(destination.channel)break;
    }
  }
  if(!destination.poster){
    for(const el of sources){
      const poster=webUrl(el.getAttribute?.('data-poster')||el.getAttribute?.('poster'),base);
      if(poster?.protocol==='https:'){destination.poster=poster.href;break;}
    }
  }
}
function normalizePostMedia(doc,base,kind){
  const makeLink=({url,label,videoId,provider,hash,title,channel,poster,source,mediaKind,spotifyType,spotifyId})=>{
    const link=doc.createElement('a');link.href=url;link.textContent=label;
    if(videoId)sourceVideoLinks.set(link,{provider:provider||'youtube',videoId,hash,title:title||label,channel,poster,mediaKind,spotifyType,spotifyId});
    if(source!==undefined)sourcePostLinks.set(link,source);
    return link;
  };
  const makeSocialCard=data=>{
    const figure=doc.createElement('figure');
    sourceSocialCards.set(figure,data);
    return figure;
  };
  const replaceSocialShell=(node,replacement)=>{
    let target=node;
    while(target.parentElement&&target.parentElement!==doc.body){
      const parent=target.parentElement;
      if(!['DIV','P','FIGURE'].includes(parent.tagName))break;
      const siblings=[...parent.children].filter(child=>child!==target&&!/^(?:script|style)$/i.test(child.tagName));
      if(siblings.length||parent.textContent.trim()||parent.querySelector('img,video,iframe'))break;
      target=parent;
    }
    target.replaceWith(replacement);
  };
  const replaceEmbed=(node,destination)=>{
    const paragraph=doc.createElement('p');paragraph.append(makeLink(destination));node.replaceWith(paragraph);
  };
  for(const frame of doc.body.querySelectorAll?.(videoFrames)||[]){
    const destination=embeddedMediaDestination(frame,base);
    if(!destination||(!destination.videoId&&!destination.social&&!kind&&!blueskyDestination(webUrl(destination.url))))continue;
    if(destination.social){
      const data=extractSocialEmbed(frame,base,destination);
      const poster=webUrl(frame.getAttribute('data-poster')||frame.getAttribute('poster'),base);
      if(data&&poster?.protocol==='https:'&&!data.images.length)data.images.push({src:poster.href,alt:''});
      if(data)replaceSocialShell(frame.closest('a')||frame,makeSocialCard(data));
      continue;
    }
    if(destination.videoId)extractVideoEmbedMetadata(frame,destination,base);
    replaceEmbed(frame.closest('a')||frame,destination);
  }
  for(const figure of doc.body.querySelectorAll?.(videoFigures)||[]){
    if(figure.querySelector('a, img'))continue;
    const destination=embeddedMediaDestination(figure,base);
    if(destination?.videoId){extractVideoEmbedMetadata(figure,destination,base);figure.prepend(makeLink(destination));}
  }
  for(const figure of doc.body.querySelectorAll?.(socialFigures)||[]){
    const data=extractSocialEmbed(figure,base);
    if(data)replaceSocialShell(figure,makeSocialCard(data));
  }
  for(const embed of doc.body.querySelectorAll?.(vimeoEmbeds)||[]){
    if(embed.querySelector('a, img, iframe, oembed'))continue;
    const destination=embeddedMediaDestination(embed,base);
    if(destination?.videoId){extractVideoEmbedMetadata(embed,destination,base);replaceEmbed(embed,destination);}
  }
  const socialLinkBoilerplate=/^(?:view (?:this )?(?:post|reel|photo|video|tweet)?\s*on (?:instagram|bluesky|x|twitter|threads|mastodon)|open on (?:instagram|bluesky|x|twitter|threads|mastodon))$/i;
  const isPlainSocialBlockquote=quote=>{
    const links=[...(quote.querySelectorAll?.('a[href]')||[])];
    const postLink=links.find(a=>mediaDestination(a.getAttribute('href'),base)?.social);
    if(!postLink)return false;
    const linkText=postLink.textContent.replace(/\s+/g,' ').trim();
    if(!linkText||socialLinkBoilerplate.test(linkText)||/^(?:https?:\/\/)?(?:www\.)?(?:bsky\.app|instagram\.com|instagr\.am|twitter\.com|x\.com|threads\.net|threads\.com)\//i.test(linkText))return true;
    if(/(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+\d{4}|\d{4}-\d{2}-\d{2}/i.test(linkText))return true;
    const text=quote.textContent||'';
    return /[—–-]\s*[^—–\n]{1,120}\(@?[a-z0-9._-]+\)/i.test(text)||socialSharedBy.test(text.trim());
  };
  for(const quote of doc.body.querySelectorAll?.(socialQuotes+',[data-bluesky-uri],blockquote')||[]){
    if(!doc.body.contains(quote))continue;
    const explicit=quote.matches?.(socialQuotes+',[data-bluesky-uri]');
    if(!explicit&&!isPlainSocialBlockquote(quote))continue;
    const data=extractSocialEmbed(quote,base);
    if(data){replaceSocialShell(quote,makeSocialCard(data));continue;}
    const value=quote.getAttribute('data-instgrm-permalink')||quote.getAttribute('data-bluesky-uri')||quote.querySelector('a[href*="bsky.app/profile/"]')?.getAttribute('href');
    const at=value?.match(/^at:\/\/(did:[\w:.-]+)\/app\.bsky\.feed\.post\/([\w-]+)$/);
    const destination=mediaDestination(at?'https://bsky.app/profile/'+at[1]+'/post/'+at[2]:value,base);
    if(destination&&(kind||blueskyDestination(webUrl(destination.url))))replaceEmbed(quote,destination);
  }
  const videoFacadeLabel=/^(?:[▶►▸▷]\s*)?(?:click\s+to\s+(?:play|load|watch|view)|load|play|watch)\s+(?:this\s+)?(?:youtube|vimeo)\s+video\b/i;
  const videoCookieNotice=/\b(?:loads?\s+from\s+(?:youtube|vimeo)|(?:youtube|vimeo)\s+may\s+set\s+cookies|which\s+may\s+set\s+cookies|enable\s+cookies\s+to\s+(?:watch|play)|accept\s+cookies\s+to\s+(?:watch|play))\b/i;
  for(const fig of doc.body.querySelectorAll?.('figure.embed-bandcamp, figure.embed-youtube, figure.embed-vimeo, figure.embed-spotify, figure.embed-soundcloud, [data-embed-src], [data-youtube-id]')||[]){
    if(!doc.body.contains(fig))continue;
    const anchor=fig.tagName==='A'?fig:fig.querySelector?.('a[href], [data-embed-src], [data-youtube-id]');
    const embedSrc=fig.getAttribute?.('data-embed-src')||anchor?.getAttribute?.('data-embed-src')||'';
    const ytId=(fig.getAttribute?.('data-youtube-id')||anchor?.getAttribute?.('data-youtube-id')||'').trim();
    const href=anchor?.getAttribute?.('href')||'';
    const hrefDest=href?mediaDestination(href,base):null;
    const embedDest=embedSrc?mediaDestination(embedSrc,base):(/^[\w-]{11}$/.test(ytId)?mediaDestination(youtubeWatchUrl(ytId),base):null);
    const dest=(hrefDest?.videoId&&!/\/EmbeddedPlayer\//i.test(hrefDest.url||''))?hrefDest:(embedDest?.videoId?embedDest:hrefDest);
    if(dest?.videoId){
      const img=fig.querySelector?.('img');
      const poster=webUrl(img?.getAttribute?.('src')||img?.getAttribute?.('data-src'),base);
      if(poster?.protocol==='https:'&&dest.provider!=='youtube')dest.poster=poster.href;
      const shell=fig.closest?.('figure')||fig;
      shell.replaceWith?.(makeLink(dest));
    }
  }
  for(const box of doc.body.querySelectorAll?.('figure, div')||[]){
    if(!doc.body.contains(box)||box.querySelector?.('.post-video-link, .post-social-card, a[href]'))continue;
    const text=(box.textContent||'').replace(/\s+/g,' ').trim();
    if(!text||text.length>220||(!videoFacadeLabel.test(text)&&!videoCookieNotice.test(text)))continue;
    const ytImg=Array.from(box.querySelectorAll?.('img')||[]).find(img=>/(?:i\d?\.ytimg\.com|img\.youtube\.com)\/vi\/([\w-]{11})\//i.test(img.getAttribute?.('src')||img.getAttribute?.('data-src')||''));
    const ytMatch=(ytImg?.getAttribute?.('src')||ytImg?.getAttribute?.('data-src')||'').match(/(?:i\d?\.ytimg\.com|img\.youtube\.com)\/vi\/([\w-]{11})\//i);
    if(ytMatch){
      const dest=mediaDestination(youtubeWatchUrl(ytMatch[1]),base);
      if(dest?.videoId)box.replaceWith?.(makeLink(dest));
    }
  }
  const stripTrailingCookieNotice=node=>{
    let next=node?.nextElementSibling;
    if(!next&&node?.parentElement&&['P','DIV','FIGURE'].includes(node.parentElement.tagName)&&node.parentElement.children.length===1){
      next=node.parentElement.nextElementSibling;
    }
    if(next&&!next.querySelector?.('a,img,iframe,video')){
      const text=(next.textContent||'').replace(/\s+/g,' ').trim();
      if(text&&text.length<160&&videoCookieNotice.test(text))next.remove();
    }
  };
  for(const link of doc.body.querySelectorAll?.('a[href]')||[]){
    if(!doc.body.contains(link)||sourceVideoLinks.has(link)||link.closest?.('.post-social-card,.post-video-link'))continue;
    const url=webUrl(link.getAttribute('href'),base);
    const destination=mediaDestination(url?.href);
    const label=link.textContent.replace(/\s+/g,' ').trim();
    if(destination?.videoId){
      const thumbnail=link.querySelector('img');
      const poster=webUrl(thumbnail?.getAttribute('src')||thumbnail?.getAttribute('data-src'),base);
      const isMusic=destination.mediaKind==='music';
      const isAppleBadge=Boolean(destination.provider==='apple-music'&&thumbnail&&(
        /marketingtools\.apple\.com\/.*badges\/listen-on-apple-music/i.test(poster?.href||'')||
        /listen on apple music/i.test(thumbnail.getAttribute('alt')||'')
      ));
      const isVideoFacade=!isMusic&&(videoFacadeLabel.test(label)||videoCookieNotice.test(label));
      const isYouTubeHostedThumb=Boolean(poster&&/^(?:i\d?\.ytimg\.com|img\.youtube\.com)$/i.test(poster.hostname));
      // Keep article images that merely link to YouTube as regular images instead of duplicating video cards.
      if(destination.provider==='youtube'&&thumbnail&&!isYouTubeHostedThumb&&!isVideoFacade)continue;
      const displayedUrl=/^(?:(?:https?:)?\/\/)?(?:(?:www\.|m\.)?(?:youtu\.be|youtube(?:-nocookie)?\.com)|(?:www\.|player\.)?vimeo\.com|music\.apple\.com|open\.spotify\.com|(?:www\.)?soundcloud\.com|[a-z0-9-]+\.bandcamp\.com)\/\S+$/i.test(label)?
        webUrl(label.includes('//')?label:'https://'+label,base):null;
      const displayedDestination=mediaDestination(displayedUrl?.href);
      const matchesOwnLine=videoLineEdge(link,'previousSibling')&&videoLineEdge(link,'nextSibling');
      const parent=link.parentElement;
      const parentRemainingText=parent&&['FIGURE','DIV','P'].includes(parent.tagName)&&!parent.querySelector('a[href]:not(:scope > a)')
        ?Array.from(parent.childNodes).filter(n=>n!==link).map(n=>n.textContent||'').join(' ').replace(/\s+/g,' ').trim()
        :'';
      const parentIsFacadeShell=Boolean(isVideoFacade&&parent&&['FIGURE','DIV','P'].includes(parent.tagName)&&
        parent.querySelectorAll('a[href]').length===1&&(!parentRemainingText||videoCookieNotice.test(parentRemainingText)));
      const convertMusic=isMusic&&(isAppleBadge||((!label&&!thumbnail||displayedDestination?.provider===destination.provider)&&matchesOwnLine));
      const convertVideo=!isMusic&&((isVideoFacade&&(matchesOwnLine||parentIsFacadeShell))||((!label&&thumbnail||displayedDestination?.provider===destination.provider&&displayedDestination?.videoId===destination.videoId)&&matchesOwnLine));
      if(convertMusic||convertVideo){
        if(parentIsFacadeShell){
          const shell=parent.closest?.('figure')||parent;
          stripTrailingCookieNotice(shell);
          shell.replaceWith?.(makeLink(destination));
          continue;
        }
        sourceVideoLinks.set(link,{
          provider:destination.provider,
          videoId:destination.videoId,
          hash:destination.hash,
          title:(isAppleBadge||isVideoFacade?'':thumbnail?.getAttribute('alt')?.trim())||destination.label,
          channel:destination.channel,
          poster:!isAppleBadge&&!isVideoFacade&&poster?.protocol==='https:'?poster.href:'',
          mediaKind:destination.mediaKind,
          spotifyType:destination.spotifyType,
          spotifyId:destination.spotifyId
        });
        if(destination.provider==='vimeo'||destination.provider==='spotify'||isVideoFacade)link.href=destination.url;
        link.textContent=destination.label;
        if(isVideoFacade)stripTrailingCookieNotice(link);
      }
      continue;
    }
    if(destination?.social){
      const displayedUrl=/^(?:(?:https?:)?\/\/)?(?:www\.|mobile\.)?(?:instagram\.com|instagr\.am|bsky\.app|twitter\.com|x\.com|threads\.net|threads\.com)\/\S+$/i.test(label)?
        webUrl(label.includes('//')?label:'https://'+label,base):null;
      const displayedDestination=mediaDestination(displayedUrl?.href);
      const hasImages=Boolean(link.querySelector('img'));
      if((!label||displayedDestination?.url===destination.url||socialLinkBoilerplate.test(label))&&
        (label||hasImages||!link.children.length)&&
        videoLineEdge(link,'previousSibling')&&videoLineEdge(link,'nextSibling')){
        const data=extractSocialEmbed(link,base,destination);
        if(data){
          if(!data.description&&data.images[0]?.alt)data.description=data.images[0].alt;
          replaceSocialShell(link,makeSocialCard(data));
        }
      }
      continue;
    }
    const type=blueskyDestination(url);
    if(type&&!link.querySelector('img')&&(!link.textContent.trim()||/^(?:https?:\/\/)?bsky\.app\//i.test(link.textContent.trim()))){
      link.textContent=type==='post'?'View post on Bluesky':'View @'+url.pathname.split('/')[2]+' on Bluesky';
    }
  }
  const bluesky=kind==='bluesky-post',original=webUrl(base);
  const tokens=bluesky
    ?/\[contains quote post or other embedded content\]|(?:https?:\/\/|(?:bsky\.app|buff\.ly|bit\.ly|t\.co)\/)[^\s<>]+|\r?\n/gi
    :kind?/\[Media:\s*(?<media>https?:\/\/[^\s\]]+)\]|\[Link:\s*(?<title>[^\]]+?)\s*\|\s*(?<url>https?:\/\/[^\s|\]]+)\s*\|\s*(?<source>[^\]]*)\]|https?:\/\/[^\s<>]+/gi
    :/https?:\/\/(?:(?:www\.|m\.)?(?:youtu\.be|youtube(?:-nocookie)?\.com)|(?:www\.|player\.)?vimeo\.com|(?:www\.|mobile\.)?(?:instagram\.com|instagr\.am|bsky\.app|twitter\.com|x\.com|threads\.net|threads\.com))\/[^\s<>]+/gi;
  const walker=doc.createTreeWalker(doc.body,4);
  const textNodes=[];
  while(walker.nextNode())if(walker.currentNode.textContent.trim()&&!walker.currentNode.parentElement?.closest('a,script,style,iframe,code,pre'))textNodes.push(walker.currentNode);
  for(const node of textNodes){
    const text=node.textContent;
    const matches=[...text.matchAll(tokens)];
    if(!matches.length)continue;
    const fragment=doc.createDocumentFragment();let end=0;
    for(const match of matches){
      fragment.append(text.slice(end,match.index));
      const value=match[0];
      const annotated=match.groups;
      if(annotated?.url){
        const url=webUrl(annotated.url),title=annotated.title.trim();
        fragment.append(url&&title?makeLink({url:url.href,label:title,source:annotated.source.trim()}):value);
      }else if(/^\r?\n$/.test(value))fragment.append(doc.createElement('br'));
      else if(/^\[contains/i.test(value)&&original){
        const parentDest=mediaDestination(original.href);
        if(parentDest?.social?.provider==='bluesky'&&parentDest.social.actor&&parentDest.social.rkey){
          fragment.append(makeSocialCard({
            provider:'bluesky',
            actor:parentDest.social.actor,
            rkey:parentDest.social.rkey,
            url:original.href,
            author:'Bluesky',
            description:'',
            images:[],
            resolveEmbeddedOfParent:true
          }));
        }else{
          fragment.append(makeLink({url:original.href,label:'View embedded content on Bluesky'}));
        }
      }
      else{
        const media=annotated?.media;
        const address=media||value.replace(/[\]),.!?;:]+$/,'');
        const url=webUrl(/^https?:/i.test(address)?address:'https://'+address);
        if(url){
          const destination=mediaDestination(url.href)||{url:url.href,label:media?'Open embedded media':address};
          const before=text.slice(0,match.index),after=text.slice(match.index+value.length);
          const ownLineCheck=address===value&&
            !(bluesky?before.split('\n').at(-1):before).trim()&&!(bluesky?after.split('\n')[0]:after).trim()&&
            (bluesky&&before.includes('\n')||videoLineEdge(node,'previousSibling'))&&
            (bluesky&&after.includes('\n')||videoLineEdge(node,'nextSibling'));
          if(destination.social&&(media||ownLineCheck)){
            const info=socialProviders[destination.social.provider]||socialProviders.social;
            fragment.append(makeSocialCard({...destination.social,url:destination.url,author:destination.social.author||info.name,description:'',images:[]}));
          }else if(media||(destination.videoId&&ownLineCheck))fragment.append(makeLink(destination));
          else if(bluesky)fragment.append(makeLink({...destination,videoId:null}),value.slice(address.length));
          else fragment.append(value);
        }else fragment.append(value);
      }
      end=match.index+value.length;
    }
    fragment.append(text.slice(end));node.replaceWith(fragment);
  }
}
const mediaProviderNames={
  youtube:'YouTube',
  vimeo:'Vimeo',
  'apple-music':'Apple Music',
  spotify:'Spotify',
  soundcloud:'SoundCloud',
  bandcamp:'Bandcamp'
};
const videoBadges={
  youtube:'<span class="post-video-play"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M22.2 7.1a2.8 2.8 0 0 0-2-2C18.4 4.6 12 4.6 12 4.6s-6.4 0-8.2.5a2.8 2.8 0 0 0-2 2C1.3 8.9 1.3 12 1.3 12s0 3.1.5 4.9a2.8 2.8 0 0 0 2 2c1.8.5 8.2.5 8.2.5s6.4 0 8.2-.5a2.8 2.8 0 0 0 2-2c.5-1.8.5-4.9.5-4.9s0-3.1-.5-4.9ZM9.8 15.3V8.7l5.7 3.3-5.7 3.3Z"/></svg></span>',
  vimeo:'<span class="post-video-play"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M22.5 7.2c-.1 2.3-1.7 5.4-4.8 9.4-3.2 4.1-5.9 6.2-8.1 6.2-1.4 0-2.5-1.3-3.5-3.8-.6-2.3-1.3-4.6-1.9-6.9-.7-2.5-1.4-3.7-2.2-3.7-.2 0-.8.4-1.8 1.1L-.2 8.2c1.1-1 2.2-2 3.3-3 1.5-1.3 2.7-2 3.5-2.1 1.9-.2 3 1.1 3.5 3.9.4 2.9.8 4.8 1 5.5.6 2.5 1.2 3.8 1.8 3.8.5 0 1.3-.8 2.3-2.4 1-1.6 1.6-2.8 1.7-3.7.1-1.3-.4-2-1.7-2-.6 0-1.2.1-1.9.4 1.3-4.1 3.6-6.1 7.1-6 2.6.1 3.7 1.8 3.6 4.6Z"/></svg></span>',
  'apple-music':'<span class="post-video-play"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M19.5 2.5 9.2 4.6c-.7.1-1.2.8-1.2 1.5v10.4a3.3 3.3 0 1 0 1.8 3V9.6l8.2-1.7v6.6a3.3 3.3 0 1 0 1.8 3V3.7c0-.8-.7-1.4-1.3-1.2Z"/></svg></span>',
  spotify:'<span class="post-video-play"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 1.8a10.2 10.2 0 1 0 0 20.4 10.2 10.2 0 0 0 0-20.4Zm4.7 14.7a.8.8 0 0 1-1.1.3c-3-1.8-6.7-2.2-11.1-1.2a.8.8 0 1 1-.3-1.6c4.8-1.1 9-.6 12.3 1.4.4.2.5.7.2 1.1Zm1.3-2.8a1 1 0 0 1-1.4.3c-3.4-2.1-8.5-2.7-12.5-1.5a1 1 0 0 1-.6-1.9c4.6-1.4 10.3-.7 14.2 1.7.5.3.6.9.3 1.4Zm.1-2.9c-4-2.4-10.7-2.6-14.5-1.4a1.2 1.2 0 0 1-.7-2.3c4.4-1.3 11.7-1.1 16.4 1.7a1.2 1.2 0 0 1-1.2 2Z"/></svg></span>',
  soundcloud:'<span class="post-video-play"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M19.3 10.4a4.1 4.1 0 0 0-1 .1 5.4 5.4 0 0 0-5.1-4.1 5.1 5.1 0 0 0-1.9.4v10.8h8a3.6 3.6 0 0 0 0-7.2ZM9.4 7.7a.9.9 0 0 0-.9.9v9h1.8v-9a.9.9 0 0 0-.9-.9ZM6.4 10a.9.9 0 0 0-.9.9v6.7h1.8v-6.7a.9.9 0 0 0-.9-.9ZM3.4 12a.9.9 0 0 0-.9.9v4.7h1.8v-4.7a.9.9 0 0 0-.9-.9Z"/></svg></span>',
  bandcamp:'<span class="post-video-play"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M1.5 18 7.9 6H22.5l-6.4 12H1.5Z"/></svg></span>'
};
function formatVideoLink(link,{provider='youtube',videoId,hash,title,channel,poster,mediaKind,spotifyType,spotifyId}){
  link.className='post-video-link';
  link.dataset.provider=provider;
  const isMusic=mediaKind==='music'||['apple-music','spotify','soundcloud','bandcamp'].includes(provider);
  link.dataset.mediaKind=isMusic?'music':'video';
  if(!isMusic&&shouldExpandSocial(provider))link.dataset.expanded='true';
  else delete link.dataset.expanded;
  const preview=document.createElement('span');preview.className='post-video-image';preview.setAttribute('aria-hidden','true');
  preview.innerHTML=(videoBadges[provider]||videoBadges.youtube)+(!isMusic?'<span class="post-video-center-play"><svg viewBox="0 0 10 10" fill="currentColor"><path d="M2.5 1.5 8.5 5 2.5 8.5Z"/></svg></span>':'');
  const thumbnail=document.createElement('img');thumbnail.className=isMusic?'post-video-thumbnail post-music-thumbnail':'post-video-thumbnail';thumbnail.alt='';
  thumbnail.loading='lazy';thumbnail.decoding='async';thumbnail.referrerPolicy='no-referrer';
  thumbnail.width=isMusic?180:320;thumbnail.height=180;
  thumbnail.addEventListener('error',()=>{thumbnail.hidden=true;});
  if(provider==='youtube')thumbnail.src='https://i.ytimg.com/vi/'+videoId+'/mqdefault.jpg';
  else if(poster)thumbnail.src=poster;
  else thumbnail.hidden=true;
  preview.prepend(thumbnail);
  const details=document.createElement('span');
  details.className='post-video-details';
  const titleLine=document.createElement('span'),channelLine=document.createElement('span');
  titleLine.className='post-video-title';titleLine.textContent=title;
  channelLine.className='post-video-channel';channelLine.textContent=channel||mediaProviderNames[provider]||'YouTube';
  details.append(titleLine,channelLine);link.replaceChildren(preview,details);
  postVideoLinks.set(link,{provider,videoId,hash,mediaKind:isMusic?'music':'video',spotifyType,spotifyId,thumbnail,titleLine,channelLine,url:link.href});
}
const socialVideoPath=/^\/(?:(?:[^/]+\/)?(?:reels?|tv)\/|[^/]+\/status\/\d+\/video\/)/i;
const socialVideoThumb=/(?:\/(?:ext_tw_video_thumb|amplify_video_thumb)\/|video\.twimg\.com)/i;
const socialGifThumb=/(?:\/tweet_video_thumb\/|(?:^|\/\/)(?:media\.)?(?:tenor|giphy)\.com\/|\.gif(?:$|\?))/i;
function inferSocialMediaKind(postUrl,imageUrl='',ogType=''){
  if(typeof ogType==='string'&&/^video(?:\.|$)/i.test(ogType.trim()))return 'video';
  if(imageUrl&&socialGifThumb.test(imageUrl))return 'gif';
  if(imageUrl&&socialVideoThumb.test(imageUrl))return 'video';
  const parsed=webUrl(postUrl);
  if(parsed&&socialVideoPath.test(parsed.pathname))return 'video';
  return '';
}
function markSocialReel(url,images){
  if(!images?.length)return images;
  return images.map((item,index)=>{
    if(item.kind)return item;
    const inferred=inferSocialMediaKind(index===0?url:'',item.src);
    return inferred?{...item,kind:inferred}:item;
  });
}
function socialMediaLabel(images){
  const kind=images?.find(item=>item.kind)?.kind;
  if(kind==='video')return 'Video';
  if(kind==='gif')return 'GIF';
  return images?.length>1?images.length+' photos':'';
}
function buildSocialMedia(images,providerName,url=''){
  const media=document.createElement('div');
  media.className='post-social-media';
  const isAlbum=images.length>1;
  if(isAlbum){
    media.dataset.carousel='true';
    media.dataset.swipeIgnore='true';
  }
  const track=document.createElement('div');
  track.className='post-social-track';
  track.setAttribute('role','region');
  track.setAttribute('aria-label',isAlbum?`${providerName} album`:images[0]?.kind==='video'?`${providerName} video`:images[0]?.kind==='gif'?`${providerName} GIF`:`${providerName} photo`);
  if(isAlbum)track.tabIndex=0;
  const slides=[];
  let failed=0,albumRatioSet=false;
  const applyAlbumRatio=(w,h)=>{
    if(!isAlbum||albumRatioSet||!(w>0&&h>0))return;
    albumRatioSet=true;
    media.style?.setProperty?.('--social-album-ratio',`${w} / ${h}`);
    media.dataset.albumRatio=`${w}/${h}`;
  };
  images.forEach((item,index)=>{
    const slide=document.createElement(url?'a':'div');
    slide.className='post-social-slide';
    if(url){
      slide.href=url;slide.target='_self';slide.rel='noopener noreferrer';
      slide.setAttribute('aria-label',item.alt||`Open on ${providerName}`);
    }
    const img=document.createElement('img');
    img.className='post-social-image';
    img.src=item.src;
    img.alt=item.alt||'';
    img.loading=isAlbum&&index===0?'eager':'lazy';img.decoding='async';img.referrerPolicy='no-referrer';
    if(isAlbum){
      if(index===0&&Number(item.width)>0&&Number(item.height)>0)applyAlbumRatio(Number(item.width),Number(item.height));
      const syncFromImage=()=>{
        if(albumRatioSet||slide.hidden)return;
        const firstVisible=slides.find(node=>!node.hidden);
        if(firstVisible===slide&&img.naturalWidth>0&&img.naturalHeight>0)applyAlbumRatio(img.naturalWidth,img.naturalHeight);
      };
      img.addEventListener('load',syncFromImage,{once:true});
      if(img.complete&&img.naturalWidth>0&&img.naturalHeight>0)syncFromImage();
    }
    img.addEventListener('error',()=>{
      slide.hidden=true;
      if(++failed>=images.length)media.hidden=true;
      else if(isAlbum&&!albumRatioSet){
        const fallback=slides.find(node=>!node.hidden)?.querySelector?.('img');
        if(fallback?.complete&&fallback.naturalWidth>0&&fallback.naturalHeight>0)applyAlbumRatio(fallback.naturalWidth,fallback.naturalHeight);
      }
    },{once:true});
    slide.append(img);
    if(item.kind){
      slide.dataset.media=item.kind;
      const mark=document.createElement('span');
      mark.className='post-social-kind';mark.setAttribute('aria-hidden','true');
      mark.innerHTML=item.kind==='video'?'<svg viewBox="0 0 10 10" fill="currentColor"><path d="M2.5 1.5 8.5 5 2.5 8.5Z"/></svg>':'GIF';
      slide.append(mark);
    }
    slides.push(slide);
    track.append(slide);
  });
  media.append(track);
  if(isAlbum){
    const dots=document.createElement('div');
    dots.className='post-social-dots';
    dots.setAttribute('aria-hidden','true');
    const dotNodes=slides.map((_,index)=>{
      const dot=document.createElement('span');
      dot.className=index===0?'post-social-dot active':'post-social-dot';
      dots.append(dot);
      return dot;
    });
    const syncDots=()=>{
      const width=track.clientWidth||1;
      const activeIndex=Math.max(0,Math.min(dotNodes.length-1,Math.round((track.scrollLeft||0)/width)));
      dotNodes.forEach((dot,index)=>dot.classList.toggle('active',index===activeIndex));
    };
    track.addEventListener('scroll',syncDots,{passive:true});
    track.addEventListener('keydown',event=>{
      if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;
      event.preventDefault();
      const width=track.clientWidth||300;
      const delta=event.key==='ArrowRight'?width:-width;
      track.scrollBy?.({left:delta,behavior:'smooth'});
    });
    media.append(dots);
  }
  return media;
}
function renderSocialAuthor(el,rawAuthor,fallback,baseClass='post-social-author'){
  const text=String(rawAuthor||fallback||'').trim();
  const match=text.match(/^(.+?)\s+\((@[^()\s]+)\)$/);
  if(match){
    el.className=baseClass+' post-social-author-stack';
    const nameEl=document.createElement('span');
    nameEl.className='post-social-author-name';
    nameEl.textContent=match[1].trim();
    const handleEl=document.createElement('span');
    handleEl.className='post-social-author-handle';
    handleEl.textContent=match[2].trim();
    el.replaceChildren(nameEl,handleEl);
    return;
  }
  el.className=baseClass;
  el.textContent=text;
}
function formatCompactSocialLink(link,data){
  const {provider='social',url,author,description,images=[]}=data;
  const info=socialProviders[provider]||socialProviders.social;
  link.href=url;link.target='_self';link.rel='noopener noreferrer';
  link.className='post-video-link';
  link.dataset.provider=provider;
  link.dataset.socialEmbed='true';
  const preview=document.createElement('span');preview.className='post-video-image';preview.setAttribute('aria-hidden','true');
  preview.innerHTML='<span class="post-video-play">'+info.badge+'</span>';
  const thumbnail=document.createElement('img');thumbnail.className='post-video-thumbnail';thumbnail.alt='';
  thumbnail.loading='lazy';thumbnail.decoding='async';thumbnail.referrerPolicy='no-referrer';
  thumbnail.width=320;thumbnail.height=180;
  const marked=markSocialReel(url,images);
  const hasImage=Boolean(marked[0]?.src);
  link.dataset.hasMedia=hasImage?'true':'false';
  preview.hidden=!hasImage;
  thumbnail.addEventListener('error',()=>{thumbnail.hidden=true;preview.hidden=true;link.dataset.hasMedia='false';});
  if(hasImage)thumbnail.src=marked[0].src;
  else thumbnail.hidden=true;
  preview.prepend(thumbnail);
  const kindChip=document.createElement('span');kindChip.className='post-video-kind';
  const label=socialMediaLabel(marked);
  kindChip.textContent=label;kindChip.hidden=!label;
  preview.append(kindChip);
  const details=document.createElement('span');
  const titleLine=document.createElement('span'),metaRow=document.createElement('span'),inlineBadge=document.createElement('span'),channelLine=document.createElement('span');
  titleLine.className='post-video-title';titleLine.textContent=description||info.fallback;
  metaRow.className='post-compact-meta';
  inlineBadge.className='post-compact-inline-badge';inlineBadge.setAttribute('aria-hidden','true');inlineBadge.innerHTML=info.badge;
  renderSocialAuthor(channelLine,author,info.name,'post-video-channel');
  metaRow.append(inlineBadge,channelLine);
  details.append(titleLine,metaRow);link.replaceChildren(preview,details);
  postSocialCards.set(link,{...data,mode:'compact',info,preview,thumbnail,kindChip,titleLine,channelLine});
}
function appendLinkedSocialText(container,text,links=[]){
  if(!text)return;
  const spans=[];
  for(const item of links||[]){
    const u=webUrl(item?.href);
    if(u&&Number.isInteger(item.start)&&Number.isInteger(item.end)&&item.start>=0&&item.end>item.start&&item.end<=text.length){
      spans.push({start:item.start,end:item.end,href:u.href});
    }
  }
  const urlRe=/https?:\/\/[^\s<>]+/gi;
  for(const match of text.matchAll(urlRe)){
    const raw=match[0].replace(/[\]),.!?;:]+$/,'');
    const u=webUrl(raw);
    if(!u)continue;
    const start=match.index,end=start+raw.length;
    if(!spans.some(s=>start<s.end&&end>s.start))spans.push({start,end,href:u.href});
  }
  spans.sort((a,b)=>a.start-b.start);
  let cursor=0;
  for(const span of spans){
    if(span.start<cursor)continue;
    if(span.start>cursor)container.append(document.createTextNode(text.slice(cursor,span.start)));
    const a=document.createElement('a');
    a.className='post-social-inline-link';
    a.href=span.href;a.target='_self';a.rel='noopener noreferrer';
    a.textContent=text.slice(span.start,span.end);
    container.append(a);
    cursor=span.end;
  }
  if(cursor<text.length)container.append(document.createTextNode(text.slice(cursor)));
}
function buildSocialQuote(quoted,providerName){
  const box=document.createElement('div');
  box.className='post-social-quote';
  if(quoted.author||quoted.description){
    const footer=document.createElement('div');
    footer.className='post-social-quote-footer';
    if(quoted.author){
      const who=document.createElement(quoted.url?'a':'span');
      if(quoted.url){who.href=quoted.url;who.target='_self';who.rel='noopener noreferrer';}
      renderSocialAuthor(who,quoted.author,'','post-social-quote-author');
      footer.append(who);
    }
    if(quoted.description){
      const text=document.createElement('span');
      text.className='post-social-quote-text';
      appendLinkedSocialText(text,quoted.description,quoted.links);
      footer.append(text);
    }
    box.append(footer);
  }
  if(quoted.images?.length)box.append(buildSocialMedia(quoted.images,providerName,quoted.url||''));
  return box;
}
function formatSocialCard(card,data){
  const {provider='social',url,author,description,quoted}=data;
  const images=markSocialReel(url,data.images||[]);
  const info=socialProviders[provider]||socialProviders.social;
  card.className='post-social-card';
  card.dataset.provider=provider;
  card.dataset.socialEmbed='true';
  delete card.dataset.socialFailed;
  const nodes=[];
  let mediaNode=null,quoteNode=null;
  if(images.length){
    mediaNode=buildSocialMedia(images,info.name,url);
    nodes.push(mediaNode);
  }
  const footer=document.createElement('a');
  footer.className='post-social-footer';
  footer.href=url;footer.target='_self';footer.rel='noopener noreferrer';
  const header=document.createElement('span');
  header.className='post-social-header';
  const badge=document.createElement('span');
  badge.className='post-social-badge';badge.setAttribute('aria-hidden','true');
  badge.innerHTML=info.badge;
  const authorLine=document.createElement('span');
  renderSocialAuthor(authorLine,author,info.name);
  header.append(badge,authorLine);
  footer.append(header);
  const descLine=document.createElement('span');
  if(description){
    descLine.className='post-social-description';
    descLine.textContent=description;
    footer.append(descLine);
  }else if(!images.length&&!quoted){
    descLine.className='post-social-description post-social-fallback';
    descLine.textContent=info.fallback;
    footer.append(descLine);
  }
  const retryBtn=document.createElement('button');
  retryBtn.type='button';
  retryBtn.className='post-social-retry';
  retryBtn.hidden=true;
  retryBtn.setAttribute('aria-label','Retry loading embed');
  retryBtn.title='Retry loading embed';
  retryBtn.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>';
  retryBtn.addEventListener('click',event=>{
    event.preventDefault();
    event.stopPropagation();
    retrySocialEmbed(card);
  });
  nodes.push(footer);
  if(quoted){
    quoteNode=buildSocialQuote(quoted,info.name);
    nodes.push(quoteNode);
  }
  nodes.push(retryBtn);
  card.replaceChildren(...nodes);
  postSocialCards.set(card,{...data,mode:'expanded',info,card,mediaNode,quoteNode,footer,authorLine,descLine,retryBtn});
}
function formatSourceLink(link,title,credit){
  link.className='post-source-link';
  const headline=document.createElement('span');headline.className='post-source-title';headline.textContent=title;
  link.replaceChildren(headline);
  if(credit){
    const byline=document.createElement('span');byline.className='post-source-publisher';byline.textContent=credit;
    link.append(byline);
  }
}
const videoMetadata=new Map(),requestedVideoLinks=new WeakSet();
function videoMetadataEndpoints(provider,videoId,hash){
  if(provider==='vimeo')return ['https://vimeo.com/api/oembed.json?'+new URLSearchParams({url:vimeoWatchUrl(videoId,hash)})];
  const watchUrl=youtubeWatchUrl(videoId);
  return [
    'https://www.youtube.com/oembed?'+new URLSearchParams({url:watchUrl,format:'json'}),
    'https://noembed.com/embed?'+new URLSearchParams({url:watchUrl})
  ];
}
let spotifyTokenCache={token:'',expiresAt:0,credsKey:''};
async function fetchSpotifyAccessToken(clientId,clientSecret){
  const credsKey=clientId+':'+clientSecret;
  if(spotifyTokenCache.token&&spotifyTokenCache.credsKey===credsKey&&Date.now()<spotifyTokenCache.expiresAt-30000){
    return spotifyTokenCache.token;
  }
  const authHeader='Basic '+btoa(`${clientId}:${clientSecret}`);
  const response=await fetch('https://accounts.spotify.com/api/token',{
    method:'POST',
    credentials:'omit',
    referrerPolicy:'no-referrer',
    headers:{Authorization:authHeader,'Content-Type':'application/x-www-form-urlencoded'},
    body:'grant_type=client_credentials',
    signal:AbortSignal.timeout(8000)
  });
  if(!response.ok)return '';
  const data=await response.json();
  if(!data?.access_token)return '';
  spotifyTokenCache={token:data.access_token,expiresAt:Date.now()+Math.max(60,Number(data.expires_in)||3600)*1000,credsKey};
  return data.access_token;
}
async function fetchMusicMetadata(provider,videoId,{url='',spotifyType='',spotifyId=''}={}){
  if(provider==='apple-music'&&/^\d+$/.test(videoId||'')){
    try{
      const response=await fetch('https://itunes.apple.com/lookup?'+new URLSearchParams({id:videoId}),{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(8000)});
      if(response.ok){
        const payload=await response.json();
        const item=payload?.results?.[0];
        if(item){
          const title=(item.trackName||item.collectionName||'').trim();
          const author=(item.artistName||'').trim();
          const art=typeof item.artworkUrl100==='string'?item.artworkUrl100.replace(/\/\d+x\d+bb\./i,'/600x600bb.'):'';
          if(title||author||art)return {title,author_name:author,thumbnail_url:art};
        }
      }
    }catch{}
    return null;
  }
  if(provider==='spotify'){
    const creds=settings.spotifyCredentials?.()||{};
    if(creds.clientId&&creds.clientSecret&&spotifyType==='track'&&spotifyId){
      try{
        const token=await fetchSpotifyAccessToken(creds.clientId,creds.clientSecret);
        if(token){
          const response=await fetch('https://api.spotify.com/v1/tracks/'+encodeURIComponent(spotifyId),{
            credentials:'omit',referrerPolicy:'no-referrer',
            headers:{Authorization:'Bearer '+token},
            signal:AbortSignal.timeout(8000)
          });
          if(response.ok){
            const track=await response.json();
            const title=typeof track?.name==='string'?track.name.trim():'';
            const author=Array.isArray(track?.artists)?track.artists.map(a=>a?.name).filter(Boolean).join(', '):'';
            const thumb=track?.album?.images?.[0]?.url||'';
            const albumUrl=track?.album?.external_urls?.spotify||'';
            if(title||author||thumb||albumUrl)return {title,author_name:author,thumbnail_url:thumb,...(albumUrl?{href:albumUrl}:{})};
          }
        }
      }catch{/* Fall back to public Spotify oEmbed below. */}
    }
    const target=url||(spotifyType&&spotifyId?`https://open.spotify.com/${spotifyType}/${spotifyId}`:'');
    if(!target)return null;
    try{
      const response=await fetch('https://open.spotify.com/oembed?'+new URLSearchParams({url:target}),{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(8000)});
      if(response.ok){
        const data=await response.json();
        if(data?.title||data?.thumbnail_url)return {title:data.title||'',author_name:data.author_name||'',thumbnail_url:data.thumbnail_url||''};
      }
    }catch{}
    return null;
  }
  if(provider==='soundcloud'){
    const target=url||videoId;
    if(!target)return null;
    try{
      const response=await fetch('https://soundcloud.com/oembed?'+new URLSearchParams({format:'json',url:target}),{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(8000)});
      if(response.ok){
        const data=await response.json();
        if(data?.title||data?.author_name||data?.thumbnail_url)return {title:data.title||'',author_name:data.author_name||'',thumbnail_url:data.thumbnail_url||''};
      }
    }catch{}
    return null;
  }
  if(provider==='bandcamp'){
    const target=url||videoId;
    const parsedTarget=webUrl(target);
    if(!parsedTarget||!parsedTarget.hostname.toLowerCase().endsWith('.bandcamp.com'))return null;
    const parseBandcampTitle=raw=>{
      const text=decodeHtmlEntities(String(raw||'')).replace(/\s+/g,' ').trim();
      if(!text)return {title:'',author:''};
      const byMatch=text.match(/^(.+?),\s+by\s+(.+?)(?:\s*\|\s*Bandcamp)?$/i);
      if(byMatch)return {title:byMatch[1].trim(),author:byMatch[2].trim()};
      const pipeMatch=text.match(/^(.+?)\s*\|\s*(.+?)$/);
      if(pipeMatch&&!/^bandcamp$/i.test(pipeMatch[2].trim()))return {title:pipeMatch[1].trim(),author:pipeMatch[2].trim()};
      return {title:text.replace(/\s*\|\s*Bandcamp$/i,'').trim(),author:''};
    };
    let best={title:'',author_name:'',thumbnail_url:''};
    const mergeResult=next=>{
      if(!next)return;
      if(!best.title&&next.title)best.title=next.title;
      if(!best.author_name&&next.author_name)best.author_name=next.author_name;
      if(!best.thumbnail_url&&next.thumbnail_url){
        const img=webUrl(next.thumbnail_url);
        if(img?.protocol==='https:')best.thumbnail_url=img.href;
      }
    };
    // 1. Odesli / Songlink (free, CORS-enabled music metadata lookup)
    try{
      const response=await fetch('https://api.song.link/v1-alpha.1/links?'+new URLSearchParams({url:parsedTarget.href}),{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(8000)});
      if(response.ok){
        const data=await response.json();
        const entities=data?.entitiesByUniqueId&&typeof data.entitiesByUniqueId==='object'?data.entitiesByUniqueId:{};
        const entity=entities[data?.entityUniqueId]||Object.values(entities).find(e=>e?.thumbnailUrl)||Object.values(entities)[0];
        if(entity)mergeResult({title:String(entity.title||'').trim(),author_name:String(entity.artistName||'').trim(),thumbnail_url:String(entity.thumbnailUrl||'').trim()});
        if(best.thumbnail_url)return best;
      }
    }catch{}
    // 2. Microlink (free, CORS-enabled OpenGraph extractor for Bandcamp og:image)
    try{
      const response=await fetch('https://api.microlink.io?'+new URLSearchParams({url:parsedTarget.href}),{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(8000)});
      if(response.ok){
        const payload=await response.json();
        const data=payload?.data;
        if(data){
          const parsed=parseBandcampTitle(data.title);
          const thumb=typeof data.image==='string'?data.image:(data.image?.url||'');
          mergeResult({title:parsed.title,author_name:parsed.author||String(data.author||'').trim(),thumbnail_url:thumb});
          if(best.thumbnail_url)return best;
        }
      }
    }catch{}
    // 3. LinkPeek fallback (if user has connected a LinkPeek API key)
    const apiKey=settings.linkPeekApiKey?.()||'';
    if(apiKey){
      try{
        settings.recordLinkPeekUsage?.({increment:true});
        const response=await fetch('https://linkpeek-api.linkpeek.workers.dev/v1/preview?'+new URLSearchParams({url:parsedTarget.href,key:apiKey}),{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(8000)});
        if(response.ok){
          const payload=await response.json();
          const parsed=parseBandcampTitle(payload?.title);
          const candidates=[payload?.image,payload?.og_image,payload?.ogImage,payload?.thumbnail,Array.isArray(payload?.images)?payload.images[0]:null];
          const rawImage=candidates.map(c=>typeof c==='string'?c:c?.url||c?.src).find(c=>typeof c==='string'&&c.trim())||'';
          mergeResult({title:parsed.title,author_name:parsed.author||String(payload?.author||'').trim(),thumbnail_url:decodeHtmlEntities(rawImage).trim()});
        }
      }catch{}
    }
    return best.title||best.author_name||best.thumbnail_url?best:null;
  }
  return null;
}
async function fetchVideoMetadata(provider,videoId,hash,extra){
  if(['apple-music','spotify','soundcloud','bandcamp'].includes(provider)){
    return fetchMusicMetadata(provider,videoId,extra);
  }
  const endpoints=videoMetadataEndpoints(provider,videoId,hash);
  const expectedProvider=provider==='vimeo'?'vimeo':'youtube';
  for(const endpoint of endpoints){
    try{
      const response=await fetch(endpoint,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(8000)});
      if(!response.ok)continue;
      const data=await response.json();
      if(typeof data?.provider_name!=='string'||data.provider_name.toLowerCase()!==expectedProvider)continue;
      const hasDetails=(typeof data.title==='string'&&data.title.trim())||(typeof data.author_name==='string'&&data.author_name.trim())||(provider==='vimeo'&&typeof data.thumbnail_url==='string'&&data.thumbnail_url.trim());
      if(hasDetails)return data;
    }catch{/* Try next metadata endpoint. */}
  }
  return null;
}
const socialMetadata=new Map(),requestedSocialCards=new WeakSet();
function blueskyAuthorLabel(author){
  const handle=author?.handle?.trim()||'';
  const displayName=author?.displayName?.trim()||'';
  return displayName&&handle?`${displayName} (@${handle})`:(handle?'@'+handle:displayName);
}
function blueskyRecordWebUrl(uri,handle=''){
  const match=String(uri||'').match(/^at:\/\/([^/]+)\/app\.bsky\.feed\.post\/([\w-]+)$/);
  return match?`https://bsky.app/profile/${handle||match[1]}/post/${match[2]}`:'';
}
function pushBlueskyEmbedMedia(embed,images,seen){
  if(!embed||typeof embed!=='object')return;
  const pushImg=(src,alt='',kind='')=>{
    const u=webUrl(src);
    if(u?.protocol==='https:'&&!seen.has(u.href)){seen.add(u.href);images.push({src:u.href,alt:String(alt||'').trim(),...(kind?{kind}:{})});}
  };
  const imageList=embed.images||embed.media?.images||[];
  for(const item of imageList)pushImg(item?.fullsize||item?.thumb,item?.alt);
  if(!images.length&&embed.thumbnail)pushImg(embed.thumbnail,embed.alt,'video');
  if(!images.length&&embed.media?.thumbnail)pushImg(embed.media.thumbnail,embed.media.alt,'video');
  if(!images.length&&embed.external?.thumb){
    const extKind=socialGifThumb.test(embed.external.uri||'')||socialGifThumb.test(embed.external.thumb)?'gif':'';
    pushImg(embed.external.thumb,embed.external.title,extKind);
  }
}
function extractBlueskyFacetLinks(text,facets){
  if(!text||!Array.isArray(facets)||!facets.length)return [];
  const rawLinks=[];
  for(const facet of facets){
    const start=facet?.index?.byteStart,end=facet?.index?.byteEnd;
    if(!Number.isInteger(start)||!Number.isInteger(end)||end<=start)continue;
    const linkFeature=(facet.features||[]).find(f=>f?.$type==='app.bsky.richtext.facet#link'&&typeof f.uri==='string');
    if(linkFeature)rawLinks.push({byteStart:start,byteEnd:end,href:linkFeature.uri});
  }
  if(!rawLinks.length)return [];
  const byteToChar=new Map([[0,0]]);
  let bytes=0;
  for(let i=0;i<text.length;){
    const cp=text.codePointAt(i);
    const step=cp>0xffff?2:1;
    bytes+=cp<=0x7f?1:cp<=0x7ff?2:cp<=0xffff?3:4;
    i+=step;
    byteToChar.set(bytes,i);
  }
  const out=[];
  for(const item of rawLinks){
    const start=byteToChar.get(item.byteStart),end=byteToChar.get(item.byteEnd);
    if(start!==undefined&&end!==undefined&&end>start)out.push({start,end,href:item.href});
  }
  return out;
}
function extractBlueskyQuotedPost(embed){
  const rec=embed?.record?.record||embed?.record;
  if(!rec||(rec.$type!=='app.bsky.embed.record#viewRecord'&&!(rec.author&&rec.value)))return null;
  const author=blueskyAuthorLabel(rec.author)||'Quoted Bluesky post';
  const rawText=typeof rec.value?.text==='string'?rec.value.text:'';
  const lead=rawText.length-rawText.trimStart().length;
  const description=rawText.trim();
  const links=extractBlueskyFacetLinks(rawText,rec.value?.facets)
    .map(l=>({start:l.start-lead,end:l.end-lead,href:l.href}))
    .filter(l=>l.start>=0&&l.end<=description.length&&l.end>l.start);
  const url=blueskyRecordWebUrl(rec.uri,rec.author?.handle?.trim());
  const images=[],seen=new Set();
  for(const inner of rec.embeds||[])pushBlueskyEmbedMedia(inner,images,seen);
  if(!images.length&&rec.embed)pushBlueskyEmbedMedia(rec.embed,images,seen);
  if(!author&&!description&&!images.length)return null;
  return {author,description,url,images,...(links.length?{links}:{})};
}
function extractBlueskyEmbeddedData(payload){
  const post=payload?.thread?.post;
  if(!post||!post.embed||typeof post.embed!=='object')return null;
  const embed=post.embed;
  const recordView=embed.record?.record||embed.record;
  if(recordView?.$type==='app.bsky.embed.record#viewRecord'||(recordView?.author&&recordView?.value)){
    const quoted=extractBlueskyQuotedPost(embed);
    const replyImages=[],replySeen=new Set();
    if(embed.media)pushBlueskyEmbedMedia(embed.media,replyImages,replySeen);
    if(replyImages.length){
      return {
        author:blueskyAuthorLabel(post.author)||'Bluesky',
        description:typeof post.record?.text==='string'?post.record.text.trim():'',
        images:replyImages,
        ...(quoted?{quoted}:{})
      };
    }
    if(quoted)return {author:quoted.author,description:quoted.description,images:quoted.images,...(quoted.url?{url:quoted.url}:{})};
  }
  if(recordView?.$type==='app.bsky.embed.record#viewNotFound'||recordView?.$type==='app.bsky.embed.record#viewBlocked'||recordView?.$type==='app.bsky.embed.record#viewDetached'){
    const url=blueskyRecordWebUrl(recordView.uri);
    return {author:'Bluesky',description:'Quoted post is unavailable.',images:[],...(url?{url}:{})};
  }
  const images=[],seen=new Set();
  pushBlueskyEmbedMedia(embed,images,seen);
  if(embed.external){
    const extUrl=webUrl(embed.external.uri)?.href||'';
    const extTitle=String(embed.external.title||'').trim();
    const extDesc=String(embed.external.description||'').trim();
    return {author:extTitle||(extUrl?publisherHost(webUrl(extUrl)):'')||'Bluesky embed',description:extDesc||extTitle,images,...(extUrl?{url:extUrl}:{})};
  }
  if(images.length)return {author:blueskyAuthorLabel(post.author)||'Bluesky',description:'',images};
  return null;
}
function extractBlueskyThreadInfo(thread){
  const post=thread?.post,authorDid=post?.author?.did;
  if(!post||!authorDid)return {};
  let beforeCount=0,cursor=thread.parent;
  while(cursor&&cursor.post?.author?.did===authorDid&&beforeCount<12){
    beforeCount++;
    cursor=cursor.parent;
  }
  const threadReplies=[];
  let nextReplies=Array.isArray(thread.replies)?thread.replies:[];
  while(nextReplies.length&&threadReplies.length<6){
    const selfReply=nextReplies.find(item=>item?.post?.author?.did===authorDid);
    if(!selfReply)break;
    const replyPost=selfReply.post;
    const text=typeof replyPost.record?.text==='string'?replyPost.record.text.trim():'';
    const images=[],seen=new Set();
    pushBlueskyEmbedMedia(replyPost.embed,images,seen);
    const url=blueskyRecordWebUrl(replyPost.uri,replyPost.author?.handle?.trim());
    if(text||images.length)threadReplies.push({text,images,url});
    nextReplies=Array.isArray(selfReply.replies)?selfReply.replies:[];
  }
  const threadTotal=beforeCount+1+threadReplies.length;
  if(threadTotal<=1)return {};
  return {threadIndex:beforeCount+1,threadTotal,threadReplies};
}
function extractBlueskyPostData(payload){
  const post=payload?.thread?.post;
  if(!post)return null;
  const author=blueskyAuthorLabel(post.author);
  const description=typeof post.record?.text==='string'?post.record.text.trim():'';
  const images=[],seen=new Set();
  pushBlueskyEmbedMedia(post.embed,images,seen);
  const quoted=extractBlueskyQuotedPost(post.embed);
  const thread=extractBlueskyThreadInfo(payload.thread);
  return {author,description,images,...(quoted?{quoted}:{}),...thread};
}
function extractMastodonPostData(payload){
  if(!payload||typeof payload!=='object')return null;
  const acct=payload.account?.acct?.trim()||'';
  const displayName=payload.account?.display_name?.trim()||'';
  const author=displayName&&acct?`${displayName} (@${acct})`:(acct?'@'+acct:displayName);
  let description='';
  if(typeof payload.content==='string'&&payload.content.trim()){
    const doc=new DOMParser().parseFromString(payload.content,'text/html');
    description=(doc.body.textContent||'').replace(/\s+/g,' ').trim();
  }
  const images=[],seen=new Set();
  for(const att of payload.media_attachments||[]){
    if(!['image','gifv','video'].includes(att?.type))continue;
    const u=webUrl(att.type==='image'?att.url||att.preview_url:att.preview_url||att.url);
    if(u?.protocol==='https:'&&!seen.has(u.href)){seen.add(u.href);images.push({src:u.href,alt:String(att.description||'').trim(),...(att.type==='image'?{}:{kind:att.type==='gifv'?'gif':'video'})});}
  }
  return {author,description,images};
}
const previewGenericImage=/(?:\/rsrc\.php|\/static\/images\/ico\/|\/default_profile_images\/|instagram[-_.]?logo|twitter[-_.]?logo|x[-_.]?logo|favicon|pbs\.twimg\.com\/(?:profile_images|profile_banners)\/|abs\.twimg\.com\/|static\.cdninstagram\.com\/|static\.xx\.fbcdn\.net\/)/i;
const previewLoginBoilerplate=/^(?:create an account or log in to instagram|log in to (?:instagram|x|twitter|threads)|sign up for (?:instagram|x|twitter|threads))/i;
const previewGenericAuthor=/^(?:instagram|x|twitter|threads|log in|sign up|home)$/i;
const instagramOgDescription=/^(?:[\d,.km]+\s+likes?,?\s*(?:[\d,.km]+\s+comments?)?\s*[-–—]\s*)?([a-z0-9._]+)\s+on\s+[a-z]{3,9}\s+\d{1,2},\s+\d{4}\s*:\s*["“]?([\s\S]*?)(?:["”]\.?)?\s*$/i;
function extractLinkPeekData(payload,provider){
  if(!payload||typeof payload!=='object'||payload.error)return null;
  let author='';
  let description=decodeHtmlEntities(payload.description).replace(/\s+/g,' ').trim();
  if(previewLoginBoilerplate.test(description))description='';
  if(provider==='instagram'&&description){
    const og=description.match(instagramOgDescription);
    if(og){
      author='@'+og[1];
      description=og[2].trim();
    }
  }
  const title=decodeHtmlEntities(payload.title).replace(/\s+/g,' ').trim();
  if(title&&(!author||!description)){
    const onMatch=title.match(/^(.+?)\s+on\s+(?:Instagram|X|Twitter|Threads)\s*:\s*["“]?([\s\S]*?)["”]?\s*$/i);
    if(onMatch){
      if(!author&&!previewGenericAuthor.test(onMatch[1].trim()))author=onMatch[1].trim();
      if(!description&&onMatch[2].trim()&&!previewLoginBoilerplate.test(onMatch[2].trim()))description=onMatch[2].trim();
    }else if(!author){
      const sepMatch=title.match(/^(.+?)\s*[•·|—–-]\s*(?:Instagram|X|Twitter|Threads)\b/i);
      if(sepMatch&&!previewGenericAuthor.test(sepMatch[1].trim()))author=sepMatch[1].trim();
    }
  }
  const images=[];
  const candidates=[payload.image,payload.og_image,payload.ogImage,payload.thumbnail,Array.isArray(payload.images)?payload.images[0]:null];
  const rawImage=candidates.map(c=>typeof c==='string'?c:c?.url||c?.src).find(c=>typeof c==='string'&&c.trim());
  const imgUrl=webUrl(decodeHtmlEntities(rawImage||'').trim());
  if(imgUrl?.protocol==='https:'&&!previewGenericImage.test(imgUrl.href)){
    const hasVideoField=Boolean(payload.video||payload.og_video||payload.ogVideo);
    const kind=hasVideoField?'video':inferSocialMediaKind(payload.url||'',imgUrl.href,payload.type||'');
    images.push({src:imgUrl.href,alt:'',...(kind?{kind}:{})});
  }
  if(!author&&!description&&!images.length)return null;
  return {author,description,images};
}
function extractFxTwitterMedia(media){
  const images=[],seen=new Set();
  const list=Array.isArray(media?.all)?media.all:[...(Array.isArray(media?.photos)?media.photos:[]),...(Array.isArray(media?.videos)?media.videos:[])];
  for(const item of list){
    const type=String(item?.type||'').toLowerCase();
    const kind=type==='gif'?'gif':(type==='video'||item?.thumbnail_url?'video':'');
    const src=kind?(item?.thumbnail_url||item?.url):item?.url;
    const u=webUrl(src);
    if(u?.protocol==='https:'&&!seen.has(u.href)){seen.add(u.href);images.push({src:u.href,alt:String(item?.altText||item?.alt||'').trim(),...(kind?{kind}:{})});}
  }
  return images;
}
function extractFxTwitterTweet(tweet){
  if(!tweet||typeof tweet!=='object')return null;
  const screen=tweet.author?.screen_name?.trim()||'';
  const name=tweet.author?.name?.trim()||'';
  const author=name&&screen?`${name} (@${screen})`:(screen?'@'+screen:name);
  const description=typeof tweet.text==='string'?tweet.text.trim():'';
  const url=mediaDestination(tweet.url)?.url||webUrl(tweet.url)?.href||(screen&&tweet.id?`https://x.com/${screen}/status/${tweet.id}`:'');
  const images=extractFxTwitterMedia(tweet.media);
  if(!author&&!description&&!images.length)return null;
  return {author,description,url,images};
}
function extractFxTwitterData(payload){
  if(!payload||typeof payload!=='object'||(payload.code&&payload.code!==200))return null;
  const base=extractFxTwitterTweet(payload.tweet);
  if(!base)return null;
  const quoted=payload.tweet?.quote?extractFxTwitterTweet(payload.tweet.quote):null;
  return {...base,...(quoted?{quoted}:{})};
}
function fetchSocialEndpoint(endpoint,parse,isLinkPeek=false){
  if(isLinkPeek)settings.recordLinkPeekUsage?.({increment:true});
  return fetch(endpoint,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(8000)}).then(async response=>{
    if(isLinkPeek){
      const limit=response.headers?.get?.('X-RateLimit-Limit');
      const remaining=response.headers?.get?.('X-RateLimit-Remaining');
      const reset=response.headers?.get?.('X-RateLimit-Reset');
      const usage={};
      if(limit!==null&&limit!==undefined&&String(limit).trim()!=='')usage.limit=limit;
      if(remaining!==null&&remaining!==undefined&&String(remaining).trim()!=='')usage.remaining=remaining;
      if(reset!==null&&reset!==undefined&&String(reset).trim()!=='')usage.reset=reset;
      if(Object.keys(usage).length)settings.recordLinkPeekUsage?.(usage);
    }
    if(!response.ok)throw new Error('Social metadata unavailable.');
    return parse(await response.json());
  });
}
const socialCacheKey='fieldnotes.socialCache',socialCacheLimit=80,socialCacheTtlMs=7*24*60*60*1000;
let socialCacheStore=null;
function loadSocialCache(){
  if(socialCacheStore)return socialCacheStore;
  socialCacheStore=new Map();
  try{
    const raw=JSON.parse(deviceStorage.getItem(socialCacheKey)||'[]');
    const now=Date.now();
    if(Array.isArray(raw)){
      for(const entry of raw){
        if(Array.isArray(entry)&&typeof entry[0]==='string'&&entry[1]?.data&&(!entry[1].savedAt||now-entry[1].savedAt<socialCacheTtlMs)){
          socialCacheStore.set(entry[0],entry[1]);
        }
      }
    }
  }catch{/* Ignore malformed cache. */}
  return socialCacheStore;
}
function readSocialCache(key){
  const cache=loadSocialCache(),entry=cache.get(key);
  if(!entry)return null;
  if(entry.savedAt&&Date.now()-entry.savedAt>=socialCacheTtlMs){cache.delete(key);return null;}
  return entry.data;
}
function saveSocialCache(){
  if(!socialCacheStore)return;
  try{deviceStorage.setItem(socialCacheKey,JSON.stringify([...socialCacheStore.entries()]));}catch{/* Ignore quota errors. */}
}
function warmSocialImages(data){
  if(appUpdating||!navigator.onLine||typeof Image!=='function')return;
  const srcs=[...(data?.images||[]),...(data?.quoted?.images||[])].map(item=>item?.src).filter(Boolean);
  for(const src of srcs){
    if(warmedImages.has(src))continue;
    warmedImages.add(src);
    const img=new Image();
    img.referrerPolicy='no-referrer';
    img.src=src;
  }
}
function writeSocialCache(key,data){
  if(!key||!data)return;
  const cache=loadSocialCache();
  cache.delete(key);
  cache.set(key,{data,savedAt:Date.now()});
  while(cache.size>socialCacheLimit)cache.delete(cache.keys().next().value);
  saveSocialCache();
  warmSocialImages(data);
}
function deleteSocialCache(key){
  const cache=loadSocialCache();
  if(cache.delete(key))saveSocialCache();
}
function clearSocialCache(){
  socialMetadata.clear();
  if(socialCacheStore)socialCacheStore.clear();
  try{deviceStorage.removeItem?.(socialCacheKey);}catch{/* Ignore storage errors. */}
}
function socialHydrationSpec(parts){
  if(!parts)return null;
  if(parts.provider==='bluesky'&&parts.actor&&parts.rkey){
    const quote=Boolean(parts.resolveEmbeddedOfParent);
    const endpoint='https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread?'+
      new URLSearchParams({uri:`at://${parts.actor}/app.bsky.feed.post/${parts.rkey}`,depth:quote?'0':'6',parentHeight:quote?'0':'6'});
    return {
      key:`${quote?'bluesky-embed':'bluesky'}:${parts.actor}:${parts.rkey}`,
      isLinkPeek:false,
      load:()=>fetchSocialEndpoint(endpoint,quote?extractBlueskyEmbeddedData:extractBlueskyPostData,false)
    };
  }
  if(parts.provider==='mastodon'&&parts.host&&parts.statusId){
    const endpoint=`https://${parts.host}/api/v1/statuses/${parts.statusId}`;
    return {
      key:`mastodon:${parts.host}:${parts.statusId}`,
      isLinkPeek:false,
      load:()=>fetchSocialEndpoint(endpoint,extractMastodonPostData,false)
    };
  }
  if(parts.provider==='twitter'&&parts.statusId){
    const apiKey=settings.linkPeekKey?.()||'';
    return {
      key:`twitter:${parts.statusId}`,
      isLinkPeek:false,
      load:async()=>{
        try{
          const fx=await fetchSocialEndpoint(`https://api.fxtwitter.com/status/${parts.statusId}`,extractFxTwitterData,false);
          if(fx)return fx;
        }catch{/* Fall back to LinkPeek if configured. */}
        if(!apiKey||!parts.url)return null;
        return fetchSocialEndpoint('https://linkpeek-api.linkpeek.workers.dev/v1/preview?'+new URLSearchParams({url:parts.url,key:apiKey}),payload=>extractLinkPeekData(payload,'twitter'),true);
      }
    };
  }
  if(['instagram','twitter','threads'].includes(parts.provider)&&parts.url&&(!parts.images?.length||!parts.description)){
    const apiKey=settings.linkPeekKey?.()||'';
    if(!apiKey)return null;
    const endpoint='https://linkpeek-api.linkpeek.workers.dev/v1/preview?'+new URLSearchParams({url:parts.url,key:apiKey});
    return {
      key:`og:${parts.provider}:${parts.url}`,
      isLinkPeek:true,
      load:()=>fetchSocialEndpoint(endpoint,payload=>extractLinkPeekData(payload,parts.provider),true)
    };
  }
  return null;
}
const socialRetrySpinStarts=new WeakMap(),socialRetrySpinTimers=new WeakMap();
const socialRetryCycleMs=900;
function setSocialCardRetryState(el,parts,{failed=false,retrying=false}={}){
  if(parts.mode!=='expanded')return;
  if(failed)el.dataset.socialFailed='true';
  else delete el.dataset.socialFailed;
  const btn=parts.retryBtn;
  if(!btn)return;
  const pending=socialRetrySpinTimers.get(btn);
  if(pending){clearTimeout(pending);socialRetrySpinTimers.delete(btn);}
  if(retrying){
    btn.hidden=false;
    btn.disabled=true;
    if(btn.dataset.retrying!=='true'){
      socialRetrySpinStarts.set(btn,typeof performance!=='undefined'?performance.now():Date.now());
      btn.dataset.retrying='true';
    }
    return;
  }
  const finishStop=()=>{
    socialRetrySpinTimers.delete(btn);
    socialRetrySpinStarts.delete(btn);
    delete btn.dataset.retrying;
    btn.disabled=false;
    btn.hidden=!failed;
  };
  if(btn.dataset.retrying==='true'&&!matchMedia?.('(prefers-reduced-motion: reduce)')?.matches){
    const now=typeof performance!=='undefined'?performance.now():Date.now();
    const start=socialRetrySpinStarts.get(btn)??now;
    const elapsed=Math.max(0,now-start);
    const turns=Math.max(1,Math.ceil(elapsed/socialRetryCycleMs));
    const remaining=Math.max(0,Math.round(turns*socialRetryCycleMs-elapsed));
    if(remaining>16){
      btn.disabled=true;
      btn.hidden=false;
      const timer=setTimeout(finishStop,remaining);
      socialRetrySpinTimers.set(btn,timer);
      return;
    }
  }
  finishStop();
}
function applySocialHydrationData(el,parts,loaded){
  if(!loaded){
    requestedSocialCards.delete(el);
    setSocialCardRetryState(el,parts,{failed:true,retrying:false});
    return null;
  }
  setSocialCardRetryState(el,parts,{failed:false,retrying:false});
  const targetUrl=loaded.url||parts.url;
  parts.url=targetUrl;
  let images=markSocialReel(targetUrl,loaded.images||[]);
  let quoted=loaded.quoted?{...loaded.quoted,images:markSocialReel(loaded.quoted.url||'',loaded.quoted.images||[])}:null;
  if(parts.resolveEmbeddedOfParent){
    let root=el.closest?.('.body');
    if(!root){root=el;while(root.parentElement)root=root.parentElement;}
    const mediaId=src=>src?.match(/\b(bafk[a-z0-9]{20,})\b/i)?.[1]?.toLowerCase()||articleImageKey(src)||src||'';
    const existing=new Set();
    for(const img of root?.querySelectorAll?.('img[src]')||[]){
      if(img.closest?.('[data-social-embed="true"]'))continue;
      const id=mediaId(img.getAttribute('src')||img.src);
      if(id)existing.add(id);
    }
    if(existing.size){
      images=images.filter(item=>!existing.has(mediaId(item.src)));
      if(quoted?.images?.length)quoted={...quoted,images:quoted.images.filter(item=>!existing.has(mediaId(item.src)))};
    }
  }
  const data={...loaded,images,quoted};
  if(parts.mode==='compact'){
    if(targetUrl)el.href=targetUrl;
    const titleText=data.description||data.quoted?.description||'';
    if(titleText)parts.titleLine.textContent=titleText;
    if(data.author)renderSocialAuthor(parts.channelLine,data.author,parts.info?.name||'','post-video-channel');
    if(data.threadTotal>1&&parts.channelLine&&!parts.channelLine.querySelector?.('.post-social-thread-badge')){
      const badge=document.createElement('span');badge.className='post-social-thread-badge';badge.textContent=`${data.threadIndex}/${data.threadTotal}`;
      parts.channelLine.append(badge);
    }
    const previewImages=data.images.length?data.images:(data.quoted?.images||[]);
    if(previewImages[0]?.src&&(!parts.thumbnail.getAttribute('src')||parts.thumbnail.hidden)){
      parts.thumbnail.hidden=false;parts.thumbnail.src=previewImages[0].src;
      if(parts.preview)parts.preview.hidden=false;
      el.dataset.hasMedia='true';
      const label=socialMediaLabel(previewImages);
      if(label&&parts.kindChip){parts.kindChip.textContent=label;parts.kindChip.hidden=false;}
    }
  }else{
    if(targetUrl&&parts.footer)parts.footer.href=targetUrl;
    if(data.author)renderSocialAuthor(parts.authorLine,data.author,parts.info?.name||'');
    if(data.threadTotal>1&&parts.authorLine&&!parts.authorLine.querySelector?.('.post-social-thread-badge')){
      const badge=document.createElement('span');badge.className='post-social-thread-badge';badge.textContent=`${data.threadIndex}/${data.threadTotal}`;
      parts.authorLine.append(badge);
    }
    if(data.description){
      parts.descLine.className='post-social-description';
      parts.descLine.textContent=data.description;
      if(!parts.footer.contains(parts.descLine))parts.footer.append(parts.descLine);
    }else if((data.images.length||data.quoted)&&parts.descLine.classList.contains('post-social-fallback')){
      parts.descLine.remove();
    }
    if(data.threadTotal>1&&data.threadReplies?.length&&parts.footer&&!parts.footer.querySelector?.('.post-social-thread-replies')){
      const repliesBox=document.createElement('div');repliesBox.className='post-social-thread-replies';
      data.threadReplies.forEach((reply,idx)=>{
        const item=document.createElement('div');item.className='post-social-thread-reply';
        const num=document.createElement('span');num.className='post-social-thread-reply-index';num.textContent=`${data.threadIndex+idx+1}/${data.threadTotal}`;
        item.append(num);
        if(reply.text)item.append(document.createTextNode(reply.text));
        if(reply.images?.length)item.append(buildSocialMedia(reply.images,parts.info.name,reply.url||targetUrl));
        repliesBox.append(item);
      });
      parts.footer.append(repliesBox);
    }
    if(data.images.length&&!parts.mediaNode){
      parts.mediaNode=buildSocialMedia(data.images,parts.info.name,targetUrl);
      parts.card.prepend(parts.mediaNode);
      if(!data.description&&parts.descLine.classList.contains('post-social-fallback'))parts.descLine.remove();
    }
    if(data.quoted&&!parts.quoteNode){
      parts.quoteNode=buildSocialQuote(data.quoted,parts.info.name);
      if(parts.retryBtn&&parts.card.contains(parts.retryBtn))parts.card.insertBefore(parts.quoteNode,parts.retryBtn);
      else parts.card.append(parts.quoteNode);
      if(!data.description&&parts.descLine.classList.contains('post-social-fallback'))parts.descLine.remove();
    }
  }
  return data;
}
function hydrateSocialCard(el,{force=false,prefetch=false,cachedOnly=false}={}){
  const parts=postSocialCards.get(el),spec=socialHydrationSpec(parts);
  if(!spec){
    if(force&&parts)setSocialCardRetryState(el,parts,{failed:false,retrying:false});
    return null;
  }
  if(!force&&requestedSocialCards.has(el))return null;
  if(!force){
    const cached=readSocialCache(spec.key);
    if(cached){
      requestedSocialCards.add(el);
      return Promise.resolve(applySocialHydrationData(el,parts,cached));
    }
  }
  if(cachedOnly||appUpdating||!navigator.onLine||document.visibilityState==='hidden')return null;
  if(prefetch&&spec.isLinkPeek)return null;
  requestedSocialCards.add(el);
  if(force){
    socialMetadata.delete(spec.key);
    deleteSocialCache(spec.key);
    if(parts.mediaNode?.hidden){parts.mediaNode.remove();parts.mediaNode=null;}
    setSocialCardRetryState(el,parts,{failed:true,retrying:true});
  }
  if(!socialMetadata.has(spec.key)){
    if(socialMetadata.size>=64)socialMetadata.delete(socialMetadata.keys().next().value);
    socialMetadata.set(spec.key,spec.load().then(parsed=>{
      if(!parsed)socialMetadata.delete(spec.key);
      else writeSocialCache(spec.key,parsed);
      return parsed;
    }).catch(()=>{socialMetadata.delete(spec.key);return null;}));
  }
  return socialMetadata.get(spec.key).then(loaded=>applySocialHydrationData(el,parts,loaded));
}
function retrySocialEmbed(el){
  if(appUpdating||!navigator.onLine||document.visibilityState==='hidden')return;
  hydrateSocialCard(el,{force:true});
}
const renderedStories=new WeakMap(),quoteRenderTokens=new WeakMap(),hydratedQuoteTokens=new WeakSet(),hydratedBlueskyThreadTokens=new WeakSet();
function appendStoryQuotedTweet(body,token,data){
  if(token&&quoteRenderTokens.get(body)!==token)return null;
  if(!data?.quoted||body.querySelector?.('.post-social-card[data-quoted-tweet="true"]'))return null;
  const quoteId=mediaDestination(data.quoted.url)?.social?.statusId;
  const existingCards=Array.from(body.querySelectorAll?.('.post-social-card[data-provider="twitter"]')||[]);
  if(existingCards.some(card=>{
    const href=card.querySelector?.('.post-social-footer')?.getAttribute?.('href')||card.querySelector?.('.post-social-footer')?.href||card.getAttribute?.('href')||card.href||'';
    return quoteId&&mediaDestination(href)?.social?.statusId===quoteId;
  }))return null;
  const quoteCard=document.createElement('figure');
  formatSocialCard(quoteCard,{provider:'twitter',...data.quoted});
  quoteCard.dataset.quotedTweet='true';
  requestedSocialCards.add(quoteCard);
  body.append(quoteCard);
  return data.quoted;
}
function hydrateStoryQuotedTweet(body,story,{prefetch=false,cachedOnly=false}={}){
  if(!story)return null;
  const x=mediaDestination(story.story_permalink)?.social;
  if(!x||x.provider!=='twitter'||!x.statusId)return null;
  if(body.querySelector?.('.post-social-card[data-quoted-tweet="true"]'))return null;
  const token=quoteRenderTokens.get(body);
  if(token&&hydratedQuoteTokens.has(token))return null;
  const key=`twitter:${x.statusId}`;
  const cached=readSocialCache(key);
  if(cached){
    if(token)hydratedQuoteTokens.add(token);
    return Promise.resolve(appendStoryQuotedTweet(body,token,cached));
  }
  if(cachedOnly||appUpdating||!navigator.onLine||document.visibilityState==='hidden')return null;
  if(token)hydratedQuoteTokens.add(token);
  if(!socialMetadata.has(key)){
    if(socialMetadata.size>=64)socialMetadata.delete(socialMetadata.keys().next().value);
    socialMetadata.set(key,fetchSocialEndpoint(`https://api.fxtwitter.com/status/${x.statusId}`,extractFxTwitterData,false).then(parsed=>{
      if(!parsed)socialMetadata.delete(key);
      else writeSocialCache(key,parsed);
      return parsed;
    }).catch(()=>{socialMetadata.delete(key);return null;}));
  }
  return socialMetadata.get(key).then(data=>{
    if(!data&&token)hydratedQuoteTokens.delete(token);
    return appendStoryQuotedTweet(body,token,data);
  });
}
function appendStoryBlueskyThread(body,token,data){
  if(token&&quoteRenderTokens.get(body)!==token)return null;
  if(!data||!(data.threadTotal>1)||body.querySelector?.('.story-thread-note,.story-thread-replies'))return null;
  const note=document.createElement('p');
  note.className='story-thread-note';
  note.textContent=`Thread · ${data.threadIndex}/${data.threadTotal}`;
  body.prepend(note);
  if(data.threadReplies?.length){
    const list=document.createElement('div');
    list.className='story-thread-replies';
    data.threadReplies.forEach((reply,idx)=>{
      const item=document.createElement('div');
      item.className='story-thread-reply';
      const num=document.createElement('span');
      num.className='post-social-thread-reply-index';
      num.textContent=`${data.threadIndex+idx+1}/${data.threadTotal}`;
      item.append(num);
      if(reply.text){
        const p=document.createElement('p');
        p.textContent=reply.text;
        item.append(p);
      }
      if(reply.images?.length){
        for(const imgData of reply.images){
          const img=document.createElement('img');
          img.src=imgData.src;
          img.alt=imgData.alt||'';
          img.referrerPolicy='no-referrer';
          makeArticleImage(img);
          item.append(img);
        }
      }
      list.append(item);
    });
    body.append(list);
  }
  return data;
}
function hydrateStoryBlueskyThread(body,story,{prefetch=false,cachedOnly=false}={}){
  if(!story)return null;
  const bsky=mediaDestination(story.story_permalink)?.social;
  if(!bsky||bsky.provider!=='bluesky'||!bsky.actor||!bsky.rkey)return null;
  if(body.querySelector?.('.story-thread-note,.story-thread-replies'))return null;
  const token=quoteRenderTokens.get(body);
  if(token&&hydratedBlueskyThreadTokens.has(token))return null;
  const spec=socialHydrationSpec(bsky);
  if(!spec)return null;
  const cached=readSocialCache(spec.key);
  if(cached){
    if(token)hydratedBlueskyThreadTokens.add(token);
    return Promise.resolve(appendStoryBlueskyThread(body,token,cached));
  }
  if(cachedOnly||appUpdating||!navigator.onLine||document.visibilityState==='hidden')return null;
  if(token)hydratedBlueskyThreadTokens.add(token);
  if(!socialMetadata.has(spec.key)){
    if(socialMetadata.size>=64)socialMetadata.delete(socialMetadata.keys().next().value);
    socialMetadata.set(spec.key,spec.load().then(parsed=>{
      if(!parsed)socialMetadata.delete(spec.key);
      else writeSocialCache(spec.key,parsed);
      return parsed;
    }).catch(()=>{socialMetadata.delete(spec.key);return null;}));
  }
  return socialMetadata.get(spec.key).then(data=>{
    if(!data&&token)hydratedBlueskyThreadTokens.delete(token);
    return appendStoryBlueskyThread(body,token,data);
  });
}
function hydrateSocialEmbeds(body,{prefetch=false,cachedOnly=false}={}){
  for(const el of body.querySelectorAll?.('[data-social-embed="true"]')||[])hydrateSocialCard(el,{prefetch,cachedOnly});
  const story=renderedStories.get(body);
  if(story){
    hydrateStoryQuotedTweet(body,story,{prefetch,cachedOnly});
    hydrateStoryBlueskyThread(body,story,{prefetch,cachedOnly});
  }
}
function hydrateVideoLinks(body){
  hydrateSocialEmbeds(body);
  if(appUpdating||!navigator.onLine||document.visibilityState==='hidden')return;
  for(const link of body.querySelectorAll?.('.post-video-link')||[]){
    const parts=postVideoLinks.get(link);
    if(!parts||requestedVideoLinks.has(link))continue;
    requestedVideoLinks.add(link);
    const {provider='youtube',videoId,hash,mediaKind,url,spotifyType,spotifyId}=parts;
    const key=provider+':'+videoId+(hash?':'+hash:'');
    if(!videoMetadata.has(key)){
      if(videoMetadata.size>=64)videoMetadata.delete(videoMetadata.keys().next().value);
      // Public lookup sends only the canonical video/music URL. Use the feed title
      // as the immediate label and keep the link usable when metadata is unavailable.
      videoMetadata.set(key,fetchVideoMetadata(provider,videoId,hash,{url,spotifyType,spotifyId}).then(data=>{
        if(!data)videoMetadata.delete(key);
        return data;
      }));
    }
    videoMetadata.get(key).then(data=>{
      if(!data){requestedVideoLinks.delete(link);return;}
      if(typeof data.title==='string'&&data.title.trim())parts.titleLine.textContent=data.title.trim();
      if(typeof data.author_name==='string'&&data.author_name.trim())parts.channelLine.textContent=data.author_name.trim();
      if(typeof data.href==='string'&&data.href){
        const resolvedHref=webUrl(data.href);
        if(resolvedHref?.protocol==='https:')link.href=resolvedHref.href;
      }
      if((provider==='vimeo'||mediaKind==='music')&&parts.thumbnail&&(!parts.thumbnail.getAttribute('src')||parts.thumbnail.hidden)&&typeof data.thumbnail_url==='string'){
        const thumb=webUrl(data.thumbnail_url);
        if(thumb?.protocol==='https:'){parts.thumbnail.hidden=false;parts.thumbnail.src=thumb.href;}
      }
    });
  }
}
function hydrateVisibleVideoLinks(){
  const node=Array.from(content.children).find(child=>child.className==='body');
  if(node)hydrateVideoLinks(node);
}
const shortPostTitles=new WeakMap();
function shortPostTitle(story){
  if(shortPostTitles.has(story))return shortPostTitles.get(story);
  const doc=new DOMParser().parseFromString(story.story_content||'','text/html');
  for(const node of doc.body.querySelectorAll?.('script,style,iframe,blockquote.bluesky-embed')||[])node.remove();
  for(const node of doc.body.querySelectorAll?.('br,p')||[]){
    const line=doc.createTextNode(node.tagName==='BR'?'\n':'\n\n');
    if(node.tagName==='BR')node.replaceWith(line);else node.after(line);
  }
  const text=(doc.body.textContent||'').replace(/\[contains quote post or other embedded content\]/gi,'');
  const fallbackTitle=decodeStoryTitle(story.story_title||'',document).replace(/\[contains quote post or other embedded content\]/gi,'').trim();
  const title=untitledPostHeading(text)||fallbackTitle||'Bluesky post';
  shortPostTitles.set(story,title);
  return title;
}

function imageFeedInfo(story){
  if(!imageFeedBodies.has(story)){
    const html=story.story_content||'';
    let preferred,descriptions;
    if(/<img\b/i.test(html)){
      const source=new DOMParser().parseFromString(html,'text/html');
      const base=linkPost(story)?.sourceUrl||story.story_permalink||location.href;
      let hasImage=false,hasComic=false;
      descriptions=new Map();
      for(const image of source.body.querySelectorAll?.('img[src]')||[]){
        const src=image.getAttribute('src')?.trim();
        if(!src)continue;
        let url;
        try{url=new URL(src,base).href;}catch{continue;}
        const key=articleImageKey(url);
        if(!key)continue;
        hasImage=true;
        hasComic||=isXkcdComicImage(url);
        const description=imageDescription(image);
        if(description)descriptions.set(key,description);
      }
      const permalink=webUrl(story.story_permalink);
      const flickrPhoto=permalink&&['flickr.com','www.flickr.com'].includes(permalink.hostname)&&
        /^\/photos\/[^/]+\/\d+\/?$/.test(permalink.pathname);
      // Flickr includes the photographer's full description after the photo.
      // Keep that layout when combining the feed photo with a larger rendition.
      if(flickrPhoto&&hasImage)preferred=html;
      // Keep complete visual posts in their feed format. Their short or empty
      // text would otherwise trigger extraction that can omit the image or hover text.
      else if(hasComic)preferred=html;
      else if(hasImage){
        const hadBadges=removeTumblrImageLabels(source,base);
        const text=source.body.textContent?.trim()||'';
        if(!text||(hadBadges&&text===decodeStoryTitle(story.story_title||'',document).trim()))preferred=html;
      }
    }
    imageFeedBodies.set(story,{preferred,descriptions});
  }
  return imageFeedBodies.get(story);
}

function newsletterBody(story){
  // A short email can be complete. Extraction from the web view can lose its text.
  if(isNewsletter(story,feeds[story.story_feed_id])&&story.story_content?.trim())return story.story_content;
}
function preferredFeedBody(story,kind){
  return newsletterBody(story)??(kind&&story.story_content?.trim()?story.story_content:undefined)??
    imageFeedInfo(story).preferred??
    (prefersFeedText(story)||feedTextMode(story)!=='full'&&(!excerpt(story)||
      !feedText(story.story_content)&&hasFeedVideo(story))?story.story_content:undefined);
}
function storyBodyHtml(story,kind){
  return preferredFeedBody(story,kind)??(stripExtractedConsent(story.body)||story.story_content||'');
}
const newsletterSenderKey='fieldnotes.newsletterViews';
const feedTextModesKey='fieldnotes.fullTextFeeds';
const feedTextModes=new Map();
const manualFullText=new Set();
try{
  const saved=JSON.parse(deviceStorage.getItem(feedTextModesKey)||'{}');
  // Earlier versions only saved the IDs of feeds with full text enabled.
  const entries=Array.isArray(saved)?saved.map(id=>[id,'full']):Object.entries(saved||{});
  for(const [id,mode] of entries)if(typeof id==='string'&&(mode==='full'||mode==='feed'))feedTextModes.set(id,mode);
}catch{/* Start without saved feed preferences. */}
function feedTextMode(story){return feedTextModes.get(String(story.story_feed_id));}
const feedVideoChecks=new WeakMap();
function hasFeedVideo(story){
  const html=story.story_content||'';
  if(!/<(?:iframe|oembed|figure|blockquote)\b|data-vimeo-(?:id|url)\b/i.test(html))return false;
  const cached=feedVideoChecks.get(story);
  if(cached&&cached.html===html&&cached.permalink===story.story_permalink)return cached.result;
  const doc=new DOMParser().parseFromString(html,'text/html');
  const result=[...doc.body.querySelectorAll(videoFrames+','+videoFigures+','+vimeoEmbeds+','+socialFigures+','+socialQuotes)].some(media=>{
    if(media.matches?.(socialQuotes))return Boolean(extractSocialEmbed(media,story.story_permalink));
    const dest=embeddedMediaDestination(media,story.story_permalink);
    return Boolean(dest?.videoId||dest?.social);
  });
  feedVideoChecks.set(story,{html,permalink:story.story_permalink,result});
  return result;
}
function hasFeedBody(story){
  const html=story.story_content||'';
  return Boolean(feedText(html)||/<img\b/i.test(html)||hasFeedVideo(story));
}
function prefersFeedText(story){return feedTextMode(story)==='feed'&&hasFeedBody(story);}
function rememberFeedTextMode(story,mode){
  if(feedTextMode(story)===mode)return;
  feedTextModes.set(String(story.story_feed_id),mode);
  try{deviceStorage.setItem(feedTextModesKey,JSON.stringify(Object.fromEntries(feedTextModes)));}catch{/* Keep the preference for this session. */}
  if(mode==='full'&&offline.enabled&&offline.limit&&!appUpdating&&navigator.onLine&&!demo)queueMicrotask(downloadOffline);
}
let senderViews;
function newsletterView(story){
  if(!isNewsletter(story,feeds[story.story_feed_id]))return;
  if(!senderViews){
    try{senderViews=new Map(Object.entries(JSON.parse(deviceStorage.getItem(newsletterSenderKey)||'{}')));}
    catch{senderViews=new Map();}
  }
  const view=senderViews.get(String(story.story_feed_id));
  return view==='plain'||view==='html'?view:settings.newsletterView?.()||'html';
}
function refreshNewsletterView(){
  const story=stories[0],body=Array.from(content.children).find(node=>node.classList?.contains('body'));
  if(story&&body&&newsletterView(story)){
    const y=window.scrollY;
    renderStoryBody(body,story);scrollReaderTo(y);applyDeck();
  }
  const next=stories[1],nextBody=Array.from(nextContent.children).find(node=>node.classList?.contains('body'));
  if(next&&nextBody&&newsletterView(next))renderStoryBody(nextBody,next);
}
function refreshSocialEmbeds(){
  socialMetadata.clear();
  const story=stories[0],body=Array.from(content.children).find(node=>node.classList?.contains('body'));
  if(story&&body&&body.querySelector?.('[data-social-embed="true"]')){
    const y=window.scrollY;
    renderStoryBody(body,story);scrollReaderTo(y);applyDeck();
  }
  const next=stories[1],nextBody=Array.from(nextContent.children).find(node=>node.classList?.contains('body'));
  if(next&&nextBody&&nextBody.querySelector?.('[data-social-embed="true"]'))renderStoryBody(nextBody,next);
}
function collapseDeadArticleImage(img,frame=null){
  if(!img)return;
  img.hidden=true;
  const box=frame||img.closest?.('.image-overlay-frame')||(img.parentElement?.classList?.contains?.('image-overlay-frame')?img.parentElement:null);
  if(box){
    if(box.dataset)delete box.dataset.overlayReady;
    box.hidden=true;
  }
  let cur=(box||img).parentElement;
  while(cur&&!cur.classList?.contains('body')&&!cur.classList?.contains('newsletter-email')&&!cur.classList?.contains('newsletter-email-layout')){
    const tag=(cur.tagName||'').toUpperCase();
    if(!/^(?:A|SPAN|P|DIV|FIGURE|CENTER|SECTION|LI)$/.test(tag))break;
    if((cur.textContent||'').replace(/[\s\u00a0\u200b\ufeff]+/g,'').length>0)break;
    const hasVisibleMedia=Array.from(cur.querySelectorAll?.('img,video,iframe,hr,table,pre,details')||[])
      .some(node=>node!==img&&!node.hidden&&!node.closest?.('[hidden]'));
    if(hasVisibleMedia)break;
    cur.hidden=true;
    cur=cur.parentElement;
  }
}
function isLoadedTrackingPixel(img,newsletter){
  const nw=Number(img?.naturalWidth)||0,nh=Number(img?.naturalHeight)||0;
  if(nw<=0||nh<=0)return false;
  if(nw<=2||nh<=2)return true;
  if(nw<=8&&nh<=8)return true;
  if(newsletter&&nw<=20&&nh<=6)return true;
  return false;
}
function syncImageOverlay(img,frame,newsletter){
  if(!img||img.hidden){if(frame?.dataset)delete frame.dataset.overlayReady;return;}
  if(isLoadedTrackingPixel(img,newsletter)){
    collapseDeadArticleImage(img,frame);
    return;
  }
  if(!frame)return;
  const nw=Number(img.naturalWidth)||0,nh=Number(img.naturalHeight)||0;
  if(nw<=0||nh<=0)return;
  const controlCount=frame.querySelectorAll?.('.image-overlay-controls > button')?.length||1;
  const minW=controlCount>1?104:64;
  const minH=52;
  const cw=Number(img.clientWidth)||0,ch=Number(img.clientHeight)||0;
  const fitsNatural=nw>=minW&&nh>=minH;
  const fitsRendered=(cw===0||cw>=minW)&&(ch===0||ch>=minH);
  if(fitsNatural&&fitsRendered)(frame.dataset ||= {}).overlayReady='true';
  else if(frame.dataset)delete frame.dataset.overlayReady;
}
function isTrackingPixel(node,style){
  if(node.tagName!=='IMG')return false;
  const num=value=>{
    const m=(value?.trim()||'').match(/^(\d+(?:\.\d+)?)(?:px)?$/i);
    return m?Number(m[1]):NaN;
  };
  const width=num(node.getAttribute('width')||style.match(/(?:^|;)\s*width\s*:\s*([^;!]+)/i)?.[1]);
  const height=num(node.getAttribute('height')||style.match(/(?:^|;)\s*height\s*:\s*([^;!]+)/i)?.[1]);
  if(Number.isFinite(width)&&Number.isFinite(height)){
    if((width<=2&&height<=2)||(width<=2&&height<=6)||(width<=6&&height<=2))return true;
  }
  const src=(node.getAttribute?.('src')||node.getAttribute?.('data-src')||'').trim();
  const alt=(node.getAttribute?.('alt')||'').trim();
  if(src&&!alt){
    if(/(?:^|\/\/)(?:[^/]*\.)?(?:li\.[a-z0-9.-]+|liveintent\.com)\/imp(?:[/?#]|$)/i.test(src))return true;
    if(/\/img\/[0-9a-z._-]+\/[0-9a-f]{6,}\.gif(?:$|[?#])/i.test(src))return true;
    if(/(?:^|[/?&._-])(?:open|pixel|beacon|spacer|1x1)\.gif(?:$|[?#])/i.test(src))return true;
    if(/(?:^|\/\/)(?:[^/]*\.)?(?:mandrillapp\.com\/track\/open|sendgrid\.net\/wf\/open|list-manage\.com\/track\/open|klclick\d*\.com\/wf\/open|customeriomail\.com\/e\/o\/|awstrack\.me\/I0\/|cb\.sailthru\.com\/)/i.test(src))return true;
  }
  return false;
}
function removeNewsletterSocialButtons(body,base){
  const names=/^(?:facebook|instagram|discord|mastodon|bluesky|youtube|linkedin|twitter|x|threads|tiktok|pinterest|reddit)$/i;
  const iconFile=/(?:^|[._-])(?:facebook|instagram|discord|mastodon|bluesky|youtube|linkedin|twitter|x[._-]com|threads|tiktok|pinterest|reddit)(?:[._-](?:\d+|social|icon|logo|circle|button))(?=[._-]|$)/i;
  const buttons=new Set();
  for(const link of body.querySelectorAll?.('a[href]')||[]){
    const image=link.querySelector('img');
    if(!image||link.textContent.trim())continue;
    const file=webUrl(image.getAttribute('src')||image.getAttribute('data-src'),base)?.pathname.split('/').pop()||'';
    if(names.test(imageDescription(image))||iconFile.test(file))buttons.add(link);
  }
  for(const button of buttons){
    if(!body.contains(button))continue;
    let block=button;
    // Remove the empty icon layout without losing the newsletter’s footer text.
    for(let parent=block.parentElement;parent&&parent!==body;parent=parent.parentElement){
      if(parent.textContent.trim()||parent.querySelector('hr')||
         [...parent.querySelectorAll('a, img')].some(node=>!buttons.has(node.closest('a'))))break;
      block=parent;
    }
    block.remove();
  }
}
const cookieControls='[class~="wpconsent-preferences-content"],#wpconsent-banner,#onetrust-banner-sdk,#onetrust-pc-sdk,#CybotCookiebotDialog,#didomi-host,.cmplz-cookiebanner,.cookie-consent-banner,.cookie-preferences-modal,[role="dialog"][aria-label*="cookie" i]';
function stripExtractedConsent(html){
  if(typeof html!=='string'||!/(?:wpconsent|onetrust|cookiebotdialog|didomi-host|cmplz-cookiebanner|cookie-consent-banner|cookie-preferences-modal|aria-label\s*=\s*["'][^"']*cookie)/i.test(html))return html;
  const template=document.createElement('template');
  template.innerHTML=html;
  const controls=template.content.querySelectorAll(cookieControls);
  if(!controls.length)return html;
  for(const control of controls)control.remove();
  const remaining=template.innerHTML.trim();
  return feedText(remaining)?remaining:'';
}
const nonContentImageContainers='nav,footer,aside,[role="banner"],[role="navigation"],[role="contentinfo"],[hidden],[aria-hidden="true"],template,noscript,script,style,.site-header,.site-branding,.site-logo,.blog-header,.masthead,.navbar,#header,.related-articles,.related-stories,.related-posts,.recommended-articles,.recommended-stories,.read-next,.more-stories,.prevnext,'+cookieControls;
const siteBrandImageMarker=/(?:^|[\s_-])(?:site[-_]?logo|brand[-_]?logo|masthead|blog[-_]?header|site[-_]?icon|favicon|og[-_]?image|social[-_]?card|share[-_]?card)(?:$|[\s_-])/i;
function srcsetUrls(value,base){
  if(typeof value!=='string'||!value.trim())return [];
  const urls=[];
  for(const part of value.trim().split(/,\s+(?=(?:https?:\/\/|\/\/|\/|\.\.?\/|[^,\s]+\.(?:avif|gif|jpe?g|png|webp|svg)\b))/i)){
    const token=part.trim().split(/\s+/,1)[0];
    const url=token&&webUrl(token,base);
    if(url)urls.push(url);
  }
  return urls;
}
function isSiteBrandingLink(link,base){
  const href=webUrl(link?.getAttribute?.('href'),base),page=webUrl(base);
  if(!href||!page||publisherHost(href)!==publisherHost(page))return false;
  const targetPath=href.pathname.replace(/\/+$/,'')||'/';
  const pagePath=page.pathname.replace(/\/+$/,'')||'/';
  if(targetPath==='/')return true;
  return pagePath!==targetPath&&pagePath.startsWith(targetPath+'/');
}
function isNonContentImageElement(image,base,authors=[]){
  if(!image)return true;
  if(image.closest?.(nonContentImageContainers))return true;
  const header=image.closest?.('header');
  if(header&&(!header.closest?.('article')||header.querySelector?.('nav')))return true;
  if(isAuthorPortraitElement(image,authors))return true;
  const w=Number(image.getAttribute?.('width')),h=Number(image.getAttribute?.('height'));
  if((w>0&&w<=64)||(h>0&&h<=64))return true;
  const meta=[image.getAttribute?.('class'),image.getAttribute?.('id'),image.getAttribute?.('alt')].filter(Boolean).join(' ');
  if(siteBrandImageMarker.test(meta))return true;
  const link=image.closest?.('a[href]');
  return Boolean(link&&isSiteBrandingLink(link,base));
}
function archivedPageImages(html,base,authors=[]){
  const contentKeys=new Set(),portraits=new Set(),metaUrls=[];
  if(typeof html!=='string'||!html.trim())return {contentKeys,portraits,hasContent:false,metaUrls};
  const doc=new DOMParser().parseFromString(html,'text/html');
  for(const image of doc.querySelectorAll?.('img')||[]){
    if(!isAuthorPortraitElement(image,authors))continue;
    const value=image.getAttribute?.('src')||image.getAttribute?.('data-src')||image.getAttribute?.('data-original');
    const url=value&&webUrl(value,base),key=url&&articleImageKey(url.href);
    if(key)portraits.add(key);
  }
  const select=selector=>Array.from(doc.querySelectorAll?.(selector)||[]);
  const roots=select('main').length?select('main'):select('article').length?select('article'):
    select('[itemprop~="articleBody"]').length?select('[itemprop~="articleBody"]'):doc.body?[doc.body]:[];
  let paragraphChars=0,hasParagraph=false;
  const addElementImageKeys=el=>{
    for(const attr of ['src','data-src','data-original','data-lazy-src']){
      const url=webUrl(el.getAttribute?.(attr),base),key=url&&articleImageKey(url.href);
      if(key)contentKeys.add(key);
    }
    for(const attr of ['srcset','data-srcset']){
      for(const url of srcsetUrls(el.getAttribute?.(attr),base)){
        const key=articleImageKey(url.href);
        if(key)contentKeys.add(key);
      }
    }
  };
  for(const root of roots){
    for(const p of root.querySelectorAll?.('p')||[]){
      if(p.closest?.(nonContentImageContainers))continue;
      const header=p.closest?.('header');
      if(header&&(!header.closest?.('article')||header.querySelector?.('nav')))continue;
      const len=(p.textContent||'').trim().length;
      if(len>=40)hasParagraph=true;
      paragraphChars+=len;
    }
    for(const image of root.querySelectorAll?.('img')||[]){
      if(!isNonContentImageElement(image,base,authors))addElementImageKeys(image);
    }
    for(const source of root.querySelectorAll?.('picture source[srcset],picture source[data-srcset]')||[]){
      const siblingImg=source.parentElement?.querySelector?.('img');
      if(siblingImg?!isNonContentImageElement(siblingImg,base,authors):!source.closest?.(nonContentImageContainers)){
        addElementImageKeys(source);
      }
    }
  }
  for(const selector of [
    'meta[property="og:image:secure_url"]','meta[property="og:image"],meta[property="og:image:url"]',
    'meta[name="twitter:image"],meta[name="twitter:image:src"]','link[rel="image_src"]'
  ]){
    for(const node of doc.querySelectorAll?.(selector)||[]){
      const url=webUrl(node.getAttribute?.('content')||node.getAttribute?.('href'),base);
      if(url)metaUrls.push(url);
    }
  }
  return {contentKeys,portraits,hasContent:hasParagraph||paragraphChars>=160,metaUrls};
}
function archivedLeadImageFromPage({contentKeys,portraits,metaUrls},authors=[]){
  for(const url of metaUrls){
    const key=articleImageKey(url.href);
    // Only promote a social/meta lead image when that same image actually
    // appears inside the article's content, skipping default blog headers and OG cards.
    if(key&&url.protocol==='https:'&&contentKeys.has(key)&&!isGeneratedArticleImage(url.href)&&
      !isAuthorPortraitImage({src:url.href,authors})&&!portraits.has(key))return url.href;
  }
  return '';
}
function archivedLeadImage(html,base,authors=[]){
  return archivedLeadImageFromPage(archivedPageImages(html,base,authors),authors);
}

function archivedArticleText(html,feed){
  const template=document.createElement('template');
  let page;
  if(template.content){template.innerHTML=html;page=template.content;}
  else page=new DOMParser().parseFromString(html,'text/html').body;
  if(!page?.querySelectorAll)return '';
  for(const node of page.querySelectorAll('script,style,noscript,template,form,nav,header,footer,iframe,[hidden],[aria-hidden="true"],'+cookieControls))node.remove();
  const minimum=Math.max(160,feedText(feed).length);
  for(const selector of ['[itemprop~="articleBody"]','article .entry-content,article .post-content,article .article-body','article']){
    const candidates=Array.from(page.querySelectorAll(selector)).filter(node=>
      node.querySelector('p')&&node.textContent.trim().length>minimum);
    if(candidates.length===1)return candidates[0].innerHTML;
  }
  return '';
}
const followFooterIntro=/^follow topics and authors\s*from this story to see more like this in your personalized homepage feed and to receive email updates\b[.!]?/i;
const followFooterDigest=/posts from this (?:author|topic) will be added to your daily email digest and your homepage feed\b[.!]?/i;
const followFooterCard='[id^="follow-author-article_footer"],[id^="follow-category-article_footer"],[id^="follow-topic-article_footer"]';
const relatedHeading=/^(?:see more(?: (?:articles|stories|posts))?(?: from [^.!?]{1,60})?|related(?: (?:articles|stories|posts))?|(?:recommended|more) (?:articles|stories|posts)|read next|up next|you might also like|recommended for you|←\s*previously|next (?:article|post|story)\s*→)[\s:.]*$/i;
const relatedModules='.related-articles,.related-stories,.related-posts,.recommended-articles,.recommended-stories,.read-next,.more-stories,[aria-label="Related articles" i],[aria-label="Related stories" i],[aria-label="Related posts" i],.prevnext,nav[aria-label="More articles" i],nav:has(a[rel~="prev" i],a[rel~="next" i])';
const navigationHeadings='h1,h2,h3,h4,h5,h6,[role="heading"]';
const navigationText=node=>node.textContent.replace(/\s+/g,' ').trim();
function navigationLabel(node,body){
  const text=navigationText(node);
  while(node.parentElement&&node.parentElement!==body&&navigationText(node.parentElement)===text&&
    !node.parentElement.querySelector('img,hr,a[href]'))node=node.parentElement;
  return node;
}
function removeNavigationRange(body,first,last){
  let parent=first.parentElement;
  const end=last.nextSibling;
  for(let node=first;node!==end;){const next=node.nextSibling;node.remove();node=next;}
  while(parent&&parent!==body&&!navigationText(parent)&&!parent.querySelector('img,a[href],hr')){
    const next=parent.parentElement;parent.remove();parent=next;
  }
}
function followFooterEntry(node,text){
  if(node.nodeType===1&&(node.matches(followFooterCard)||
    node.matches('li')&&Array.from(node.children).some(child=>child.matches(followFooterCard))))return true;
  if(node.nodeType===1&&node.matches('ul,ol')&&node.children.length){
    return Array.from(node.children).every(item=>followFooterEntry(item,navigationText(item)));
  }
  const seeAll=/^see all\b[^.!?]{0,85}$/i;
  if(seeAll.test(text))return true;
  const actions=/^(?:(?:un)?follow\s*|close\s*)*(?:see all\b[^.!?]{0,85})?$/i;
  const parts=text.split(followFooterDigest);
  return parts.length>1&&parts[0].length<=160&&parts.slice(1).every(part=>actions.test(part.trim()));
}
function linkedRecommendations(node){
  if(node.nodeType!==1)return false;
  const single=node.matches('a[href]');
  const links=single?[node]:Array.from(node.querySelectorAll?.('a[href]')||[]);
  const utility=/^(?:unsubscribe\b|manage (?:your )?(?:email|newsletter|subscription|preferences)\b|privacy(?: policy)?$|continue reading$|read (?:the )?full (?:article|story|post)$)/i;
  if(!links.length||links.some(link=>utility.test(navigationText(link))))return false;
  if(single)return true;
  if(node.matches('ul,ol')&&Array.from(node.children).every(item=>item.querySelector('a[href]')&&navigationText(item).length<=350))return true;
  const copy=node.cloneNode(true);
  for(const link of copy.querySelectorAll('a[href]'))link.remove();
  return !navigationText(copy);
}
function removeArticleRecommendations(body){
  for(const node of body.querySelectorAll?.(relatedModules)||[]){
    if(body.contains(node)&&node.matches('aside,div,footer,nav,ol,section,ul')&&node.querySelector('a[href]'))removeNavigationRange(body,node,node);
  }
  // Extractors can drop the navigation container while retaining its link.
  for(const link of body.querySelectorAll?.('a[href][rel~="prev" i],a[href][rel~="next" i]')||[]){
    const label=navigationText(link);
    if(!body.contains(link)||!/^(?:[←→]\s*)?(?:previously|(?:previous|next) (?:article|post|story))\b/i.test(label))continue;
    const paragraph=link.closest('p');
    if(paragraph&&navigationText(paragraph)!==label)continue;
    removeNavigationRange(body,link,link);
  }
  const labels=Array.from(body.querySelectorAll?.(navigationHeadings+',p,strong,span,div,td,pre')||[]).reverse();
  for(const node of labels){
    if(!body.contains(node))continue;
    const text=navigationText(node),isFollow=followFooterIntro.test(text);
    if(!isFollow&&(!relatedHeading.test(text)||node.closest('a[href]')||
      (node.querySelector('a[href]')&&!node.matches(navigationHeadings))))continue;
    const first=navigationLabel(node,body);
    let last=first,labelsSinceEntry=0;
    for(let next=first.nextSibling;next;next=next.nextSibling){
      if(next.nodeType===8)continue;
      const value=navigationText(next);
      if(!value&&!next.querySelector?.('img,hr,a[href]')&&!next.matches?.('img,hr,a[href]'))continue;
      if(isFollow?followFooterEntry(next,value):linkedRecommendations(next)){last=next;labelsSinceEntry=0;continue;}
      // A flattened follow card can put the author's name and role before the digest copy.
      if(isFollow&&value&&labelsSinceEntry<2&&value.length<=85&&!/[.!?]/.test(value)){labelsSinceEntry++;continue;}
      break;
    }
    if(isFollow||last!==first)removeNavigationRange(body,first,last);
  }
}
const podcastPromoHeading=/^people were interested in these podcasts[.:\s]*$/i;
function removePodcastPromos(body){
  const isRule=node=>Boolean(node&&node.nodeType===1&&(node.tagName==='HR'||
    (!navigationText(node)&&!node.querySelector?.('img,a[href]')&&
      (node.tagName==='BR'||Boolean(node.querySelector?.('hr'))||/divider|separator|horizontal-rule/i.test(node.getAttribute?.('class')||'')))));
  const adjacentRule=(node,side)=>{
    let cur=node?.[side];
    while(cur&&cur.nodeType===3&&!cur.textContent.trim())cur=cur[side];
    return isRule(cur)?cur:null;
  };
  for(const node of Array.from(body.querySelectorAll?.(navigationHeadings+',p,div,span,strong,em,b,section,aside')||[]).reverse()){
    if(!body.contains(node)||node.querySelector?.('img,a[href]'))continue;
    if(!podcastPromoHeading.test(navigationText(node)))continue;
    const target=navigationLabel(node,body);
    let first=target,last=target;
    for(let step=0;step<4;step++){const prev=adjacentRule(first,'previousSibling');if(!prev)break;first=prev;}
    for(let step=0;step<4;step++){const next=adjacentRule(last,'nextSibling');if(!next)break;last=next;}
    removeNavigationRange(body,first,last);
  }
}
const sameSiteFooterPattern=/^(?:the\s+)?post\s+(.+?)\s*(?:first\s+appeared|appeared\s+first)\s+on\s+(.+?)\.?\s*$/i;
function lastMeaningfulBlock(root){
  const isMeaningful=node=>Boolean(node&&((node.nodeType===3&&node.textContent.trim())||(node.nodeType===1&&!droppedTags.has(node.tagName)&&(node.textContent.trim()||node.querySelector?.('img,hr')||node.matches?.('img,hr')))));
  let current=null;
  const kids=Array.from(root?.childNodes||[]);
  for(let i=kids.length-1;i>=0;i--)if(isMeaningful(kids[i])){current=kids[i];break;}
  for(let depth=0;current&&current.nodeType===1&&depth<6;depth++){
    if(!/^(?:DIV|ARTICLE|SECTION|MAIN|FOOTER|ASIDE)$/.test(current.tagName))break;
    const children=Array.from(current.childNodes||[]).filter(isMeaningful);
    const last=children.at(-1);
    if(!last||last.nodeType!==1)break;
    if(children.length===1&&navigationText(current)===navigationText(last))break;
    current=last;
  }
  return current?.nodeType===1?current:null;
}
function removeSameSiteSyndicationFooter(body,base,feedUrls=[]){
  const baseHosts=new Set([webUrl(base),...(feedUrls||[])].map(u=>publisherHost(u)).filter(Boolean));
  if(!baseHosts.size)return;
  const tail=lastMeaningfulBlock(body);
  if(!tail||tail.querySelector?.('img,hr'))return;
  const text=navigationText(tail);
  const match=text.length<=420?text.match(sameSiteFooterPattern):null;
  if(!match)return;
  const links=Array.from(tail.querySelectorAll?.('a[href]')||[]);
  const resolved=links.map(link=>({link,url:webUrl(link.getAttribute('href'),base)})).filter(entry=>entry.url);
  if(!resolved.length)return;
  let sameSite=false;
  if(resolved.length>=2){
    sameSite=baseHosts.has(publisherHost(resolved.at(-1).url));
  }else{
    const only=resolved[0];
    const creditText=match[2].replace(/\.+$/,'').trim().toLowerCase();
    const linkLabel=navigationText(only.link).replace(/\.+$/,'').trim().toLowerCase();
    const onlyPath=only.url.pathname.replace(/\/+$/,'')||'/';
    if(onlyPath==='/'||(creditText&&linkLabel===creditText)){
      sameSite=baseHosts.has(publisherHost(only.url));
    }
  }
  if(sameSite)tail.remove?.();
}
const postedMediaPrefix=/^.{1,100}\s+(?:posted|shared|uploaded|added)\s+(?:a\s+new\s+|a\s+|an\s+|\d+\s+)?(?:photo|photos|image|images|picture|pictures|video|videos)\s*:\s*$/i;
function removePostedMediaPrefix(body){
  if(!body?.querySelector?.('img,video,figure,iframe,.post-video-link,.post-social-card'))return;
  const firstMeaningful=parent=>Array.from(parent.childNodes||[]).find(node=>
    (node.nodeType===3&&node.textContent.trim())||
    (node.nodeType===1&&(node.textContent.trim()||node.matches?.('img,video,figure,iframe')||node.querySelector?.('img,video,figure,iframe'))));
  let node=firstMeaningful(body);
  while(node?.nodeType===1&&/^(?:DIV|SECTION|ARTICLE|HEADER)$/i.test(node.tagName)&&!node.querySelector?.('img,video,figure,iframe')&&!postedMediaPrefix.test(node.textContent.replace(/\s+/g,' ').trim())){
    node=firstMeaningful(node);
  }
  if(!node)return;
  if(node.nodeType===1&&!node.querySelector?.('img,video,figure,iframe')){
    if(postedMediaPrefix.test(node.textContent.replace(/\s+/g,' ').trim()))node.remove();
    return;
  }
  if(node.nodeType===1){
    const prefixNodes=[];
    let prefixText='';
    for(const child of Array.from(node.childNodes||[])){
      if(child.nodeType===1&&(child.tagName==='BR'||child.matches?.('img,video,figure,iframe')||child.querySelector?.('img,video,figure,iframe'))){
        if(postedMediaPrefix.test(prefixText.replace(/\s+/g,' ').trim())){
          for(const item of prefixNodes)item.remove();
          if(child.tagName==='BR')child.remove();
        }
        break;
      }
      prefixNodes.push(child);
      prefixText+=child.textContent||'';
    }
  }
}
function cleanArticleControls(doc,base,newsletter,authors=[],feedUrls=sourceFeedUrls.get(doc)||[]){
  const body=doc.body;
  for(const node of body.querySelectorAll?.(cookieControls)||[])node.remove();
  removePostedMediaPrefix(body);
  const materialSingleIcons=/^(?:language|place|phone|call|email|mail|schedule|event|link|public|web|directions|restaurant|store|home|info|search|share|bookmark|star|favorite|map|navigation|payments|ticket)$/;
  const hasLeadingText=(node,block)=>{
    for(let cur=node;cur&&cur!==block;cur=cur.parentElement){
      for(let sib=cur.previousSibling;sib;sib=sib.previousSibling)if(sib.textContent?.trim())return true;
    }
    return false;
  };
  for(const icon of body.querySelectorAll?.('[class*="material-icons"],[class*="material-symbols"],i,span[aria-hidden="true"]')||[]){
    if(icon.querySelector?.('img,a'))continue;
    const cls=icon.getAttribute('class')||'';
    const text=icon.textContent.trim();
    const isMaterialClass=/\bmaterial-(?:icons|symbols)(?:-[\w-]+)?\b/i.test(cls);
    const isSnakeLigature=/^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/.test(text);
    const block=icon.tagName==='I'&&materialSingleIcons.test(text)?icon.closest?.('h1,h2,h3,h4,h5,h6,p,li,div'):null;
    const leadingIcon=Boolean(block&&!hasLeadingText(icon,block)&&block.textContent.trim().length>text.length);
    if(isMaterialClass||isSnakeLigature||leadingIcon)icon.remove();
  }
  removeArticleRecommendations(body);
  removeAuthorPortraits(body,authors);
  if(newsletter==='plain')removeNewsletterSocialButtons(body,base);
  const linkedFragmentIds=new Set();
  for(const anchor of body.querySelectorAll?.('a[href*="#"]')||[]){
    const raw=anchor.getAttribute('href')||'';
    const hash=raw.slice(raw.indexOf('#')+1);
    if(hash)try{linkedFragmentIds.add(decodeURIComponent(hash));}catch{linkedFragmentIds.add(hash);}
  }
  for(const node of body.querySelectorAll?.('[hidden],[style],img,.mcnFollowBlock,.mcnShareBlock,[class*="social-links"],[class*="social-icons"]')||[]){
    const style=node.getAttribute('style')||'';
    const hidden=node.hasAttribute('hidden')||/(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(style);
    const tracking=isTrackingPixel(node,style);
    if(hidden||node.matches('.mcnFollowBlock,.mcnShareBlock,[class*="social-links"],[class*="social-icons"]')||tracking){
      const keepsHiddenNote=hidden&&linkedFragmentIds.size>0&&(
        linkedFragmentIds.has(node.getAttribute('id')||'')||
        node.matches?.(footnoteContainerSelector+',[role="doc-footnote"]')||
        Array.from(node.querySelectorAll?.('[id],[name]')||[]).some(child=>linkedFragmentIds.has(child.getAttribute('id')||'')||linkedFragmentIds.has(child.getAttribute('name')||''))
      );
      if(keepsHiddenNote)node.setAttribute('data-reader-hidden-note','1');
      else{
        const anchor=tracking?node.closest?.('a'):null;
        node.remove();
        if(anchor&&!(anchor.textContent||'').trim()&&!anchor.querySelector?.('img,video,iframe,svg'))anchor.remove();
      }
    }
  }
  const social=/^(?:(?:share|follow)(?: us)? (?:on|via) )?(?:facebook|twitter|x|instagram|linkedin|youtube|tiktok|threads|bluesky|mastodon|pinterest|reddit)\s*$/i;
  const headerNav=/^(?:view online|view (?:this )?(?:email |message )?in (?:your |the )?browser|sign up|shop|open in browser|read online)$/i;
  const standaloneSocial=link=>{
    const block=link.closest('p,li,div,td,th,blockquote,h1,h2,h3,h4,h5,h6');
    if(!block||block===body)return true;
    const copy=block.cloneNode(true);
    for(const anchor of copy.querySelectorAll('a[href]'))if(social.test(navigationText(anchor)))anchor.remove();
    return !/[\p{L}\p{N}]/u.test(copy.textContent);
  };
  const isEditorialFollowLink=link=>{
    const list=link.closest('ul,ol');
    if(!list)return false;
    const prev=list.previousElementSibling;
    if(prev&&/^H[1-6]$/.test(prev.tagName)&&/\b(?:follow|connect|listen|links|where to)\b/i.test(prev.textContent||''))return true;
    const links=Array.from(list.querySelectorAll('a[href]'));
    return links.length>=2&&links.some(a=>{
      const t=(a.textContent||'').trim();
      return Boolean(t)&&!social.test(t);
    });
  };
  for(const link of body.querySelectorAll?.('a[href]')||[]){
    const text=link.textContent.trim(),img=link.querySelector('img');
    const url=webUrl(link.getAttribute('href'),base);
    const sharing=url&&/(?:^|\.)(?:facebook\.com|twitter\.com|x\.com|linkedin\.com|pinterest\.com|reddit\.com)$/.test(url.hostname)&&
      /^\/(?:sharer|share|intent|pin\/create|submit)(?:[./]|$)/.test(url.pathname);
    const label=img?imageDescription(img):'';
    if(newsletter&&/^click to share$/i.test(text)){
      const table=link.closest('table');
      if(table&&table.textContent.trim().length<400&&/your referral link/i.test(table.textContent))table.remove();
      else link.remove();
    }else if(sharing||(social.test(text)&&!(text.toLowerCase()==='bluesky'&&blueskyDestination(url))&&!isEditorialFollowLink(link)&&standaloneSocial(link))||
      (!text&&social.test(label))||/^share this (?:article|post|newsletter)$/i.test(text))link.remove();
    else if(newsletter&&headerNav.test(text)){
      const table=link.closest('table');
      const links=Array.from(table?.querySelectorAll('a[href]')||[]);
      if(table&&table.textContent.trim().length<110&&links.length>1&&links.every(a=>headerNav.test(a.textContent.trim())))table.remove();
      else link.remove();
    }
  }
  for(const node of body.querySelectorAll?.('div,table,td,p')||[]){
    if(node.textContent.trim()||node.querySelector('img,a,hr'))continue;
    const divider=/divider|separator|horizontal-rule/i.test(node.getAttribute('class')||'');
    const border=/(?:^|;)\s*border-(?:top|bottom)\s*:\s*\d*\.?\d+(?:px|pt|em|rem)\s+(?:solid|dashed|dotted)\b/i;
    if(divider||border.test(node.getAttribute('style')||''))node.replaceWith?.(doc.createElement('hr'));
  }
  removePodcastPromos(body);
  if(!newsletter)removeSameSiteSyndicationFooter(body,base,feedUrls);
}
const articleImageFallbacks=new WeakMap(),articleImageViewerSrc=new WeakMap();
function bestSrcsetUrl(value){
  if(typeof value!=='string'||!value.trim())return '';
  let bestUrl='',bestScore=-1;
  // Split srcset entries cleanly even when URLs contain commas (e.g. Substack/Cloudinary transforms).
  const entries=value.trim().split(/,(?=\s*(?:https?:|\/\/|\/|\.{1,2}\/|[^\s,]+\.(?:avif|gif|jpe?g|png|webp)))/i);
  for(const raw of entries){
    const parts=raw.trim().split(/\s+/).filter(Boolean);
    if(!parts.length)continue;
    const url=parts[0].replace(/,$/,'');
    const desc=parts[1]||'';
    let score=0;
    const wMatch=desc.match(/^(\d+)w$/i);
    const xMatch=desc.match(/^([\d.]+)x$/i);
    if(wMatch)score=Number(wMatch[1]);
    else if(xMatch)score=Number(xMatch[1])*1000;
    if(score>=bestScore){bestScore=score;bestUrl=url;}
  }
  return bestUrl||value.trim().match(/^\S+/)?.[0].replace(/,$/,'')||'';
}
function upscaleCdnImageUrl(href){
  if(typeof href!=='string'||!href)return '';
  try{
    const url=new URL(href);
    const host=url.hostname.toLowerCase();
    // Squarespace ?format=100w..1000w -> 2500w
    if((host.includes('squarespace-cdn.com')||host.includes('squarespace.com'))&&/^\d{2,4}w$/i.test(url.searchParams.get('format')||'')){
      url.searchParams.set('format','2500w');
      return url.href;
    }
    // Jetpack / WordPress.com image proxy i0.wp.com..i3.wp.com
    if(/^i[0-3]\.wp\.com$/i.test(host)){
      const next=new URL(url.href);
      for(const param of ['w','h','resize','fit'])next.searchParams.delete(param);
      if(next.href!==url.href)return next.href;
    }
    // Substack image proxy w_<small> -> w_2000
    if(host==='substackcdn.com'&&/\/image\/fetch\/[^/]*\bw_\d{2,3}\b/i.test(url.pathname)){
      url.pathname=url.pathname.replace(/\bw_\d{2,3}\b/i,'w_2000');
      return url.href;
    }
    // WordPress dimension suffix -300x200.jpg -> .jpg
    if(/-\d{2,4}x\d{2,4}(?=\.(?:avif|gif|jpe?g|png|webp)$)/i.test(url.pathname)){
      url.pathname=url.pathname.replace(/-\d{2,4}x\d{2,4}(?=\.(?:avif|gif|jpe?g|png|webp)$)/i,'');
      return url.href;
    }
  }catch{}
  return '';
}
function isLazyPlaceholderSrc(value){
  const source=typeof value==='string'?value.trim():'';
  if(!source||/^data:/i.test(source))return true;
  try{
    const name=new URL(source,'https://example.invalid/').pathname.split('/').pop()||'';
    return /^(?:blank|spacer|placeholder|pixel|empty|loading|grey-placeholder|transparent)(?:[-_.\d]*)?\.(?:gif|png|svg|webp)$/i.test(name);
  }catch{return false;}
}
function normalizeArticleImages(doc,base,secureImages){
  for(const image of doc.body.querySelectorAll?.('img')||[]){
    const rawSrc=image.getAttribute('src')?.trim()||'';
    const bestFromSrcset=[
      image.getAttribute('data-orig-file'),image.getAttribute('data-large-file'),image.getAttribute('data-full-url'),
      bestSrcsetUrl(image.getAttribute('srcset')),bestSrcsetUrl(image.getAttribute('data-srcset')),
      ...Array.from(image.closest?.('picture')?.querySelectorAll?.('source[srcset],source[data-srcset]')||[],
        source=>bestSrcsetUrl(source.getAttribute('srcset')||source.getAttribute('data-srcset')))
    ];
    const lazyUrls=[
      image.getAttribute('data-src'),image.getAttribute('data-lazy-src'),
      image.getAttribute('data-original'),image.getAttribute('data-img-url'),
      ...bestFromSrcset
    ];
    const hasLazy=lazyUrls.some(value=>typeof value==='string'&&value.trim()&&!/^data:/i.test(value.trim()));
    const rawCandidates=isLazyPlaceholderSrc(rawSrc)&&hasLazy?[...lazyUrls,rawSrc]:[rawSrc,...lazyUrls];
    let primary='',fallback='';
    for(const candidate of rawCandidates){
      const resolved=articleImageCandidates(candidate,base,secureImages);
      if(resolved.length){primary=resolved[0];fallback=resolved[1]||'';break;}
    }
    if(primary){
      if(primary!==rawSrc)image.setAttribute?.('src',primary);
      if(fallback)articleImageFallbacks.set(image,fallback);
      let viewerUrl='';
      const linkedAnchor=image.closest?.('a[href]');
      const linkUrl=linkedAnchor&&webUrl(linkedAnchor.getAttribute('href'),base);
      if(linkUrl&&isDirectImageLink(linkUrl,primary))viewerUrl=linkUrl.href;
      if(!viewerUrl){
        for(const hi of bestFromSrcset){
          const resolved=articleImageCandidates(hi,base,secureImages);
          if(resolved.length){viewerUrl=resolved[0];break;}
        }
      }
      const upscaled=upscaleCdnImageUrl(viewerUrl||primary);
      if(upscaled)viewerUrl=upscaled;
      if(viewerUrl&&viewerUrl!==primary)articleImageViewerSrc.set(image,viewerUrl);
    }else if(rawSrc&&!/^https:/i.test(rawSrc))image.removeAttribute?.('src');
  }
}
function normalizeNewsletterImages(doc,base,secureImages){
  for(const image of doc.body.querySelectorAll?.('img')||[]){
    const picture=Array.from(image.closest('picture')?.querySelectorAll('source[srcset]')||[],
      source=>bestSrcsetUrl(source.getAttribute('srcset')));
    const candidates=[image.getAttribute('data-src'),image.getAttribute('src'),
      bestSrcsetUrl(image.getAttribute('srcset')),bestSrcsetUrl(image.getAttribute('data-srcset')),...picture];
    const url=candidates.map(value=>newsletterImageSource(value,base,secureImages)).find(Boolean);
    if(url){
      image.setAttribute('src',url);
      const hi=[image.getAttribute('data-orig-file'),bestSrcsetUrl(image.getAttribute('srcset')),bestSrcsetUrl(image.getAttribute('data-srcset')),...picture]
        .map(value=>newsletterImageSource(value,base,secureImages)).find(Boolean);
      const viewerUrl=upscaleCdnImageUrl(hi||url)||hi||'';
      if(viewerUrl&&viewerUrl!==url)articleImageViewerSrc.set(image,viewerUrl);
    }
    else image.removeAttribute('src');
  }
}

function labelNewsletterImageLinks(doc,base){
  for(const link of doc.body.querySelectorAll?.('a[href]')||[]){
    if(link.textContent.trim())continue;
    const images=Array.from(link.querySelectorAll('img'));
    const target=webUrl(link.getAttribute('href'),base);
    if(!images.length||!target)continue;
    const label=link.getAttribute('aria-label')?.trim()||link.getAttribute('title')?.trim()||
      images.map(imageDescription).find(Boolean)||'Open link to '+target.hostname;
    const section=link.closest('tr,section,figure');
    const heading=section&&Array.from(section.querySelectorAll('h2,h3,h4')).find(node=>captionKey(node.textContent).toLowerCase()===captionKey(label).toLowerCase()&&!node.querySelector('a'));
    const usable=images.some(image=>newsletterImageSource(image.getAttribute('src'),base));
    if(heading){
      const title=doc.createElement('a');title.href=target.href;title.append(...heading.childNodes);heading.append(title);
      for(const other of section.querySelectorAll('a[href]')){
        if(other!==title&&webUrl(other.getAttribute('href'),base)?.href===target.href&&!other.textContent.trim()&&!other.querySelector('img'))other.remove();
      }
      if(!usable){
        const cell=link.closest('td');
        link.remove();
        if(cell&&!cell.textContent.trim()&&!cell.querySelector('img,a,hr'))cell.remove();
      }
    // Embedded email attachments can arrive as cid URLs. Keep their links usable.
    }else if(!usable){
      link.textContent=label;
      link.after(doc.createElement('br'));
    }
  }
}

let openFootnoteLink=null,dismissedFootnote=null;
function closeFootnote(restoreFocus=false,fromToggle=false){
  if(!fromToggle)dismissedFootnote=null;
  const link=openFootnoteLink;
  if(!link)return;
  openFootnoteLink=null;
  const popup=$('footnotePopup');
  if(popup.matches(':popover-open'))popup.hidePopover();
  link.setAttribute('aria-expanded','false');
  $('footnoteContent').replaceChildren();
  if(restoreFocus)link.focus({preventScroll:true});
}
function showFootnote(link,{note,base,stripLeadingAsterisk:stripAsterisk}){
  const popup=$('footnotePopup'),body=link.closest('.body');
  if(dismissedFootnote?.link===link&&Date.now()-dismissedFootnote.at<350){
    dismissedFootnote=null;
    return;
  }
  dismissedFootnote=null;
  if(openFootnoteLink===link&&popup.matches(':popover-open')){
    closeFootnote(true);
    return;
  }
  closeFootnote();
  hideSelectionLink();
  const fragment=document.createDocumentFragment();
  // Use the article sanitizer again, and leave the source note untouched.
  for(const child of note.childNodes)copyArticleNode(child,fragment,base,null);
  if(stripAsterisk)stripLeadingAsterisk(fragment);
  $('footnoteContent').replaceChildren(fragment);

  const rect=link.getBoundingClientRect(),column=(body||content).getBoundingClientRect();
  const viewport=window.visualViewport;
  const screenTop=(viewport?.offsetTop||0)+Math.max(10,$('statusBarBackdrop').offsetHeight||0);
  const screenBottom=(viewport?.offsetTop||0)+(viewport?.height||window.innerHeight)-14;
  const screenLeft=(viewport?.offsetLeft||0)+12;
  const screenRight=(viewport?.offsetLeft||0)+(viewport?.width||window.innerWidth)-12;
  const availableWidth=Math.max(1,screenRight-screenLeft);
  const colLeft=column.left||0,colRight=column.right??(colLeft+(column.width||0)),colWidth=Math.max(0,colRight-colLeft);
  const width=Math.max(1,Math.min(380,availableWidth,colWidth>0?Math.max(colWidth,Math.min(320,availableWidth)):availableWidth));
  const anchorX=(rect.left||0)+(rect.width||0)/2;
  const minLeft=Math.max(screenLeft,Math.min(colWidth>0?colLeft:screenLeft,screenRight-width));
  const maxLeft=Math.max(minLeft,Math.min(screenRight-width,(colWidth>0?colRight:screenRight)-width));
  const left=Math.max(minLeft,Math.min(maxLeft,anchorX-width/2));
  const gap=12,above=rect.top-screenTop-gap,below=screenBottom-rect.bottom-gap;
  popup.style.left=left+'px';
  popup.style.width=width+'px';
  popup.style.setProperty('--footnote-pointer',Math.max(18,Math.min(width-18,anchorX-left))+'px');
  const maxContentHeight=Math.max(64,Math.min(Math.max(above,below)-4,Math.max(220,Math.round((screenBottom-screenTop)*.55))));
  $('footnoteContent').style.maxHeight=maxContentHeight+'px';
  popup.classList.remove('opens-above');
  popup.showPopover();
  const height=popup.getBoundingClientRect().height;
  const opensAbove=height>below&&above>below;
  popup.classList.toggle('opens-above',opensAbove);
  popup.style.top=Math.max(screenTop,opensAbove?rect.top-gap-height:rect.bottom+gap)+'px';
  openFootnoteLink=link;
  link.setAttribute('aria-expanded','true');
  popup.focus({preventScroll:true});
}
const newsletterSenderPill=$('newsletterSenderPill'),newsletterSenderLabel=$('newsletterSenderLabel');
let openNewsletterSenderLink=null,newsletterSenderValue='',newsletterSenderCopiedTimer=null;
function hideNewsletterSenderPill({keepCopied=false}={}){
  if(keepCopied&&newsletterSenderCopiedTimer!==null)return;
  if(newsletterSenderCopiedTimer!==null){clearTimeout(newsletterSenderCopiedTimer);newsletterSenderCopiedTimer=null;}
  if(openNewsletterSenderLink){openNewsletterSenderLink.setAttribute('aria-expanded','false');openNewsletterSenderLink=null;}
  newsletterSenderValue='';
  if(!newsletterSenderPill)return;
  newsletterSenderPill.hidden=true;
  newsletterSenderPill.classList.remove('is-copied','opens-below');
  if(newsletterSenderLabel)newsletterSenderLabel.textContent='';
}
function showNewsletterSenderPopup(link,sender){
  if(!newsletterSenderPill||!sender)return;
  if(openNewsletterSenderLink===link&&!newsletterSenderPill.hidden){
    hideNewsletterSenderPill();
    return;
  }
  closeFootnote();
  hideSelectionLink();
  hideNewsletterSenderPill();
  newsletterSenderValue=sender;
  openNewsletterSenderLink=link;
  link.setAttribute('aria-expanded','true');
  if(newsletterSenderLabel)newsletterSenderLabel.textContent=sender;
  newsletterSenderPill.setAttribute('aria-label','Copy '+sender);
  newsletterSenderPill.style.visibility='hidden';
  newsletterSenderPill.hidden=false;
  const rect=link.getBoundingClientRect();
  const viewport=window.visualViewport;
  const bounds={
    top:(viewport?.offsetTop||0)+Math.max(10,$('statusBarBackdrop')?.offsetHeight||0),
    bottom:(viewport?.offsetTop||0)+(viewport?.height||window.innerHeight)-14,
    left:(viewport?.offsetLeft||0)+12,
    right:(viewport?.offsetLeft||0)+(viewport?.width||window.innerWidth)-12
  };
  const size=newsletterSenderPill.getBoundingClientRect();
  const pos=positionSelectionPill(rect,{width:size.width||200,height:size.height||32},bounds,{preferBelow:true,avoidNativeMenu:false,gap:8});
  if(!pos){
    newsletterSenderPill.style.visibility='';
    hideNewsletterSenderPill();
    return;
  }
  newsletterSenderPill.classList.toggle('opens-below',pos.placement==='below');
  newsletterSenderPill.style.left=Math.round(pos.left)+'px';
  newsletterSenderPill.style.top=Math.round(pos.top)+'px';
  newsletterSenderPill.style.visibility='';
}
if(newsletterSenderPill){
  newsletterSenderPill.onclick=async event=>{
    event.preventDefault();
    event.stopPropagation();
    const sender=newsletterSenderValue;
    if(!sender)return;
    const before=newsletterSenderPill.getBoundingClientRect();
    const centerX=before.width>0?before.left+before.width/2:null;
    const copied=await copySelectionText(sender);
    if(!copied){readerStatus('Could not copy sender address.',true);return;}
    newsletterSenderPill.classList.add('is-copied');
    if(newsletterSenderLabel)newsletterSenderLabel.textContent='Copied';
    if(centerX!==null){
      const viewport=window.visualViewport;
      const bounds={
        left:(viewport?.offsetLeft||0)+12,
        right:(viewport?.offsetLeft||0)+(viewport?.width||window.innerWidth)-12
      };
      const after=newsletterSenderPill.getBoundingClientRect();
      const left=recenterPillLeft(centerX,after.width,bounds);
      if(left!==null)newsletterSenderPill.style.left=Math.round(left)+'px';
    }
    if(newsletterSenderCopiedTimer!==null)clearTimeout(newsletterSenderCopiedTimer);
    newsletterSenderCopiedTimer=setTimeout(()=>{
      newsletterSenderCopiedTimer=null;
      hideNewsletterSenderPill();
    },1200);
  };
}
$('footnoteClose').onclick=()=>closeFootnote(true);
$('footnotePopup').addEventListener('toggle',event=>{
  if(event.newState==='closed'&&!$('footnotePopup').matches(':popover-open')){
    if(openFootnoteLink)dismissedFootnote={link:openFootnoteLink,at:Date.now()};
    closeFootnote(false,true);
  }
});
window.addEventListener('scroll',()=>{closeFootnote();hideNewsletterSenderPill();},{passive:true});
window.addEventListener('resize',()=>{closeFootnote();hideNewsletterSenderPill();});
document.addEventListener('pointerdown',event=>{
  if(!newsletterSenderPill||newsletterSenderPill.hidden)return;
  if(newsletterSenderPill.contains(event.target))return;
  if(openNewsletterSenderLink&&openNewsletterSenderLink.contains(event.target))return;
  hideNewsletterSenderPill();
},{capture:true,passive:true});

const selectionLinkPill=$('selectionLinkPill'),selectionLinkLabel=$('selectionLinkLabel');
let selectionLinkUrl='',selectionLinkFrame=0,selectionCopiedTimer=null;
function hideSelectionLink({keepCopied=false}={}){
  if(keepCopied&&selectionCopiedTimer!==null)return;
  if(selectionCopiedTimer!==null){clearTimeout(selectionCopiedTimer);selectionCopiedTimer=null;}
  if(selectionLinkFrame){cancelAnimationFrame(selectionLinkFrame);selectionLinkFrame=0;}
  selectionLinkUrl='';
  if(!selectionLinkPill)return;
  selectionLinkPill.hidden=true;
  selectionLinkPill.classList.remove('is-copied','opens-below');
  if(selectionLinkLabel)selectionLinkLabel.textContent='Copy link with selection';
}
function updateSelectionLink(){
  if(!selectionLinkPill)return;
  if(busy||gestureActive||dragging||!stories.length||
     $('settings')?.open||$('training')?.open||$('imageViewer')?.open||
     $('footnotePopup')?.matches?.(':popover-open')){
    hideSelectionLink();
    return;
  }
  const selection=document.getSelection?.();
  if(!selection||selection.isCollapsed||!selection.rangeCount){
    hideSelectionLink({keepCopied:true});
    return;
  }
  const range=selection.getRangeAt(0);
  if(!isSelectionInside(range,content)){
    hideSelectionLink();
    return;
  }
  const baseUrl=webUrl(currentArticleUrl(),location.href)?.href||'';
  const url=buildTextFragmentUrl(baseUrl,selection.toString(),extractSelectionContext(range,content));
  if(!url){
    hideSelectionLink();
    return;
  }
  const rect=selectionRect(range);
  if(!rect){
    hideSelectionLink();
    return;
  }
  const viewport=window.visualViewport;
  const bounds={
    top:(viewport?.offsetTop||0)+Math.max(10,$('statusBarBackdrop')?.offsetHeight||0),
    bottom:(viewport?.offsetTop||0)+(viewport?.height||window.innerHeight)-14,
    left:(viewport?.offsetLeft||0)+12,
    right:(viewport?.offsetLeft||0)+(viewport?.width||window.innerWidth)-12
  };
  if(url!==selectionLinkUrl&&selectionCopiedTimer!==null){
    clearTimeout(selectionCopiedTimer);selectionCopiedTimer=null;
    selectionLinkPill.classList.remove('is-copied');
    if(selectionLinkLabel)selectionLinkLabel.textContent='Copy link with selection';
  }
  selectionLinkUrl=url;
  if(selectionLinkPill.hidden){
    selectionLinkPill.style.visibility='hidden';
    selectionLinkPill.hidden=false;
  }
  const size=selectionLinkPill.getBoundingClientRect();
  const touchDevice=Boolean(matchMedia?.('(pointer: coarse)')?.matches||navigator.maxTouchPoints>0);
  const pos=positionSelectionPill(rect,{width:size.width||180,height:size.height||32},bounds,{preferBelow:true,avoidNativeMenu:touchDevice,gap:14});
  if(!pos){
    selectionLinkPill.style.visibility='';
    hideSelectionLink();
    return;
  }
  selectionLinkPill.classList.toggle('opens-below',pos.placement==='below');
  selectionLinkPill.style.left=Math.round(pos.left)+'px';
  selectionLinkPill.style.top=Math.round(pos.top)+'px';
  selectionLinkPill.style.visibility='';
}
function scheduleSelectionLinkUpdate(){
  if(selectionLinkFrame)return;
  selectionLinkFrame=requestAnimationFrame(()=>{selectionLinkFrame=0;updateSelectionLink();});
}
async function copySelectionText(text){
  if(navigator.clipboard?.writeText){
    try{await navigator.clipboard.writeText(text);return true;}catch{}
  }
  try{
    const area=document.createElement('textarea');
    area.value=text;
    area.setAttribute('readonly','');
    area.style.position='fixed';
    area.style.opacity='0';
    area.style.pointerEvents='none';
    document.body.append(area);
    area.select();
    const ok=document.execCommand?.('copy')===true;
    area.remove();
    return ok;
  }catch{return false;}
}
selectionLinkPill?.addEventListener('mousedown',event=>event.preventDefault());
selectionLinkPill?.addEventListener('click',async()=>{
  const url=selectionLinkUrl;
  if(!url)return;
  const before=selectionLinkPill.getBoundingClientRect();
  const centerX=before.width>0?before.left+before.width/2:null;
  const copied=await copySelectionText(url);
  if(!copied){
    readerStatus('Could not copy link to clipboard.');
    return;
  }
  if(selectionCopiedTimer!==null)clearTimeout(selectionCopiedTimer);
  selectionLinkPill.hidden=false;
  selectionLinkPill.classList.add('is-copied');
  if(selectionLinkLabel)selectionLinkLabel.textContent='Copied';
  if(centerX!==null){
    const viewport=window.visualViewport;
    const bounds={
      left:(viewport?.offsetLeft||0)+12,
      right:(viewport?.offsetLeft||0)+(viewport?.width||window.innerWidth)-12
    };
    const after=selectionLinkPill.getBoundingClientRect();
    const left=recenterPillLeft(centerX,after.width,bounds);
    if(left!==null)selectionLinkPill.style.left=Math.round(left)+'px';
  }
  readerStatus('Link with selection copied.',true);
  selectionCopiedTimer=setTimeout(()=>{
    selectionCopiedTimer=null;
    try{document.getSelection?.()?.removeAllRanges();}catch{}
    hideSelectionLink();
  },1100);
});
document.addEventListener('selectionchange',scheduleSelectionLinkUpdate);
window.addEventListener('scroll',scheduleSelectionLinkUpdate,{passive:true});
window.addEventListener('resize',scheduleSelectionLinkUpdate);
window.visualViewport?.addEventListener?.('scroll',scheduleSelectionLinkUpdate,{passive:true});
window.visualViewport?.addEventListener?.('resize',scheduleSelectionLinkUpdate);
function isRaindropScope(scope=selected){return scope==='raindrop'||/^raindrop:[1-9]\d*$/.test(scope);}
function isInstapaperScope(scope=selected){return scope==='instapaper';}
function isBookmarkScope(scope=selected){return isRaindropScope(scope)||isInstapaperScope(scope);}
function isBookmarkStory(story){return story?.source==='raindrop'||story?.source==='instapaper';}
function raindropState(){return raindropSettings.service.state();}
function instapaperState(){return instapaperSettings.service.state();}
function rdScopeKey(){const state=raindropState();return [state.user?.id,state.collectionId,state.nested].join(':');}
function ipScopeKey(){const state=instapaperState();return [state.user?.id,state.folderId].join(':');}
function rdItems(){const state=raindropState(),scope=raindropScopes(state).find(row=>row.value===selected);return (state.snapshot?.items||[]).filter(item=>selected==='raindrop'||scope?.ids.has(Number(item.collectionId)));}
function ipItems(){return instapaperState().snapshot?.items||[];}
function rdStories(){const state=raindropState(),previous=new Map(stories.filter(story=>story.source==='raindrop').map(story=>[story.raindropId,story]));return rdItems().map(item=>{const next=raindropStory(item,state.collections),old=previous.get(item.id);return old&&old.story_permalink===next.story_permalink?Object.assign(old,next):next;});}
function ipStories(){const state=instapaperState(),previous=new Map(stories.filter(story=>story.source==='instapaper').map(story=>[story.instapaperId,story]));return ipItems().map(item=>{const next=instapaperStory(item,state.folders),old=previous.get(item.id);return old&&old.story_permalink===next.story_permalink?Object.assign(old,next):next;});}
function scopeTransitionDirection(fromScope,toScope){
  if(!fromScope||!toScope||fromScope===toScope)return null;
  if(toScope==='all')return 'down';
  if(fromScope==='all')return 'up';
  const fromBookmark=isBookmarkScope(fromScope),toBookmark=isBookmarkScope(toScope);
  if(fromBookmark!==toBookmark)return toBookmark?'up':'down';
  const values=Array.from(picker?.options||[]).map(option=>option.value);
  const fromIndex=values.indexOf(fromScope),toIndex=values.indexOf(toScope);
  if(fromIndex>=0&&toIndex>=0&&fromIndex!==toIndex)return toIndex<fromIndex?'down':'up';
  return 'up';
}
function prepareScopeTransition(fromScope,toScope,{direction=null,animateExit=true}={}){
  const dir=direction||scopeTransitionDirection(fromScope,toScope);
  if(!dir)return;
  const height=Math.max(window.innerHeight||800,320);
  const enterOffset=dir==='down'?-height:height;
  const exitOffset=dir==='down'?height:-height;
  const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const exiting=animateExit&&!stage.hidden&&stories.length>0;
  if(exiting){
    scopeExitAnimation?.cancel();
    const exit=exitStack(stage,{toY:exitOffset,reducedMotion,timing:scopeChangeTiming});
    scopeExitAnimation=exit;
    exit.finished.finally(()=>{if(scopeExitAnimation===exit)scopeExitAnimation=null;});
  }
  pendingScopeEnter={scope:toScope,stories:[],hash:null,nodes:[],offset:enterOffset,holdCount:false,dial:null,timing:{...scopeChangeTiming,delay:exiting?100:0}};
}
function newsBlurUnreadCount(){
  return auth.hasSession()&&!demo?libraryOptions(rawFolders,feeds).total:0;
}
function instapaperSavedReading(){
  const saved=loadReadingPosition(deviceStorage);
  if(saved?.scope==='instapaper'&&(saved.scrollY>0||saved.browserReturn))return saved;
  if(resume?.scope==='instapaper'&&(resume.scrollY>0||resume.browserReturn))return resume;
  return null;
}
function instapaperReadingInProgress(){
  if(!isInstapaperScope())return false;
  if(card.dataset.storyHash&&card.dataset.storyHash===stories[0]?.story_hash){
    if(window.scrollY>0||pendingReadingScroll?.y>0)return true;
    if(instapaperBrowserReturnHash&&instapaperBrowserReturnHash===stories[0].story_hash)return true;
    const saved=instapaperSavedReading();
    if(saved&&(!saved.hash||saved.hash===stories[0].story_hash))return true;
  }
  return Boolean(resume?.scope==='instapaper'&&(resume.scrollY>0||resume.browserReturn));
}
function newsBlurReadyOverInstapaper(){
  if(!isInstapaperScope()||demo||!auth.hasSession())return false;
  const unread=newsBlurUnreadCount();
  if(unread<=0)return false;
  if(instapaperManualBaseline!==null&&unread<=instapaperManualBaseline)return false;
  return true;
}
function canAutoSwitchFromInstapaper(){
  if(!newsBlurReadyOverInstapaper())return false;
  if(busy||gestureActive||appUpdating||scopeEntryAnimation||$('settings').open||$('login').open||imageViewer.active||training.active||moveDialog.open||editFeedDialog.open)return false;
  if(instapaperReadingInProgress())return false;
  return true;
}
const instapaperReturnDelay=650;
function cancelInstapaperToNewsBlurSwitch(){
  if(instapaperSwitchTimer!==null){clearTimeout(instapaperSwitchTimer);instapaperSwitchTimer=null;}
}
function switchFromInstapaperToNewsBlur({animate=true,animateExit=true}={}){
  cancelInstapaperToNewsBlurSwitch();
  if(!isInstapaperScope()||demo||!auth.hasSession())return false;
  instapaperManualBaseline=null;
  instapaperBrowserReturnHash=null;
  if(animate)prepareScopeTransition(selected,'all',{direction:'down',animateExit});
  picker.value='all';
  picker.onchange();
  return true;
}
function scheduleInstapaperToNewsBlurSwitch(delay=instapaperReturnDelay){
  if(!canAutoSwitchFromInstapaper())return false;
  if(instapaperSwitchTimer!==null)return true;
  const started=version;
  if(delay<=0)return switchFromInstapaperToNewsBlur({animate:true});
  instapaperSwitchTimer=setTimeout(()=>{
    instapaperSwitchTimer=null;
    if(started!==version||document.visibilityState==='hidden')return;
    if(canAutoSwitchFromInstapaper())switchFromInstapaperToNewsBlur({animate:true});
  },delay);
  return true;
}
function onRaindropChanged(state,{articles=false}={}){
  if(!raindropRestored){
    raindropRestored=true;
    try{if(deviceStorage.getItem('fieldnotes.reader.source')==='raindrop'&&state.snapshot){let scope=deviceStorage.getItem('fieldnotes.reader.raindrop-scope')||'raindrop';if(!raindropScopes(state).some(row=>row.value===scope))scope='raindrop';openRaindrop(undefined,scope,{animate:false});return;}}catch{}
  }
  if(isRaindropScope()){
    if(!state.connected||!state.collectionId){picker.value='all';picker.onchange();return;}
    if(raindropScopeKey!==rdScopeKey()||!raindropScopes(state).some(row=>row.value===selected)){openRaindrop(undefined,raindropScopes(state).some(row=>row.value===selected)?selected:'raindrop',{animate:false});return;}
    if(!busy&&!gestureActive){const current=stories[0]?.story_hash,byline=stories[0]?.publisher,title=stories[0]?.story_title;stories=rdStories();const pinned=stories.find(story=>story.story_hash===current);if(pinned)stories=[pinned,...stories.filter(story=>story!==pinned)];if(card.dataset.storyHash!==stories[0]?.story_hash||byline!==stories[0]?.publisher||title!==stories[0]?.story_title)render();else if(stories[0]){watchPreparedBody(stories[0]);renderNext();}}
  }
  if(!articles)options();if(isRaindropScope())updateRefresh();
  if($('settings')?.open)showOfflineStorage();
}
function onInstapaperChanged(state,{articles=false}={}){
  if(!instapaperRestored){
    instapaperRestored=true;
    try{
      if(deviceStorage.getItem('fieldnotes.reader.source')==='instapaper'&&state.snapshot){
        openInstapaper(undefined,{manual:false,animate:false});
        if(canAutoSwitchFromInstapaper())scheduleInstapaperToNewsBlurSwitch();
        return;
      }
    }catch{}
  }
  if(isInstapaperScope()){
    if(!state.connected||!state.folderId){picker.value='all';picker.onchange();return;}
    if(instapaperScopeKey!==ipScopeKey()){openInstapaper(undefined,{manual:true,animate:false});return;}
    if(!busy&&!gestureActive){const current=stories[0]?.story_hash,byline=stories[0]?.publisher,title=stories[0]?.story_title;stories=ipStories();const pinned=stories.find(story=>story.story_hash===current);if(pinned)stories=[pinned,...stories.filter(story=>story!==pinned)];if(card.dataset.storyHash!==stories[0]?.story_hash||byline!==stories[0]?.publisher||title!==stories[0]?.story_title)render();else if(stories[0]){refreshStoryByline(content,stories[0]);watchPreparedBody(stories[0]);renderNext();}}
  }
  if(!articles)options();
  if(isInstapaperScope())updateRefresh();
  else if(scopeRead())updateCompletion();
  if($('settings')?.open)showOfflineStorage();
}
async function chooseRaindropScope(scope){
  const state=raindropState();if(!raindropScopes(state).some(row=>row.value===scope))return;
  if(scope!=='raindrop'&&!state.nested){
    picker.value=selected;
    if(!navigator.onLine){readerStatus('Connect to sync this Raindrop folder.');return;}
    readerStatus('Syncing Raindrop folders…');
    if(!await raindropSettings.includeSubcollections?.()){readerStatus('Could not sync this Raindrop folder. Retry in Settings.');return;}
  }
  openRaindrop(undefined,scope);
}
function raindropSavedReading(scope){
  const saved=loadReadingPosition(deviceStorage);
  if(saved?.scope===scope&&(saved.scrollY>0||saved.browserReturn))return saved;
  if(resume?.scope===scope&&(resume.scrollY>0||resume.browserReturn))return resume;
  return null;
}
function openRaindrop(id,scope='raindrop',{animate=true}={}){
  if(busy||gestureActive)return;
  const state=raindropState();if(!state.connected||!state.collectionId)return;
  if(scope!=='raindrop'&&!state.nested)scope='raindrop';
  const previousScope=selected;
  const savedReading=!animate?raindropSavedReading(scope):null;
  cancelInstapaperToNewsBlurSwitch();
  syncController?.abort();syncController=null;syncing=false;syncAgain=false;scanningMore=false;
  scopeEntryAnimation?.cancel();scopeEntryAnimation=null;
  if(pendingScopeEnter?.scope!==scope){
    pendingScopeEnter=null;clearScopeDial();
    if(animate&&previousScope!==scope)prepareScopeTransition(previousScope,scope);
  }
  instapaperManualBaseline=null;
  commitPendingInstapaperArchive();
  undoToast?.clear(false);version++;selected=scope;scopeFeeds=[];raindropScopeKey=rdScopeKey();completedScope=null;scopeChecked=Boolean(state.snapshot);issue='';prepared.clear();consumed.clear();deferred.clear();resume=null;
  stories=rdStories();
  const chosen=id!==undefined?stories.find(story=>story.raindropId===id):(savedReading?.hash?stories.find(story=>story.story_hash===savedReading.hash):readLaterBookmarks.latestFor(stories));
  if(chosen)stories=[chosen,...stories.filter(story=>story!==chosen)];
  if(savedReading&&chosen&&savedReading.scrollY>0)resumeScroll=savedReading.scrollY;
  try{deviceStorage.setItem('fieldnotes.reader.source','raindrop');deviceStorage.setItem('fieldnotes.reader.raindrop-scope',selected);}catch{}
  $('settings').close();options();scrollReaderTo(0);render();raindropSettings.download?.();readerStatus('');
  refreshNewsBlurPicker();
}
function openInstapaper(id,{manual=false,animate=true}={}){
  if(busy||gestureActive)return;
  const state=instapaperState();if(!state.connected||!state.folderId)return;
  const previousScope=selected;
  const savedReading=!manual&&!animate?instapaperSavedReading():null;
  cancelInstapaperToNewsBlurSwitch();
  syncController?.abort();syncController=null;syncing=false;syncAgain=false;scanningMore=false;
  scopeEntryAnimation?.cancel();scopeEntryAnimation=null;
  if(pendingScopeEnter?.scope!=='instapaper'){
    pendingScopeEnter=null;clearScopeDial();
    if(animate&&previousScope!=='instapaper')prepareScopeTransition(previousScope,'instapaper');
  }
  const nbUnread=newsBlurUnreadCount();
  instapaperManualBaseline=manual&&nbUnread>0?nbUnread:null;
  scopePreviewToken++;scopePreview=null;
  commitPendingUnfollow();
  commitPendingInstapaperArchive();
  undoToast?.clear(false);version++;selected='instapaper';scopeFeeds=[];instapaperScopeKey=ipScopeKey();completedScope=null;scopeChecked=Boolean(state.snapshot);issue='';prepared.clear();consumed.clear();deferred.clear();resume=null;
  stories=ipStories();
  const chosen=id!==undefined?stories.find(story=>story.instapaperId===id):(savedReading?.hash?stories.find(story=>story.story_hash===savedReading.hash):readLaterBookmarks.latestFor(stories));
  if(chosen)stories=[chosen,...stories.filter(story=>story!==chosen)];
  if(savedReading&&chosen&&savedReading.scrollY>0)resumeScroll=savedReading.scrollY;
  try{deviceStorage.setItem('fieldnotes.reader.source','instapaper');}catch{}
  $('settings').close();options();scrollReaderTo(0);render();instapaperSettings.download?.();readerStatus('');
  refreshNewsBlurPicker();
}
async function syncRaindrop(){
  if(raindropSyncing||raindropSettings.working||busy||gestureActive||appUpdating)return false;
  const revision=version;raindropSyncing=true;issue='';updateRefresh();
  try{
    if(!navigator.onLine)throw new Error('Offline · showing your saved Raindrop collection. Connect to sync or archive.');
    await raindropSettings.service.sync();
    if(revision!==version||!isRaindropScope())return false;
    scopeChecked=true;onRaindropChanged(raindropState());raindropSettings.refresh();raindropSettings.download?.();return true;
  }catch(error){if(revision===version&&isRaindropScope()){issue=error.message;readerStatus(issue);if(!raindropState().connected)onRaindropChanged(raindropState());}return false;}
  finally{raindropSyncing=false;if(isRaindropScope()){options();updateRefresh();if(!stories.length)render();}window.dispatchEvent(new Event('fieldnotes:idle'));}
}
async function syncInstapaper(){
  if(instapaperSyncing||instapaperSettings.working||busy||gestureActive||appUpdating)return false;
  const revision=version;instapaperSyncing=true;issue='';updateRefresh();
  try{
    if(!navigator.onLine)throw new Error('Offline · showing your saved Instapaper folder. Connect to sync or archive.');
    await flushInstapaperArchives();
    await instapaperSettings.service.refreshFolders();
    await instapaperSettings.service.sync();
    if(revision!==version||!isInstapaperScope())return false;
    scopeChecked=true;onInstapaperChanged(instapaperState());instapaperSettings.refresh();instapaperSettings.download?.();return true;
  }catch(error){if(revision===version&&isInstapaperScope()){issue=error.message;readerStatus(issue);if(!instapaperState().connected)onInstapaperChanged(instapaperState());}return false;}
  finally{instapaperSyncing=false;if(isInstapaperScope()){options();updateRefresh();if(!stories.length)render();}window.dispatchEvent(new Event('fieldnotes:idle'));}
}
async function prepareRaindropStory(story){
  if(story.articleReady||story.textFailed||!navigator.onLine||appUpdating)return story;
  let task=prepared.get(story.story_hash);if(task)return task;
  task=(async()=>{
    preparing++;
    try{const article=await raindropSettings.service.article(story.raindropId);story.body=article.content;story.story_authors=article.byline;story.articleReady=true;story.textFailed=false;}
    catch(error){story.textFailed=true;story.articleError=error.message;}
    finally{preparing--;window.dispatchEvent(new Event('fieldnotes:idle'));}
    return story;
  })();prepared.set(story.story_hash,task);return task;
}
async function prepareInstapaperStory(story){
  if(story.articleReady||story.textFailed||!navigator.onLine||appUpdating)return story;
  let task=prepared.get(story.story_hash);if(task)return task;
  task=(async()=>{
    preparing++;
    try{const article=await instapaperSettings.service.article(story.instapaperId);story.body=article.content;if(article.byline)story.story_authors=article.byline;if(!story.publisher&&article.privateSource&&!/^instapaper$/i.test(article.privateSource))story.publisher=article.privateSource;story.articleReady=true;story.textFailed=false;}
    catch(error){story.textFailed=true;story.articleError=error.message;}
    finally{preparing--;window.dispatchEvent(new Event('fieldnotes:idle'));}
    return story;
  })();prepared.set(story.story_hash,task);return task;
}
function raindropReaderMessage(story){return story.articleReady?'Saved offline.':story.textFailed||!navigator.onLine?'Could not be saved offline. Open in browser to read.':'Saving article text for offline reading…';}
function instapaperReaderMessage(story){return story.articleReady?'Parsed with Instapaper for offline reading.':story.textFailed||!navigator.onLine?'Could not be parsed by Instapaper. Open in browser to read.':'Fetching parsed article from Instapaper…';}
function createArchiveLink(rawUrl){
  const href=archiveArticleUrl(rawUrl);
  if(!href)return null;
  const link=document.createElement('a');
  link.className='archive-article-link';
  link.href=href;
  link.target='_self';
  link.rel='noopener noreferrer';
  link.textContent='Open on archive';
  return link;
}
function updateBookmarkReaderTools(container,story){
  if(!container)return;
  const tools=container.querySelector('.raindrop-reader-tools');
  if(story.source==='instapaper'&&story.articleReady){
    if(tools)tools.remove();
    return;
  }
  const note=container.querySelector('.raindrop-reader-note');
  if(note)note.textContent=story.source==='instapaper'?instapaperReaderMessage(story):raindropReaderMessage(story);
  if(!tools)return;
  const existing=tools.querySelector('.archive-article-link');
  const shouldShow=Boolean(story.source==='instapaper'&&story.textFailed&&!story.articleReady&&story.story_permalink);
  if(shouldShow&&!existing){
    const archiveLink=createArchiveLink(story.story_permalink);
    if(archiveLink)tools.append(archiveLink);
  }else if(!shouldShow&&existing){
    existing.remove();
  }
}
function raindropReaderTools(target,story){
  if(story.source==='instapaper'&&story.articleReady)return;
  const controls=document.createElement('div');controls.className='raindrop-reader-tools';
  const note=document.createElement('p');note.className='raindrop-reader-note';note.textContent=story.source==='instapaper'?instapaperReaderMessage(story):raindropReaderMessage(story);controls.append(note);
  if(story.story_permalink){
    const link=document.createElement('a');link.className='raindrop-browser-link';link.href=story.story_permalink;link.target='_self';link.rel='noopener noreferrer';link.textContent='Open in browser';controls.append(link);
    if(story.source==='instapaper'&&story.textFailed&&!story.articleReady){
      const archiveLink=createArchiveLink(story.story_permalink);
      if(archiveLink)controls.append(archiveLink);
    }
  }
  target.append(controls);
}
async function undoRaindrop(record){
  if(record.scope!==selected||busy)throw new Error('This reading selection has changed.');
  busy=true;
  try{
    if(record.action!=='defer')await raindropSettings.service.unarchive(record.raindropArchive);
    if(record.previousBookmark)readLaterBookmarks.set(record.story.story_hash,record.previousBookmark);
    const restored=restoreUndoQueue(record,stories,consumed);consumed.clear();restored.consumed.forEach(hash=>consumed.add(hash));deferred.clear();restored.deferred.forEach(hash=>deferred.add(hash));
    stories=restored.stories;deckTurn=record.deckTurn;options();render(record);readerStatus('Action undone. Bookmark restored to its original folder.',true);raindropSettings.refresh();
  }finally{busy=false;resetDrag();$('read').disabled=$('share').disabled=!stories.length;picker.disabled=$('account').disabled=false;raindropSettings.download?.();}
}
async function undoInstapaper(record){
  if(record.scope!==selected||busy)throw new Error('This reading selection has changed.');
  busy=true;
  try{
    if(record.action!=='defer'&&record.instapaperArchive){
      if(pendingInstapaperArchive===record)pendingInstapaperArchive=null;
      const alreadySent=Boolean(record.committed);
      record.committed=true;
      if(alreadySent){
        await instapaperSettings.service.restoreLocal(record.instapaperArchive);
      }else{
        await instapaperSettings.service.restoreLocal(record.instapaperArchive);
      }
    }
    if(record.previousBookmark)readLaterBookmarks.set(record.story.story_hash,record.previousBookmark);
    const restored=restoreUndoQueue(record,stories,consumed);consumed.clear();restored.consumed.forEach(hash=>consumed.add(hash));deferred.clear();restored.deferred.forEach(hash=>deferred.add(hash));
    stories=restored.stories;deckTurn=record.deckTurn;options();render(record);readerStatus('Action undone. Kept in Instapaper.',true);instapaperSettings.refresh();
  }finally{busy=false;resetDrag();$('read').disabled=$('share').disabled=!stories.length;picker.disabled=$('account').disabled=false;instapaperSettings.download?.();}
}
function options(){
  const folders=folderChoices();
  if(!addingFeed)updateAddFeedFolders(folders);
  settings.updateFavoriteFolders(folders.map(folder=>({value:folder.value,label:folderIndent(folder.depth)+folder.title})));
  menu=libraryOptions(rawFolders,feeds);
  const currentOption=picker.selectedOptions[0];
  const chosen=currentOption?.value===selected?currentOption.textContent:$('scopeTitle').textContent||'Current folder';
  const rd=raindropState(),rdOptions=raindropScopes(rd),rdChosen=rdOptions.find(row=>row.value===selected);
  const ip=instapaperState(),ipOptions=instapaperScopes(ip),ipChosen=ipOptions.find(row=>row.value===selected);
  const scope=isRaindropScope()?{title:rdChosen?.title||'Raindrop',feeds:[]}:isInstapaperScope()?{title:ipChosen?.title||'Instapaper',feeds:[]}:[...menu.folders,...menu.feeds].find(f=>f.value===selected);
  scopePickerOptions.update(()=>renderScopeOptions({scope,chosen,rd,rdOptions,ip,ipOptions}));
  if(scope)scopeFeeds=scope.feeds;
  $('scopeTitle').textContent=selected==='all'?'All Unread':scope?.title||chosen.replace(/\s*\(\d+\)\s*$/,'');
  updateCount(true);
}
function renderScopeOptions({scope,chosen,rd,rdOptions,ip,ipOptions}){
  const all=new Option(`All Unread (${menu.total})`,'all');
  if(selected!=='all'&&!scope){
    // Native menus scroll to the selected option. Keep the cleared stack's
    // hidden selection before All Unread so reopening lands at the top.
    const current=new Option(chosen.replace(/\s*\(\d+\)\s*$/,'')+' (0)',selected);
    current.hidden=true;current.disabled=true;
    picker.replaceChildren(current,all);
  }else picker.replaceChildren(all);
  const groups=[];
  if(menu.folders.length){const group=document.createElement('optgroup');group.label='Folders';for(const f of menu.folders)group.append(new Option(`${folderIndent(f.depth)}${f.title} (${f.count})`,f.value));groups.push(group);}
  if(menu.feeds.length){const group=document.createElement('optgroup');group.label='Feeds';for(const f of menu.feeds)group.append(new Option(`${f.title} (${f.count})`,f.value));groups.push(group);}
  if(rd.connected&&rd.collectionId){
    const group=document.createElement('optgroup');group.label='Raindrop';
    for(const row of rdOptions)group.append(new Option('\u2003'.repeat(row.depth)+row.label+' ('+(row.count===null?'not synced':row.count)+')',row.value));
    if(isRaindropScope())groups.unshift(group);else groups.push(group);
  }
  if(ip.connected&&ip.folderId){
    const group=document.createElement('optgroup');group.label='Instapaper';
    for(const row of ipOptions)group.append(new Option(row.label+' ('+row.count+')',row.value));
    if(isInstapaperScope())groups.unshift(group);else groups.push(group);
  }
  picker.append(...groups);
  picker.value=selected;
}
function applyNewsBlurMetadata(metadata){
  feeds=normalizeFeeds(metadata.feeds);rawFolders=metadata.folders||[];
  lastNewsBlurMetadata=Date.now();options();
}
function refreshNewsBlurPicker(){
  if(!isBookmarkScope()||demo||!auth.hasSession()||!navigator.onLine||appUpdating||newsBlurPickerTask||loadingNewsBlurCache||
    offline.pending||unreadWrites.active||readWrites.active||pendingUnfollow||unfollowWrites.active||Date.now()-lastNewsBlurMetadata<15000)return;
  const started=version;
  // The picker needs subscriptions and counts while the active deck belongs to a bookmark provider.
  newsBlurPickerTask=fetchArticles('feeds').then(metadata=>{
    if(started!==version||!isBookmarkScope()||offline.pending||unreadWrites.active||readWrites.active||pendingUnfollow||unfollowWrites.active)return;
    applyNewsBlurMetadata(metadata);
    offline.reconcile([],{feeds,folders:rawFolders,excluded:consumed,complete:false});
    if(canAutoSwitchFromInstapaper()){scheduleInstapaperToNewsBlurSwitch();return;}
    if(scopeRead())updateCompletion();
  }).catch(()=>{}).finally(()=>{
    newsBlurPickerTask=null;
    updateConnection();
    if($('settings')?.open)showOfflineStorage();
    if(started!==version&&isBookmarkScope())refreshNewsBlurPicker();
  });
  updateConnection();
  if($('settings')?.open)showOfflineStorage();
}
function selectedFeeds(){if(isBookmarkScope())return [];return (selected==='all'?Object.keys(feeds):scopeFeeds).filter(id=>unreadCount(feeds[id])>0);}
function favoriteFeedIds(scope=selected){
  const folder=scope==='all'&&settings.favoriteFolder();
  return folder?folderChoices().find(row=>row.value===folder)?.feeds||[]:[];
}
function unreadFavoriteFeeds(scope=selected){return favoriteFeedIds(scope).filter(id=>unreadCount(feeds[id])>0);}
function keepOpenArticle(){
  return card.dataset.storyHash===stories[0]?.story_hash&&Boolean(window.scrollY>0||pendingReadingScroll?.y>0||busy||dragging||gestureActive||(resume?.hash&&(resume.scrollY>0||resume.browserReturn)));
}
function initialFavoriteOrder(queue,scope,preserveActive=false){
  return prioritizeFolder(queue,favoriteFeedIds(scope),preserveActive,deferred);
}
function changeFavoriteReadingOrder(){
  scopePreviewToken++;scopePreview=null;
  if(selected!=='all')return;
  const keep=keepOpenArticle();
  const cached=navigator.onLine?[]:offline.list().filter(story=>eligibleStory(story,feeds));
  stories=initialFavoriteOrder(appendUnread(stories,cached,consumed,deferred,keep),selected,keep);
  if(keep)applyDeck();else{scrollReaderTo(0);render();}
  if(demo||!navigator.onLine)return;
  version++;scanningMore=false;syncAgain=false;syncController?.abort();
  sync({opening:true,reorder:true});
}
function scopeStart(pool,ids){
  const allowed=new Set(ids);
  return appendUnread([],pool.filter(story=>allowed.has(String(story.story_feed_id))&&eligibleStory(story,feeds)),consumed,deferred,false);
}
function localScopeStart(scope,ids){
  const local=offline.list();
  // The first copy wins. Prefer a downloaded or verified story over an unprepared copy.
  const ready=local.filter(story=>story.offlineReady||story.coverVerified||story.leadImageChecked||story.publisherHeadlineChecked);
  return initialFavoriteOrder(scopeStart([...ready,...(recentScopeStarts.get(scope)||[]),...allScopeStart,...local],ids),scope);
}
function rememberScopeStart(scope,ids,incoming){
  // Only a first-page scan covers the oldest unread prefix for this selection.
  const start=scopeStart(incoming,ids);
  if(scope==='all'){allScopeStart=start.slice(0,100);return;}
  recentScopeStarts.delete(scope);
  if(start.length)recentScopeStarts.set(scope,start.slice(0,3));
  if(recentScopeStarts.size>5)recentScopeStarts.delete(recentScopeStarts.keys().next().value);
}
function scopeUnread(){if(isRaindropScope())return rdItems().length;if(isInstapaperScope())return ipItems().length;return selected==='all'?menu.total:scopeFeeds.reduce((total,id)=>total+unreadCount(feeds[id]),0);}
function scopeRead(){if(isRaindropScope())return !appUpdating&&!stories.length&&Boolean(raindropState().snapshot);if(isInstapaperScope())return !appUpdating&&!stories.length&&Boolean(instapaperState().snapshot);return !appUpdating&&!stories.length&&scopeUnread()===0&&(demo||scopeChecked||completedScope===selected);}
function allUnreadTarget(){
  if(selected==='all'||!menu.total)return null;
  return {value:'all',feeds:Object.keys(feeds).filter(id=>unreadCount(feeds[id])>0)};
}
function instapaperDeckTarget(){
  if(isBookmarkScope()||menu.total>0)return null;
  const state=instapaperState();
  if(!state.connected||!state.folderId||!ipItems().length)return null;
  return {value:'instapaper',title:'Instapaper',feeds:[]};
}
function completionDestination(direction){
  if(isBookmarkScope()){const target=allUnreadTarget();return direction==='up'&&target?{...target,title:'All Unread'}:null;}
  if(direction==='down')return allUnreadTarget();
  return nextUnreadScope(rawFolders,feeds,selected)||instapaperDeckTarget();
}
function updateCompletionLabels(
  target=scopeRead()?completionDestination('up'):null,
  allTarget=scopeRead()?completionDestination('down'):null
){
  const spatial=settings.arrowDirection()==='spatial';
  $('feedReadNote').textContent=target||allTarget?'':'No more unread stories.';
  $('allUnreadNote').textContent=allTarget?`${spatial?'↑':'↓'} All Unread`:'';
  $('nextFeedName').textContent=target?`${spatial?'↓':'↑'} ${target.title}`:'';
}
function updateCompletion(){
  const complete=scopeRead(),target=complete?completionDestination('up'):null;
  const allTarget=complete&&!isBookmarkScope()?allUnreadTarget():null;
  const showHandsArt=complete&&!allTarget&&(!target||target.value==='instapaper');
  if(complete&&returnTidy?.active)returnTidy.cancel();
  const feedReadEl=$('feedRead'),artEl=$('stackClearedArt');
  const artWasHidden=Boolean(!artEl||artEl.hidden||artEl.hasAttribute?.('hidden'));
  const wasHandsShown=Boolean(!feedReadEl.hidden&&!artWasHidden);
  stage.hidden=complete;feedReadEl.hidden=!complete;document.querySelector('footer').hidden=complete;status.hidden=complete;
  if(artEl){
    artEl.hidden=!showHandsArt;
    if(showHandsArt)artEl.removeAttribute?.('hidden');
    else artEl.setAttribute?.('hidden','');
  }
  if(showHandsArt&&!wasHandsShown){
    feedReadEl.classList.remove('stack-cleared-shown');
    void feedReadEl.offsetWidth;
    requestAnimationFrame(()=>{
      requestAnimationFrame(()=>{
        const artStillHidden=Boolean(artEl&&(artEl.hidden||artEl.hasAttribute?.('hidden')));
        if(!feedReadEl.hidden&&!artStillHidden)feedReadEl.classList.add('stack-cleared-shown');
      });
    });
  }else if(!showHandsArt){
    feedReadEl.classList.remove('stack-cleared-shown');
  }
  $('feedReadTitle').textContent='Stack cleared';
  updateCompletionLabels(target,allTarget);
  $('allUnreadButton').hidden=!allTarget;
  $('nextFeedButton').hidden=!target;
  $('nextFeedButton').setAttribute?.('aria-label',target?.value==='instapaper'?'Open Instapaper':'Open next unread feed');
  const warmTarget=target||(!appUpdating&&stories.length===1&&scopeUnread()===1?(nextUnreadScope(rawFolders,feeds,selected)||(!isBookmarkScope()&&menu.total===1&&instapaperState().connected&&ipItems().length?{value:'instapaper',title:'Instapaper',feeds:[]}:null)):null);
  if(!gestureActive&&(warmTarget||allTarget))warmNextScope(warmTarget||allTarget);
  if(!complete||!(target||allTarget)){$('scopePreview').hidden=true;}else paintScopePreview();
}
function warmNextScope(target){
  if(scopePreview?.target.value===target.value&&(scopePreview.loading||scopePreview.stories.length||!navigator.onLine))return;
  const token=++scopePreviewToken,record={target,stories:[],ready:false,loading:true};scopePreview=record;
  Promise.resolve().then(async()=>{
    if(token!==scopePreviewToken||appUpdating)return;
    if(target.value==='instapaper'){
      record.stories=ipStories().slice(0,3);
      await prepare(record.stories[0]);
      if(token!==scopePreviewToken||appUpdating)return;
      record.ready=true;record.loading=false;const targetContent=$('scopePreviewContent');targetContent.replaceChildren();
      if(record.stories[0])fillStory(targetContent,record.stories[0]);
      if(scopeRead()){locateScopePreview();paintScopePreview();}else sizeScopePreview();
      prepare(record.stories[1]);
      return;
    }
    const favorite=unreadFavoriteFeeds(target.value),ids=favorite.length?favorite:target.feeds;
    let pool=demo?scopeStart(sample,target.feeds):localScopeStart(target.value,target.feeds);
    if(!pool.length&&!demo&&navigator.onLine&&!appUpdating){
      const result=await readVisibleWindow(page=>fetchScopePage(ids,page),{target:3,known:consumed});
      pool=offline.hydrate(result.stories).filter(story=>eligibleStory(story,feeds)&&!consumed.has(story.story_hash));
    }
    if(token!==scopePreviewToken||appUpdating)return;
    record.stories=prioritizeFolder(scopeStart(pool,target.feeds),favoriteFeedIds(target.value),false,deferred).slice(0,3);
    if(record.stories[0]){
      await prepare(record.stories[0]);
      if(token!==scopePreviewToken||appUpdating)return;
      await Promise.all([loadArticleLead(record.stories[0]),discoverPublisherHeadline(record.stories[0])]);
    }
    if(token!==scopePreviewToken||appUpdating)return;
    record.ready=true;record.loading=false;const targetContent=$('scopePreviewContent');targetContent.replaceChildren();
    if(record.stories[0])fillStory(targetContent,record.stories[0]);
    if(scopeRead()){locateScopePreview();paintScopePreview();}else sizeScopePreview();
    if(record.stories[1]){
      prepare(record.stories[1]).then(()=>{
        if(token===scopePreviewToken&&!appUpdating)Promise.all([loadArticleLead(record.stories[1]),discoverPublisherHeadline(record.stories[1])]);
      });
    }
  }).catch(error=>{if(token===scopePreviewToken){record.ready=false;record.loading=false;if(error.name==='AbortError')scopePreview=null;}});
}
function sizeScopePreview(){
  const preview=$('scopePreview'),hidden=preview.hidden,visibility=preview.style.visibility;
  preview.style.visibility='hidden';preview.hidden=false;
  const height=Math.max(280,$('scopePreviewDeck').offsetHeight),pose=deckLayout(deckTurn);
  $('scopePreviewPaper').style.transform=paperTransform(pose.top,height);
  $('scopePreviewDeck').querySelectorAll('.scope-back').forEach((skin,index)=>{skin.hidden=index>=Math.max(0,(scopePreview?.stories.length||0)-1);skin.style.transform=paperTransform(pose.back[index],height);});
  preview.hidden=hidden;preview.style.visibility=visibility;
}
function paintScopePreview(){
  const preview=$('scopePreview');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  preview.hidden=completionDirection==='down'||!scopeRead()||!scopePreview?.ready||
    !scopePreview.stories.length||completionPull<=0||reduced;
  if(preview.hidden)return;
  scopePreviewTop=Math.max(scopePreview.top??0,(scopePreview.bottom??window.innerHeight)-completionPull);
  $('scopePreviewDeck').style.transform=`translate3d(0,${scopePreviewTop}px,0)`;
}
function locateScopePreview(){
  // Measure the destination once, before tracking the gesture. Temporarily make
  // the empty stage measurable without painting it or changing the live scope.
  const hidden=stage.hidden,visibility=stage.style.visibility;stage.style.visibility='hidden';stage.hidden=false;
  const rect=stage.getBoundingClientRect();stage.hidden=hidden;stage.style.visibility=visibility;
  if(scopePreview){scopePreview.top=Math.max(0,rect.top+window.scrollY);scopePreview.bottom=window.visualViewport?.height||window.innerHeight;}
  $('scopePreviewDeck').style.left=rect.left+'px';$('scopePreviewDeck').style.width=rect.width+'px';sizeScopePreview();
}

function paintScopeDial(dial){
  for(const {node,index} of dial.faces){
    const pose=scopeTitlePose(index,dial.position);
    node.style.transform=pose.transform;
    node.style.opacity=String(pose.opacity);
  }
}
function clearScopeDial(dial=scopeDial){
  if(!dial||scopeDial!==dial)return;
  scopeDial=null;
  for(const animation of dial.animations)animation.cancel();
  $('scopeDialWindow').classList.remove('turning');
}
function trackScopeDial(direction,progress){
  if(matchMedia('(prefers-reduced-motion: reduce)').matches){clearScopeDial();return;}
  if(!scopeDial||scopeDial.phase!=='drag'){
    clearScopeDial();
    const next=completionDestination('up');
    const titles=[allUnreadTarget()?'All Unread':'',$('scopeTitle').textContent,next?.title||''];
    const faces=titles.map((title,i)=>{
      const node=$(['scopeDialAbove','scopeDialCurrent','scopeDialBelow'][i]);
      node.textContent=title;
      return {node,index:i-1};
    });
    scopeDial={faces,phase:'drag',direction,position:0,scheduled:false,animations:[]};
    paintScopeDial(scopeDial);
    $('scopeDialWindow').classList.add('turning');
  }
  const dial=scopeDial;
  dial.position=(direction==='down'?-1:1)*progress*scopeDialDragLimit;
  if(dial.scheduled)return;
  dial.scheduled=true;
  requestAnimationFrame(()=>{
    dial.scheduled=false;
    if(scopeDial===dial&&dial.phase==='drag')paintScopeDial(dial);
  });
}
function settleScopeDial(dial,end,timing){
  if(!dial||scopeDial!==dial)return;
  if(matchMedia('(prefers-reduced-motion: reduce)').matches||!dial.faces[0].node.animate){
    clearScopeDial(dial);
    return;
  }
  // Both the incoming stack and title use the same release timing and easing.
  const start=dial.position;
  for(const {node,index} of dial.faces){
    const frames=Array.from({length:12},(_,i)=>scopeTitlePose(index,start+(end-start)*i/12));
    frames.push(scopeTitlePose(index,end));
    dial.animations.push(node.animate(frames,{...timing,fill:'both'}));
  }
  Promise.allSettled(dial.animations.map(animation=>animation.finished)).then(()=>{
    if(scopeDial!==dial)return;
    clearScopeDial(dial);
    updateCount();
  });
}
function finishScopeEntry(showStack=true){
  const entry=pendingScopeEnter;if(!entry||entry.scope!==selected)return;pendingScopeEnter=null;
  if(scopeDial===entry.dial&&entry.dial){
    entry.dial.phase='entering';
    const index=entry.dial.direction==='down'?-1:1;
    settleScopeDial(entry.dial,index,scopeEntryTiming);
  }
  updateCount();
  if(!showStack)return;
  const animation=riseStack(stage,{fromY:entry.offset,timing:entry.timing||scopeEntryTiming,reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches});scopeEntryAnimation=animation;
  animation.finished.finally(()=>{if(scopeEntryAnimation===animation){animation.cancel();scopeEntryAnimation=null;window.dispatchEvent(new Event('fieldnotes:idle'));}});
}
function isRefreshing(){if(isRaindropScope())return raindropSyncing||raindropSettings.working;if(isInstapaperScope())return instapaperSyncing||instapaperSettings.working;return !scopeRead()&&!appUpdating&&!demo&&!unreadWrites.failed&&!readWrites.failed&&!unfollowWrites.failed&&(syncing||scanningMore||syncAgain||(!scopeChecked&&!issue));}
function updateCount(hasSnapshot=false){
  if(pendingScopeEnter?.holdCount||completionPull>0||scopeDial?.phase==='returning')return;
  // Cached unread counts are usable as soon as they load, even while the
  // current folder's stories are still being checked or the app is offline.
  updateStackCount(scopeUnread(),selected,countHasBaseline);
  if(hasSnapshot)countHasBaseline=true;
}
function deckTopVisible(){
  const rect=stage.getBoundingClientRect?.();
  const rawInset=$('statusBarBackdrop')?.offsetHeight||0;
  const inset=rawInset>0&&rawInset<120?rawInset:0;
  return !rect||!Number.isFinite(rect.top)||rect.top>=inset;
}
function updateRefresh(){
  updateAppNotice();updateCompletion();
  const refreshing=isRefreshing(),empty=!card.dataset.storyHash;
  stage.classList.toggle('refreshing',refreshing);stage.classList.toggle('is-empty',empty);
  const shufflingReset=Boolean(resetShuffling&&(refreshing||resetShuffleHold));
  const shufflingOpening=Boolean(!empty&&refreshing&&openingShuffle);
  const showDeckShuffle=!empty&&deckTopVisible()&&(shufflingOpening||shufflingReset);
  stage.classList.toggle('resume-shuffle',showDeckShuffle);
  stage.classList.toggle('shuffling',(empty&&refreshing)||showDeckShuffle);
  stage.setAttribute('aria-busy',String(refreshing));updateCount();
}
async function fetchArticles(path,signal){
  if(appUpdating||signal?.aborted)throw new DOMException('Article request cancelled.','AbortError');
  const controller=signal?null:new AbortController();
  if(controller){signal=controller.signal;articleRequests.add(controller);}
  try{
    const result=await api(path,undefined,{signal});
    if(signal.aborted||appUpdating)throw new DOMException('Article request cancelled.','AbortError');
    return result;
  }finally{if(controller)articleRequests.delete(controller);}
}
function fetchScopePage(ids,page,signal){
  const q=new URLSearchParams({page:String(page),order:'oldest'});
  ids.forEach(id=>q.append('feed',id));
  return fetchArticles('stories?'+q,signal);
}
function fetchNewestScopePage(ids,page=1,signal){
  const q=new URLSearchParams({page:String(page)});
  ids.forEach(id=>q.append('feed',id));
  return fetchArticles('newest-stories?'+q,signal);
}
function updateAppNotice(){
  const update=window.fieldnotesUpdate;
  const updateVisible=update?.phase==='applied'||(appUpdating&&Boolean(card.dataset.storyHash));
  const resetting=Boolean(resetShuffling&&(isRefreshing()||resetShuffleHold));
  const visible=updateVisible||resetting;
  const banner=$('appUpdateBanner'),text=$('appUpdateText');
  const message=updateVisible?(update?.message||'Updating app…'):resetting?'Resetting deck…':'';
  banner.hidden=!visible;
  if(text.textContent!==message)text.textContent=message;
}
const textRetryDelays=[2000,8000];
let textRetryTimer=null,textRetryAt=null;
function canRetryText(){
  return !demo&&!appUpdating&&navigator.onLine&&document.visibilityState!=='hidden';
}
function scheduleTextRetry(){
  const retryAt=canRetryText()?Math.min(...stories.slice(0,2).filter(story=>!prefersFeedText(story))
    .map(story=>prepared.get(story.story_hash)?.retryAt??Infinity)):Infinity;
  if(textRetryAt===retryAt)return;
  if(textRetryTimer!==null)clearTimeout(textRetryTimer);
  textRetryAt=retryAt;textRetryTimer=null;
  if(Number.isFinite(retryAt))textRetryTimer=setTimeout(()=>{
    textRetryAt=textRetryTimer=null;
    retryVisibleText();
  },Math.max(0,retryAt-Date.now()));
}
function retryVisibleText(){
  if(canRetryText()){
    if(stories[0])watchPreparedBody(stories[0]);
    const next=stories[1],body=Array.from(nextContent.children).find(node=>node.className==='body');
    if(next&&body)refreshNextBody(next,body);
  }
  scheduleTextRetry();
}
function copyPreparedFields(target,source,{onlyMissing=false}={}){
  if(!target||!source||target===source||target.story_content!==source.story_content||target.story_permalink!==source.story_permalink)return false;
  let changed=false;
  if(source.body!==undefined&&(!onlyMissing||(!target.offlineReady&&source.offlineReady)||target.body===undefined)){
    if(target.body!==source.body){target.body=source.body;changed=true;}
    if(source.offlineReady!==undefined&&target.offlineReady!==source.offlineReady){target.offlineReady=source.offlineReady;changed=true;}
    if(source.offlineImages!==undefined)target.offlineImages=source.offlineImages.slice();
    if(source.textFailed!==undefined&&target.textFailed!==source.textFailed){target.textFailed=source.textFailed;changed=true;}
    if(source.linkedTextChecked!==undefined&&target.linkedTextChecked!==source.linkedTextChecked){target.linkedTextChecked=source.linkedTextChecked;changed=true;}
  }
  if(source.coverVerified&&!target.coverVerified){target.coverVerified=true;changed=true;}
  if(source.rejectedCovers?.length){
    const merged=[...new Set([...(target.rejectedCovers||[]),...source.rejectedCovers])];
    if(merged.length!==(target.rejectedCovers?.length||0)){target.rejectedCovers=merged;changed=true;}
  }
  if(source.leadImageChecked&&(!onlyMissing||!target.leadImageChecked)){
    if(source.leadImage){
      if(target.leadImage!==source.leadImage||!target.leadImageVerified){target.leadImage=source.leadImage;target.leadImageVerified=Boolean(source.leadImageVerified);changed=true;}
    }else if(target.leadImage){
      delete target.leadImage;delete target.leadImageVerified;changed=true;
    }
    if(!target.leadImageChecked){target.leadImageChecked=true;changed=true;}
  }else if(source.leadImageVerified&&source.leadImage&&!target.leadImageVerified){
    target.leadImage=source.leadImage;target.leadImageVerified=true;changed=true;
  }
  if(source.publisherHeadlineChecked&&(!onlyMissing||!target.publisherHeadlineChecked)){
    if(source.publisherHeadline){
      if(target.publisherHeadline?.url!==source.publisherHeadline.url||target.publisherHeadline?.title!==source.publisherHeadline.title){
        target.publisherHeadline=source.publisherHeadline;changed=true;
      }
      publisherHeadlines.set(target,source.publisherHeadline);
    }else if(!onlyMissing&&target.publisherHeadline!==null){
      target.publisherHeadline=null;
    }
    if(!target.publisherHeadlineChecked){target.publisherHeadlineChecked=true;changed=true;}
  }
  return changed;
}
function hydrateFromOffline(story){
  if(!story||isBookmarkStory(story))return story;
  if(story.publisherHeadline&&!publisherHeadlines.has(story))publisherHeadlines.set(story,story.publisherHeadline);
  if(!offline.enabled||!story.story_hash)return story;
  const cached=offline.get(story.story_hash);
  if(cached)copyPreparedFields(story,cached,{onlyMissing:true});
  return story;
}
function syncPreparedStory(source){
  if(!source||isBookmarkStory(source))return;
  if(!demo&&!source.ephemeralDebug){
    offline.updateStory(source,{insert:!consumed.has(source.story_hash)});
  }
  const hash=source.story_hash;
  if(!hash)return;
  for(const item of stories)if(item?.story_hash===hash)copyPreparedFields(item,source);
  for(const item of allScopeStart)if(item?.story_hash===hash)copyPreparedFields(item,source);
  for(const list of recentScopeStarts.values())for(const item of list)if(item?.story_hash===hash)copyPreparedFields(item,source);
  if(stories[0]?.story_hash===hash){
    const node=Array.from(content.children).find(child=>child.className==='body');
    if(node&&bodyChanged(node,stories[0])){pendingBody={story:stories[0],node};flushPreparedBody();}
    else if(checkpointStory?.story_hash===hash)checkpointReadingPosition();
  }
  if(stories[1]?.story_hash===hash){
    if(previewStory===stories[1]){
      const nextBody=Array.from(nextContent.children).find(child=>child.className==='body');
      if(nextBody&&bodyChanged(nextBody,stories[1]))renderStoryBody(nextBody,stories[1]);
    }
    if(checkpointStory?.story_hash===stories[0]?.story_hash)checkpointReadingPosition();
  }
}
function storyNeedsText(story,{manual=false}={}){
  if(!story||isBookmarkStory(story))return false;
  if(linkPost(story))return !story.offlineReady||!story.linkedTextChecked;
  const kind=shortPostKind(story,feeds[story.story_feed_id]);
  const feed=story.story_content??'';
  const feedBody=manual?undefined:preferredFeedBody(story,kind);
  const needsText=!demo&&!feedBody;
  return !(story.offlineReady&&story.body!==undefined&&(!feedBody||story.body===feedBody||prefersFeedText(story))&&
    (!needsText||!story.textFailed&&extractedText(stripExtractedConsent(story.body),feed)));
}
function storyNeedsCoverCheck(story,body=null){
  if(!story||isBookmarkStory(story)||!webUrl(story.story_permalink)||isSubstackStory(story)||
    story.coverVerified||story.publisherHeadline||publisherHeadlines.has(story))return false;
  const state=storyBodyState(story);
  if(state.post||state.kind||state.view)return false;
  const cover=articleCover(story),coverKey=articleImageKey(cover);
  if(!coverKey)return false;
  const thumbnail=body?storyThumbnails.get(body):null;
  if(thumbnail)return !thumbnail.image.hidden;
  return !storyEffectiveInlineImageKeys(story).has(coverKey);
}
function storyNeedsLeadCheck(story,body=null){
  if(!story||isBookmarkStory(story)||!webUrl(story.story_permalink)||isSubstackStory(story)||
    story.leadImageChecked||story.publisherHeadline||publisherHeadlines.has(story))return false;
  const state=storyBodyState(story);
  if(state.post||state.kind||state.view)return false;
  const coverKey=articleImageKey(articleCover(story));
  const hasVerifiedLead=Boolean(story.leadImage&&story.leadImageVerified&&!isGeneratedArticleImage(story.leadImage));
  if(coverKey||hasVerifiedLead)return false;
  if(body)return !body.querySelector('img[src]:not(.article-image-small,.post-video-thumbnail,.post-music-thumbnail)');
  return storyEffectiveInlineImageKeys(story).size===0&&!hasFeedVideo(story);
}
function storyNeedsOfflineWork(story){
  if(!story||consumed.has(story.story_hash)||isBookmarkStory(story)||story.ephemeralDebug)return false;
  hydrateFromOffline(story);
  if(storyNeedsText(story)){
    const existing=prepared.get(story.story_hash);
    if(!(existing&&existing.storyContent===story.story_content&&existing.storyPermalink===story.story_permalink&&existing.retryAt>Date.now()))return true;
  }
  const leadExisting=articleLeadRequests.get(story.story_hash);
  const leadChecked=Boolean(leadExisting&&leadExisting.storyContent===story.story_content&&leadExisting.storyPermalink===story.story_permalink);
  if(!leadChecked&&(storyNeedsCoverCheck(story)||storyNeedsLeadCheck(story)))return true;
  if(!story.publisherHeadlineChecked&&isPublisherHeadlineCandidate(story))return true;
  return false;
}
function extractedText(html,feed){
  if(typeof html!=='string'||html.trim()===feed.trim())return '';
  const text=feedText(html),excerptText=feedText(feed);
  if(closingReadingPrompt(excerptText)&&
     (text===excerptText||(closingReadingPrompt(text)&&text.length<=excerptText.length)))return '';
  return (text||/<img\b/i.test(html))?html:'';
}
function prepare(s,{manual=false}={}){
  if(s?.source==='raindrop')return prepareRaindropStory(s);
  if(s?.source==='instapaper')return prepareInstapaperStory(s);
  if(!s||appUpdating)return Promise.resolve(s);
  hydrateFromOffline(s);
  const post=linkPost(s),kind=shortPostKind(s,feeds[s.story_feed_id]);
  const feed=s.story_content??'';
  // Link posts remain feed-native: preserve the source commentary and citation,
  // but never inline or cache the linked destination article.
  if(post){
    s.body=feed;s.offlineReady=true;s.linkedTextChecked=true;s.textFailed=false;
    s.offlineImages=offlineImageUrls(s);syncPreparedStory(s);
    return Promise.resolve(s);
  }
  if(!navigator.onLine)return Promise.resolve(s);
  const preferFullText=manual||feedTextMode(s)==='full';
  const feedBody=manual?undefined:preferredFeedBody(s,kind);
  const needsText=!demo&&!feedBody;
  if(s.offlineReady&&s.body!==undefined&&(!feedBody||s.body===feedBody||prefersFeedText(s))&&
     (!needsText||!s.textFailed&&extractedText(stripExtractedConsent(s.body),feed))){
    if(manual)rememberFeedTextMode(s,'full');
    return Promise.resolve(s);
  }
  let request=prepared.get(s.story_hash);
  if(request&&(request.storyContent!==s.story_content||request.storyPermalink!==s.story_permalink||
    needsText&&!request.wantsText||manual&&request.retryAt!==undefined)){
    prepared.delete(s.story_hash);request=null;
  }
  if(!request||(request.retryAt<=Date.now()&&canRetryText())){
    const previous=request,failures=previous?.failures||0;
    const fetchingText=needsText;
    request=(async()=>{
      preparing++;
      try{
        let body=feedBody??feed,archiveHtml='';
        if(!needsText)s.textFailed=false;
        if(needsText){
          let fullText='';
          try{
            const query=new URLSearchParams({hash:s.story_hash});
            if(failures||manual)query.set('force','true');
            const data=await fetchArticles('text?'+query).catch(error=>{
              if(!preferFullText||error.name==='AbortError')throw error;
              return {failed:true};
            }),raw=data.original_text||data.story_content;
            const cleaned=stripExtractedConsent(raw),containedConsent=cleaned!==raw;
            if(!data.failed&&(!containedConsent||feedText(cleaned).length>=Math.max(100,feedText(feed).length)))fullText=extractedText(cleaned,feed);
            if(preferFullText&&fullText&&feedText(fullText).length<=feedText(feed).length)fullText='';
            if(!fullText&&(containedConsent||preferFullText)&&!request.archiveTried){
              request.archiveTried=true;
              archiveHtml=await fetchArchivedPage(s);
              fullText=archivedArticleText(archiveHtml,feed);
              if(!fullText&&preferFullText){
                const body=extractArticle(archiveHtml,s.story_permalink).content;
                if(feedText(body).length>feedText(feed).length)fullText=extractedText(body,feed);
              }
            }
          }catch(error){
            if(error.name==='AbortError'){
              if(prepared.get(s.story_hash)===request){
                if(previous)prepared.set(s.story_hash,previous);
                else prepared.delete(s.story_hash);
              }
              return s;
            }
          }
          s.textFailed=!fullText;
          if(fullText)body=fullText;
          else{
            request.failures=failures+1;
            request.retryAt=failures<textRetryDelays.length?Date.now()+textRetryDelays[failures]:Infinity;
          }
        }
        if(manual&&needsText&&!s.textFailed)rememberFeedTextMode(s,'full');
        s.body=body;s.offlineReady=!s.textFailed;s.offlineImages=offlineImageUrls(s);
        if(archiveHtml)applyArchivedPageMedia(s,archiveHtml,{checkHeadline:true});
        syncPreparedStory(s);
        const image=newsletterBody(s)||kind?null:articleCover(s);if(image&&/^https?:/.test(image)){const img=new Image();img.src=image;}
        return s;
      }finally{
        if(fetchingText){
          request.fetchingText=false;
          refreshFullTextButtons(s.story_hash);
        }
        preparing--;
        if(!preparing)window.dispatchEvent(new Event('fieldnotes:idle'));
      }
    })();
    request.storyContent=s.story_content;request.storyPermalink=s.story_permalink;request.archiveTried=Boolean(previous?.archiveTried);request.wantsText=needsText;
    request.fetchingText=fetchingText;
    if(prepared.size>=40){
      const activeHashes=new Set(stories.map(item=>item.story_hash));
      for(const [hash,entry] of prepared)if(!activeHashes.has(hash)&&!entry.fetchingText){prepared.delete(hash);if(prepared.size<40)break;}
    }
    prepared.set(s.story_hash,request);
    if(fetchingText)refreshFullTextButtons(s.story_hash);
  }
  return request.then(result=>{
    if(result&&result!==s&&result.body!==undefined){copyPreparedFields(s,result);syncPreparedStory(s);}
    if(manual&&!s.textFailed&&extractedText(s.body,s.story_content??''))rememberFeedTextMode(s,'full');
    return s;
  });
}
function updateReadingTime(body){
  const badge=readingBadges.get(body);if(!badge)return;
  badge.textContent=readingTimeLabel(body.textContent);badge.hidden=!badge.textContent;
  badge.setAttribute('aria-label','Estimated reading time: '+badge.textContent);
  if(resumeBannerHash!==null&&content.contains(body))updateResumeProgress();
}
function captionKey(text){return text.normalize('NFKC').replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/\s+/g,' ').trim();}
function removeDuplicateComicCaption(fragment,text){
  const key=captionKey(text),inlineText=Array.from(fragment.childNodes||[]).filter(node=>node.nodeType===3);
  for(const node of [...(fragment.querySelectorAll?.('p,figcaption')||[]),...inlineText]){
    const caption=node.textContent.match(/^\s*alt[\s-]+text\s*:\s*([\s\S]+)$/i);
    if(caption&&captionKey(caption[1])===key)node.remove();
  }
}
function storyBodyState(story){
  if(isBookmarkStory(story))return {post:null,kind:'',html:story.body||story.story_content,checked:Boolean(story.articleReady||story.textFailed),view:null,headline:null,coverKey:''};
  const post=linkPost(story);
  const kind=shortPostKind(story,feeds[story.story_feed_id]);
  const view=newsletterView(story),headline=post?null:(story.publisherHeadline||publisherHeadlines.get(story)||null);
  const leadImage=story.leadImageVerified?story.leadImage:'';
  const coverKey=post||kind||view?'':articleImageKey(articleCover(story));
  return {post,kind,html:post?story.story_content:storyBodyHtml(story,kind),checked:post&&Boolean(story.linkedTextChecked||story.textFailed),view,headline,coverKey,
    leadImage:!post&&!kind&&!view&&!isSubstackStory(story)&&leadImage&&!isGeneratedArticleImage(leadImage)&&
      !isStoryAuthorPortraitUrl(story,leadImage)?leadImage:undefined};
}

function bodyChanged(body,story){
  const before=renderedBodies.get(body),after=storyBodyState(story);
  return !before||before.post!==after.post||before.html!==after.html||before.checked!==after.checked||before.view!==after.view||before.kind!==after.kind||
    before.headline?.url!==after.headline?.url||before.headline?.title!==after.headline?.title||before.leadImage!==after.leadImage||before.coverKey!==after.coverKey;
}
function storyTitleLink(title,url){
  if(!url)return document.createTextNode(title);
  const link=document.createElement('a');
  link.href=url;link.target='_self';link.rel='noopener noreferrer';link.textContent=title;
  return link;
}
function removeLeadingPublicationDate(doc,story){
  const published=publicationDate(story);
  if(!published)return;
  const leading=parent=>Array.from(parent.childNodes||[]).find(node=>
    (node.nodeType===3&&node.textContent.trim())||
    (node.nodeType===1&&(node.textContent.trim()||node.matches('img,figure,hr')||node.querySelector('img,figure,hr'))));
  let block=leading(doc.body);
  while(block?.matches?.('article,header,main,section,div'))block=leading(block);
  if(!block?.matches?.('p,time,span')||block.querySelector('a,img,hr'))return;
  const label=navigationText(block);
  const time=block.matches('time[datetime]')?block:block.querySelector('time[datetime]');
  if(time&&navigationText(time)===label&&Math.floor(Date.parse(time.getAttribute('datetime'))/60000)===Math.floor(+published/60000)){
    block.remove();return;
  }
  // Extractors can flatten a publisher's time element to a plain paragraph.
  // Match only a standalone opening date that the card already displays.
  for(const timeZone of [undefined,'UTC']){
    for(const month of ['long','short']){
      if(label===published.toLocaleDateString('en-US',{month,day:'numeric',year:'numeric',timeZone})){block.remove();return;}
    }
  }
}
function removeLeadingDuplicateTitle(doc,story){
  const rawTitle=decodeStoryTitle(story?.story_title||'',document).trim();
  if(!rawTitle)return;
  const feedTitle=(feeds[story?.story_feed_id]?.feed_title||story?.publisher||'').trim();
  const norm=value=>String(value||'')
    .replace(/[\u2018\u2019]/g,"'")
    .replace(/[\u201c\u201d]/g,'"')
    .replace(/[\u2010-\u2015—–-]+/g,'-')
    .replace(/\s+/g,' ')
    .trim()
    .toLowerCase();
  const stripSuffix=value=>{
    if(!feedTitle)return value;
    const suffix=norm(feedTitle);
    for(const sep of [' | ',' - ',' · ',' : ']){
      if(value.endsWith(sep+suffix))return value.slice(0,-(sep.length+suffix.length)).trim();
    }
    return value;
  };
  const target=stripSuffix(norm(rawTitle));
  if(!target)return;
  const permalink=webUrl(story?.story_permalink);
  const isDuplicateHeading=heading=>{
    if(!heading?.matches?.('h1,h2')||heading.querySelector?.('img'))return false;
    const links=Array.from(heading.querySelectorAll?.('a[href]')||[]);
    if(links.length){
      const selfOnly=permalink&&links.every(a=>{
        const u=webUrl(a.getAttribute('href'),permalink.href);
        return u&&u.origin===permalink.origin&&u.pathname.replace(/\/+$/,'')===permalink.pathname.replace(/\/+$/,'');
      });
      if(!selfOnly)return false;
    }
    const text=stripSuffix(norm(heading.textContent||''));
    return Boolean(text&&text===target);
  };
  const children=Array.from(doc.body?.children||[]);
  for(const child of children){
    if(doc.body?.contains&&!doc.body.contains(child))continue;
    if(isDuplicateHeading(child)){child.remove();return;}
    if(child.matches?.('header,article,section,div')){
      const inner=Array.from(child.querySelectorAll?.('h1,h2')||[]).find(isDuplicateHeading);
      if(inner){
        inner.remove();
        if(!child.textContent.trim()&&!child.querySelector?.('img,figure,video,iframe'))child.remove();
        return;
      }
    }
    if(child.matches?.('p')&&!child.querySelector?.('img')&&(child.textContent||'').trim().length>360)break;
  }
}
function trimLexOnTechPage(doc,base){
  const url=webUrl(base);
  if(!url||!['lexontech.org','www.lexontech.org'].includes(url.hostname))return;
  const body=doc.body;
  for(const node of body.querySelectorAll?.('.article-head,.article-foot,.inline-app,.member-promo,.zoom-hint,.prevnext')||[])node.remove();
  for(const block of body.querySelectorAll?.('p')||[]){
    if(/^Share or say hello:/i.test(navigationText(block))&&block.querySelector('a[href]'))block.remove();
  }
  for(const block of Array.from(body.querySelectorAll?.('p,div')||[]).reverse()){
    if(!body.contains(block)||!/^Lex on Tech is supported by memberships\.(?: Learn more\.?)?$/i.test(navigationText(block)))continue;
    const tags=block.previousElementSibling;
    const links=Array.from(tags?.querySelectorAll('a[href]')||[]);
    if(links.length&&links.every(link=>{
      const target=webUrl(link.getAttribute('href'),base);
      return target?.origin===url.origin&&target.pathname.startsWith('/tag/');
    })&&navigationText(tags).replace(/[•·|\s]/g,'')===links.map(navigationText).join('').replace(/\s/g,''))tags.remove();
    block.remove();
  }
}
function appendArticleContinuation(doc,feed){
  if(!doc.createRange||!closingReadingPrompt(feedText(feed||'')))return;
  const teaser=new DOMParser().parseFromString(feed,'text/html');
  const cue=Array.from(teaser.body.querySelectorAll('p,a')).reverse().find(node=>
    /^(?:continue reading|read (?:more|(?:the )?(?:full|entire) (?:article|story|post|review|piece|report|interview)))[\s.→»›…]*$/i.test(navigationText(node)));
  if(!cue)return;
  const cueBlock=cue.closest('p')||cue;
  if(navigationText(cueBlock)!==navigationText(cue))return;
  const teaserRange=teaser.createRange();
  teaserRange.selectNodeContents(teaser.body);teaserRange.setEndBefore(cueBlock);
  const prefix=teaserRange.cloneContents();
  const paragraphs=Array.from(prefix.querySelectorAll('p'));
  const last=paragraphs.at(-1);
  if(!last)return;
  const following=teaser.createRange();
  following.setStartAfter(last);following.setEndAfter(prefix.lastChild);
  const trailing=following.cloneContents();
  if(trailing.textContent.trim()||trailing.querySelector('img,figure,ul,ol,hr'))return;
  const key=node=>navigationText(node).replace(/[‘’]/g,"'").replace(/[“”]/g,'"');
  if(key(last).length<32)return;
  const extract=Array.from(doc.body.querySelectorAll('p'));
  const before=paragraphs.at(-2);
  const matches=extract.filter((node,index)=>key(node)===key(last)&&(!before||(index>0&&key(extract[index-1])===key(before))));
  if(matches.length!==1)return;
  const tail=doc.createRange();
  tail.selectNodeContents(doc.body);tail.setStartAfter(matches[0]);
  const continuation=tail.cloneContents();
  if(!continuation.textContent.trim()&&!continuation.querySelector('img'))return;
  doc.body.replaceChildren(prefix,continuation);
  return true;
}
function renderLinkedStory(body,story,state){
  const {post}=state;
  const previous=renderedBodies.get(body);
  let preview=previous?.preview;
  if(!preview||previous.post.sourceUrl!==post.sourceUrl||previous.post.targetUrl!==post.targetUrl){
    const primary=clean(story.story_content,post.sourceUrl,imageFeedInfo(story).descriptions,doc=>{
      removeLinkPostNavigation(doc,post);removeLeadingPublicationDate(doc,story);
    },undefined,undefined,undefined,undefined,[],storyFeedUrls(story));
    preview=storyTitleLink('',post.targetUrl);preview.dataset.linkedUrl=post.targetUrl;
    formatSourceLink(preview,decodeStoryTitle(story.story_title||'',document)||post.targetHost,post.targetHost);
    body.replaceChildren(preview,primary);
  }
  renderedBodies.set(body,{...state,preview});
}

function stitchAdjacentImages(fragment){
  let previous=null;
  const stitchContainers=new Set(['A','P','DIV','FIGURE','TABLE','TBODY','THEAD','TFOOT','TR','TD','TH','SECTION','SPAN','CENTER']);
  function mark(image,wrappers,edge,shared){
    image.classList.add(edge);
    for(const wrapper of wrappers)if(!shared.includes(wrapper)&&!wrapper.textContent.trim())wrapper.classList.add(edge);
  }
  function visit(root,wrappers){
    for(const node of root.childNodes||[]){
      if(node.nodeType===3){if(node.textContent.trim())previous=null;continue;}
      if(node.nodeType!==1)continue;
      if(node.classList.contains('article-lead')){previous=null;continue;}
      if(node.tagName==='IMG'&&node.hasAttribute('src')&&!node.classList.contains('article-image-small')){
        if(previous){
          mark(previous.node,previous.wrappers,'image-join-after',wrappers);
          mark(node,wrappers,'image-join-before',previous.wrappers);
        }
        previous={node,wrappers};
      }else if(node.tagName==='BR'){
        continue;
      }else if(stitchContainers.has(node.tagName)){
        if(node.childNodes?.length)visit(node,[...wrappers,node]);
      }else if(!node.textContent.trim()&&!node.querySelector?.('img,video,iframe,hr')){
        continue;
      }else previous=null;
    }
  }
  visit(fragment,[]);
}
function articleImageBlock(fragment,image){
  let block=image;
  while(block.parentNode!==fragment){
    block=block.parentNode;
    if(block?.tagName==='SPAN'&&block.classList?.contains('image-overlay-frame'))continue;
    if(!['A','P','FIGURE'].includes(block?.tagName))return null;
  }
  return block;
}
function promoteTrailingLead(fragment,image){
  if(!image||image.classList.contains('article-image-small')||comicAltText.has(image))return;
  // Move the complete image block so its link, caption and alt text travel with it.
  const block=articleImageBlock(fragment,image);
  if(!block)return;
  const caption=block.querySelector('figcaption,.article-caption')?.textContent.trim()||'';
  if(block.textContent.trim()!==caption)return;
  const spacing=node=>node&&(node.nodeName==='BR'||node.nodeType===3&&!node.textContent.trim()||
    node.nodeName==='P'&&!node.textContent.trim()&&!node.querySelector('img'));
  let first=fragment.firstChild;
  while(spacing(first))first=first.nextSibling;
  if(first===block)return;
  let next=block.nextSibling;
  while(spacing(next))next=next.nextSibling;
  const trailingCaption=next?.classList?.contains('article-caption')?next:null;
  for(let node=trailingCaption?trailingCaption.nextSibling:next;node;node=node.nextSibling){if(!spacing(node))return;}
  while(spacing(block.nextSibling))block.nextSibling.remove();
  while(spacing(trailingCaption?.nextSibling))trailingCaption.nextSibling.remove();
  while(spacing(block.previousSibling))block.previousSibling.remove();
  block.classList.add('article-lead');
  if(trailingCaption){
    const lead=document.createElement('div');lead.className='article-lead';
    block.classList.remove('article-lead');lead.append(block,trailingCaption);fragment.prepend(lead);
  }else fragment.prepend(block);
}
const storyInlineImages=new WeakMap();
function storyInlineImageKeys(story){
  if(!story||typeof story!=='object')return new Set();
  const cached=storyInlineImages.get(story);
  if(cached&&cached.content===story.story_content&&cached.body===story.body)return cached.keys;
  const keys=new Set();
  for(const html of [story.story_content,story.body]){
    if(typeof html!=='string'||!/<img\b/i.test(html))continue;
    try{
      const doc=new DOMParser().parseFromString(html,'text/html');
      for(const image of doc.querySelectorAll?.('img')||doc.body?.querySelectorAll?.('img')||[]){
        const value=image.getAttribute?.('src')||image.getAttribute?.('data-src')||image.getAttribute?.('data-original');
        const url=value&&webUrl(value,story.story_permalink),key=url&&articleImageKey(url.href);
        if(key)keys.add(key);
      }
    }catch{}
  }
  storyInlineImages.set(story,{content:story.story_content,body:story.body,keys});
  return keys;
}
const storyEffectiveImages=new WeakMap();
function storyEffectiveInlineImageKeys(story){
  if(!story||typeof story!=='object')return new Set();
  const kind=shortPostKind(story,feeds[story.story_feed_id]);
  const html=storyBodyHtml(story,kind);
  const cached=storyEffectiveImages.get(story);
  if(cached&&cached.html===html&&cached.permalink===story.story_permalink)return cached.keys;
  const keys=new Set();
  if(typeof html==='string'&&/<img\b/i.test(html)){
    try{
      const doc=new DOMParser().parseFromString(html,'text/html');
      for(const image of doc.querySelectorAll?.('img')||doc.body?.querySelectorAll?.('img')||[]){
        const value=image.getAttribute?.('src')||image.getAttribute?.('data-src')||image.getAttribute?.('data-original');
        const url=value&&webUrl(value,story.story_permalink),key=url&&articleImageKey(url.href);
        if(key)keys.add(key);
      }
    }catch{}
  }
  storyEffectiveImages.set(story,{html,permalink:story.story_permalink,keys});
  return keys;
}
function repeatedFeedCoverKeys(feedId){
  const repeated=new Set();
  if(!feedId)return repeated;
  const key=String(feedId),seenStories=new Set(),counts=new Map();
  const pool=[...stories,...(offline?.list?.()||[])];
  for(const item of pool){
    if(!item?.story_hash||String(item.story_feed_id)!==key||seenStories.has(item.story_hash))continue;
    seenStories.add(item.story_hash);
    if(!item.image_urls?.length)continue;
    const inline=storyInlineImageKeys(item),itemKeys=new Set();
    for(const url of item.image_urls){
      const k=articleImageKey(url);
      if(k&&!inline.has(k))itemKeys.add(k);
    }
    for(const k of itemKeys){
      const next=(counts.get(k)||0)+1;
      counts.set(k,next);
      if(next>=2)repeated.add(k);
    }
  }
  return repeated;
}
function isRejectedStoryCover(story,url){
  const key=articleImageKey(url);
  if(!key)return false;
  if(story?.rejectedCovers?.includes(key))return true;
  if(storyInlineImageKeys(story).has(key))return false;
  return repeatedFeedCoverKeys(story?.story_feed_id).has(key);
}
const storyCoverFallbacks=new WeakMap();
function resolvedStoryCover(story,rawUrl){
  if(!rawUrl)return rawUrl;
  const candidates=articleImageCandidates(rawUrl,story?.story_permalink,story?.secure_image_urls);
  if(!candidates.length)return rawUrl;
  if(candidates[1])storyCoverFallbacks.set(story,candidates[1]);
  else storyCoverFallbacks.delete(story);
  return candidates[0];
}
function articleCover(story){
  if(isSubstackStory(story))return;
  const authors=storyAuthorNames(story);
  const urls=story.image_urls?.filter(url=>!isGeneratedArticleImage(url)&&!isStoryAuthorPortraitUrl(story,url,authors)&&!isRejectedStoryCover(story,url));
  let best=urls?.[0],rendition=flickrImage(best);
  if(!rendition)return resolvedStoryCover(story,best);
  for(const url of urls.slice(1)){
    const candidate=flickrImage(url);
    if(candidate?.key===rendition.key&&candidate.size>rendition.size){best=url;rendition=candidate;}
  }
  return resolvedStoryCover(story,best);
}

function keepFlickrRenditions(fragment,coverUrl){
  const best=new Map(),cover=flickrImage(coverUrl);
  for(const image of fragment.querySelectorAll?.('img[src]')||[]){
    const rendition=flickrImage(image.src);
    if(!rendition)continue;
    const previous=best.get(rendition.key);
    if(!previous){best.set(rendition.key,{image,size:rendition.size,url:image.src});continue;}
    if(rendition.size>previous.size){previous.size=rendition.size;previous.url=image.src;}
    let parent=image.parentElement;
    image.remove();
    while(parent&&['A','P','FIGURE'].includes(parent.tagName)&&!parent.children.length&&!parent.textContent.trim()){
      const next=parent.parentElement;parent.remove();parent=next;
    }
  }
  const inline=cover&&best.get(cover.key);
  if(inline&&cover.size>inline.size)inline.url=coverUrl;
  for(const {image,url} of best.values()){
    if(image.src===url)continue;
    image.src=url;
    image.classList.remove('article-image-small');
    image.style.removeProperty('max-width');
    image.style.removeProperty('max-height');
  }
}
function renderStoryBody(body,story){
  renderedStories.set(body,story);
  quoteRenderTokens.set(body,{});
  const inPreview=Boolean(body?.classList?.contains?.('pre-triage-preview-body'));
  const state=storyBodyState(story);
  if(state.post){
    renderLinkedStory(body,story,state);updateReadingTime(body);
    if(content.contains(body)||inPreview)hydrateVideoLinks(body);
    return;
  }
  const base=story.story_permalink||location.href;
  const thumbnail=storyThumbnails.get(body);
  const edit=!state.view&&!state.kind&&!isBookmarkStory(story)?doc=>{
    trimLexOnTechPage(doc,base);
    const joined=state.html!==story.story_content&&appendArticleContinuation(doc,story.story_content);
    removeLeadingDuplicateTitle(doc,story);
    removeLeadingPublicationDate(doc,story);
    promoteOpeningCitation(doc,base);
    return joined;
  }:undefined;
  const newsletterLinks=Boolean(state.view)||isNewsletterSource(story,feeds[story.story_feed_id]);
  const fragment=clean(state.html,base,imageFeedInfo(story).descriptions,edit,state.view,story.secure_image_urls,state.kind,thumbnail?.url,storyAuthorNames(story),storyFeedUrls(story),newsletterLinks);
  const first=fragment.firstElementChild||fragment.children?.[0];
  if(state.headline&&first?.className!=='post-source-link'){
    const preview=storyTitleLink(state.headline.title,state.headline.url);
    formatSourceLink(preview,state.headline.title,publisherHost(webUrl(state.headline.url)));
    fragment.prepend(preview);
  }
  if(state.view)body.dataset.newsletterView=state.view;
  else delete body.dataset.newsletterView;
  const viewButton=newsletterButtons.get(body);
  if(viewButton){
    const htmlView=state.view==='html';
    const label=htmlView?'Switch sender to plain text':'Switch sender to HTML';
    const symbol=htmlView
      ?'<path d="M9 3H8a2 2 0 0 0-2 2v4a3 3 0 0 1-3 3 3 3 0 0 1 3 3v4a2 2 0 0 0 2 2h1M15 3h1a2 2 0 0 1 2 2v4a3 3 0 0 0 3 3 3 3 0 0 0-3 3v4a2 2 0 0 1-2 2h-1"/>'
      :'<path d="M12 3H8a5 5 0 0 0 0 10h4Z" fill="currentColor"/><path d="M12 3h9M12 3v18m4-18v18"/>';
    viewButton.innerHTML=`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${symbol}</svg>`;
    viewButton.setAttribute('aria-label',label);viewButton.title=label;
  }
  const isHeroImg=img=>Boolean(img&&!img.matches?.('.article-image-small,.article-image-social-icon,.post-video-thumbnail,.post-social-image'));
  const imgStem=src=>{
    const key=articleImageKey(src);
    if(!key)return '';
    const path=key.split('?')[0];
    return (path.split('/').pop()||'').replace(/\.[a-z0-9]+$/i,'').toLowerCase();
  };
  const leadingHeroBlocks=[];
  let leadingProse=0,leadingParagraphs=0;
  for(const child of Array.from(fragment.children||[])){
    if(child.matches?.('ul.article-tag-list,hr'))continue;
    const hero=child.matches?.('img')&&isHeroImg(child)?child:Array.from(child.querySelectorAll?.('img[src]')||[]).find(isHeroImg);
    if(hero){
      const nextSib=child.nextElementSibling;
      const sibCaption=Boolean(nextSib&&!nextSib.querySelector?.('img')&&/^(?:image|photo|credit|source|via)\b/i.test((nextSib.textContent||'').trim()));
      leadingHeroBlocks.push({block:child,img:hero,hasCaption:Boolean((child.matches?.('figure')&&child.querySelector?.('figcaption')?.textContent?.trim())||sibCaption)});
      if(leadingHeroBlocks.length>=2)break;
      continue;
    }
    const text=(child.textContent||'').replace(/\s+/g,' ').trim();
    if(!text)continue;
    if(child.matches?.('h1,h2,h3,time,ul,ol'))continue;
    if(text.length>=40)leadingParagraphs++;
    leadingProse+=text.length;
    if(leadingParagraphs>2||leadingProse>420)break;
  }
  if(leadingHeroBlocks.length>=2&&!leadingHeroBlocks[0].hasCaption&&leadingHeroBlocks[1].hasCaption){
    const k0=articleImageKey(leadingHeroBlocks[0].img.src),k1=articleImageKey(leadingHeroBlocks[1].img.src);
    const s0=imgStem(leadingHeroBlocks[0].img.src),s1=imgStem(leadingHeroBlocks[1].img.src);
    if((k0&&k0===k1)||(s0&&s0.length>=4&&s0===s1)){
      leadingHeroBlocks[0].block.remove();
      leadingHeroBlocks.shift();
    }
  }
  const images=Array.from(fragment.querySelectorAll?.('img[src]')||[]);
  const bodyStartsWithLeadImage=leadingHeroBlocks.length>0;
  if(thumbnail){
    const currentUrl=articleCover(story),currentKey=articleImageKey(currentUrl),currentStem=imgStem(currentUrl);
    const matchesCover=inline=>{
      if(articleImageKey(inline.src)===currentKey)return true;
      if(currentStem&&currentStem.length>=6&&imgStem(inline.src)===currentStem)return true;
      return false;
    };
    if(!currentKey||bodyStartsWithLeadImage||images.some(matchesCover)){
      thumbnail.image.hidden=true;
    }else if(thumbnail.url!==currentUrl){
      thumbnail.url=currentUrl;thumbnail.key=currentKey;
      delete thumbnail.image.dataset.fallbackTried;
      thumbnail.image.hidden=false;
      thumbnail.image.src=currentUrl;
    }else{
      thumbnail.image.hidden=isRejectedStoryCover(story,thumbnail.url)||images.some(matchesCover);
      if(!thumbnail.image.hidden&&!thumbnail.image.src)thumbnail.image.src=thumbnail.url;
    }
  }else if(state.leadImage&&!images.some(image=>!image.matches('.article-image-small,.post-video-thumbnail'))){
    const leadUrl=resolvedStoryCover(story,state.leadImage)||state.leadImage;
    const leadFallback=storyCoverFallbacks.get(story);
    const image=document.createElement('img');image.className='thumbnail';image.alt='';
    image.referrerPolicy='no-referrer';
    image.addEventListener('error',()=>{
      if(leadFallback&&leadFallback!==image.src&&image.dataset.fallbackTried!=='1'){
        image.dataset.fallbackTried='1';
        image.src=leadFallback;
        return;
      }
      image.hidden=true;
    });
    image.src=leadUrl;makeArticleImage(image);
    fragment.prepend(image);
  }
  const title=decodeStoryTitle(story.story_title||'',document);
  for(const image of images){
    const text=comicAltText.get(image)?.find(value=>value&&value!==title);
    if(!text)continue;
    removeDuplicateComicCaption(fragment,text);
    const caption=document.createElement('span');caption.className='comic-alt';caption.textContent='Alt text: '+text;
    (image.closest('a')||image).after(caption);
  }
  if(state.kind==='bluesky-post'&&/\[contains quote post or other embedded content\]/i.test(story.story_title||'')&&
    !fragment.querySelector?.('[data-social-embed="true"][data-provider="bluesky"]')){
    const dest=mediaDestination(base);
    if(dest?.social?.provider==='bluesky'){
      const cardData={...dest.social,url:dest.url,author:dest.social.author||socialProviders.bluesky.name,description:'',images:[],resolveEmbeddedOfParent:true};
      const node=document.createElement(shouldExpandSocial('bluesky')?'figure':'a');
      if(shouldExpandSocial('bluesky'))formatSocialCard(node,cardData);
      else formatCompactSocialLink(node,cardData);
      fragment.append(node);
    }
  }
  deactivateInlineVideos(body);
  body.replaceChildren(fragment);
  if(fullTextButtons.has(body)){
    state.fullTextDisplayed=!story.textFailed&&Boolean(extractedText(state.html,story.story_content??''));
    state.feedTextAvailable=hasFeedBody(story);
  }
  renderedBodies.set(body,state);updateReadingTime(body);
  if(isBookmarkStory(story)){
    if(!inPreview){
      syncStoryBookmarkMarker(body,story);
      if(content.contains(body)&&bookmarkBannerOfferHash===story.story_hash)maybeOfferBookmarkReturn(story,body);
    }
    updateBookmarkReaderTools(body.parentElement,story);
  }
  updateFullTextButton(body);
  if(content.contains(body)||inPreview){activateInlineVideos(body);hydrateVideoLinks(body);}
  else if(nextContent.contains(body)){activateInlineVideos(body);hydrateSocialEmbeds(body,{prefetch:true});}
  else{deactivateInlineVideos(body);hydrateSocialEmbeds(body,{cachedOnly:true});}
}
function activateInlineVideos(root){
  for(const video of root?.querySelectorAll?.('video.article-video[data-video-src]')||[]){
    const src=video.dataset?.videoSrc;
    if(!src)continue;
    if(video.getAttribute('src')!==src){
      video.preload='metadata';
      video.setAttribute('src',src);
    }
  }
}
function deactivateInlineVideos(root){
  for(const video of root?.querySelectorAll?.('video.article-video')||[]){
    try{video.pause?.();}catch{}
    if(video.hasAttribute?.('src')){
      video.removeAttribute('src');
      video.preload='none';
      try{video.load?.();}catch{}
    }
  }
}
function fillStoryByline(meta,byline,story){
  const feed=feeds[story.story_feed_id]||{},author=articleAuthor(story,feed);
  const title=feed.feed_title||(story.source==='instapaper'?(story.publisher||''):(story.publisher||'NewsBlur')),homepage=feedHomepage(feed);
  const sender=newsletterSenderAddress(story,feed);
  meta.dataset.byline=[author,title].filter(Boolean).join(storyDetailsSeparator);
  if(sender){
    const link=document.createElement('a');link.className='feed-homepage';link.href='#newsletter-sender';link.target='_self';link.dataset.newsletterSender=sender;link.setAttribute('role','button');link.setAttribute('aria-haspopup','dialog');link.setAttribute('aria-expanded','false');link.textContent=title;
    byline.replaceChildren(...(author?[document.createTextNode(author+storyDetailsSeparator),link]:[link]));
  }else if(homepage){
    const link=document.createElement('a');link.className='feed-homepage';link.href=homepage;link.target='_self';link.rel='noopener noreferrer';link.textContent=title;
    byline.replaceChildren(...(author?[document.createTextNode(author+storyDetailsSeparator),link]:[link]));
  }else byline.textContent=meta.dataset.byline;
}
function refreshStoryByline(target,story){
  const meta=Array.from(target.children).find(node=>node.className==='meta');
  const byline=meta?.children[0];
  if(byline?.className==='feed-byline')fillStoryByline(meta,byline,story);
}
function updateFullTextButton(body){
  const button=fullTextButtons.get(body);
  if(!button)return;
  const hash=button.dataset.fetchFullText,rendered=renderedBodies.get(body);
  const feedOnly=rendered?.feedTextAvailable&&feedTextModes.get(button.dataset.feedId)==='feed';
  const loading=Boolean(prepared.get(hash)?.fetchingText)&&(!feedOnly||manualFullText.has(hash));
  const displayed=Boolean(rendered?.fullTextDisplayed);
  const state=loading?'loading':displayed?'displayed':'available';
  if(button.dataset.fullTextState===state)return;
  button.dataset.fullTextState=state;
  const label=loading?'Fetching full text…':displayed?(rendered.feedTextAvailable?'Show feed text':'Full text displayed'):'Fetch full text for this feed';
  const glyph=displayed?'M14 18l2.5 2.5 5-5':'M18 14v8m-4-4h8';
  button.innerHTML=`<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${loading
    ?'<circle class="full-text-fetch-track" cx="12" cy="12" r="9"/><circle class="full-text-fetch-arc" cx="12" cy="12" r="9" pathLength="100" stroke-dasharray="80 20"/>'
    :`<path d="M3 4h18M3 9h18M3 14h9M3 19h7"/><path d="${glyph}"/>`}</svg>`;
  button.title=label;button.setAttribute('aria-label',label);button.setAttribute('aria-busy',String(loading));
  button.disabled=loading||displayed&&!rendered.feedTextAvailable;
}
function refreshFullTextButtons(hash){
  for(const target of [content,nextContent]){
    const body=Array.from(target.children).find(child=>child.className==='body');
    if(fullTextButtons.get(body)?.dataset.fetchFullText===hash)updateFullTextButton(body);
  }
}
async function toggleStoryFullText(button,body,story){
  if(stories[0]?.story_hash!==story?.story_hash||!content.contains(button)||busy||gestureActive||appUpdating||manualFullText.has(story.story_hash))return;
  story=stories[0];
  hydrateFromOffline(story);
  if(renderedBodies.get(body)?.fullTextDisplayed){
    if(!hasFeedBody(story))return;
    rememberFeedTextMode(story,'feed');
    refreshFeedTextViews(story);
    scheduleTextRetry();
    readerStatus('Showing feed text.',true);
    return;
  }
  const cached=!story.textFailed&&extractedText(stripExtractedConsent(story.body),story.story_content??'');
  if(!navigator.onLine&&!cached){readerStatus('Reconnect to fetch full text.');return;}
  manualFullText.add(story.story_hash);
  try{
    if(cached)rememberFeedTextMode(story,'full');
    else await prepare(story,{manual:true});
    refreshFeedTextViews(story);
    if(stories[0]===story&&content.contains(body))loadArticleLead(story,body);
    if(stories[0]===story){
      const loaded=!story.textFailed&&Boolean(extractedText(story.body,story.story_content??''));
      readerStatus(loaded?'Full text loaded.':'No additional text found. The feed version is still available.',loaded);
    }
  }catch(error){
    if(stories[0]===story)readerStatus(error.message||'Could not fetch full text. Try again.');
  }finally{
    manualFullText.delete(story.story_hash);
  }
}
function refreshFeedTextViews(story){
  if(stories[0]===story){
    const node=Array.from(content.children).find(child=>child.className==='body');
    if(node&&bodyChanged(node,story)){pendingBody={story,node};flushPreparedBody();}
    else if(node)hydrateVideoLinks(node);
  }
  const next=stories[1],nextBody=Array.from(nextContent.children).find(child=>child.className==='body');
  if(!next||!nextBody||String(next.story_feed_id)!==String(story.story_feed_id))return;
  if(bodyChanged(nextBody,next))renderStoryBody(nextBody,next);
  else updateFullTextButton(nextBody);
  if(feedTextMode(story)==='full')refreshNextBody(next,nextBody);
}
const feedActions=[
  {key:'editFeed',dialog:'editFeed',label:'Edit feed title',path:'M3.5 7.5l4-4L18 14l2.5 6.5L14 18zm3 3 4-4M14 18l4-4'},
  {key:'moveFeed',dialog:'moveFeed',label:'Move feed',path:'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'},
  {key:'trainStory',dialog:'training',label:'Train from story',path:'M12 3H6a2 2 0 0 0-2 2v4h1a2 2 0 0 1 0 4H4v5a2 2 0 0 0 2 2h4v-1a2 2 0 0 1 4 0v1h4a2 2 0 0 0 2-2v-5h-1a2 2 0 0 1 0-4h1V5a2 2 0 0 0-2-2h-2v1a2 2 0 0 1-4 0z'}
];
function storyFeedControls(story,body){
  const control=document.createElement('span');control.className='train-story-control';
  const canFetch=!demo&&!isNewsletter(story,feeds[story.story_feed_id])&&!shortPostKind(story,feeds[story.story_feed_id])&&
    !linkPost(story)&&!imageFeedInfo(story).preferred;
  const actions=canFetch?[...feedActions,{key:'fetchFullText'}]:feedActions;
  for(const {key,dialog,label,path} of actions){
    const separator=document.createElement('span');separator.textContent=storyDetailsSeparator;separator.setAttribute('aria-hidden','true');
    const button=document.createElement('button');button.type='button';button.className='story-feed-button';button.dataset[key]=story.story_hash;
    if(dialog){
      button.setAttribute('aria-label',label);button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls',dialog);
      button.innerHTML=`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
    }else{
      button.dataset.feedId=String(story.story_feed_id);
      fullTextButtons.set(body,button);
      button.onclick=()=>toggleStoryFullText(button,body,story);
    }
    control.append(separator,button);
  }
  return control;
}
function fillStory(target,s){
  const feed=feeds[s.story_feed_id]||{},post=linkPost(s),linkUrl=post?.sourceUrl||articleUrl(s,feed);
  const kind=shortPostKind(s,feed);
  const storyTitle=kind==='bluesky-post'||(kind&&!s.story_title)?shortPostTitle(s):decodeStoryTitle(s.story_title||'',document);
  const h=document.createElement('h1');h.className='article-title';
  const body=document.createElement('div');body.className='body';
  h.append(storyTitleLink(storyTitle,linkUrl));
  if(newsletterView(s)){
    const button=document.createElement('button');button.type='button';button.className='newsletter-view-button';
    button.onclick=()=>{
      if(stories[0]!==s||busy)return;
      senderViews.set(String(s.story_feed_id),newsletterView(s)==='html'?'plain':'html');
      try{deviceStorage.setItem(newsletterSenderKey,JSON.stringify(Object.fromEntries(senderViews)));}catch{/* Apply for this session. */}
      refreshNewsletterView();
    };
    newsletterButtons.set(body,button);h.dataset.newsletterTitle='';h.append(button);
  }
  target.append(h);
  const reading=document.createElement('span');reading.className='reading-time';
  const m=document.createElement('div');m.className='meta';
  const byline=document.createElement('span');byline.className='feed-byline';fillStoryByline(m,byline,s);m.append(byline);
  if(!isBookmarkStory(s))m.append(storyFeedControls(s,body));
  const details=document.createElement('div');
  details.className='publication-row';
  const published=publicationDate(s);
  if(published){
    const time=document.createElement('time');
    time.dateTime=published.toISOString();
    time.textContent=publicationLabel(s);
    details.append(time);
  }
  details.append(reading);
  m.append(details);
  target.append(m);
  const url=articleCover(s),key=articleImageKey(url);
  if(key&&!post&&!kind&&!newsletterView(s)){
    const image=document.createElement('img');image.className='thumbnail';
    image.alt=imageFeedInfo(s).descriptions?.get(key)||'';
    if(image.alt)image.title=image.alt;
    image.referrerPolicy='no-referrer';
    const coverFallback=storyCoverFallbacks.get(s);
    image.addEventListener('error',()=>{
      if(coverFallback&&image.dataset.fallbackTried!=='1'){
        image.dataset.fallbackTried='1';
        image.src=coverFallback;
        return;
      }
      image.hidden=true;
    });
    makeArticleImage(image);
    storyThumbnails.set(body,{image,url,key});target.append(image);
  }
  readingBadges.set(body,reading);renderStoryBody(body,s);target.append(body);if(isBookmarkStory(s))raindropReaderTools(target,s);return body;
}
function renderNext(){
  const next=stories[1];
  nextCard.hidden=!next;
  if(!next){previewStory=null;nextContent.replaceChildren();return;}
  if(previewStory!==next){
    previewStory=next;nextContent.replaceChildren();nextContent.style.transform='';const body=fillStory(nextContent,next);
    hydrateSocialEmbeds(body,{prefetch:true});
    refreshNextBody(next,body);
  }
  nextPaper.style.transform=paperTransform(deckLayout(deckTurn+1).top,paperHeight);
}
function refreshNextBody(next,body){
  Promise.all([prepare(next),discoverPublisherHeadline(next)]).then(()=>{
    if(previewStory===next&&stories[1]===next){
      refreshStoryByline(nextContent,next);
      if(bodyChanged(body,next))renderStoryBody(body,next);
      loadArticleLead(next,body);
    }
    scheduleTextRetry();
  });
}
function alignNext(rect=card.getBoundingClientRect()){
  // Keep the next article's beginning in view even halfway down a long story.
  // Read layout once at gesture start, never in the animation-frame loop.
  nextContent.style.transform=`translate3d(0,${Math.max(0,-rect.top+16)}px,0)`;
}
function flushPreparedBody(){
  if(!pendingBody||busy||gestureActive)return;
  const {story,node}=pendingBody;pendingBody=null;
  if(stories[0]!==story||!Array.from(content.children).includes(node))return;
  const y=window.scrollY;
  if(!renderedBodies.get(node)?.post)closeFootnote();
  renderStoryBody(node,story);scrollReaderTo(y);applyReadingScroll();
  if(checkpointStory?.story_hash===story.story_hash)checkpointReadingPosition();
}
function watchPreparedBody(s){
  const node=Array.from(content.children).find(child=>child.className==='body');
  if(node)hydrateVideoLinks(node);
  Promise.all([prepare(s),discoverPublisherHeadline(s)]).then(()=>{
    if(stories[0]===s){
      refreshStoryByline(content,s);
      if(node&&bodyChanged(node,s)){pendingBody={story:s,node};flushPreparedBody();}
      if(node)loadArticleLead(s,node);
    }
    scheduleTextRetry();
  });
}
function fetchArchivedPage(story){
  const hash=story?.story_hash;
  if(!hash)return Promise.resolve('');
  let task=archivedPageRequests.get(hash);
  if(task)return task;
  task=fetchArticles('article-page?'+new URLSearchParams({hash})).finally(()=>{
    if(archivedPageRequests.get(hash)===task)archivedPageRequests.delete(hash);
  });
  archivedPageRequests.set(hash,task);
  return task;
}
function applyArchivedPageMedia(story,html,{body=null,checkHeadline=false}={}){
  if(!story||typeof html!=='string'||!html.trim())return false;
  let changed=false;
  if(checkHeadline&&!story.publisherHeadlineChecked&&isPublisherHeadlineCandidate(story)){
    const headline=parsePublisherHeadline(html,story);
    story.publisherHeadline=headline;
    story.publisherHeadlineChecked=true;
    if(headline)publisherHeadlines.set(story,headline);
    changed=true;
  }
  const state=storyBodyState(story);
  if(state.post||state.kind||state.view||state.headline||isBookmarkStory(story)||!webUrl(story.story_permalink)||isSubstackStory(story)){
    if(changed)syncPreparedStory(story);
    return changed;
  }
  const authors=storyAuthorNames(story);
  const needsCoverCheck=storyNeedsCoverCheck(story,body);
  const needsLeadCheck=storyNeedsLeadCheck(story,body);
  if(!needsCoverCheck&&!needsLeadCheck){
    if(changed)syncPreparedStory(story);
    return changed;
  }
  const page=archivedPageImages(html,story.story_permalink,authors);
  if(needsCoverCheck){
    if(!page.hasContent){
      if(changed)syncPreparedStory(story);
      return changed;
    }
    const inlineKeys=storyEffectiveInlineImageKeys(story);
    const rejected=new Set(story.rejectedCovers||[]);
    for(const rawUrl of story.image_urls||[]){
      const key=articleImageKey(rawUrl);
      if(!key||inlineKeys.has(key))continue;
      if(!page.contentKeys.has(key)||page.portraits.has(key))rejected.add(key);
    }
    story.coverVerified=true;
    if(rejected.size)story.rejectedCovers=[...rejected];
    changed=true;
  }
  const wantsLead=storyNeedsLeadCheck(story,body);
  if(wantsLead||(page.hasContent&&!story.leadImageChecked&&!articleImageKey(articleCover(story)))){
    const url=page.hasContent&&wantsLead?archivedLeadImageFromPage(page,authors):'';
    if(url){
      story.leadImage=url;story.leadImageVerified=true;story.leadImageChecked=true;
      changed=true;
    }else if(page.hasContent){
      if(story.leadImage){delete story.leadImage;delete story.leadImageVerified;}
      story.leadImageChecked=true;
      changed=true;
    }else if(story.leadImage){
      delete story.leadImage;delete story.leadImageVerified;
      changed=true;
    }
  }
  if(changed){
    story.offlineImages=offlineImageUrls(story);
    syncPreparedStory(story);
  }
  return changed;
}
function loadArticleLead(story,body=null){
  if(!story||isBookmarkStory(story))return Promise.resolve(story);
  hydrateFromOffline(story);
  if(!canRetryText()||story.publisherHeadline||publisherHeadlines.has(story)||
    !webUrl(story.story_permalink)||isSubstackStory(story))return Promise.resolve(story);
  if(story.textFailed&&prepared.get(story.story_hash)?.retryAt!==Infinity)return Promise.resolve(story);
  const state=storyBodyState(story);
  if(state.post||state.kind||state.view)return Promise.resolve(story);
  const needsCoverCheck=storyNeedsCoverCheck(story,body);
  const needsLead=storyNeedsLeadCheck(story,body);
  if(!needsCoverCheck&&!needsLead)return Promise.resolve(story);
  const existing=articleLeadRequests.get(story.story_hash);
  if(existing&&existing.storyContent===story.story_content&&existing.storyPermalink===story.story_permalink)return existing.promise;
  const entry={storyContent:story.story_content,storyPermalink:story.story_permalink,failed:false,promise:null};
  entry.promise=fetchArchivedPage(story).then(html=>{
    applyArchivedPageMedia(story,html,{body});
    return story;
  }).catch(error=>{
    if(error.name==='AbortError'){
      if(articleLeadRequests.get(story.story_hash)===entry)articleLeadRequests.delete(story.story_hash);
    }else entry.failed=true;
    return story;
  });
  if(articleLeadRequests.size>=80){
    const activeHashes=new Set(stories.map(item=>item.story_hash));
    for(const hash of articleLeadRequests.keys())if(!activeHashes.has(hash)){articleLeadRequests.delete(hash);if(articleLeadRequests.size<80)break;}
  }
  articleLeadRequests.set(story.story_hash,entry);
  return entry.promise;
}
let resumeBannerSource=null,scrollBannerLastY=window.scrollY||0,scrollBannerUpDelta=0;
function storyBannerByline(story,meta){
  if(story){
    const feed=feeds[story.story_feed_id]||{};
    const author=articleAuthor(story,feed);
    const feedTitle=feed.feed_title||(story.source==='instapaper'?(story.publisher||''):(story.publisher||''));
    const built=[author,feedTitle].filter(Boolean).join(storyDetailsSeparator);
    if(built)return built;
  }
  return meta?.dataset?.byline||'';
}
function resetScrollBannerTracker(y=window.scrollY||0){
  scrollBannerLastY=Math.max(0,y);
  scrollBannerUpDelta=0;
}
function dismissResumeBanner(){
  if(resumeBannerHash===null)return;
  resumeBannerHash=null;
  resumeBannerSource=null;
  const banner=$('resumeBanner');
  banner.classList.remove('visible');
  banner.inert=true;
  banner.setAttribute('aria-hidden','true');
}
function showResumeBanner({source='return'}={}){
  const title=Array.from(content.children).find(node=>node.className==='article-title');
  const meta=Array.from(content.children).find(node=>node.className==='meta');
  if(!title||!meta)return;
  $('resumeBannerTitle').textContent=title.textContent;
  $('resumeBannerByline').textContent=storyBannerByline(stories[0],meta);
  const banner=$('resumeBanner');
  resumeBannerHash=card.dataset.storyHash;
  resumeBannerSource=source;
  banner.inert=false;
  banner.setAttribute('aria-hidden','false');
  banner.classList.add('visible');
  updateResumeProgress();
}
function handleResumeBannerScroll(){
  const y=Math.max(0,window.scrollY||0);
  const dy=y-scrollBannerLastY;
  scrollBannerLastY=y;
  if(busy||dragging||preTriageOverlay?.active||!stories.length||stage.hidden||$('settings').open||$('login').open||training.active||imageViewer.active||moveDialog.open||editFeedDialog.open){
    scrollBannerUpDelta=0;
    return;
  }
  if(!isTitleScrolledPast()){
    scrollBannerUpDelta=0;
    if(resumeBannerHash!==null)dismissResumeBanner();
    return;
  }
  if(dy<0){
    scrollBannerUpDelta+=-dy;
    if(resumeBannerHash===null&&scrollBannerUpDelta>=28){
      showResumeBanner({source:'scroll'});
    }else if(resumeBannerHash!==null){
      resumeBannerSource='scroll';
      updateResumeProgress();
    }
  }else if(dy>0){
    scrollBannerUpDelta=0;
    if(resumeBannerHash!==null&&dy>=8)dismissResumeBanner();
  }
}
window.addEventListener('scroll',handleResumeBannerScroll,{passive:true});
const coldTidyWindowMs=500;
function playColdTidy(){
  if(!coldTidyPending||!returnTidy||document.visibilityState==='hidden')return;
  if(coldTidyOpenedAt===null)coldTidyOpenedAt=Date.now();
  if(Date.now()-coldTidyOpenedAt>coldTidyWindowMs){coldTidyPending=false;return;}
  if(!card.dataset.storyHash||stories.length<=1)return;
  coldTidyPending=false;
  requestAnimationFrame(()=>{
    if(Date.now()-coldTidyOpenedAt>coldTidyWindowMs)return;
    returnTidy.play();
  });
}
function isTitleScrolledPast(){
  const title=Array.from(content.children).find(node=>node.className==='article-title');
  const titleBottom=title?.getBoundingClientRect?.().bottom;
  const inset=$('statusBarBackdrop')?.offsetHeight||0;
  return Number.isFinite(titleBottom)&&titleBottom<=inset;
}
function queueReadingScroll(y){
  pendingReadingScroll={hash:stories[0]?.story_hash,y};
  applyReadingScroll();
  resetScrollBannerTracker(window.scrollY||y||0);
  if(y>0&&isTitleScrolledPast())showResumeBanner({source:'return'});
}
function updateResumeProgress(){
  if(resumeBannerHash===null||resumeBannerHash!==card.dataset.storyHash)return;
  const body=Array.from(content.children).find(node=>node.className==='body');
  if(!body)return;
  const start=content.getBoundingClientRect().top;
  const viewportHeight=window.visualViewport?.height||window.innerHeight;
  const end=body.getBoundingClientRect().bottom-viewportHeight;
  const progress=end<=0?1:Math.max(0,Math.min(1,Math.max(0,-start)/Math.max(1,end-start)));
  $('resumeBannerProgress').value=Math.min(100,Math.round(progress*100));
  const totalMinutes=readingTimeMinutes(body.textContent);
  const label=readingProgressLabel(totalMinutes,progress);
  const progressText=$('resumeBannerReadProgress');
  if(progressText){
    progressText.textContent=label;
    progressText.hidden=!label;
  }
}
function applyReadingScroll(){
  const saved=pendingReadingScroll;
  if(saved){
    if(saved.hash===card.dataset.storyHash){
      scrollReaderTo(saved.y);
      resetScrollBannerTracker(window.scrollY||saved.y||0);
      if(saved.y>0&&resumeBannerHash!==saved.hash&&isTitleScrolledPast())showResumeBanner({source:'return'});
      if(Math.abs(window.scrollY-saved.y)<2)pendingReadingScroll=null;
    }else pendingReadingScroll=null;
  }
  updateResumeProgress();
}
// Retry after delayed images/extracted text grow the article, until the reader interacts.
let readingScrollFrame=0;
function scheduleReadingScroll(){
  if(readingScrollFrame||(!pendingReadingScroll&&resumeBannerHash===null))return;
  readingScrollFrame=requestAnimationFrame(()=>{readingScrollFrame=0;applyReadingScroll();});
}
content.addEventListener('load',scheduleReadingScroll,true);
if(typeof ResizeObserver!=='undefined')new ResizeObserver(scheduleReadingScroll).observe(content);
for(const type of ['touchstart','pointerdown','wheel','keydown','click','change']){
  window.addEventListener(type,event=>{
    // Keep the temporary resume banner intact during pre-triage so it remains visible
    // until the user actually scrolls/interacts with the article page underneath.
    if(preTriageOverlay?.active)return;
    pendingReadingScroll=null;
    // Keep the gear target available through a complete tap or keyboard activation,
    // and keep scroll-up banner visible while the user continues scrolling up.
    if(resumeBannerHash!==null&&($('settings').open||(type==='keydown'&&event.key==='Tab')||
      (type!=='wheel'&&event.composedPath().includes(resumeSettingsButton))||
      (resumeBannerSource==='scroll'&&(type==='touchstart'||type==='pointerdown'||type==='wheel'))))return;
    dismissResumeBanner();
    if(coldTidyPending)coldTidyPending=false;
    if(preTriageColdPending)preTriageColdPending=false;
    if(preTriageChecking)preTriageCheckToken++;
  },{capture:true,passive:true});
}
function render(restored=null){
  dismissShareRetry();
  closeFootnote();
  hideSelectionLink();
  hideNewsletterSenderPill();
  returnPositionToast.clear(false);
  bookmarkBanner.dismiss({animate:false});
  bookmarkBannerOfferHash=null;
  topScroll.reset(window.scrollY);
  resetScrollBannerTracker(window.scrollY);
  stories=stories.filter(s=>eligibleStory(s,feeds));
  if(!demo&&!navigator.onLine&&selected==='all'&&settings.favoriteFolder()){
    const favorite=favoriteFeedIds(),keep=(card.dataset.storyHash===stories[0]?.story_hash&&(window.scrollY>0||pendingReadingScroll?.y>0))||resumeScroll>0||Boolean(resume?.browserReturn);
    const cached=offline.list().filter(story=>eligibleStory(story,feeds));
    stories=prioritizeFolder(appendUnread(stories,cached,consumed,deferred,keep),favorite,keep,deferred);
  }
  if(resumeBannerHash!==stories[0]?.story_hash)dismissResumeBanner();
  pendingBody=null;content.replaceChildren();card.dataset.storyHash=stories[0]?.story_hash||'';dx=0;dy=0;pullDistance=0;dragAxis='horizontal';paint();updateRefresh();
  if(scopeRead()){applyDeck();finishScopeEntry(false);return;}
  $('read').disabled=$('share').disabled=busy||!stories.length;picker.disabled=busy;$('account').disabled=busy;
  if(!stories.length){
    const unread=scopeUnread();
    const state=appUpdating?{kind:'updating',title:'Updating app…',detail:'Installing the latest version. Articles will load automatically afterward.'}:emptyFeedState({refreshing:isRefreshing(),checked:isBookmarkScope()?scopeChecked:demo||scopeChecked,error:isBookmarkScope()?issue:demo?'':issue,unread});
    const h=document.createElement('h1');h.textContent=state.title;content.append(h);
    const message=document.createElement('p');message.className='refresh-copy';message.setAttribute('role','status');message.textContent=state.detail;content.append(message);
    if(!['refreshing','updating'].includes(state.kind)){const button=document.createElement('button');button.textContent=isRaindropScope()?'Sync collection':isInstapaperScope()?'Sync folder':demo?'Read samples again':'Refresh feed';button.onclick=()=>{if(isBookmarkScope()){sync();}else if(demo){consumed.clear();loadSamples();}else sync();};content.append(button);}
    applyDeck();
    if(!['refreshing','updating'].includes(state.kind))finishScopeEntry(false);
    return;
  }
  if(restored?.story===stories[0]&&restored.nodes.length){
    content.append(...restored.nodes);refreshStoryByline(content,restored.story);watchPreparedBody(restored.story);applyDeck();requestAnimationFrame(()=>{scrollReaderTo(restored.scrollY);checkpointReadingPosition();});prepare(stories[1]);return;
  }
  const s=stories[0];
  if(previewStory===s&&nextContent.children.length){content.append(...Array.from(nextContent.childNodes||nextContent.children));previewStory=null;}
  else if(pendingScopeEnter?.hash===s.story_hash&&pendingScopeEnter.nodes.length){content.append(...pendingScopeEnter.nodes);pendingScopeEnter.nodes=[];}
  else fillStory(content,s);
  watchPreparedBody(s);
  const end=document.createElement('div');end.id='articleEnd';end.className='article-end';
  end.innerHTML='<span class="pull-arrow" aria-hidden="true">↑</span><span id="pullHint">Pull up to mark as read and view next article</span>';
  content.append(end);applyDeck();finishScopeEntry();
  if(resumeScroll!==null){const y=resumeScroll;resumeScroll=null;queueReadingScroll(y);}
  else if(isBookmarkStory(s)&&readLaterBookmarks.has(s.story_hash)){
    bookmarkBannerOfferHash=s.story_hash;
    const body=Array.from(content.children).find(node=>node.className==='body');
    if(body){syncStoryBookmarkMarker(body,s);maybeOfferBookmarkReturn(s,body);}
  }
  if(!preTriageColdPending&&!preTriageChecking&&!preTriageOverlay?.active&&document.visibilityState!=='hidden'&&!$('settings')?.open&&!$('login')?.open){
    markStoryTriaged(s);
  }
  prepare(stories[1]);
  checkpointReadingPosition();
  playColdTidy();
}
let paintedDeckTurn=-1;
function applyDeck(){
  fitNewsletter(content.querySelector?.('.newsletter-email'));
  fitNewsletter(nextContent.querySelector?.('.newsletter-email'));
  const turnChanged=paintedDeckTurn!==deckTurn;
  paintedDeckTurn=deckTurn;
  deckPose=deckLayout(deckTurn);paperHeight=card.offsetHeight;
  paper.style.transition='none';
  paper.style.transform=paperTransform(deckPose.top,paperHeight);
  void paper.offsetWidth;
  paper.style.transition='';
  renderNext();updateRefresh();stage.dataset.depth=String(isRefreshing()&&!card.dataset.storyHash?4:Math.min(stories.length,4));
  const backLayers=stage.querySelectorAll('.back-paper');
  if(!turnChanged)backLayers.forEach(layer=>{layer.style.transition='none';});
  backLayers.forEach((layer,index)=>{layer.style.transform=paperTransform(deckPose.back[index],paperHeight);});
  if(!turnChanged&&backLayers.length){void backLayers[0].offsetWidth;backLayers.forEach(layer=>{layer.style.transition='';});}
}
function loadSamples(){
  for(const [id,feed] of Object.entries(feeds))feed.nt=sample.filter(s=>s.story_feed_id===id&&!consumed.has(s.story_hash)).length;
  options();
  const ids=selectedFeeds();stories=sample.filter(s=>(!ids.length||ids.includes(s.story_feed_id))&&!consumed.has(s.story_hash)).map(s=>({...s}));stories=prioritizeFolder(appendUnread([],stories,consumed,deferred),favoriteFeedIds(),false,deferred);
  options();render();
}
let refillSyncTimer=null,refillSyncToken=0;
function cancelRefillSync(){
  refillSyncToken++;
  if(refillSyncTimer!==null){clearTimeout(refillSyncTimer);refillSyncTimer=null;}
}
function scheduleRefillSync(){
  cancelRefillSync();
  const token=refillSyncToken;
  refillSyncTimer=setTimeout(()=>{
    if(token!==refillSyncToken)return;
    refillSyncTimer=null;
    if(!demo&&!appUpdating&&!busy&&!isBookmarkScope()&&navigator.onLine)sync();
  },1500);
}
async function sync({continuation=null,opening=false,reorder=false}={}){
  cancelRefillSync();
  if(isRaindropScope())return syncRaindrop();
  if(isInstapaperScope())return syncInstapaper();
  if(appUpdating)return false;
  if(unreadWrites.active||readWrites.active||pendingUnfollow||unfollowWrites.active){
    syncAgain=true;
    if(unreadWrites.failed||readWrites.failed||unfollowWrites.failed){
      issue=issue||(unreadWrites.failed?'Undo changes still need to save to NewsBlur. Retry in Settings.':readWrites.failed?'Marked read on this device, but NewsBlur has not saved it. Retry in Settings.':'Unfollowed locally, but NewsBlur has not saved it. Retry in Settings.');
      updateConnection();updateRefresh();if(!stories.length)render();
    }
    return false;
  }
  if(demo||!auth.hasSession())return false;
  if(!navigator.onLine){openingShuffle=false;updateOfflineStatus();scanningMore=false;syncAgain=false;issue='Offline · unread sync will retry when the connection returns.';updateConnection();updateRefresh();if(!stories.length)render();return false;}
  if(syncing&&!(opening&&syncController?.signal.aborted)){syncAgain=true;return syncTask;}
  const controller=new AbortController();syncController=controller;articleRequests.add(controller);
  const v=version;syncing=true;updateConnection();updateRefresh();
  if(!opening&&!card.dataset.storyHash&&!busy&&!dragging)render();
  function showOpeningPage(data,ids){
    if(v!==version||appUpdating||card.dataset.storyHash||busy||gestureActive)return;
    const first=scopeStart(offline.hydrate(data.stories||[]),ids);
    if(first.length){stories=first;render();}
  }
  syncTask=(async()=>{
    try{
      if(offline.pending)await flushOfflineWrites();if(v!==version||appUpdating)return false;
      const openingIds=opening&&(selected!=='all'||!settings.favoriteFolder())?selectedFeeds():[];
      const queuedBeforeOpening=opening?stories.map(story=>story.story_hash):null;
      let firstPageMatches=true;
      // The picker already knows which subscriptions belong to this stack.
      // Start the first stories request without waiting for the account metadata.
      const firstPage=openingIds.length?fetchScopePage(openingIds,1,controller.signal).then(data=>{
        if(firstPageMatches)showOpeningPage(data,openingIds);
        return {data};
      }).catch(error=>({error})):null;
      const metadata=await fetchArticles('feeds',controller.signal);if(v!==version)return false;
      applyNewsBlurMetadata(metadata);
      openingShuffle=false;
      if(stage.hidden&&!scopeRead()&&!card.dataset.storyHash&&!busy&&!gestureActive)render();else updateRefresh();
      if(resume&&selected!=='all'&&![...menu.folders,...menu.feeds].some(item=>item.value===selected)){selected='all';scopeFeeds=[];options();}
      const previous=stories[0]?.story_hash;
      const scope=selected,ids=selectedFeeds();
      const scopeIds=opening?new Set(ids):null;
      firstPageMatches=ids.length===openingIds.length&&openingIds.every(id=>scopeIds?.has(id));
      stories=stories.filter(s=>eligibleStory(s,feeds)&&(!scopeIds||scopeIds.has(String(s.story_feed_id))));
      if(previous&&previous!==stories[0]?.story_hash&&!busy&&!dragging){scrollReaderTo(0);render();}
      const known=new Set([...(queuedBeforeOpening||stories.map(s=>s.story_hash)),...consumed]);
      const revision=unreadRevision;
      let incoming=[],cacheComplete=false,exhausted=!ids.length,bulkSeed=null,readingFavorite=false;
      const favorite=unreadFavoriteFeeds(scope);
      if(favorite.length){
        const favoriteKey=JSON.stringify(favorite);
        const continued=continuation?.favoriteKey===favoriteKey&&continuation.revision===revision;
        const startPage=continued?(continuation.favoritePage||continuation.page||1):1;
        // Load the preferred folder first, but keep the rest of All Unread in
        // the same queue instead of treating the favorite as an exclusive scope.
        const result=await readVisibleWindow(page=>fetchScopePage(favorite,page,controller.signal),{startPage,known:consumed,target:12});
        if(v!==version||scope!==selected)return false;
        const priority=scopeStart(result.stories,favorite);
        const priorityHashes=new Set(priority.map(story=>story.story_hash));
        readingFavorite=true;
        const keep=keepOpenArticle();
        const preferredIds=new Set(favorite);
        stories=stories.filter((story,index)=>{
          if(keep&&index===0)return true;
          if(!preferredIds.has(String(story.story_feed_id)))return true;
          return startPage!==1||!result.exhausted||priorityHashes.has(story.story_hash);
        });

        const remainingIds=ids.filter(id=>!preferredIds.has(String(id)));
        const fetchRemaining=!continued||continuation.fetchNonFavorite===true;
        let remaining={stories:[],more:false,nextPage:1,exhausted:remainingIds.length===0};
        let remainingNeedsMore=false;
        if(remainingIds.length&&fetchRemaining){
          const remainingKnown=new Set([...known,...priorityHashes]);
          const remainingPage=continued?(continuation.nonFavoritePage||1):1;
          remaining=await readVisibleWindow(page=>fetchScopePage(remainingIds,page,controller.signal),
            {startPage:remainingPage,known:remainingKnown,target:4,scanToKnown:false});
          if(v!==version||scope!==selected)return false;
          const freshRemaining=remaining.stories.filter(story=>!remainingKnown.has(story.story_hash)&&
            Number(story.read_status)!==1&&eligibleStory(story,feeds)).length;
          remainingNeedsMore=remaining.more&&freshRemaining<4;
        }

        incoming=[...priority,...remaining.stories];
        exhausted=result.exhausted&&remaining.exhausted;
        const favoriteNeedsMore=result.more&&priority.length<12;
        if(favoriteNeedsMore||remainingNeedsMore){
          scanningMore=true;
          setTimeout(()=>{
            if(v!==version)return;
            scanningMore=false;
            sync({continuation:{
              favoriteKey,revision,
              favoritePage:favoriteNeedsMore?result.nextPage:1,
              fetchNonFavorite:remainingNeedsMore,
              nonFavoritePage:remainingNeedsMore?remaining.nextPage:1
            }});
          },2000);
        }else scanningMore=false;
      }
      if(ids.length&&!readingFavorite){
        const fetchPage=async page=>{
          if(v!==version)throw new Error('Selection changed.');
          let data;
          if(page===1&&firstPage&&firstPageMatches){const result=await firstPage;if(result.error)throw result.error;data=result.data;}
          else data=await fetchScopePage(ids,page,controller.signal);
          if(opening)showOpeningPage(data,ids);
          return data;
        };
        const cacheWindow=offline.enabled,regularPage=continuation?.favoriteKey?null:continuation;
        const result=cacheWindow?await collectOfflineWindow(fetchPage,{feeds,excluded:consumed,startPage:regularPage?.page||1,previous:regularPage?.previous||[]}):await readVisibleWindow(fetchPage,{startPage:regularPage?.page||1,known,target:4,scanToKnown:false});
        cacheComplete=cacheWindow&&result.complete;
        if(v!==version||scope!==selected)return false;
        incoming=cacheWindow?(result.buffered||result.stories):result.stories;
        exhausted=result.exhausted;
        if(cacheComplete)bulkSeed={previous:incoming,startPage:result.nextPage,revision};
        // Continue a sparse, hidden-heavy scan in a later task instead of treating
        // a safety budget as end-of-unread. Never mark excluded stories read.
        const noFresh=!incoming.some(s=>!known.has(s.story_hash)&&Number(s.read_status)!==1);
        if((cacheWindow&&!result.complete)||(!cacheWindow&&result.more&&noFresh)){scanningMore=true;setTimeout(()=>{if(v!==version)return;scanningMore=false;if(auth.hasSession()&&!demo)sync({continuation:{page:result.nextPage,...(cacheWindow?{previous:result.stories}:{})}});else if(!stories.length)render();},2000);}else scanningMore=false;

      }
      if(v!==version)return false;
      if(opening&&exhausted){
        const liveHashes=new Set(scopeStart(incoming,ids).map(story=>story.story_hash));
        stories=stories.filter(story=>liveHashes.has(story.story_hash)||((gestureActive||busy)&&story.story_hash===card.dataset.storyHash));
        const stillUnread=story=>!scopeIds.has(String(story.story_feed_id))||liveHashes.has(story.story_hash);
        allScopeStart=allScopeStart.filter(stillUnread);
        for(const [savedScope,start] of recentScopeStarts)recentScopeStarts.set(savedScope,start.filter(stillUnread));
        offline.dropMissing(scopeIds,liveHashes);
      }
      if(!ids.length)cacheComplete=true;
      if(offline.enabled&&selected==='all'&&cacheComplete){
        const complete=!offline.limit||((exhausted||scopeStart(incoming,ids).length>=offline.limit)&&
          (offline.limit===OFFLINE_LIMIT||revision===unreadRevision));
        const cached=offline.reconcile(incoming,{feeds,folders:rawFolders,excluded:consumed,complete});
        const byHash=new Map(cached.map(story=>[story.story_hash,story]));
        incoming=incoming.map(story=>byHash.get(story.story_hash)||story);
        if(complete)bulkSeed=null;
      }else if(offline.enabled){
        incoming=offline.hydrate(incoming);
      }
      if(!continuation)rememberScopeStart(scope,ids,incoming);
      const bookmark=resume;
      const replacingCache=offline.enabled&&cacheComplete&&initialReconcile;
      let current;
      if(bookmark?.authenticated){
        current=(replacingCache?incoming:[...stories,...incoming]).find(s=>s.story_hash===bookmark.hash);
        if(!current&&bookmark.hash){
          try{
            const result=await fetchArticles('story?hash='+encodeURIComponent(bookmark.hash),controller.signal);
            current=result.stories?.find(s=>s.story_hash===bookmark.hash);
            if(current&&offline.enabled)current=offline.hydrate([current])[0];
          }catch(error){
            if(error.name==='AbortError')return false;
            // A failed lookup cannot establish that the open article was read elsewhere.
            if(stories[0]?.story_hash===bookmark.hash)current=stories[0];
          }
        }
        if(v!==version)return false;
      }
      const visibleStory=stories[0];
      if(replacingCache&&bookmark?.positionRestored&&resume!==bookmark)initialReconcile=false;
      if(offline.enabled&&cacheComplete&&initialReconcile){
        const liveVisible=visibleStory&&card.dataset.storyHash===visibleStory.story_hash&&
          incoming.find(s=>s.story_hash===visibleStory.story_hash&&eligibleStory(s,feeds)&&Number(s.read_status)!==1);
        if(liveVisible)copyPreparedFields(visibleStory,liveVisible,{onlyMissing:true});
        if(!opening)stories=visibleStory&&(visibleStory.story_hash===trainingKeepHash||liveVisible)?[visibleStory]:[];
        initialReconcile=false;
      }
      trainingKeepHash=null;
      const preserve=card.dataset.storyHash===stories[0]?.story_hash&&(!reorder||keepOpenArticle());
      stories=initialFavoriteOrder(appendUnread(stories,incoming.filter(s=>eligibleStory(s,feeds)),consumed,deferred,preserve),scope,preserve&&keepOpenArticle());
      if((gestureActive||busy)&&previewStory&&stories.some(s=>s===previewStory)&&stories[0]!==previewStory){stories=[stories[0],previewStory,...stories.slice(1).filter(s=>s!==previewStory)];}
      lastSync=Date.now();issue='';scopeChecked=true;
      if(settings.preTriage?.()&&!preTriageStore.isSeeded())preTriageStore.seed(allKnownNewsBlurHashes());
      if(bookmark?.authenticated&&resume===bookmark){
        if(current&&!consumed.has(current.story_hash)&&eligibleStory(current,feeds)&&Number(current.read_status)!==1&&ids.includes(String(current.story_feed_id))){
          // Preserve the rendered article and its prepared body while fresh results arrive.
          if(visibleStory?.story_hash===current.story_hash)current=visibleStory;
          const startedReading=Boolean(bookmark.browserReturn||bookmark.scrollY>0||(visibleStory?.story_hash===current.story_hash&&(window.scrollY>0||pendingReadingScroll?.y>0)));
          stories=placeResumedStory(stories,current,{favoriteIds:favoriteFeedIds(scope),startedReading,deferred});
          resumeScroll=stories[0]?.story_hash===current.story_hash?(bookmark.positionRestored?null:bookmark.scrollY):null;
          deckTurn=Number.isInteger(bookmark.deckTurn)?bookmark.deckTurn:0;
        }else if(bookmark.hash)clearReadingPosition(deviceStorage);
        resume=null;
      }
      updateCount();applyDeck();
      if(!opening&&!card.dataset.storyHash&&stories.length&&!linkPost(stories[0])&&feedTextMode(stories[0])!=='full'&&
        !closingReadingPrompt(feedText(stories[0].story_content||'')))await prepare(stories[0]);
      if(v!==version)return false;
      // Background refresh must never replace the article DOM or its scroll state.
      if((!card.dataset.storyHash||card.dataset.storyHash!==stories[0]?.story_hash||resumeScroll!==null)&&!busy&&!gestureActive){if(resumeScroll===null)scrollReaderTo(0);render();}
      prepare(stories[1]);
      if(offline.enabled&&offline.limit){
        if(readingFavorite)fillOffline();
        else if(selected==='all'&&bulkSeed)fillOffline(bulkSeed);
        else if(selected!=='all'&&(!opening||(Number.isFinite(offline.limit)?offline.count<offline.limit:!offline.data().verifiedAt)))fillOffline();
        if(selected==='all'||!offlineScan)downloadOffline();
      }
      return true;
    }catch(error){if(v===version){scanningMore=false;openingShuffle=false;if(!(controller.signal.aborted&&!navigator.onLine)){noteIssue(error);readerStatus(issue);}}return false;}
    finally{
      articleRequests.delete(controller);
      if(syncController===controller){
        syncController=null;syncing=false;openingShuffle=false;if(!scanningMore&&!syncAgain){resumedLaunchHash=null;if(!resetShuffleHold)resetShuffling=false;}updateConnection();updateRefresh();window.dispatchEvent(new Event('fieldnotes:idle'));
        if(v===version&&!stories.length&&!busy&&!dragging)render();
        if(syncAgain)queueMicrotask(()=>{syncAgain=false;sync();});
      }
    }
  })();
  return syncTask;
}
function highlightAction(action,ready=false){
  for(const name of ['read','share']){const button=$(name),active=name===action&&ready;if(button.classList.contains('is-ready')!==active)button.classList.toggle('is-ready',active);}
}
let gestureCardRect=null,gestureEndRect=null,bubblePlacement='';
function setPivot(clientY,rect=card.getBoundingClientRect(),height=card.offsetHeight){
  paperHeight=height;
  card.style.transformOrigin=`50% ${pivotAt(clientY,rect.top,rect.height)}px`;
  horizontalAnchor=Math.max(80,Math.min(window.innerHeight-100,clientY-31));
  $('bubble').style.top=horizontalAnchor+'px';bubblePlacement='';
}
function requestNativeShare(story,fromDrag){
  if(typeof navigator.share!=='function')return Promise.reject(new Error('Native sharing is unavailable in this browser.'));
  const url=webUrl(currentArticleUrl(),location.href)?.href||'';
  if(!url)return Promise.reject(new Error('No article link is available to share.'));
  // Invoke Web Share synchronously inside the trusted release/click handler,
  // before any DOM mutations, so transient user activation stays intact on iOS.
  let request;
  try{request=navigator.share({url});}catch(error){request=Promise.reject(error);}
  return Promise.resolve(request).catch(error=>{
    if(fromDrag&&error.name==='NotAllowedError'){
      const retry=$('shareRetry');retry.dataset.storyHash=story.story_hash;
      retry.style.top=(horizontalAnchor+31)+'px';retry.hidden=false;
      throw new Error('Tap the share icon to open the share sheet.');
    }
    throw error;
  });
}
async function act(action,releaseDx=0,motion={}){
  if(busy||!stories.length)return;
  if(card.dataset.storyHash!==stories[0].story_hash){resetDrag();return;}
  const fromDrag=dragging||gestureActive,s=stories[0];
  const shareRequest=action==='share'?requestNativeShare(s,fromDrag):null;
  dismissShareRetry();
  const bucket=storyScore(s)>0?'ps':'nt';
  const undo=motion.showUndo===false?null:(fromDrag||action!=='defer'?{action,story:s,queue:stories.slice(),deferred:[...deferred],deckTurn,scrollY:window.scrollY,nodes:Array.from(content.childNodes||content.children),scope:selected,demo,bucket,bucketBefore:Number(feeds[s.story_feed_id]?.[bucket]||0)}:null);
  busy=true;let marking=false,tuck=null,departure=null,completedAction=false;
  if(frame){cancelAnimationFrame(frame);frame=0;}
  if(!dragging){const rect=card.getBoundingClientRect();setPivot(window.innerHeight/2,rect,card.offsetHeight);alignNext(rect);}
  gestureCardRect=gestureEndRect=null;
  gestureActive=false;dragging=false;dragAxis=['up','down'].includes(motion.axis)?motion.axis:'horizontal';pullDistance=dragAxis==='horizontal'?0:Math.abs(motion.dy);dy=(dragAxis==='down'?1:-1)*pullDistance;dx=releaseDx;paint();highlightAction(action,true);
  $('read').disabled=$('share').disabled=picker.disabled=$('account').disabled=true;
  const departureDy=dy;
  const startDeparture=()=>swipeAway(card,action,releaseDx,{width:window.innerWidth,height:window.innerHeight,axis:dragAxis,dy,reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches});
  try{
    if(action!=='share')departure=startDeparture();
    await commitAction(action,{
      defer:async()=>{
        await departure.finished;stories=initialFavoriteOrder(sendToBottom(stories,deferred,consumed),selected);deckTurn++;
        markStoryTriaged(s);
        if(resume?.hash===s.story_hash)resume=null;
        if(instapaperBrowserReturnHash===s.story_hash)instapaperBrowserReturnHash=null;
        if(loadReadingPosition(deviceStorage)?.browserReturn)clearReadingPosition(deviceStorage);
        scrollReaderTo(0);readerStatus(stories.length===1?'Only one unread card remains in this scope. Kept unread.':s.source==='raindrop'?'Sent to the bottom. Kept in your Raindrop collection.':s.source==='instapaper'?'Sent to the bottom. Kept in your Instapaper folder.':'Sent to the bottom. Kept unread in NewsBlur.',true);
      },
      share:async()=>{
        await shareRequest;
        departure=startDeparture();
      },
      mark:async()=>{
        if(motion.localOnly||s.ephemeralDebug)return;
        if(s.source==='raindrop'){if(!navigator.onLine)throw new Error('Connect to the internet to archive this bookmark. It was kept unread.');const archived=await raindropSettings.service.archive(s.raindropId);if(undo)undo.raindropArchive=archived;return;}
        if(s.source==='instapaper'){
          if(!navigator.onLine)throw new Error('Connect to the internet to archive this bookmark. It was kept unread.');
          const removed=await instapaperSettings.service.removeLocal(s.instapaperId);
          if(undo){undo.instapaperArchive=removed;pendingInstapaperArchive=undo;}
          else commitPendingInstapaperArchive({instapaperArchive:removed});
          return;
        }
        if(!demo){if(!eligibleStory(s,feeds))throw new Error('This story is now hidden or its site is muted. It was kept unread.');if(!navigator.onLine){marking=true;await offline.markRead(s,{hold:5000,queueWrite:true});marking=false;return;}readWrites.add(s.story_hash);offline.markRead(s,{hold:5000}).catch(()=>{});}
      },
      advance:async()=>{
        await departure.finished;departure.cancel();deckTurn++;consumed.add(s.story_hash);unreadRevision++;
        markStoryTriaged(s);
        if(isBookmarkStory(s)&&s.story_hash){
          const prevBookmark=readLaterBookmarks.get(s.story_hash);
          if(prevBookmark&&undo)undo.previousBookmark=prevBookmark;
          readLaterBookmarks.remove(s.story_hash);
        }
        // The previous card's scroll reset can finish after the next card renders.
        suppressReturnAfterRead=true;
        if(loadReadingPosition(deviceStorage)?.hash===s.story_hash)clearReadingPosition(deviceStorage);
        if(instapaperBrowserReturnHash===s.story_hash)instapaperBrowserReturnHash=null;
        if(resume?.hash===s.story_hash)resume=null;deferred.delete(s.story_hash);stories=stories.filter(item=>item.story_hash!==s.story_hash);prepared.delete(s.story_hash);
        const feed=feeds[s.story_feed_id],bucket=storyScore(s)>0?'ps':'nt';if(feed)feed[bucket]=Math.max(0,Number(feed[bucket]||0)-1);
        stories=initialFavoriteOrder(stories,selected);
        scrollReaderTo(0);options();if(!stories.length&&scopeUnread()===0)completedScope=selected;
        readerStatus(s.source==='raindrop'?(undo?.raindropArchive?.destination===-99?'Moved to Raindrop Trash.':'Moved to your chosen Raindrop collection.'):s.source==='instapaper'?(undo?'Marked read. Archiving in Instapaper after undo window.':'Archived in Instapaper.'):action==='share'?'Shared and marked read.':'Marked read.',true);
        if(s.source==='raindrop')raindropSettings.refresh();
        if(s.source==='instapaper')instapaperSettings.refresh();
      }
    });
    render();
    dx=dy=pullDistance=paintedCardY=0;dragAxis='horizontal';
    card.classList.remove('dragging','held');
    card.style.transition='none';card.style.transform='none';
    const bubble=$('bubble');if(bubble){bubble.style.opacity='0';bubble.classList.remove('ready');}
    departure.cancel();
    if(action==='defer'){
      const backPose=deckPose.back[stories.length>=4?2:0]||deckPose.back[0];
      const tuckStartY=paperHeight<window.innerHeight?Math.max(window.innerHeight,departureDy):Math.max(140,departureDy);
      tuck=tuckUnderDeck(stage,{height:paperHeight,dy:tuckStartY,targetTransform:paperTransform(backPose,paperHeight),reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches});
      await tuck.finished;
    }
    if(undo){undo.title=action==='defer'?'Sent to bottom of deck':action==='share'?'Shared & marked read':'Marked as read';undoToast.show(undo);if(!isBookmarkStory(s)&&!demo&&action!=='defer')offline.retainForUndo(s);}else if(motion.showUndo!==false)undoToast.clear();
    if(motion.refill!==false&&!isBookmarkStory(s)&&!demo){
      const lowDeck=stories.filter(item=>!deferred.has(item.story_hash)).length<10;
      if(action==='defer'){
        // Moving an unread card never drains offline storage. Fill a short
        // selection in the background only if it has unread stories beyond its buffer.
        if(lowDeck&&scopeUnread()>stories.length&&!syncing&&!syncAgain&&!scanningMore){cancelRefillSync();sync();}
      }else{
        const refillDownload=offline.enabled&&offline.limit>0&&Number.isFinite(offline.limit);
        const favoriteRefill=selected==='all'&&settings.favoriteFolder()&&lowDeck&&scopeUnread()>stories.length;
        if(favoriteRefill||lowDeck){cancelRefillSync();sync();}
        else if(refillDownload&&offline.count<offline.limit)scheduleRefillSync();
      }
    }
    completedAction=true;
  }catch(error){if(marking){unreadWrites.readFailed(s.story_hash);noteIssue(error);}readerStatus(error.name==='AbortError'?'Share cancelled. Kept unread.':error.message||'Sharing failed. Kept unread.',Boolean($('shareRetry').dataset.storyHash));}
  finally{tuck?.cancel();departure?.cancel();busy=false;resetDrag();checkpointReadingPosition();$('read').disabled=$('share').disabled=!stories.length;picker.disabled=$('account').disabled=false;if(s.source==='raindrop')raindropSettings.download?.();if(s.source==='instapaper')instapaperSettings.download?.();updateConnection();if(completedAction&&s.source==='instapaper'&&action!=='defer'&&newsBlurReadyOverInstapaper())switchFromInstapaperToNewsBlur({animate:true,animateExit:false});}
}
function dismissShareRetry(){
  const retry=$('shareRetry');
  if(!retry.dataset.storyHash)return;
  retry.hidden=true;delete retry.dataset.storyHash;
  if(status.textContent==='Tap the share icon to open the share sheet.')readerStatus('');
}
$('shareRetry').onclick=()=>{
  const match=stories[0]?.story_hash===$('shareRetry').dataset.storyHash;
  if(match)act('share');else dismissShareRetry();
};
function undoUnfollow(record){
  if(record.demo!==demo)throw new Error('This reading selection has changed.');
  if(pendingUnfollow===record)pendingUnfollow=null;
  record.committed=true;
  syncAgain=false;syncController?.abort();stopOfflineScan();++version;unreadRevision++;
  if(record.feedEntry!==undefined)feeds[record.feedId]=structuredClone(record.feedEntry);
  rawFolders=structuredClone(record.rawFolders);
  allScopeStart=record.allScopeStart.slice();
  recentScopeStarts.clear();
  selected=record.selected;scopeFeeds=record.scopeFeeds.slice();completedScope=null;
  consumed.clear();record.consumed.forEach(hash=>consumed.add(hash));
  deferred.clear();record.deferred.forEach(hash=>deferred.add(hash));
  suppressReturnAfterRead=false;
  stories=initialFavoriteOrder(record.stories.slice().filter(story=>eligibleStory(story,feeds)),selected,true);
  deckTurn=record.deckTurn;
  if(record.story){
    record.story.read_status=0;
    prepared.set(record.story.story_hash,Promise.resolve(record.story));
  }
  offline.reconcile(record.offlineStories||[],{feeds,folders:rawFolders,excluded:consumed,complete:false});
  options();render(record.story?record:null);resetDrag();updateConnection();
  readerStatus('Unfollow undone.',true);
}
function undoAction(record){
  if(record.type==='unfollow')return undoUnfollow(record);
  if(record.story.source==='raindrop')return undoRaindrop(record);
  if(record.story.source==='instapaper')return undoInstapaper(record);
  if(record.scope!==selected||record.demo!==demo)throw new Error('This reading selection has changed.');
  // Invalidate older refresh responses before restoring local state. No network
  // request or metadata refresh is allowed to delay the original reading DOM.
  ++version;
  if(record.action!=='defer'){
    unreadRevision++;
    const feed=feeds[record.story.story_feed_id];if(feed)feed[record.bucket]=record.bucketBefore;
  }
  record.story.read_status=0;
  suppressReturnAfterRead=false;
  const restored=restoreUndoQueue(record,stories,consumed);
  consumed.clear();restored.consumed.forEach(hash=>consumed.add(hash));deferred.clear();restored.deferred.forEach(hash=>deferred.add(hash));
  stories=initialFavoriteOrder(restored.stories.filter(story=>eligibleStory(story,feeds)),selected,true);deckTurn=record.deckTurn;prepared.set(record.story.story_hash,Promise.resolve(record.story));
  options();render(record);resetDrag();
  readerStatus('Action undone.',true);
  if(record.action!=='defer'&&!demo)offline.restore(record.story,{queueWrite:offline.enabled||!navigator.onLine}).catch(error=>noteIssue(error));
  if(record.action!=='defer'&&!demo&&navigator.onLine){unreadWrites.add(record.story.story_hash);readerStatus('Action undone · syncing with NewsBlur…',true);}
  else if(!demo)sync();
}

function paint(){
  frame=0;
  const moving=dragging||busy;
  const displaced=moving&&Boolean(dx||dy);
  stage.classList.toggle('engaged',displaced||busy);
  card.classList.toggle('held',displaced);
  const visual=cardFrame({axis:dragAxis,dx,dy,pose:deckPose.top,height:paperHeight});
  paintedCardY=moving&&dragAxis!=='horizontal'?dy:0;
  card.style.transform=moving?visual.card:'none';
  if(paper.style.transform!==visual.paper)paper.style.transform=visual.paper;
  const bubble=$('bubble'),action=dragAxis==='down'?'defer':dragAxis==='up'?'read':dx<0?'share':'read';
  const progress=Math.min((dragAxis!=='horizontal'?pullDistance:Math.abs(dx))/threshold,1);
  if(bubble.dataset.action!==action){const icon=(action==='defer'?$('deferIcon'):$(action).querySelector('svg'))?.cloneNode(true);if(icon){icon.removeAttribute('id');bubble.replaceChildren(icon);}bubble.dataset.action=action;}
  const place=dragAxis!=='horizontal'?`v:${pullAnchor}`:`h:${dx<0?'r':'l'}:${horizontalAnchor}`;
  if(bubblePlacement!==place){
    bubblePlacement=place;
    if(dragAxis!=='horizontal'){bubble.style.left='calc(50% - 31px)';bubble.style.right='auto';bubble.style.top=pullAnchor+'px';}
    else{bubble.style.left=dx<0?'auto':'16px';bubble.style.right=dx<0?'16px':'auto';bubble.style.top=horizontalAnchor+'px';}
  }
  bubble.style.opacity=String(progress);bubble.style.transform=`scale(${.55+progress*.45})`;bubble.classList.toggle('ready',progress===1);
  const hint=$('pullHint');
  if(hint){
    const pullReady=dragAxis==='up'&&progress===1;
    const label=pullReady?'Release to mark read and view next article':'Pull up to mark as read and view next article';
    if(hint.textContent!==label)hint.textContent=label;
    $('articleEnd').classList.toggle('ready',pullReady);
  }
  highlightAction(action,progress===1);
}
function resetDrag(){
  if(frame){cancelAnimationFrame(frame);frame=0;}
  gestureCardRect=gestureEndRect=null;
  gestureActive=false;dragging=false;dx=dy=pullDistance=0;dragAxis='horizontal';card.classList.remove('dragging','held');card.style.transition='transform 180ms ease-out';paint();
  if(card.dataset.storyHash&&card.dataset.storyHash!==(stories[0]?.story_hash||'')){scrollReaderTo(0);render();}
  if(!busy){flushPreparedBody();window.dispatchEvent(new Event('fieldnotes:idle'));}
}
function readerAtBottom(){
  const scroll=document.scrollingElement;
  if(!scroll)return true;
  const top=Math.max(scroll.scrollTop||0,window.scrollY||0);
  const viewport=Math.max(scroll.clientHeight||0,window.visualViewport?.height||0,window.innerHeight||0);
  // Tolerate iOS subpixel rounding, dynamic toolbars, and bottom safe-area inset while still rejecting mid-page scrolls.
  return scroll.scrollHeight-viewport-top<=24;
}
const cardSwipe=bindSwipe(card,{
  allowLinkStart:true,allowImageTap:true,onTap:activateArticleTarget,
  horizontalDistance:18,horizontalBias:1.65,
  canStart:({x})=>!imageViewer.active&&!edgeAwaitingTap&&!openingEdge(x,window.innerWidth)&&!busy&&!scopeEntryAnimation&&stories.length>0,
  canPullDown:()=>(document.scrollingElement?.scrollTop??window.scrollY)<=2&&
    atArticleTop((!dragging&&gestureCardRect)||card.getBoundingClientRect(),window.visualViewport?.height||window.innerHeight,paintedCardY),
  // The last touch move can be ahead of the animation frame at release.
  canPullUp:()=>readerAtBottom()&&atArticleEnd((!dragging&&gestureEndRect)||$('articleEnd')?.getBoundingClientRect(),window.visualViewport?.height||window.innerHeight,paintedCardY),
  onStart:({y})=>{
    gestureActive=true;
    if(frame){cancelAnimationFrame(frame);frame=0;}
    // Batch all layout reads before any style writes to avoid forced sync reflows.
    const rect=card.getBoundingClientRect(),height=card.offsetHeight,endRect=$('articleEnd')?.getBoundingClientRect()||null;
    gestureCardRect=rect;gestureEndRect=endRect;
    dx=dy=pullDistance=paintedCardY=0;dragAxis='horizontal';card.style.transition='none';card.style.transform='none';
    setPivot(y,rect,height);
    topAnchor=Math.max(80,Math.min(window.innerHeight-80,rect.top+30));
    pullAnchor=Math.max(80,Math.min(window.innerHeight-80,(endRect?.bottom||window.innerHeight)-62));
  },
  onMove:value=>{dx=value;paintCardDrag('horizontal');},
  onPull:distance=>{pullDistance=distance;dy=-distance;paintCardDrag('up');},
  onPullDown:distance=>{pullDistance=distance;dy=distance;pullAnchor=topAnchor;paintCardDrag('down');},
  onCancel:resetDrag,onRelease:act
});
function paintCardDrag(axis){
  if(!dragging){
    closeFootnote();
    hideSelectionLink();
    alignNext(gestureCardRect||card.getBoundingClientRect());
    gestureCardRect=gestureEndRect=null;
    dragging=true;
    card.classList.add('dragging');
  }
  dragAxis=axis;
  if(!frame)frame=requestAnimationFrame(paint);
}
function dismissEdgeOpen(){
  if(edgeOpenTimer!==null)clearTimeout(edgeOpenTimer);edgeOpenTimer=null;
  if(edgeAwaitingTap&&status.textContent==='Opening article. If nothing opens, tap the open icon.')readerStatus('');
  edgeAwaitingTap=false;edgeArticleUrl='';const hint=$('edgeOpenHint');hint.hidden=true;hint.tabIndex=-1;hint.setAttribute('aria-hidden','true');hint.classList.remove('ready','awaiting-tap');
}
function currentArticleUrl(){
  const story=stories[0];
  return story&&(linkPost(story)?.sourceUrl||articleUrl(story,feeds[story.story_feed_id]));
}
function articleUrlAt(y){
  const preview=content.querySelector('.post-source-link[data-linked-url]');
  if(preview){
    const bounds=preview.getBoundingClientRect();
    if(y>=bounds.top&&y<=bounds.bottom)return preview.dataset.linkedUrl;
  }
  return currentArticleUrl();
}
function openCurrentArticle(url=currentArticleUrl()){
  if(edgeOpenTimer!==null||navigationInProgress)return;
  if(!url){readerStatus('No article link is available.');return;}
  const hint=$('edgeOpenHint');hint.href=url;hint.tabIndex=0;hint.removeAttribute('aria-hidden');hint.setAttribute('aria-label','Tap to open article');hint.title='Tap to open article';hint.classList.add('ready','awaiting-tap');edgeAwaitingTap=true;
  readerStatus('Opening article. If nothing opens, tap the open icon.',true);
  // Following the URL in the current browsing context does not require popup
  // permission or synthetic click activation after a touch drag.
  // Latch the filled state before navigation, even if the thumb retreats or lifts.
  hint.hidden=false;hint.style.opacity='1';hint.style.transform='translateY(-50%) scale(1)';
  const timer=setTimeout(()=>{if(edgeOpenTimer!==timer)return;edgeOpenTimer=null;followReaderUrl(url);},500);
  edgeOpenTimer=timer;
}
function cancelEdgeOpen(){
  gestureActive=edgeOpenTimer!==null;const hint=$('edgeOpenHint');
  if(edgeAwaitingTap){hint.hidden=false;hint.style.opacity='1';hint.style.transform='translateY(-50%) scale(1)';}
  else dismissEdgeOpen();
  if(!busy){flushPreparedBody();window.dispatchEvent(new Event('fieldnotes:idle'));}
}
function followReaderUrl(url){
  try{if(!['http:','https:'].includes(new URL(url).protocol))return false;}catch{return false;}
  if(navigationInProgress)return true;
  saveReaderNavigation();clearPointerFocus();resetTransientInteractions({leaving:true});navigationInProgress=true;
  try{location.assign(url);}catch{navigationInProgress=false;readerStatus('Unable to open this link. Try touching and holding its title.');}
  return true;
}
function makeArticleImage(image,linked=false){
  image.setAttribute('data-viewer-image','');
  if(!linked){
    image.tabIndex=0;
    image.setAttribute('role','button');
    image.setAttribute('aria-label',image.alt?'View image: '+image.alt:'View image');
  }
}
function isDisplayedArticleImage(img){
  if(!img||img.hidden||img.closest?.('[hidden]'))return false;
  const collapsed=img.closest?.('details:not([open])');
  if(collapsed&&!img.closest?.('summary'))return false;
  if(!(img.currentSrc||img.getAttribute?.('src')))return false;
  if(img.complete&&img.naturalWidth===0)return false;
  if(typeof img.getClientRects==='function'&&img.getClientRects().length===0)return false;
  if(typeof window.getComputedStyle==='function'){
    try{
      const style=window.getComputedStyle(img);
      if(style&&(style.display==='none'||style.visibility==='hidden'||style.opacity==='0'))return false;
    }catch{}
  }
  return true;
}
function articleViewerImages(root=content){
  return Array.from(root?.querySelectorAll?.('img[data-viewer-image]')||[]).filter(isDisplayedArticleImage);
}
function openArticleImage(image,keyboard=false){
  if(!image||busy)return false;
  const previewRoot=preTriageOverlay?.previewActive?preTriageOverlay.overlay:null;
  const root=previewRoot?.contains?.(image)?previewRoot:content.contains(image)?content:null;
  if(!root)return false;
  if(typeof image.matches==='function'&&!image.matches('img[data-viewer-image]'))return false;
  if(typeof image.hasAttribute==='function'&&!image.hasAttribute('data-viewer-image'))return false;
  refreshReaderViewport({relayout:false});
  return Boolean(imageViewer.open(image,{keyboard,items:articleViewerImages(root)}));
}
function activateArticleTarget(target){
  const imgLink=target?.closest?.('button.image-link-button[data-image-link-url]');
  if(imgLink&&(content.contains(imgLink)||preTriageOverlay?.overlay?.contains?.(imgLink)))return followReaderUrl(imgLink.dataset.imageLinkUrl);
  return openArticleImage(target)||navigateReaderLink(target);
}
function isReaderLink(link){
  return link?.target==='_self'&&(content.contains(link)||$('footnotePopup').contains(link)||link===$('edgeOpenHint')||Boolean(preTriageOverlay?.overlay?.contains?.(link)));
}
function scrollToInAppTarget(target){
  if(!target||!content.contains(target))return false;
  closeFootnote();
  const collapsed=target.closest?.('details:not([open])');
  if(collapsed)collapsed.open=true;
  const inset=($('statusBarBackdrop')?.offsetHeight||0)+28;
  const rect=target.getBoundingClientRect?.();
  const behavior=window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches?'auto':'smooth';
  if(rect&&typeof window.scrollTo==='function'){
    window.scrollTo({top:Math.max(0,window.scrollY+rect.top-inset),behavior});
  }else target.scrollIntoView?.({block:'center',behavior});
  target.classList?.remove('anchor-highlight');
  void target.offsetWidth;
  target.classList?.add('anchor-highlight');
  return true;
}
function navigateReaderLink(link){
  if(!isReaderLink(link))return false;
  const inPreview=Boolean(preTriageOverlay?.overlay?.contains?.(link));
  const sender=link.dataset?.newsletterSender;
  if(sender&&(content.contains(link)||inPreview)){
    showNewsletterSenderPopup(link,sender);
    return true;
  }
  const footnote=footnotes.get(link);
  if(footnote&&(content.contains(link)||inPreview)){
    showFootnote(link,footnote);
    return true;
  }
  if(inAppAnchors.has(link)){
    const target=inAppAnchors.get(link);
    return target?scrollToInAppTarget(target):true;
  }
  return followReaderUrl(link.href);
}
function saveReaderNavigation(){
  // Save before Safari can hide the page or reset its scroll offset.
  if(isInstapaperScope()&&stories[0]?.story_hash)instapaperBrowserReturnHash=stories[0].story_hash;
  const position=checkpointReadingPosition({browserReturn:true});
  if(!position)return;
  liveReadingPosition=position;
  navigationSaved=saveUpdateResume(updateStorage,position);
}
function resetTransientInteractions({leaving=false}={}){
  cancelBrandHold();
  cancelSettingsHold();
  dismissShareRetry();
  closeFootnote();
  hideSelectionLink();
  returnPositionToast.clear(false);
  topScroll.reset(window.scrollY);
  cardSwipe.reset({notify:false});edgeSwipe.reset({notify:false});completionSwipe.reset({notify:false});selectionDismissal.reset();
  if(frame){cancelAnimationFrame(frame);frame=0;}
  if(leaving&&document.visibilityState!=='hidden')returnTidy?.cancel({notify:false});
  scopeEntryAnimation?.cancel();scopeEntryAnimation=null;
  if(pendingScopeEnter?.holdCount&&pendingScopeEnter.scope===selected)pendingScopeEnter.dial=null;
  else pendingScopeEnter=null;
  resetCompletion(false);dismissEdgeOpen();dragging=gestureActive=false;dx=dy=pullDistance=0;dragAxis='horizontal';
  card.classList.remove('dragging','held');card.style.transition='none';paint();
}
// Register before return-tidy's listeners so restored gesture state is clean
// before a genuine long-away decorative effect is allowed to begin.
function storyCheckpointKey(story){
  if(!story)return '';
  return JSON.stringify([
    story.story_hash,
    story.body??'',
    Boolean(story.offlineReady),
    Boolean(story.coverVerified),
    story.rejectedCovers||null,
    story.leadImage||'',
    Boolean(story.leadImageVerified),
    Boolean(story.leadImageChecked),
    story.publisherHeadline||null,
    Boolean(story.publisherHeadlineChecked)
  ]);
}
function checkpointReadingPosition({browserReturn=false}={}){
  if($('settings')?.open)return null;
  const story=stories[0];
  if(!story||story.ephemeralDebug||busy||dragging||navigationInProgress||returningHome||card.dataset.storyHash!==story.story_hash)return null;
  if(resume?.hash&&resume.hash!==story.story_hash&&!resume.positionRestored)return null;
  const pending=pendingReadingScroll?.hash===story.story_hash;
  let scrollY=pending?Math.max(0,pendingReadingScroll.y):Math.max(0,window.scrollY);
  if(!pending&&!browserReturn&&scrollY>0){
    const body=Array.from(content.children).find(node=>node.className==='body');
    const barH=$('statusBarBackdrop')?.offsetHeight||0;
    scrollY=snapScrollYToParagraphBreak(body,scrollY,{
      inset:(barH>0&&barH<120?barH:0)+16,
      viewportHeight:window.visualViewport?.height||window.innerHeight||800
    });
  }
  const position={hash:story.story_hash,scope:selected,scrollY,createdAt:Date.now(),authenticated:!demo,deckTurn,
    consumedDemo:demo?[...consumed]:[],deferred:[...deferred]};
  const existingSaved=loadReadingPosition(deviceStorage);
  const keepBrowserReturn=browserReturn||Boolean(existingSaved?.browserReturn&&existingSaved.scope===selected&&existingSaved.hash===story.story_hash);
  if(keepBrowserReturn)position.browserReturn=true;
  saveReadingPosition(deviceStorage,position,0);
  if(isBookmarkStory(story))return position;
  if(!preTriageOverlay?.active&&(scrollY>24||browserReturn))markStoryTriaged(story);
  const following=selected!=='all'||keepBrowserReturn||deferred.size>0?stories.slice(1,4):[];
  const stateKey=storyCheckpointKey(story);
  const queueKey=JSON.stringify(following.map(storyCheckpointKey));
  if(!demo&&(checkpointStory!==story||checkpointBody!==stateKey||checkpointQueue!==queueKey)){
    checkpointStory=story;
    checkpointBody=stateKey;
    checkpointQueue=queueKey;
    offline.saveReadingStory(story,following);
  }
  return position;
}
window.addEventListener('scroll',()=>{
  if($('settings')?.open)return;
  if(window.scrollY>0)cancelInstapaperToNewsBlurSwitch();
  scheduleViewportRefresh({relayout:false});
  if(readingCheckpointTimer!==null)clearTimeout(readingCheckpointTimer);
  readingCheckpointTimer=setTimeout(()=>{
    readingCheckpointTimer=null;
    if(document.visibilityState!=='hidden'&&!$('settings')?.open)checkpointReadingPosition();
  },250);
},{passive:true});
function rememberReadingPosition(){
  if(returningHome)return;
  if((navigationInProgress||document.visibilityState==='hidden')&&liveReadingPosition?.hash===card.dataset.storyHash&&liveReadingPosition.scope===selected)return;
  if(readingCheckpointTimer!==null)clearTimeout(readingCheckpointTimer);
  readingCheckpointTimer=null;
  liveReadingPosition=checkpointReadingPosition();
}
function prepareBrandRefresh(){
  if(selected==='all'&&!isBookmarkScope()){
    rememberReadingPosition();
  }else{
    if(readingCheckpointTimer!==null){clearTimeout(readingCheckpointTimer);readingCheckpointTimer=null;}
    liveReadingPosition=null;
    clearReadingPosition(deviceStorage);
    takeUpdateResume(updateStorage);
    try{
      deviceStorage.setItem('fieldnotes.reader.source','newsblur');
      deviceStorage.removeItem('fieldnotes.reader.raindrop-scope');
    }catch{/* Navigation still returns to All Unread when storage is blocked. */}
  }
  returningHome=true;
}
const brand=$('brand'),brandHoldMs=2000,brandSpinMs=1400,brandMoveTolerance=24,resetNoticeMinMs=2000;
let brandHoldTimer=null,brandSpinTimer=null,brandHoldStart=null,brandHoldTriggered=false,brandHoldPointerId=null;
function cancelBrandHold(){
  if(brandHoldTimer!==null){clearTimeout(brandHoldTimer);brandHoldTimer=null;}
  brandHoldStart=null;brandHoldPointerId=null;
  brand?.classList.remove('holding');
}
function spinBrandMark(){
  if(!brand)return;
  if(brandSpinTimer!==null){clearTimeout(brandSpinTimer);brandSpinTimer=null;}
  brand.classList.remove('spinning');
  void brand.offsetWidth;
  brand.classList.add('spinning');
  brandSpinTimer=setTimeout(()=>{brandSpinTimer=null;brand.classList.remove('spinning');},brandSpinMs);
}
function startResetShuffle(){
  if(resetShuffleTimer!==null){clearTimeout(resetShuffleTimer);resetShuffleTimer=null;}
  resetShuffling=true;resetShuffleHold=true;
  updateRefresh();
  resetShuffleTimer=setTimeout(()=>{
    resetShuffleTimer=null;resetShuffleHold=false;
    if(!isRefreshing())resetShuffling=false;
    updateRefresh();
  },resetNoticeMinMs);
}
function resetStackOrder(){
  if(busy||appUpdating)return;
  dismissResumeBanner();
  returnPositionToast.clear(false);
  commitPendingUnfollow();
  commitPendingInstapaperArchive();
  undoToast.clear(false);
  if(readingCheckpointTimer!==null){clearTimeout(readingCheckpointTimer);readingCheckpointTimer=null;}
  liveReadingPosition=null;pendingReadingScroll=null;resume=null;resumedLaunchHash=null;resumeScroll=null;
  clearReadingPosition(deviceStorage);
  takeUpdateResume(updateStorage);
  deferred.clear();
  scopePreviewToken++;scopePreview=null;
  startResetShuffle();
  if(isRaindropScope()){
    scrollReaderTo(0);render();syncRaindrop();
    readerStatus('Stack order reset.',true);
    return;
  }
  if(isInstapaperScope()){
    scrollReaderTo(0);render();syncInstapaper();
    readerStatus('Stack order reset.',true);
    return;
  }
  version++;scanningMore=false;syncAgain=false;syncController?.abort();
  if(demo){
    scrollReaderTo(0);loadSamples();
    readerStatus('Stack order reset.',true);
    return;
  }
  const pool=[...stories,...localScopeStart(selected,selectedFeeds())];
  stories=initialFavoriteOrder(appendUnread([],pool,consumed,deferred,false),selected,false);
  scrollReaderTo(0);
  options();
  render();
  if(navigator.onLine)sync({opening:true,reorder:true});
  readerStatus('Stack order reset.',true);
}
if(brand){
  brand.addEventListener('pointerdown',event=>{
    if((event.button||0)>0||busy||gestureActive||appUpdating)return;
    cancelBrandHold();
    brandHoldTriggered=false;
    brandHoldStart={x:event.clientX||0,y:event.clientY||0};
    brandHoldPointerId=event.pointerId??null;
    brand.classList.add('holding');
    brandHoldTimer=setTimeout(()=>{
      brandHoldTimer=null;brandHoldStart=null;brandHoldPointerId=null;
      brandHoldTriggered=true;
      brand.classList.remove('holding');
      spinBrandMark();
      resetStackOrder();
    },brandHoldMs);
  });
  brand.addEventListener('pointermove',event=>{
    if(!brandHoldStart)return;
    if(brandHoldPointerId!==null&&event.pointerId!==undefined&&event.pointerId!==brandHoldPointerId)return;
    if(Math.hypot((event.clientX||0)-brandHoldStart.x,(event.clientY||0)-brandHoldStart.y)>brandMoveTolerance)cancelBrandHold();
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])brand.addEventListener(type,cancelBrandHold);
  brand.addEventListener('contextmenu',event=>event.preventDefault());
  const debugDialog=$('debugOpenDialog'),debugStatus=$('debugOpenStatus'),debugPasteAndOpen=$('debugPasteAndOpen'),debugClose=$('debugOpenClose');
  const debugCurrentHashRow=$('debugCurrentHashRow'),debugCurrentHashValue=$('debugCurrentHashValue'),debugCopyHash=$('debugCopyHash'),debugCopySource=$('debugCopySource');
  const appHeader=document.querySelector?.('.app-header');
  function currentNewsBlurStoryHash(story=stories[0]){
    const candidate=String(story?.debugOriginalHash||story?.story_hash||'').trim();
    return /^\d+:[\w-]+$/.test(candidate)?candidate:'';
  }
  function syncDebugCurrentHash(){
    if(debugCurrentHashRow&&debugCurrentHashValue){
      const hash=currentNewsBlurStoryHash();
      debugCurrentHashValue.textContent=hash;
      debugCurrentHashRow.hidden=!hash;
    }
    if(debugCopySource)debugCopySource.hidden=!stories[0];
  }
  function injectDebugStory({story:originalStory,title,body,permalink='',author='',publisher='Debug Preview'}){
    const baseHash=originalStory?.story_hash?`debug:${originalStory.story_hash}:${Date.now()}`:'debug:'+Date.now();
    const story=originalStory?{
      ...originalStory,
      story_hash:baseHash,
      debugOriginalHash:originalStory.story_hash,
      read_status:0,
      ephemeralDebug:true
    }:{
      story_hash:baseHash,
      story_feed_id:'debug',
      story_title:title||'Untitled article',
      story_permalink:permalink,
      story_authors:author,
      story_content:body,
      body,
      publisher,
      story_timestamp:Math.floor(Date.now()/1000),
      read_status:0,
      source:'raindrop',
      ephemeralDebug:true
    };
    stories=[story,...stories.filter(s=>s.story_hash!==baseHash)];
    previewStory=null;
    scrollReaderTo(0);
    render();
    readerStatus('Loaded debug article (not cached).',true);
  }
  async function loadDebugSource(raw){
    const input=String(raw||'').trim();
    if(!input)throw new Error('Clipboard is empty. Copy a NewsBlur story hash, URL, or HTML first.');
    if(/^\d+:[\w-]+$/.test(input)){
      const storyData=await api('story?'+new URLSearchParams({hash:input,include_read:'true'})).catch(()=>null);
      const found=storyData?.stories?.[0];
      if(found){
        if(!found.story_content){
          const textData=await api('text?'+new URLSearchParams({hash:input})).catch(()=>null);
          if(textData?.original_text)found.story_content=textData.original_text;
        }
        injectDebugStory({story:found});
        return;
      }
      const textData=await api('text?'+new URLSearchParams({hash:input})).catch(()=>null);
      if(textData?.original_text){
        injectDebugStory({title:'NewsBlur '+input,body:textData.original_text,publisher:'NewsBlur'});
        return;
      }
      throw new Error('Could not load NewsBlur story '+input+'.');
    }
    if(/^https?:\/\//i.test(input)){
      const article=await fetchArticle(input);
      const host=publisherHost(webUrl(input))||'Web';
      injectDebugStory({title:article.title||host,body:article.content,permalink:article.url||input,author:article.byline||'',publisher:host});
      return;
    }
    if(input.includes('<')){
      const extracted=extractArticle(input,'https://example.com/');
      injectDebugStory({title:extracted?.title||'Pasted HTML',body:extracted?.content||input,publisher:'Pasted HTML'});
      return;
    }
    throw new Error('Clipboard does not contain a NewsBlur story hash (1234:abcd), https:// URL, or HTML.');
  }
  function openDebugArticleTrigger(){
    if(!debugDialog)return;
    syncDebugCurrentHash();
    if(debugStatus)debugStatus.textContent='';
    if(!debugDialog.open)debugDialog.showModal?.();
  }
  if(debugCopyHash){
    debugCopyHash.onclick=async()=>{
      const hash=currentNewsBlurStoryHash();
      if(!hash)return;
      try{
        await navigator.clipboard.writeText(hash);
        if(debugStatus)debugStatus.textContent='Copied story hash '+hash+'.';
      }catch{
        if(debugStatus)debugStatus.textContent='Could not access clipboard automatically.';
      }
    };
  }
  if(debugPasteAndOpen&&debugDialog){
    debugPasteAndOpen.onclick=async()=>{
      debugPasteAndOpen.disabled=true;
      if(debugStatus)debugStatus.textContent='Loading…';
      try{
        let text='';
        try{
          text=(await navigator.clipboard.readText()).trim();
        }catch{
          throw new Error('Could not read clipboard. Allow paste access and try again.');
        }
        await loadDebugSource(text);
        if(debugStatus)debugStatus.textContent='';
        debugDialog.close?.();
      }catch(error){
        if(debugStatus)debugStatus.textContent=error?.message||'Could not load article.';
      }finally{
        debugPasteAndOpen.disabled=false;
      }
    };
  }
  if(debugCopySource){
    debugCopySource.onclick=async()=>{
      const story=stories[0];
      if(!story)return;
      const thumb=content.querySelector?.('img.thumbnail');
      const snapshot={
        story_hash:story.debugOriginalHash||story.story_hash||'',
        story_title:story.story_title||'',
        story_permalink:story.story_permalink||'',
        feed_title:feeds[story.story_feed_id]?.feed_title||story.publisher||'',
        source:story.source||'newsblur',
        fullTextMode:feedTextMode(story)||null,
        image_urls:story.image_urls||[],
        leadImage:story.leadImage||'',
        thumbnailVisible:Boolean(thumb&&!thumb.hidden),
        thumbnailSrc:thumb?.getAttribute?.('src')||'',
        story_content:story.story_content||'',
        body:story.body||''
      };
      try{
        await navigator.clipboard.writeText(JSON.stringify(snapshot,null,2));
        if(debugStatus)debugStatus.textContent='Copied article source.';
      }catch{
        if(debugStatus)debugStatus.textContent='Could not access clipboard automatically.';
      }
    };
  }
  if(debugClose&&debugDialog)debugClose.onclick=()=>debugDialog.close?.();
  debugDialog?.addEventListener?.('click',event=>{
    if(event.target===debugDialog)debugDialog.close?.();
  });
  let headerTapAt=0;
  appHeader?.addEventListener?.('click',event=>{
    if(event.defaultPrevented||event.button>0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    if(event.target?.closest?.('button,a,input,select'))return;
    const nowMs=Date.now();
    if(event.detail>=2||(headerTapAt&&nowMs-headerTapAt<=450)){
      headerTapAt=0;
      event.preventDefault();
      openDebugArticleTrigger();
      return;
    }
    headerTapAt=nowMs;
  });
  brand.addEventListener('click',event=>{
    if(brandHoldTriggered){brandHoldTriggered=false;event.preventDefault();return;}
    if(event.defaultPrevented||event.button>0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    prepareBrandRefresh();
    location.assign('./');
  });
}
function restoreLiveReadingPosition(){
  const saved=liveReadingPosition;liveReadingPosition=null;
  if(saved&&saved.hash===stories[0]?.story_hash&&saved.scope===selected)queueReadingScroll(saved.scrollY);
}
let lastViewportGap='',viewportFrame=0,viewportRelayout=false,deckResizeFrame=0,viewportReturnTimers=[];
function clearReturnViewportTimers(){
  for(const id of viewportReturnTimers)clearTimeout(id);
  viewportReturnTimers=[];
}
function visibleViewportHeight(){
  const viewport=window.visualViewport,scroll=document.scrollingElement;
  if(!viewport||!scroll)return null;
  const unzoomed=Math.abs((viewport.scale||1)-1)<0.01;
  if(!unzoomed)return null;
  let visible=viewport.height;
  const standalone=Boolean(matchMedia?.('(display-mode: standalone)')?.matches||navigator.standalone===true);
  const sw=window.screen?.width||0,sh=window.screen?.height||0;
  if(standalone&&sw>0&&sh>0){
    const vw=viewport.width||window.innerWidth||scroll.clientWidth||0;
    const vh=viewport.height||window.innerHeight||scroll.clientHeight||1;
    const screenHeight=vw<=vh?Math.max(sw,sh):Math.min(sw,sh);
    if(screenHeight>0)visible=Math.min(visible,screenHeight);
  }
  const layout=Math.max(scroll.clientHeight||0,standalone?(window.innerHeight||0):0);
  return {visible,layout,gap:Math.max(0,Math.ceil(layout-visible))};
}
function isEditingDialogField(){
  const active=document.activeElement;
  return Boolean(active?.matches?.('input,textarea')&&active.closest?.('dialog'));
}
function refreshReaderViewport({relayout=true}={}){
  // Returning from Safari can leave the visible viewport shorter than the layout viewport.
  // Allow tiny scale drift and do not subtract transient offsetTop during elastic scrolling.
  // Ignore soft-keyboard viewport shrink while editing inside a bottom-sheet dialog so the sheet stays right above the keyboard.
  const metrics=isEditingDialogField()?null:visibleViewportHeight();
  const gap=(metrics?metrics.gap:0)+'px';
  if(gap!==lastViewportGap){
    lastViewportGap=gap;
    document.documentElement?.style.setProperty('--reader-viewport-gap',gap);
  }
  if(relayout&&!busy&&!gestureActive)applyDeck();
  if(pendingReadingScroll)applyReadingScroll();
}
document.addEventListener('focusin',event=>{
  if(event.target?.matches?.('input,textarea')&&event.target.closest?.('dialog'))refreshReaderViewport({relayout:false});
});
document.addEventListener('focusout',event=>{
  if(event.target?.matches?.('input,textarea')&&event.target.closest?.('dialog'))scheduleViewportRefresh({relayout:false});
});
function scheduleViewportRefresh({relayout=true}={}){
  if(relayout)viewportRelayout=true;
  if(viewportFrame)return;
  let ran=false;
  const id=requestAnimationFrame(()=>{
    ran=true;
    const shouldRelayout=viewportRelayout;
    viewportFrame=0;viewportRelayout=false;
    refreshReaderViewport({relayout:shouldRelayout});
  });
  if(!ran)viewportFrame=id;
}
function scheduleReturnViewportRefresh(){
  scheduleViewportRefresh({relayout:false});
  clearReturnViewportTimers();
  for(const delay of [150,450,1000]){
    const id=setTimeout(()=>{
      viewportReturnTimers=viewportReturnTimers.filter(timer=>timer!==id);
      if(document.visibilityState!=='hidden')scheduleViewportRefresh({relayout:false});
    },delay);
    viewportReturnTimers.push(id);
  }
}
window.addEventListener('pagehide',()=>{commitPendingUnfollow();clearReturnViewportTimers();dismissResumeBanner();rememberReadingPosition();resetTransientInteractions();});
window.addEventListener('blur',()=>resetTransientInteractions());
function finishNavigationReturn(){
  const returned=navigationInProgress||navigationSaved;
  navigationInProgress=false;
  if(navigationSaved){takeUpdateResume(updateStorage);navigationSaved=false;}
  if(returned){clearPointerFocus();restoreLiveReadingPosition();scheduleReturnViewportRefresh();}
}
window.addEventListener('focus',()=>{resetTransientInteractions();finishNavigationReturn();scheduleReturnViewportRefresh();});
window.addEventListener('pageshow',event=>{returningHome=false;resetTransientInteractions();finishNavigationReturn();if(event.persisted){clearPointerFocus();restoreLiveReadingPosition();}scheduleReturnViewportRefresh();});
document.addEventListener('visibilitychange',()=>{const leaving=document.visibilityState==='hidden';if(leaving){clearReturnViewportTimers();dismissResumeBanner();rememberReadingPosition();}else returningHome=false;resetTransientInteractions({leaving});if(!leaving){finishNavigationReturn();restoreLiveReadingPosition();scheduleReturnViewportRefresh();playColdTidy();}});
document.addEventListener('click',event=>{
  if(event.defaultPrevented||event.button>0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  const trainingButton=event.target?.closest?.('button[data-train-story]');
  const story=stories[0];
  const editButton=event.target?.closest?.('button[data-edit-feed]');
  if(editButton&&content.contains(editButton)&&story?.story_hash===editButton.dataset.editFeed){
    if(!busy&&!gestureActive&&!navigationInProgress&&!appUpdating)openEditFeed(story);
    return;
  }
  const moveButton=event.target?.closest?.('button[data-move-feed]');
  if(moveButton&&content.contains(moveButton)&&story?.story_hash===moveButton.dataset.moveFeed){
    if(!busy&&!gestureActive&&!navigationInProgress&&!appUpdating)openMoveFeed(story);
    return;
  }
  if(trainingButton&&content.contains(trainingButton)&&story?.story_hash===trainingButton.dataset.trainStory){
    if(!busy&&!gestureActive&&!navigationInProgress){
      if(event.detail!==0)trainingButton.blur?.();
      refreshReaderViewport({relayout:false});
      training.open(story,feeds[story.story_feed_id],{demo});
    }
    return;
  }
  const imgLinkButton=event.target?.closest?.('button.image-link-button[data-image-link-url]');
  if(imgLinkButton&&(content.contains(imgLinkButton)||preTriageOverlay?.overlay?.contains?.(imgLinkButton))){event.preventDefault();followReaderUrl(imgLinkButton.dataset.imageLinkUrl);return;}
  if(openArticleImage(event.target?.closest?.('img[data-viewer-image]'),event.detail===0)){event.preventDefault();return;}
  const link=event.target?.closest?.('a');
  if(isReaderLink(link)){event.preventDefault();navigateReaderLink(link);}
});
function handleReadLaterBookmarkClick(event){
  if(event.defaultPrevented||event.button>0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  if(busy||gestureActive||dragging||navigationInProgress||preTriageOverlay?.active||imageViewer.active||training.active||$('settings')?.open||$('login')?.open)return;
  const story=stories[0];
  if(!story||!isBookmarkStory(story)||card.dataset.storyHash!==story.story_hash)return;
  const markerBtn=event.target?.closest?.('.reader-bookmark-marker');
  if(markerBtn&&content.contains(markerBtn)){
    event.preventDefault();
    readLaterBookmarks.remove(story.story_hash);
    bookmarkBannerOfferHash=null;
    bookmarkBanner.dismiss({animate:true});
    markerBtn.remove?.();
    return;
  }
  if(event.target?.closest?.('a,button,img,video,audio,input,textarea,select,summary,[data-social-embed],.post-video-link,.article-title,.meta,.article-end,.raindrop-reader-tools'))return;
  if(window.getSelection?.()?.toString?.().trim())return;
  const body=Array.from(content.children).find(node=>node.className==='body');
  if(!body)return;
  const gap=findBookmarkGap(body,event.clientY,{target:event.target});
  if(!gap)return;
  const existing=readLaterBookmarks.get(story.story_hash);
  if(existing&&existing.blockIndex===gap.blockIndex){
    readLaterBookmarks.remove(story.story_hash);
    syncStoryBookmarkMarker(body,story);
    bookmarkBannerOfferHash=null;
    bookmarkBanner.dismiss({animate:true});
    return;
  }
  readLaterBookmarks.set(story.story_hash,{blockIndex:gap.blockIndex,snippet:gap.snippet,savedAt:Date.now()});
  syncStoryBookmarkMarker(body,story);
  bookmarkBannerOfferHash=null;
  bookmarkBanner.dismiss({animate:true});
}
card.addEventListener('click',handleReadLaterBookmarkClick);
for(const type of ['touchstart','pointerdown'])document.addEventListener(type,event=>{
  const hint=$('edgeOpenHint');if(edgeOpenTimer===null&&edgeAwaitingTap&&event.target!==hint&&!hint.contains?.(event.target))dismissEdgeOpen();
  if(!$('shareRetry').contains(event.target))dismissShareRetry();
},{capture:true,passive:true});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'){dismissShareRetry();dismissEdgeOpen();edgeSwipe.reset({notify:false});cancelEdgeOpen();}
  if((event.key==='Enter'||event.key===' ')&&openArticleImage(event.target?.closest?.('img[data-viewer-image]'),true))event.preventDefault();
});
const edgeSwipe=bindEdgeOpen(document,{
  allowImageTap:true,onTap:activateArticleTarget,
  viewportWidth:()=>window.innerWidth,
  canStart:({y,target})=>{
    const hint=$('edgeOpenHint');if(edgeAwaitingTap&&(target===hint||hint.contains?.(target)))return false;
    if(preTriageOverlay?.active||training.active||moveDialog.open||editFeedDialog.open||imageViewer.active||busy||gestureActive||scopeEntryAnimation||!stories.length||stage.hidden||$('settings').open||$('login').open)return false;
    const rect=card.getBoundingClientRect();return card.dataset.storyHash===stories[0].story_hash&&y>=Math.max(0,rect.top)&&y<window.innerHeight;
  },
  onStart:({y,edge})=>{
    dismissEdgeOpen();gestureActive=true;edgeArticleUrl=articleUrlAt(y);
    const hint=$('edgeOpenHint');hint.dataset.edge=edge;
    hint.style.top=(Math.max(80,Math.min(window.innerHeight-100,y-31))+31)+'px';
    hint.hidden=false;hint.style.opacity='0';hint.style.transform=`translateY(-50%) translateX(${edge==='left'?-8:8}px) scale(.55)`;highlightAction(null);
  },
  onMove:distance=>{
    if(edgeAwaitingTap)return;
    const progress=Math.min(distance/threshold,1),hint=$('edgeOpenHint'),offset=(hint.dataset.edge==='left'?-8:8)*(1-progress);
    hint.style.opacity=String(progress);hint.style.transform=`translateY(-50%) translateX(${offset}px) scale(${.55+progress*.45})`;hint.classList.toggle('ready',progress===1);
  },
  onCancel:cancelEdgeOpen,onOpen:()=>openCurrentArticle(edgeArticleUrl)
});
function resetCompletion(notify=true,keepDial=false){
  if(!keepDial){
    if(notify&&scopeDial?.phase==='drag'){
      scopeDial.phase='returning';
      settleScopeDial(scopeDial,0,{duration:180,easing:'ease-out'});
    }else clearScopeDial();
  }
  completionPull=0;completionTarget=null;gestureActive=false;
  if(scopePreviewHideTimer!==null)clearTimeout(scopePreviewHideTimer);scopePreviewHideTimer=null;
  if(notify&&!$('scopePreview').hidden&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
    const deck=$('scopePreviewDeck');
    deck.style.transition='transform 180ms ease-out';
    deck.style.transform=`translate3d(0,${window.innerHeight}px,0)`;
    scopePreviewHideTimer=setTimeout(()=>{$('scopePreview').hidden=true;scopePreviewHideTimer=null;},180);
  }else $('scopePreview').hidden=true;
  for(const id of ['nextFeedButton','allUnreadButton']){
    $(id).style.transform='translateX(-50%) scale(.72)';
    $(id).classList.remove('ready');
  }
  completionDirection='up';
  updateCount();
  if(notify)window.dispatchEvent(new Event('fieldnotes:idle'));
}
function moveFromCleared(direction,expected=null){
  const target=completionDestination(direction);
  if(!scopeRead()||!target||(expected&&target.value!==expected)){resetCompletion();return;}
  const ready=scopePreview?.target.value===target.value&&scopePreview.ready;
  completionDirection=direction;
  locateScopePreview();paintScopePreview();
  const offset=direction==='up'&&completionPull>0&&ready&&!$('scopePreview').hidden?scopePreviewTop-(scopePreview?.top||0):
    (direction==='down'?-window.innerHeight:window.innerHeight);
  pendingScopeEnter={
    scope:target.value,stories:ready?scopePreview.stories:[],hash:ready?scopePreview.stories[0]?.story_hash:null,
    nodes:ready?Array.from($('scopePreviewContent').childNodes||$('scopePreviewContent').children):[],offset,
    holdCount:Boolean(expected),dial:expected?scopeDial:null
  };
  if(pendingScopeEnter.dial){
    pendingScopeEnter.dial.phase='committed';
    pendingScopeEnter.dial.position=(direction==='down'?-1:1)*scopeDialDragLimit;
    paintScopeDial(pendingScopeEnter.dial);
  }
  resetCompletion(false,Boolean(pendingScopeEnter.dial));picker.value=target.value;picker.onchange();window.dispatchEvent(new Event('fieldnotes:idle'));
}
function paintCompletionPull(direction,distance){
  if(!completionTarget||completionDirection!==direction){
    const target=completionDestination(direction);
    if(!target)return;
    completionTarget=target.value;
    completionDirection=direction;
    warmNextScope(target);
    locateScopePreview();
  }
  completionPull=distance;paintScopePreview();
  const progress=Math.min(distance/threshold,1);
  trackScopeDial(direction,progress);
  const button=$(direction==='down'?'allUnreadButton':'nextFeedButton');
  button.style.transform=`translateX(-50%) scale(${.72+.28*progress})`;
  button.classList.toggle('ready',progress===1);
}
const completionSwipe=bindSwipe($('feedRead'),{
  canStart:()=>!busy&&!scopeEntryAnimation&&scopeRead()&&Boolean(completionDestination('up')||completionDestination('down')),
  canPullUp:()=>scopeRead()&&Boolean(completionDestination('up')),
  canPullDown:()=>scopeRead()&&Boolean(completionDestination('down')),
  onStart:()=>{
    gestureActive=true;
    if(scopePreviewHideTimer!==null)clearTimeout(scopePreviewHideTimer);scopePreviewHideTimer=null;
    $('scopePreviewDeck').style.transition='none';
  },
  onMove:()=>{},
  onPull:distance=>paintCompletionPull('up',distance),
  onPullDown:distance=>paintCompletionPull('down',distance),
  onCancel:resetCompletion,
  onRelease:(action,dx,motion)=>{
    if(completionTarget&&((action==='read'&&motion?.axis==='up')||(action==='defer'&&motion?.axis==='down'))){
      moveFromCleared(motion.axis,completionTarget);
    }else resetCompletion();
  }
});
$('nextFeedButton').onclick=()=>moveFromCleared('up');
$('allUnreadButton').onclick=()=>moveFromCleared('down');
$('read').onclick=()=>act('read');$('share').onclick=()=>act('share');
picker.onchange=()=>{
  if(isRaindropScope(picker.value))return chooseRaindropScope(picker.value);
  if(isInstapaperScope(picker.value))return openInstapaper(undefined,{manual:pendingScopeEnter?.scope!=='instapaper'});
  const previousScope=selected;
  cancelInstapaperToNewsBlurSwitch();
  instapaperManualBaseline=null;
  try{deviceStorage.setItem('fieldnotes.reader.source','newsblur');}catch{}
  clearReadingPosition(deviceStorage);
  if(resetShuffleTimer!==null){clearTimeout(resetShuffleTimer);resetShuffleTimer=null;}
  resetShuffling=false;resetShuffleHold=false;openingShuffle=false;
  resume=null;resumedLaunchHash=null;scopeEntryAnimation?.cancel();scopeEntryAnimation=null;
  if(pendingScopeEnter?.scope!==picker.value){
    pendingScopeEnter=null;clearScopeDial();
    if(previousScope!==picker.value)prepareScopeTransition(previousScope,picker.value);
  }
  scopePreviewToken++;scopePreview=null;completedScope=null;commitPendingUnfollow();commitPendingInstapaperArchive();undoToast.clear(false);
  scanningMore=false;scopeChecked=false;issue='';selected=picker.value;
  const scope=[...menu.folders,...menu.feeds].find(f=>f.value===selected);scopeFeeds=scope?.feeds||[];
  version++;syncAgain=false;syncController?.abort();stories=[];prepared.clear();scrollReaderTo(0);
  if(demo){loadSamples();return;}
  options();
  stories=pendingScopeEnter?.stories.length?initialFavoriteOrder(pendingScopeEnter.stories,selected):localScopeStart(selected,selectedFeeds());
  render();sync({opening:true});
};
bindNativePickerHold(picker);
const feedDraftKey='fieldnotes.add-feed-draft';
let addedFeed=null,manualFeedPaste=false,pastingFeed=false,addFeedFolderPicked=false,addFeedBusyAction=null;
function setAddFeedBanner(state){
  const banner=$('addFeedStatus'),title=$('addFeedStatusTitle'),line=$('addFeedStatusLine'),folderRow=$('addFeedStatusFolderRow'),folderText=$('addFeedStatusFolder'),errorEl=$('addFeedStatusError');
  if(!banner)return;
  if(!state){
    banner.hidden=true;
    banner.dataset.failed='false';
    if(title)title.textContent='';
    if(line){line.textContent='';line.classList?.toggle?.('is-feed-name',false);}
    if(folderRow)folderRow.hidden=true;
    if(folderText)folderText.textContent='';
    if(errorEl){errorEl.hidden=true;errorEl.textContent='';}
    return;
  }
  banner.hidden=false;
  banner.dataset.failed=String(Boolean(state.failed));
  if(title)title.textContent=state.title||'';
  if(line){
    line.textContent=state.line||'';
    line.classList?.toggle?.('is-feed-name',Boolean(state.isFeedName));
  }
  if(folderRow&&folderText){
    const hasFolder=Boolean(state.folder);
    folderRow.hidden=!hasFolder;
    folderText.textContent=hasFolder?state.folder:'';
  }
  if(errorEl){
    const hasError=Boolean(state.error);
    errorEl.hidden=!hasError;
    errorEl.textContent=hasError?state.error:'';
  }
}
function updateAddFeed(){
  const connected=auth.hasSession()&&!demo;
  const rawAddress=$('addFeedUrl').value.trim();
  const validFeed=Boolean(rawAddress&&isExplicitFeedUrl(rawAddress)&&!findFollowedFeed(rawAddress));
  const isBusy=Boolean(addingFeed||pastingFeed);
  $('addFeedUrlEntry').hidden=true;
  $('pasteFeedUrl').disabled=isBusy;
  $('addFeedConnect').hidden=connected||feedLinkOpen;
  const folderGroup=$('addFeedFolderGroup');
  if(folderGroup)folderGroup.dataset.dimmed=String(!addFeedFolderPicked&&!validFeed&&!addedFeed);
  $('addFeedFolder').disabled=!connected||addingFeed;
  const moveBtn=$('moveAddedFeedSubmit');
  if(moveBtn){
    const folderChanged=Boolean(connected&&addedFeed&&!rawAddress&&$('addFeedFolder').value!==addedFeed.folderValue);
    moveBtn.hidden=!folderChanged;
    moveBtn.disabled=isBusy||!folderChanged;
  }
  const showSubmit=validFeed||addFeedBusyAction==='adding';
  const submitBtn=$('addFeedSubmit');
  submitBtn.hidden=!showSubmit;
  submitBtn.disabled=!connected||isBusy||!validFeed;
  submitBtn.textContent=addFeedBusyAction==='adding'?'Adding…':'Add Feed';
  const showRename=Boolean(connected&&addedFeed&&addedFeed.title&&!rawAddress);
  $('renameAddedFeedForm').hidden=!showRename;
  const field=$('addedFeedTitle'),title=field.value.trim();
  field.readOnly=addingFeed;
  const titleChanged=Boolean(showRename&&title&&title!==addedFeed.title);
  const renameBtn=$('renameAddedFeedSubmit');
  renameBtn.hidden=!titleChanged;
  renameBtn.disabled=isBusy||!titleChanged;
}
function normalizeFeedCompareUrl(raw){
  try{
    const parsed=new URL(feedAddress(raw)||String(raw||'').trim());
    if(!/^https?:$/i.test(parsed.protocol))return '';
    const host=parsed.hostname.toLowerCase().replace(/^www\./,'');
    const path=parsed.pathname.replace(/\/+$/,'')||'/';
    return host+path+(parsed.search||'');
  }catch{return '';}
}
function findFollowedFeed(rawUrl){
  const target=normalizeFeedCompareUrl(rawUrl);
  if(!target)return null;
  for(const feed of Object.values(feeds||{})){
    if(!feed||typeof feed!=='object')continue;
    for(const candidate of [feed.feed_address,feed.feed_link]){
      if(candidate&&normalizeFeedCompareUrl(candidate)===target)return feed;
    }
  }
  return null;
}
function clearAddedFeedDetails(){
  addedFeed=null;
  $('addedFeedTitle').value='';
}
function resetAddFeedOnSettingsClose(){
  if(addingFeed||feedLinkOpen)return;
  clearAddedFeedDetails();
  manualFeedPaste=false;
  addFeedFolderPicked=false;
  addFeedBusyAction=null;
  $('addFeedUrl').value='';
  $('addFeedFolder').value='[]';
  setAddFeedBanner(null);
  updateAddFeed();
}
function updateAddFeedFolders(folders=folderChoices()){
  if(demo)folders=[];
  const select=$('addFeedFolder'),previous=select.value;
  if(select.length===folders.length+1&&folders.every((folder,index)=>{
    const option=select.options[index+1];
    return 'folder:'+option.value===folder.value&&option.textContent===folderIndent(folder.depth)+folder.title;
  }))return;
  fillFolderPicker(select,'Top Level',folders);
  select.value=previous;
  if(select.selectedIndex<0)select.selectedIndex=0;
}
bindNativePickerHold($('addFeedFolder'));
$('addFeedFolder').onchange=()=>{
  addFeedFolderPicked=true;
  updateAddFeed();
};
function rememberFeedDraft(url){
  try{
    if(url)updateStorage.setItem(feedDraftKey,url);
    else updateStorage.removeItem(feedDraftKey);
  }catch{/* Keep the URL in the open form when session storage is unavailable. */}
}
$('addFeedUrl').oninput=()=>{
  if(feedLinkOpen)rememberFeedDraft(feedAddress($('addFeedUrl').value));
  updateAddFeed();
};
$('pasteFeedUrl').onclick=async()=>{
  if(addingFeed||pastingFeed||appUpdating)return;
  const field=$('addFeedUrl');
  clearAddedFeedDetails();
  field.value='';
  pastingFeed=true;updateAddFeed();
  try{
    const text=await navigator.clipboard.readText();
    const address=feedAddress(text);
    if(!address){
      setAddFeedBanner({title:'No link on clipboard',line:'Copy a direct RSS or Atom feed link first'});
      return;
    }
    if(!isExplicitFeedUrl(address)){
      setAddFeedBanner({title:'Not a feed link',line:shortFeedUrl(address)+' — paste a direct RSS or Atom feed URL'});
      return;
    }
    const existing=findFollowedFeed(address);
    if(existing){
      setAddFeedBanner({title:'Already followed',line:(existing.feed_title||shortFeedUrl(address))+' is already in your feeds'});
      return;
    }
    field.value=address;manualFeedPaste=false;
    if(feedLinkOpen)rememberFeedDraft(address);
    setAddFeedBanner({title:'Feed link ready',line:shortFeedUrl(address)});
  }catch{
    manualFeedPaste=false;updateAddFeed();
    setAddFeedBanner({title:'Clipboard access needed',line:'Allow clipboard paste access and tap Paste feed link again.'});
  }finally{
    pastingFeed=false;updateAddFeed();
  }
};
function openFeedFromLink(){
  const page=new URL(location.href),fragment=new URLSearchParams(page.hash.slice(1));
  const incoming=page.searchParams.get('url')??fragment.get('url');
  let draft='';
  if(incoming!==null){
    page.searchParams.delete('url');
    if(fragment.has('url')){
      fragment.delete('url');page.hash=fragment.size?fragment.toString():'';
    }
    try{window.history?.replaceState(window.history.state,'',page.href);}catch{/* An embedded browser may restrict history. */}
    draft=feedAddress(incoming);
    rememberFeedDraft(draft);
  }else{
    try{draft=feedAddress(updateStorage.getItem(feedDraftKey));}catch{/* Session storage is optional. */}
    if(!draft)return;
  }
  feedLinkOpen=true;
  manualFeedPaste=false;
  const connected=auth.hasSession()&&!demo;
  if(!draft){
    $('addFeedUrl').value='';
    setAddFeedBanner({title:'No link provided',line:'Copy a direct RSS or Atom feed link first'});
  }else if(!isExplicitFeedUrl(draft)){
    $('addFeedUrl').value='';
    setAddFeedBanner({title:'Not a feed link',line:shortFeedUrl(draft)+' — paste a direct RSS or Atom feed URL'});
  }else{
    $('addFeedUrl').value=draft;
    const existing=findFollowedFeed(draft);
    if(existing)setAddFeedBanner({title:'Already followed',line:(existing.feed_title||shortFeedUrl(draft))+' is already in your feeds'});
    else if(!connected)setAddFeedBanner({title:'Connect NewsBlur',line:'Connect NewsBlur here, or copy the URL into Add Feed in the Home Screen app.'});
    else setAddFeedBanner({title:'Feed link ready',line:shortFeedUrl(draft)});
  }
  if(connected)updateAddFeedFolders();
  updateAddFeed();
  if(!$('settings').open){
    if(settings.open)settings.open({focus:false});
    else $('settingsButton').onclick?.();
  }
  $('newsBlurSettings').open=true;
  $('addFeedSection').open=true;
  $('addFeedSection').scrollIntoView?.({block:'nearest'});
}
$('addFeedForm').onsubmit=async event=>{
  event.preventDefault();
  const field=$('addFeedUrl'),submittedUrl=field.value.trim();
  if(addingFeed||pastingFeed||appUpdating||demo||!auth.hasSession()||!submittedUrl)return;
  clearAddedFeedDetails();
  if(!isExplicitFeedUrl(submittedUrl)){
    field.value='';feedLinkOpen=false;manualFeedPaste=false;rememberFeedDraft('');
    setAddFeedBanner({title:'Not a feed link',line:shortFeedUrl(submittedUrl)+' — paste a direct RSS or Atom feed URL'});
    updateAddFeed();
    return;
  }
  const existing=findFollowedFeed(submittedUrl);
  if(existing){
    field.value='';feedLinkOpen=false;manualFeedPaste=false;rememberFeedDraft('');
    setAddFeedBanner({title:'Already followed',line:(existing.feed_title||shortFeedUrl(submittedUrl))+' is already in your feeds'});
    updateAddFeed();
    return;
  }
  const folder=JSON.parse($('addFeedFolder').value);
  const folderValue=JSON.stringify(folder);
  const folderLabel=formatFolderBreadcrumb(folder);
  addingFeed=true;addFeedBusyAction='adding';field.readOnly=true;$('account').disabled=true;updateAddFeed();
  setAddFeedBanner({title:'Adding feed…',line:shortFeedUrl(submittedUrl),folder:folderLabel});
  try{
    if(!navigator.onLine)throw new Error('Reconnect to add a feed.');
    const result=await api('add-feed',{url:submittedUrl,folder});
    if(result.code!==1)throw new Error('NewsBlur could not confirm the subscription.');
    field.value='';feedLinkOpen=false;manualFeedPaste=false;rememberFeedDraft('');
    const name=result.feed?.feed_title||result.feed?.title;
    const id=String(result.feed?.id??result.feed?.feed_id??'');
    const title=typeof name==='string'?name.trim():'';
    addedFeed=/^[1-9]\d*$/.test(id)?{id,title,folder,folderValue}:null;
    $('addedFeedTitle').value=title;
    setAddFeedBanner({title:'Feed added',line:title||shortFeedUrl(submittedUrl),isFeedName:Boolean(title),folder:folderLabel});
    if(!$('settings').open)readerStatus(title?'Added '+title:'Feed added.',true);
    sync();
  }catch(error){
    setAddFeedBanner({title:'Could not add feed',line:shortFeedUrl(submittedUrl),error:error.message||'Could not add the feed. Please retry.',failed:true});
  }finally{
    addingFeed=false;addFeedBusyAction=null;field.readOnly=false;$('account').disabled=busy;updateAddFeed();updateAddFeedFolders();
    window.dispatchEvent(new Event('fieldnotes:idle'));
  }
};
const moveAddedFeedBtn=$('moveAddedFeedSubmit');
if(moveAddedFeedBtn)moveAddedFeedBtn.onclick=async()=>{
  if(addingFeed||pastingFeed||appUpdating||!addedFeed||demo||!auth.hasSession())return;
  const targetValue=$('addFeedFolder').value;
  if(!targetValue||targetValue===addedFeed.folderValue)return;
  const nextFolder=JSON.parse(targetValue);
  const prevFolder=addedFeed.folder;
  addingFeed=true;addFeedBusyAction='moving';$('account').disabled=true;updateAddFeed();
  setAddFeedBanner({title:'Moving folder…',line:addedFeed.title||'Feed',isFeedName:Boolean(addedFeed.title),folder:formatFolderBreadcrumb(nextFolder)});
  try{
    if(!navigator.onLine)throw new Error('Reconnect to move this feed.');
    const result=await api('move-feed',{feed:addedFeed.id,from:[prevFolder],to:nextFolder});
    if(Array.isArray(result?.folders)){
      const paths=feedFolderPaths(result.folders,addedFeed.id);
      if(paths.length!==1||JSON.stringify(paths[0])!==targetValue)throw new Error('NewsBlur did not confirm the move. Please retry.');
      applyMovedFolders(result.folders);
    }else if(result?.code<0){
      throw new Error(result.message||'NewsBlur did not confirm the move. Please retry.');
    }else{
      sync();
    }
    addedFeed.folder=nextFolder;
    addedFeed.folderValue=targetValue;
    setAddFeedBanner({title:'Folder updated',line:addedFeed.title||'Feed',isFeedName:Boolean(addedFeed.title),folder:formatFolderBreadcrumb(nextFolder)});
  }catch(error){
    setAddFeedBanner({
      title:'Could not move folder',
      line:addedFeed.title||'Feed',
      isFeedName:Boolean(addedFeed.title),
      folder:formatFolderBreadcrumb(prevFolder),
      error:error.message||'NewsBlur did not confirm the move. Please retry.',
      failed:true
    });
  }finally{
    addingFeed=false;addFeedBusyAction=null;$('account').disabled=busy;updateAddFeed();updateAddFeedFolders();
    window.dispatchEvent(new Event('fieldnotes:idle'));
  }
};
$('addedFeedTitle').oninput=()=>{
  updateAddFeed();
};
$('renameAddedFeedForm').onsubmit=async event=>{
  event.preventDefault();
  if(appUpdating||$('renameAddedFeedSubmit').disabled||!addedFeed)return;
  const field=$('addedFeedTitle'),title=field.value.trim();
  const folderLabel=formatFolderBreadcrumb(addedFeed.folder);
  addingFeed=true;addFeedBusyAction='renaming';$('account').disabled=true;updateAddFeed();
  setAddFeedBanner({title:'Saving title…',line:title,isFeedName:true,folder:folderLabel});
  try{
    await saveNewsBlurFeedTitle(addedFeed.id,title);
    addedFeed.title=field.value=title;
    setAddFeedBanner({title:'Title updated',line:title,isFeedName:true,folder:folderLabel});
  }catch(error){
    setAddFeedBanner({
      title:'Could not save title',
      line:addedFeed.title,
      isFeedName:true,
      folder:folderLabel,
      error:error.message||'Could not save the title. Please retry.',
      failed:true
    });
  }finally{
    addingFeed=false;addFeedBusyAction=null;$('account').disabled=busy;updateAddFeed();updateAddFeedFolders();
    window.dispatchEvent(new Event('fieldnotes:idle'));
  }
};
$('account').onclick=async()=>{
  if(addingFeed||pastingFeed)return;
  undoToast.clear(false);
  if(auth.hasSession()){
    preTriageOverlay?.cancel();preTriageStore.reset();
    stopOfflineScan();clearReadingPosition(deviceStorage);liveReadingPosition=null;resume=null;version++;let message='Disconnected. Local NewsBlur access was cleared.';
    try{await auth.disconnect();}catch(error){message=error.message;}
    rememberFeedDraft('');feedLinkOpen=false;startDemo();readerStatus(message);
  }else{$('settings').close();$('clientId').value=auth.getClientId();$('loginError').textContent='';$('login').showModal();}
};
$('closeLogin').onclick=()=>$('login').close();
$('loginForm').onsubmit=async event=>{event.preventDefault();const button=event.currentTarget.querySelector('button');button.disabled=true;try{auth.setClientId($('clientId').value);location.assign(await auth.begin());}catch(error){$('loginError').textContent=error.message;button.disabled=false;}};
$('returnForm').onsubmit=async event=>{
  event.preventDefault();const button=event.currentTarget.querySelector('button');button.disabled=true;const value=$('pastedCode').value;$('pastedCode').value='';
  try{await auth.finish(value);demo=false;scopeChecked=false;countHasBaseline=false;issue='';version++;consumed.clear();deferred.clear();stories=[];selected='all';render();await sync();$('login').close();openFeedFromLink();}catch(error){$('loginError').textContent=error.message;}finally{button.disabled=false;}
};
function startDemo(){
  preTriageOverlay?.cancel();
  training.close();closeMoveFeed();closeEditFeed();
  addedFeed=null;manualFeedPaste=false;addFeedFolderPicked=false;addFeedBusyAction=null;$('addedFeedTitle').value='';
  $('addFeedUrl').value='';$('addFeedFolder').value='[]';setAddFeedBanner(null);
  trainingKeepHash=null;
  allScopeStart=[];recentScopeStarts.clear();
  clearScopeDial();
  stopOfflineScan();offlineScanError='';cancelRefillSync();undoToast?.clear(false);pendingUnfollow=null;unfollowWrites.clear();openingShuffle=false;readWrites.clear();unreadWrites.clear();offline.clear().then(()=>syncOfflineImages()).catch(()=>{});initialReconcile=true;
  scopePreviewToken++;scopePreview=null;$('scopePreviewContent').replaceChildren();$('scopePreview').hidden=true;pendingScopeEnter=null;scopeEntryAnimation?.cancel();scopeEntryAnimation=null;
  version++;completedScope=null;demo=true;scopeChecked=true;countHasBaseline=false;scanningMore=false;issue='';lastSync=lastNewsBlurMetadata=0;selected='all';scopeFeeds=[];consumed.clear();deferred.clear();prepared.clear();articleLeadRequests.clear();archivedPageRequests.clear();videoMetadata.clear();socialMetadata.clear();
  feeds={'1':{feed_title:'The Everyday',nt:2},'2':{feed_title:'Common Ground',nt:1}};rawFolders=[{Life:[1]},{Design:[2]}];loadSamples();readerStatus('Sample stories · connect in Settings');updateConnection();
}
window.addEventListener('fieldnotes:update-state',()=>{
  const active=Boolean(window.fieldnotesUpdate?.active),starting=active&&!appUpdating,finished=!active&&appUpdating;appUpdating=active;
  if(starting){scopePreviewToken++;scopePreview=null;$('scopePreview').hidden=true;stopOfflineScan();++version;syncAgain=false;scanningMore=false;for(const request of articleRequests)request.abort();}
  scheduleTextRetry();
  updateRefresh();
  if(!card.dataset.storyHash&&!busy&&!gestureActive)render();
  if(finished&&!demo)Promise.allSettled([...prepared.values(),syncTask]).then(()=>{
    if(appUpdating||demo)return;
    retryVisibleText();
    sync();
  });
});
window.addEventListener('fieldnotes:before-update',event=>{event.detail.defer=scopePickerOptions.active||raindropSyncing||raindropSettings.syncing||instapaperSyncing||instapaperSettings.syncing||Boolean(pendingInstapaperArchive)||instapaperArchiveWrites.active||addingFeed||training.active||moveDialog.open||editFeedDialog.open||imageViewer.active||navigationInProgress||returningHome||!navigator.onLine||busy||gestureActive||syncing||preparing>0||returnTidy?.active||Boolean(preTriageOverlay?.active)||undoToast?.active||readWrites.active||unreadWrites.active||Boolean(pendingUnfollow)||unfollowWrites.active||offline.writing||offline.saving||scopeEntryAnimation||$('login').open||$('settings').open;});
window.addEventListener('fieldnotes:save-update',()=>saveUpdateResume(updateStorage,{hash:stories[0]?.story_hash||'',scope:isBookmarkScope()?'all':selected,scrollY:isBookmarkScope()?0:window.scrollY,createdAt:Date.now(),authenticated:auth.hasSession(),deckTurn,consumedDemo:demo?[...consumed]:[],deferred:[...deferred]}));
for(const id of ['login','settings'])$(id).addEventListener('close',()=>{if(id==='settings'){topScroll.reset(window.scrollY);resetAddFeedOnSettingsClose();}window.dispatchEvent(new Event('fieldnotes:idle'));});
const preTriageAwayMs=15*60*1000;
const launchBrowserReturn=Boolean(resume?.browserReturn&&(!Number.isFinite(resume.createdAt)||Date.now()-resume.createdAt<preTriageAwayMs));
if(auth.hasSession()){
  openingShuffle=true;
  if(resume?.authenticated){
    selected=resume.scope;deckTurn=Number.isInteger(resume.deckTurn)?resume.deckTurn:0;
    if(Array.isArray(resume.deferred))resume.deferred.forEach(hash=>deferred.add(hash));
  }else resume=null;
  demo=false;render();updateConnection();
  if(offline.enabled)navigator.storage?.persist?.().catch(()=>{});
  const startupVersion=version;
  loadingNewsBlurCache=offline.enabled;
  if(!offline.enabled)sync();else Promise.all([offline.load(),offline.loadReadingStory()]).then(([saved,readingSnapshot])=>{
    loadingNewsBlurCache=false;
    const rawReadingStory=readingSnapshot?.story||readingSnapshot;
    const readingStory=rawReadingStory?offline.hydrate([rawReadingStory])[0]:null;
    if(demo)return;
    if(isBookmarkScope()){
      if(saved){feeds=saved.feeds;rawFolders=saved.folders;options();if(canAutoSwitchFromInstapaper()){scheduleInstapaperToNewsBlurSwitch();return;}if(scopeRead())updateCompletion();}
      refreshNewsBlurPicker();
      triggerPreTriageOnOpen();
      return;
    }
    if(startupVersion!==version)return;if(saved){feeds=saved.feeds;rawFolders=saved.folders;options();const ids=selected==='all'?Object.keys(feeds):scopeFeeds;stories=offline.list().filter(story=>ids.includes(String(story.story_feed_id)));
      const pinned=readingStory?.story_hash===resume?.hash&&readingStory&&eligibleStory(readingStory,feeds)&&ids.includes(String(readingStory.story_feed_id))&&
        !saved.pending.some(item=>item.hash===readingStory.story_hash&&item.action==='read')?readingStory:null;
      const current=resume?.hash&&(pinned||stories.find(story=>story.story_hash===resume.hash));
      if(current){
        const pendingReads=new Set(saved.pending.filter(item=>item.action==='read').map(item=>item.hash));
        const following=pinned?offline.hydrate(readingSnapshot?.following||[]).filter(story=>
          ids.includes(String(story.story_feed_id))&&eligibleStory(story,feeds)):[];
        const queue=appendUnread(stories,following,pendingReads,deferred,false);
        const startedReading=Boolean(resume.browserReturn||resume.scrollY>0);
        stories=placeResumedStory(queue,current,{favoriteIds:favoriteFeedIds(selected),startedReading,deferred});
        if(stories[0]?.story_hash===current.story_hash){
          resumedLaunchHash=current.story_hash;coldTidyPending=false;
          resumeScroll=resume.scrollY;
          resume.positionRestored=true;
        }
      }else stories=initialFavoriteOrder(stories,selected);
      options();render();updateOfflineStatus();}
    sync();
    triggerPreTriageOnOpen();
  });
}else{
  startDemo();
  if(resume&&!resume.authenticated){
    for(const hash of resume.consumedDemo||[])if(typeof hash==='string'&&hash.startsWith('sample:'))consumed.add(hash);
    if(Array.isArray(resume.deferred))resume.deferred.forEach(hash=>deferred.add(hash));
    selected=[...menu.folders,...menu.feeds].some(item=>item.value===resume.scope)?resume.scope:'all';
    scopeFeeds=[...menu.folders,...menu.feeds].find(item=>item.value===selected)?.feeds||[];
    deckTurn=Number.isInteger(resume.deckTurn)?resume.deckTurn:0;
    loadSamples();
    const current=stories.find(story=>story.story_hash===resume.hash);
    if(current){
      const startedReading=Boolean(resume.browserReturn||resume.scrollY>0);
      stories=placeResumedStory(stories,current,{favoriteIds:favoriteFeedIds(selected),startedReading,deferred});
      resumeScroll=stories[0]?.story_hash===current.story_hash?resume.scrollY:null;
      render();
    }
  }
  resume=null;
}
openFeedFromLink();
window.addEventListener('hashchange',()=>{
  if(!addingFeed&&new URLSearchParams(new URL(location.href).hash.slice(1)).has('url'))openFeedFromLink();
});
// iOS suspends PWAs. Refresh when active again; no promise of OS background jobs.
let returnTurn=0;
returnTidy=bindReturnTidy({page:window,document,
  canPlay:()=>!settings.preTriage?.()&&!training.active&&!moveDialog.open&&!editFeedDialog.open&&!imageViewer.active&&!scopeEntryAnimation&&stories.length>1&&card.dataset.storyHash===stories[0]?.story_hash&&!busy&&!gestureActive&&!$('login').open&&!$('settings').open&&!matchMedia('(prefers-reduced-motion: reduce)').matches&&Math.abs((window.visualViewport?.scale||1)-1)<0.01,
  everyReturn:()=>settings.tidyEveryReturn(),
  createEffect:({awayMs})=>scatterDeck(document.body,{stage,feeds,stories:stories.filter(story=>story.story_hash!==card.dataset.storyHash).slice(0,8),width:window.visualViewport?.width||window.innerWidth,height:window.visualViewport?.height||window.innerHeight,turn:++returnTurn,awayMs,target:()=>card.getBoundingClientRect()}),
  onIdle:()=>window.dispatchEvent(new Event('fieldnotes:idle'))
});

function canShowPreTriage({ignoreCooldown=false}={}){
  if(!ignoreCooldown&&preTriageStore.inCooldown())return false;
  return settings.preTriage?.()&&!preTriageOverlay?.active&&!training.active&&!moveDialog.open&&!editFeedDialog.open&&!imageViewer.active&&!scopeEntryAnimation&&!busy&&!gestureActive&&!$('login').open&&!$('settings').open&&Math.abs((window.visualViewport?.scale||1)-1)<0.01;
}
function buildDebugPreTriageStories(){
  // Debug pre-triage cards are strictly non-actionable test items and must never affect real articles.
  const sourcePool=[];
  if(!isBookmarkScope()&&stories.length)sourcePool.push(...stories.filter(s=>s.story_hash!==card.dataset.storyHash));
  if(offline.enabled)sourcePool.push(...offline.list().filter(s=>s.story_hash!==card.dataset.storyHash));
  if(!sourcePool.length)sourcePool.push(...sample);
  const seen=new Set(),unique=[];
  for(const story of sourcePool){
    if(!story?.story_hash||seen.has(story.story_hash))continue;
    seen.add(story.story_hash);
    unique.push({...story,story_hash:'debug-pre-triage:'+unique.length,__debugNonActionable:true});
    if(unique.length>=9)break;
  }
  const nowSec=Math.floor(Date.now()/1000);
  while(unique.length<9&&sample.length){
    const base=sample[unique.length%sample.length];
    unique.push({...base,story_hash:'debug-pre-triage:'+unique.length,story_timestamp:nowSec-(unique.length+1)*900,__debugNonActionable:true});
  }
  return unique;
}
function applyPreTriageCommit({discarded=[],stacked=[],skipped=false,debug=false}){
  // Debug mode is strictly for testing physics/UI: never modify real articles, NewsBlur state, or seen hashes.
  if(debug)return;
  if(skipped)preTriageStore.startCooldown();
  const handledStories=[...discarded,...stacked].filter(s=>s?.story_hash);
  if(handledStories.length){
    preTriageStore.markHandled(handledStories);
    const handledSet=new Set(handledStories.map(s=>s.story_hash));
    for(const pool of [stories,allScopeStart]){
      for(const item of pool||[]){
        if(item?.story_hash&&handledSet.has(item.story_hash))item.triaged=true;
      }
    }
  }

  if(discarded.length){
    const discardedHashes=new Set();
    for(const story of discarded){
      if(!story?.story_hash||consumed.has(story.story_hash))continue;
      discardedHashes.add(story.story_hash);
      consumed.add(story.story_hash);
      deferred.delete(story.story_hash);
      unreadRevision++;
      const feed=feeds[story.story_feed_id],bucket=storyScore(story)>0?'ps':'nt';
      if(feed)feed[bucket]=Math.max(0,Number(feed[bucket]||0)-1);
      if(!demo&&auth.hasSession()){
        if(!navigator.onLine)offline.markRead(story,{hold:0,queueWrite:true}).catch(()=>{});
        else{readWrites.add(story.story_hash);offline.markRead(story,{hold:0}).catch(()=>{});}
      }
    }
    if(discardedHashes.size){
      if(!isBookmarkScope())stories=stories.filter(s=>!discardedHashes.has(s.story_hash));
      allScopeStart=allScopeStart.filter(s=>!discardedHashes.has(s.story_hash));
      for(const [savedScope,start] of recentScopeStarts)recentScopeStarts.set(savedScope,start.filter(s=>!discardedHashes.has(s.story_hash)));
    }
  }

  if(stacked.length&&!isBookmarkScope()){
    const allowed=selected==='all'?null:new Set(scopeFeeds);
    const matching=stacked.filter(story=>eligibleStory(story,feeds)&&!consumed.has(story.story_hash)&&(!allowed||allowed.has(String(story.story_feed_id))));
    if(matching.length){
      const preserve=card.dataset.storyHash===stories[0]?.story_hash;
      stories=initialFavoriteOrder(appendUnread(stories,matching,consumed,deferred,preserve),selected,preserve&&keepOpenArticle());
    }
  }

  options();
  updateCount();
  applyDeck();
  if(!isBookmarkScope()&&!stories.length&&!busy&&!gestureActive)render();
  updateConnection();
}
function renderPreTriagePreview(target,story){
  const feed=feeds[story.story_feed_id]||{},post=linkPost(story),linkUrl=post?.sourceUrl||articleUrl(story,feed);
  const kind=shortPostKind(story,feed);
  const storyTitle=kind==='bluesky-post'||(kind&&!story.story_title)?shortPostTitle(story):decodeStoryTitle(story.story_title||'Untitled story',document);
  const h=document.createElement('h1');
  h.className='pre-triage-preview-title';
  h.append(storyTitleLink(storyTitle,linkUrl));
  target.append(h);

  const meta=document.createElement('div');
  meta.className='pre-triage-preview-meta';
  const author=articleAuthor(story,feed);
  const feedTitle=feed.feed_title||story.publisher||'';
  const byline=document.createElement('span');
  byline.textContent=[author,feedTitle].filter(Boolean).join(storyDetailsSeparator);
  const time=document.createElement('span');
  time.textContent=relativeTimeLabel(story);
  meta.append(byline,time);
  target.append(meta);

  const body=document.createElement('div');
  body.className='body pre-triage-preview-body';

  const coverUrl=articleCover(story),coverKey=articleImageKey(coverUrl);
  if(coverKey&&!post&&!kind&&!newsletterView(story)){
    const img=document.createElement('img');
    img.className='thumbnail';
    img.alt=imageFeedInfo(story).descriptions?.get(coverKey)||'';
    if(img.alt)img.title=img.alt;
    img.referrerPolicy='no-referrer';
    const fallback=storyCoverFallbacks.get(story);
    img.addEventListener('error',()=>{
      if(fallback&&img.dataset.fallbackTried!=='1'){img.dataset.fallbackTried='1';img.src=fallback;return;}
      img.hidden=true;
    });
    makeArticleImage(img);
    storyThumbnails.set(body,{image:img,url:coverUrl,key:coverKey});
    target.append(img);
  }

  renderStoryBody(body,story);
  target.append(body);

  // Hydrate full text, headline links, and lead media in the background without shifting the flip animation
  if(!story.__debugNonActionable&&!demo&&navigator.onLine){
    Promise.all([story.offlineReady?Promise.resolve(story):prepare(story),discoverPublisherHeadline(story)]).then(()=>{
      if(target.isConnected&&preTriageOverlay?.previewActive){
        if(bodyChanged(body,story))renderStoryBody(body,story);
        loadArticleLead(story,body);
      }
    }).catch(()=>{});
  }
}
function openPreTriageSession(triageStories,{debug=false}={}){
  if(!triageStories.length||!canShowPreTriage({ignoreCooldown:debug}))return;
  const headerRect=document.querySelector('.app-header')?.getBoundingClientRect?.();
  // When scrolled mid-article, the header is off-screen and the overlay sits cleanly
  // over the blurred temporary resume banner (with safe-area top inset).
  const topOffset=headerRect&&headerRect.height>0&&headerRect.bottom>0?headerRect.bottom:0;
  preTriageOverlay=createPreTriageOverlay(document.body,{
    stories:triageStories,
    feeds,
    blurTargets:[document.querySelector('main'),$('resumeBanner')],
    topOffset,
    turn:++returnTurn,
    debug,
    reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches,
    renderPreview:renderPreTriagePreview,
    onCommit:result=>{applyPreTriageCommit(result);},
    onClose:()=>{
      preTriageOverlay=null;
      window.dispatchEvent(new Event('fieldnotes:idle'));
    }
  });
}
function collectUnseenPreTriageStories(extra=[]){
  const byHash=new Map();
  const addPool=list=>{
    for(const story of list||[]){
      if(!story?.story_hash||byHash.has(story.story_hash))continue;
      if(!eligibleStory(story,feeds)||Number(story.read_status)===1)continue;
      if(consumed.has(story.story_hash)||deferred.has(story.story_hash)||story.triaged===true||story.story_hash===card.dataset.storyHash)continue;
      byHash.set(story.story_hash,story);
    }
  };
  addPool(extra);
  addPool(allScopeStart);
  if(offline.enabled)addPool(offline.list());
  if(!isBookmarkScope())addPool(stories);
  return preTriageStore.unseen([...byHash.values()]).sort((a,b)=>(publicationDate(b)?.getTime()||0)-(publicationDate(a)?.getTime()||0));
}
async function checkNewsBlurForPreTriage(token,deadline=Date.now()+coldTidyWindowMs){
  if(demo||!auth.hasSession()||!settings.preTriage?.()||preTriageStore.inCooldown())return;
  if(preTriageStore.isSeeded()&&Date.now()<=deadline&&canShowPreTriage()){
    const cachedUnseen=collectUnseenPreTriageStories();
    if(cachedUnseen.length){
      openPreTriageSession(cachedUnseen,{debug:false});
      return;
    }
  }
  preTriageChecking=true;
  let freshStories=[];
  try{
    if(navigator.onLine){
      const activeFeedIds=Object.keys(feeds).filter(id=>![false,0,'0','false'].includes(feeds[id]?.active));
      let ids=activeFeedIds.length&&activeFeedIds.length<=250?activeFeedIds:[];
      if(!ids.length){
        const metadata=await fetchArticles('feeds');
        if(metadata?.feeds)applyNewsBlurMetadata(metadata);
        ids=Object.keys(feeds).filter(id=>unreadCount(feeds[id])>0);
      }
      if(ids.length){
        const data=await fetchNewestScopePage(ids,1);
        freshStories=(data.stories||[]).filter(story=>eligibleStory(story,feeds)&&Number(story.read_status)!==1);
        if(offline.enabled&&freshStories.length){
          const cached=offline.reconcile(freshStories,{feeds,folders:rawFolders,excluded:consumed,complete:false});
          const byHash=new Map(cached.map(story=>[story.story_hash,story]));
          freshStories=freshStories.map(story=>byHash.get(story.story_hash)||story);
        }
      }
    }
    if(token!==preTriageCheckToken||!canShowPreTriage())return;
    if(!preTriageStore.isSeeded()){
      preTriageStore.seed([...allKnownNewsBlurHashes(),...freshStories.map(s=>s.story_hash)]);
      return;
    }
    if(Date.now()>deadline)return;
    const unseen=collectUnseenPreTriageStories(freshStories);
    if(Date.now()>deadline)return;
    if(unseen.length)openPreTriageSession(unseen,{debug:false});
  }catch{return;}
  finally{if(token===preTriageCheckToken)preTriageChecking=false;}
}
function triggerPreTriageOnOpen(){
  if(!preTriageColdPending||loadingNewsBlurCache||document.visibilityState==='hidden')return;
  if(!settings.preTriage?.()){preTriageColdPending=false;return;}
  if(launchBrowserReturn){preTriageColdPending=false;return;}
  const isDebug=settings.tidyEveryReturn();
  if(!isDebug&&preTriageStore.inCooldown()){preTriageColdPending=false;return;}
  if(!canShowPreTriage({ignoreCooldown:isDebug}))return;
  preTriageColdPending=false;
  if(isDebug){
    openPreTriageSession(buildDebugPreTriageStories(),{debug:true});
    return;
  }
  const token=++preTriageCheckToken;
  checkNewsBlurForPreTriage(token,Date.now()+4000);
}
function handlePreTriageLeave(){
  preTriageCheckToken++;
  preTriageChecking=false;
  if(preTriageAway||!settings.preTriage?.())return;
  preTriageLeftAt=Date.now();
  preTriageAway=true;
}
function handlePreTriageReturn(){
  if(document.visibilityState==='hidden'||!preTriageAway)return;
  preTriageAway=false;
  if(!settings.preTriage?.())return;
  const awayMs=Math.max(0,Date.now()-preTriageLeftAt);
  const isDebug=settings.tidyEveryReturn();
  if(!isDebug&&awayMs<preTriageAwayMs)return;
  if(!canShowPreTriage({ignoreCooldown:isDebug}))return;
  if(isDebug){
    openPreTriageSession(buildDebugPreTriageStories(),{debug:true});
    return;
  }
  const token=++preTriageCheckToken;
  checkNewsBlurForPreTriage(token,Date.now()+coldTidyWindowMs);
}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')handlePreTriageLeave();else handlePreTriageReturn();});
window.addEventListener('pagehide',handlePreTriageLeave);
window.addEventListener('pageshow',event=>{if(event.persisted)handlePreTriageReturn();});

playColdTidy();
triggerPreTriageOnOpen();
function refreshPublicationLabels(){for(const time of document.querySelectorAll?.('.meta time[datetime]')||[])time.textContent=publicationLabel({story_date:time.dateTime});}
function foreground(){if(document.visibilityState==='hidden'){cancelInstapaperToNewsBlurSwitch();commitPendingInstapaperArchive();scheduleTextRetry();return;}updateConnection();retryVisibleText();hydrateVisibleVideoLinks();refreshPublicationLabels();if(isInstapaperScope()){instapaperManualBaseline=null;if(canAutoSwitchFromInstapaper()){scheduleInstapaperToNewsBlurSwitch();return;}}if(isBookmarkScope())refreshNewsBlurPicker();else if(auth.hasSession()&&!demo){flushPendingWrites().catch(()=>{});}if(!isBookmarkScope()&&auth.hasSession()&&!demo&&Date.now()-lastSync>15000){if(navigator.onLine)openingShuffle=true;retryUnread();}}
document.addEventListener('visibilitychange',foreground);
window.addEventListener('pagehide',()=>commitPendingInstapaperArchive());
window.addEventListener('pageshow',event=>{if(event.persisted)foreground();});
navigator.serviceWorker?.addEventListener('controllerchange',()=>syncOfflineImages());
window.addEventListener('online',()=>{for(const [hash,entry] of articleLeadRequests)if(entry.failed)articleLeadRequests.delete(hash);if(instapaperArchiveWrites.failed)instapaperArchiveWrites.retry();retryVisibleText();hydrateVisibleVideoLinks();if(isBookmarkScope())refreshNewsBlurPicker();else if(auth.hasSession()&&!demo){flushPendingWrites().catch(()=>{});retryUnread();downloadOffline();}});
window.addEventListener('offline',()=>{openingShuffle=false;try{syncController?.abort();}catch{}scheduleTextRetry();stopOfflineScan();updateOfflineStatus();if(auth.hasSession()){issue='Offline · unread sync will retry when the connection returns.';updateConnection();}});
setInterval(()=>{if(document.visibilityState==='hidden')return;refreshPublicationLabels();if(isBookmarkScope())refreshNewsBlurPicker();else if(auth.hasSession()&&!demo)retryUnread();},120000);

if('ResizeObserver'in window)new ResizeObserver(()=>{
  if(deckResizeFrame||busy||gestureActive)return;
  deckResizeFrame=requestAnimationFrame(()=>{deckResizeFrame=0;if(!busy&&!gestureActive)applyDeck();});
}).observe(card);
window.addEventListener('resize',()=>scheduleViewportRefresh({relayout:true}));
window.visualViewport?.addEventListener?.('resize',()=>scheduleViewportRefresh({relayout:true}));
window.visualViewport?.addEventListener?.('scroll',()=>scheduleViewportRefresh({relayout:false}));

const selectionDismissal=bindSelectionDismissal(document);
