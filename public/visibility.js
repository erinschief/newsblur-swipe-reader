// Match NewsBlur UserSubscription.score_story: a manual -2 beats likes;
// otherwise a non-feed like wins, then a non-feed dislike, then feed training.
export function storyScore(story){
  if(story.score!==undefined&&story.score!==null&&Number.isFinite(Number(story.score)))return Number(story.score);
  const intelligence=story.intelligence;if(!intelligence)return 0;
  const fields=['author','author_regex','tags','title','title_regex','text','text_regex','url','url_regex','prompt'];
  const scores=fields.map(key=>Number(intelligence[key])||0),minimum=Math.min(...scores);
  if(minimum<=-2)return minimum;
  if(Math.max(...scores)>0)return 1;
  if(minimum<0)return -1;
  return Number(intelligence.feed)||0;
}
export function isVisible(story){return storyScore(story)>=0;}
export function isActive(feed){return ![false,0,'0','false'].includes(feed?.active);}
export function eligibleStory(story,feeds){return isVisible(story)&&isActive(feeds?.[story.story_feed_id]);}
export function unreadBuckets(feeds){
  const counts={focused:0,neutral:0,hidden:0,muted:0,mutedFeeds:0};
  for(const feed of Object.values(feeds)){if(!isActive(feed)){counts.mutedFeeds++;counts.muted+=['ps','nt','ng'].reduce((n,k)=>n+Math.max(0,Number(feed?.[k])||0),0);continue;}for(const [name,key]of [['focused','ps'],['neutral','nt'],['hidden','ng']])counts[name]+=Math.max(0,Number(feed?.[key])||0);}
  return {...counts,visible:counts.focused+counts.neutral};
}
export function hasMoreStories(data,limit=100){
  if(typeof data.has_more==='boolean')return data.has_more;
  return (data.stories?.length||0)>=limit||Number(data.hidden_stories_removed||data.hidden_stories_count||0)>0;
}
// Server filtering can make full source pages short or empty. Only has_more,
// not the returned visible length, is a reliable stopping signal.
export async function readVisibleWindow(fetchPage,{startPage=1,maxPages=16,known=new Set(),target=2,scanToKnown=false}={}){
  const stories=[];let page=startPage,more=true;
  for(let attempt=0;attempt<maxPages&&page<=400;attempt++,page++){
    const data=await fetchPage(page),batch=(data.stories||[]).filter(isVisible);
    stories.push(...batch);more=hasMoreStories(data)&&page<400;
    const overlap=batch.some(story=>known.has(story.story_hash));
    const fresh=stories.filter(s=>!known.has(s.story_hash)&&Number(s.read_status)!==1);
    if(!more|| (scanToKnown?overlap:fresh.length>=target))return {stories,more,nextPage:page+1,exhausted:!more};
  }
  return {stories,more,nextPage:page,exhausted:!more};
}
export function publicationDate(story){
  const timestamp=Number(story.story_timestamp);
  if(Number.isFinite(timestamp)&&timestamp>0){const date=new Date(timestamp*1000);if(!Number.isNaN(+date))return date;}
  const raw=story.story_date;
  if(!raw)return null;
  // NewsBlur legacy feed dates without a timezone represent UTC.
  const normalized=/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(?::\d\d(?:\.\d+)?)?$/.test(raw)?raw.replace(' ','T')+'Z':raw;
  const date=new Date(normalized);return Number.isNaN(+date)?null:date;
}
export const storyDetailsSeparator=' · ';
const numberWords=['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve'];
const calendarFormatters=new Map(),relativeFormatters=new Map(),actualFormatters=new Map();
function cached(map,key,create){
  let value=map.get(key);
  if(!value){
    if(map.size>=32)map.clear();
    value=create();
    map.set(key,value);
  }
  return value;
}
export function publicationLabel(story,locale,timezone,now=new Date()){
  const date=publicationDate(story);if(!date)return '';
  const zone=timezone?{timeZone:timezone}:{},zoneKey=timezone||'';
  // Compare calendar days in the display timezone, including 23/25-hour DST days.
  const calendar=cached(calendarFormatters,zoneKey,()=>new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn',{year:'numeric',month:'numeric',day:'numeric',...zone}));
  const day=value=>{const parts=Object.fromEntries(calendar.formatToParts(value).map(part=>[part.type,part.value]));return Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day))/86400000;};
  const age=day(now)-day(date),recent=age===0||age===1;
  const distance=Math.abs(age),unit=distance<7?'day':distance<28?'week':distance<365?'month':'year';
  const divisor={day:1,week:7,month:30.4375,year:365.25}[unit];
  const numeric=unit==='day'?'auto':'always';
  const formatter=cached(relativeFormatters,(locale||'')+'|'+numeric,()=>new Intl.RelativeTimeFormat(locale,{numeric}));
  let relative=formatter.format(-Math.sign(age)*Math.round(distance/divisor),unit);
  if(/^en(?:-|$)/i.test(formatter.resolvedOptions().locale)){
    relative=relative.replace(/\b([1-9]|1[0-2])\b/g,number=>numberWords[Number(number)]);
  }
  relative=relative.charAt(0).toLocaleUpperCase(locale)+relative.slice(1);
  const actualFormatter=cached(actualFormatters,(locale||'')+'|'+zoneKey+'|'+(recent?1:0),()=>new Intl.DateTimeFormat(locale,{month:'short',day:'numeric',year:'numeric',...(recent?{hour:'numeric',minute:'2-digit'}:{}),...zone}));
  return relative+storyDetailsSeparator+actualFormatter.format(date);
}
