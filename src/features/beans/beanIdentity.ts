import type {BeanMasterView} from "../slice1/slice1Types";
type BeanInput=Omit<BeanMasterView,"id">;
const normalized=(v:string)=>v.normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ");
const aliases:Record<string,string>={
 "ethiopia":"에티오피아","ethiopian":"에티오피아","kenya":"케냐","colombia":"콜롬비아","brazil":"브라질","panama":"파나마",
 "yirgacheffe":"예가체프","예르가체프":"예가체프","guji":"구지","washed":"워시드","natural":"내추럴","honey":"허니"
};
const missing=new Set(["","unknown","미확인","미상","not stated","n/a"]);
const value=(v:string)=>{const n=normalized(v);return missing.has(n)?"":(Object.hasOwn(aliases,n)?aliases[n]:n);};
const setValue=(v:string)=>[...new Set(v.split(/[,;，]/).map(value).filter(Boolean))].sort().join("|");
export const identityFields=["country","region","subregion","farm","producer","cooperative","mill","species","varieties","process"] as const;
type IdentityField=typeof identityFields[number];
export type BeanCandidate={bean:BeanMasterView;level:2|3|4;matched:IdentityField[];conflicts:IdentityField[];unknown:IdentityField[]};
function comparable(k:IdentityField,v:string){return k==="varieties"||k==="process"?setValue(v):value(v);}
export function compareReportedBean(input:BeanInput,bean:BeanMasterView):BeanCandidate{
 const matched:IdentityField[]=[],conflicts:IdentityField[]=[],unknown:IdentityField[]=[];
 for(const k of identityFields){
  const a=comparable(k,input[k]??""),b=comparable(k,bean[k]??"");
  if(!a||!b){unknown.push(k);continue;}
  if(a===b){matched.push(k);continue;}
  // Free-text regional/farm/producer labels may be hierarchical or aliases.
  // Report only unambiguous differences in these user-reported scalar fields.
  if(k==="country"||k==="process"||k==="varieties"||k==="species")conflicts.push(k);else unknown.push(k);
 }
 // The v1 view lacks evidence/species/subregion. It cannot certify Level 1.
 const level=conflicts.length?4:matched.includes("country")&&matched.includes("process")&&matched.some(k=>k==="farm"||k==="producer"||k==="varieties")?2:3;
 return {bean,level,matched,conflicts,unknown};
}
export function findReportedCandidates(input:BeanInput,beans:readonly BeanMasterView[]):BeanCandidate[]{
 const q=normalized(input.name),country=value(input.country);
 if(!q&&!country)return [];
 return beans.filter(b=>{
  const n=normalized(b.name);
  return (!!q&&!!n&&(n.includes(q)||q.includes(n)))||!!country&&value(b.country)===country;
 }).map(b=>compareReportedBean(input,b)).sort((a,b)=>Number(normalized(b.bean.name)===q)-Number(normalized(a.bean.name)===q)||a.level-b.level||b.matched.length-a.matched.length||a.bean.name.localeCompare(b.bean.name,"ko")).slice(0,10);
}
export function filterRegisteredBeans(beans:readonly BeanMasterView[],query:string):BeanMasterView[]{
 const q=normalized(query);if(!q)return [...beans];
 return beans.filter(b=>[b.name,b.country,b.region,b.subregion??"",b.farm,b.producer,b.cooperative??"",b.mill??"",b.species??"",b.varieties,b.process].some(v=>normalized(v).includes(q)||value(v)===value(q)));
}

/** Existing DB labels only. A suggestion is not a new source or an identity decision. */
export type SuggestionField="country"|"region"|"subregion"|"farm"|"producer"|"cooperative"|"mill"|"species"|"varieties"|"process"|"altitude";
export type BeanSuggestion={value:string;count:number};
const parentFields:Record<SuggestionField,readonly SuggestionField[]>={
 country:[],region:["country"],subregion:["country","region"],
 farm:["country","region","subregion"],producer:["country","region","subregion","farm"],
 cooperative:["country","region","subregion"],mill:["country","region","subregion","cooperative"],
 species:["country"],varieties:["country","region","subregion","farm","species"],
 process:["country","region","subregion","farm"],altitude:["country","region","subregion","farm"]
};
export function beanFieldSuggestions(input:BeanInput,beans:readonly BeanMasterView[],field:SuggestionField):BeanSuggestion[]{
 const parents=parentFields[field];
 if(field!=="country"&&!value(input.country))return [];
 if(field==="subregion"&&!value(input.region))return [];
 const counts=new Map<string,BeanSuggestion>();
 for(const bean of beans){
  if(!parents.every(k=>!value(input[k]??"")||value(input[k]??"")===value(bean[k]??"")))continue;
  const raw=(bean[field]??"").trim(),key=value(raw);
  if(!key)continue;
  const seen=counts.get(key);if(seen)seen.count++;else counts.set(key,{value:raw,count:1});
 }
 return [...counts.values()].sort((a,b)=>b.count-a.count||a.value.localeCompare(b.value,"ko")).slice(0,12);
}
export function hasReportedIdentityCandidate(input:BeanInput,beans:readonly BeanMasterView[]){
 const q=normalized(input.name);
 // Check all records, not just the ten rendered candidates.
 return beans.some(b=>{
  const c=compareReportedBean(input,b);
  return c.level===2||c.level===3&&!!q&&normalized(b.name)===q;
 });
}
