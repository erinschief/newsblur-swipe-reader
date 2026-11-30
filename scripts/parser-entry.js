import Defuddle from 'defuddle';
import {Document,DOMParser} from 'linkedom/worker';

// These are LinkeDOM's private DOM classes, never the browser's DOM prototypes.
// Keep clones from falling through to the live page's style/layout or location APIs.
const defaultView=Object.getOwnPropertyDescriptor(Document.prototype,'defaultView').get;
const views=new WeakMap();
Object.defineProperty(Document.prototype,'defaultView',{get(){
  if(!views.has(this)){
    const doc=this;
    views.set(doc,new Proxy(defaultView.call(doc),{get(target,key){
      if(key==='getComputedStyle'||key==='fetch')return undefined;
      if(key==='location')return doc.URL?new URL(doc.URL):undefined;
      return Reflect.get(target,key);
    }}));
  }
  return views.get(this);
}});
export function parseDocument(html,url){
  const doc=new DOMParser().parseFromString(html,'text/html');
  doc.URL=url;
  // A publisher-controlled base URL must not change the saved article's origins.
  for(const base of doc.querySelectorAll('base'))base.remove();
  return doc;
}
export function extractDocument(doc,url){
  return new Defuddle(doc,{url,useAsync:false,fetch:()=>{throw new Error('Parser network requests are disabled.');}}).parse();
}
