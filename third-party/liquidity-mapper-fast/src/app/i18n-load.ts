import { LANGUAGES, pickLanguage, savedLanguage, setLanguage, type Pack } from './i18n.ts';

/** The language files, each fetched only when its language is the one in use. */
const packs = import.meta.glob<Pack>('./i18n/*.json', { import: 'default' });

/**
 * Decide the language (the address, then Settings, then the browser) and have its words ready, so the page is built in it from the first
 * frame. A language file that cannot be fetched leaves the page in English rather than not starting.
 */
let change=0;
export async function switchLanguage(code:string){
  if(code!=='zh'&&code!=='en'||document.documentElement.lang===code){change++;return}
  const request=++change,words=await packs['./i18n/zh.json']!();if(request!==change)return;
  const dictionary=new Map<string,string>();const ambiguous=new Set<string>();
  for(const [en,zh] of Object.entries(words))if(typeof zh==='string'&&!en.includes('{')&&!en.includes(' [')){
    const from=code==='zh'?en:zh,to=code==='zh'?zh:en;
    if(dictionary.has(from)&&dictionary.get(from)!==to)ambiguous.add(from);else dictionary.set(from,to);
  }
  // Static labels created at boot keep their listeners. Dynamic labels use t() on the next render.
  const translate=(value:string)=>{const key=value.trim(),target=dictionary.get(key);return target&&!ambiguous.has(key)?value.replace(key,()=>target):value};
  const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
  for(let n=walker.nextNode();n;n=walker.nextNode())if(n.nodeValue&&!n.parentElement?.closest('script,style,textarea,[contenteditable]')){const next=translate(n.nodeValue);if(next!==n.nodeValue)n.nodeValue=next;}
  for(const el of document.querySelectorAll('[title],[aria-label],[data-tip],[placeholder]'))for(const a of ['title','aria-label','data-tip','placeholder']){const value=el.getAttribute(a);if(value&&value!==translate(value))el.setAttribute(a,translate(value))}
  setLanguage(code,code==='zh'?words:{});document.documentElement.lang=code;
}
export async function loadLanguage(): Promise<string> {
  const code = pickLanguage(navigator.languages?.length ? navigator.languages : [navigator.language], LANGUAGES.map(l => l.code), savedLanguage(), new URLSearchParams(window.location.search).get('lang'));
  const load = packs[`./i18n/${code}.json`];
  let spoken = 'en';
  if (code !== 'en' && load) {
    try { setLanguage(code, await load()); spoken = code; } catch (error) { console.error(`The ${code} language file could not be loaded; the page stays in English.`, error); }
  }
  if (spoken === 'en') setLanguage('en');
  document.documentElement.lang = spoken;
  return spoken;
}
