// Original v1.655 export columns, verified against brew_engine.js blob
// cf3125683cf8095761b1057377bc7d0c1de0ea45. No owner inference or import.
export const LEGACY_V1655_COLUMNS=["고유ID","저장일시","구분코드","작성자","레시피이름","드리퍼","산지키","원두량(g)","분쇄설정방식","그라인더ID","그라인더눈금","일반분쇄도단계","실측TDS(%)","실측음료무게(g)","물온도(℃)","추출시간(초)","물의양(g)","수율정보","맛한줄평","측정상태","레시피유형","바리스타프리셋ID","드리퍼표시명","향미산미","향미단맛","향미쓴맛","시음기록ID","전체만족도(0.5단위)","재추출의향","개인메모"] as const;
export const LEGACY_FILE_MAX=8*1024*1024;
function parseRows(raw:string){
 const text=raw.replace(/^\uFEFF/,""),rows:string[][]=[];let row:string[]=[],cell="",quoted=false,closed=false;
 const field=()=>{row.push(cell);cell="";closed=false;if(row.length>100)throw Error("CSV_COLUMNS");};
 const line=()=>{field();if(row.some(v=>v!==""))rows.push(row);row=[];if(rows.length>5001)throw Error("CSV_ROWS");};
 for(let i=0;i<text.length;i++){
  const ch=text[i];
  if(quoted){if(ch==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=ch;continue;}
  if(ch===","){field();continue;}
  if(ch==="\r"||ch==="\n"){if(ch==="\r"&&text[i+1]==="\n")i++;line();continue;}
  if(closed)throw Error("CSV_QUOTE");
  if(ch==='"'){if(cell!=="")throw Error("CSV_QUOTE");quoted=true;continue;}
  cell+=ch;
 }
 if(quoted)throw Error("CSV_QUOTE");
 if(row.length||cell||closed)line();
 return rows;
}
export function reviewLegacyFile(raw:string,kind:"csv"|"json"){
 if(new TextEncoder().encode(raw).byteLength>LEGACY_FILE_MAX)throw Error("FILE_SIZE");
 if(kind==="json"){
  const obj:unknown=JSON.parse(raw.replace(/^\uFEFF/,""));
  if(!obj||typeof obj!=="object"||Array.isArray(obj))throw Error("STORAGE_EXPORT");
  const counts:Record<string,number|null>={};
  for(const key of ["ohBaristaCumulativeRecipesDB_v3","brewmap_tasting_logs_v1652"]){
   if(!Object.hasOwn(obj,key)){counts[key]=null;continue;}
   const value=(obj as Record<string,unknown>)[key],parsed=typeof value==="string"?JSON.parse(value):value;
   if(!Array.isArray(parsed)||parsed.length>5000||parsed.some(r=>!r||typeof r!=="object"||Array.isArray(r)))throw Error("STORAGE_RECORDS");
   counts[key]=parsed.length;
  }
  if(Object.values(counts).every(v=>v===null))throw Error("LEGACY_KEYS_MISSING");
  return {kind:"json" as const,recipes:counts.ohBaristaCumulativeRecipesDB_v3,tastings:counts.brewmap_tasting_logs_v1652};
 }
 const rows=parseRows(raw),header=rows.shift();
 if(!header||header.length!==LEGACY_V1655_COLUMNS.length||header.some((v,i)=>v!==LEGACY_V1655_COLUMNS[i]))throw Error("CSV_V1655_HEADER");
 if(rows.some(r=>r.length!==header.length))throw Error("CSV_ROW_WIDTH");
 const ix=(k:typeof LEGACY_V1655_COLUMNS[number])=>header.indexOf(k);
 const seen=new Set<string>();let duplicates=0,missingIds=0,actualPair=0,missingOrInvalidPair=0,invalidDose=0;
 const positive=(v:string)=>/^\d+(?:\.\d+)?$/.test(v.trim())&&Number.isFinite(Number(v))&&Number(v)>0;
 for(const r of rows){
  const key=r[ix("고유ID")].trim();if(!key)missingIds++;else if(seen.has(key))duplicates++;else seen.add(key);
  if(!positive(r[ix("원두량(g)")]))invalidDose++;
  if(positive(r[ix("실측TDS(%)")])&&Number(r[ix("실측TDS(%)")])<=100&&positive(r[ix("실측음료무게(g)")]))actualPair++;else missingOrInvalidPair++;
 }
 return {kind:"csv" as const,total:rows.length,duplicates,missingIds,actualPair,missingOrInvalidPair,invalidDose};
}
