export const trainingTypes={title:'titles',author:'authors',tag:'tags'};
export const trainingSentiments={dislike:'Dislike',like:'Like',hide:'Hide'};
const scores={1:'like','-1':'dislike','-2':'hide'};
const actions={like:'like',dislike:'dislike',hide:'super_dislike'};
const owns=(object,key)=>Object.hasOwn(object,key);

export function tokenizeTitle(title){
  return Array.from(title.matchAll(/\$?[\p{L}\p{N}]+|[^\s]/gu),match=>({
    text:match[0],start:match.index,end:match.index+match[0].length
  }));
}
export function composePhrase(title,tokens,selected){
  let previous;
  return [...selected].sort((a,b)=>a-b).map(index=>{
    const current=tokens[index];
    const separator=previous===undefined?'':index===previous+1?title.slice(tokens[previous].end,current.start):' ';
    previous=index;
    return separator+current.text;
  }).join('');
}
export function ruleKey(type,value){return JSON.stringify([type,value]);}

export function readFeedRules(data){
  const payload=data?.payload;
  if(!payload||typeof payload!=='object'||!Object.values(trainingTypes).every(key=>
    payload[key]&&typeof payload[key]==='object'&&!Array.isArray(payload[key])
  ))throw new Error('NewsBlur did not return the feed’s training rules.');
  const rules=new Map();
  for(const [type,key] of Object.entries(trainingTypes)){
    const scopes=payload[key+'_scope']||{};
    for(const [value,score] of Object.entries(payload[key])){
      const sentiment=owns(scores,score)?scores[score]:null;
      if(!sentiment||!value||scopes[value]?.scope&&scopes[value].scope!=='feed')continue;
      rules.set(ruleKey(type,value),{type,value,sentiment});
    }
  }
  return rules;
}

export function trainingChanges(baseline,draft){
  const changes=[];
  for(const [key,rule] of draft){
    const before=baseline.get(key)?.sentiment||null;
    if(before!==rule.sentiment)changes.push({...rule,before});
  }
  return changes;
}

export function trainingFields(feed,changes){
  if(!/^\d+$/.test(String(feed||''))||Number(feed)<=0)throw new Error('This feed cannot be trained.');
  if(!Array.isArray(changes)||!changes.length)throw new Error('There are no training changes to save.');
  const fields=new URLSearchParams({feed_id:String(feed),scope:'feed'});
  for(const {type,value,sentiment,before} of changes){
    const action=sentiment===null&&owns(actions,before)?'remove_'+actions[before]:owns(actions,sentiment)?actions[sentiment]:null;
    if(!owns(trainingTypes,type)||!action||typeof value!=='string'||!value.trim()||Array.from(value).length>255){
      throw new Error('NewsBlur training rules must contain between 1 and 255 characters.');
    }
    fields.append(action+'_'+type,value);
  }
  return fields;
}

export function storyTrainingValues(story,type){
  const raw=type==='author'?story.story_authors:story.story_tags;
  const values=Array.isArray(raw)?raw:typeof raw==='string'&&type==='author'?[raw]:[];
  return [...new Set(values.map(value=>typeof value==='string'?value.trim():'').filter(value=>value&&(type!=='author'||!/^unknown author$/i.test(value))))];
}

export function readFeedMetadata(data){
  const parseList=(raw,isAuthor)=>{
    const counts=new Map();
    if(!Array.isArray(raw))return counts;
    for(const entry of raw){
      const name=typeof entry?.[0]==='string'?entry[0].trim():typeof entry==='string'?entry.trim():'';
      if(!name||(isAuthor&&/^unknown author$/i.test(name)))continue;
      const count=Number(entry?.[1]);
      counts.set(name,Number.isFinite(count)&&count>0?Math.round(count):0);
    }
    return counts;
  };
  return {
    tags:parseList(data?.feed_tags,false),
    authors:parseList(data?.feed_authors,true)
  };
}

export function sortSiteKeys(keys,baseline,draft,counts=new Map()){
  const countFor=value=>{
    if(counts.has(value))return counts.get(value)||0;
    const lower=value.toLowerCase();
    for(const [name,count] of counts){
      if(name.toLowerCase()===lower)return count||0;
    }
    return 0;
  };
  return [...keys].sort((a,b)=>{
    const aRule=draft.get(a),bRule=draft.get(b);
    const aActive=(baseline.get(a)?.sentiment||(!baseline.has(a)&&aRule?.sentiment))?1:0;
    const bActive=(baseline.get(b)?.sentiment||(!baseline.has(b)&&bRule?.sentiment))?1:0;
    if(aActive!==bActive)return bActive-aActive;
    const aCount=countFor(aRule?.value||''),bCount=countFor(bRule?.value||'');
    if(aCount!==bCount)return bCount-aCount;
    return (aRule?.value||'').localeCompare(bRule?.value||'',undefined,{sensitivity:'base'});
  });
}

