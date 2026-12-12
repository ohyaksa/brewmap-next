import {useState} from "react";
import {LEGACY_BEAN_PROFILES,LEGACY_RECIPE_CATALOG_SOURCE} from "../recipes/originalRecipeCatalog";
import preferred from "../recipes/preferredVendorBeans.json";
import {ADDITIONAL_VENDOR_BEANS} from "../recipes/additionalVendorBeans";

type ReferenceBean=Readonly<{id:string;name:string;country:string|null;region:string|null;variety:string|null;process:string|null;source:string;kind:"legacy"|"product"|"blend"}>;
const clean=(v:unknown):string|null=>typeof v==="string"&&v.trim()?v:null;
export function referenceBeanRows():readonly ReferenceBean[]{
 const legacy=Object.values(LEGACY_BEAN_PROFILES).map(p=>({id:p.id,name:p.name,country:clean(p.country),region:clean(p.region),variety:clean(p.variety),process:clean(p.process),source:"v1.655 원본 참고 프로필",kind:p.id==="darkblend"?"blend" as const:"legacy" as const}));
 const g2=preferred.products.filter(p=>p.legacyProfileId==="yirgacheffe_g2").map(p=>({id:p.legacyProfileId,name:p.productName,country:"에티오피아",region:clean(p.region),variety:clean(p.variety),process:clean(p.process),source:p.vendor+" 상품 참고 · "+p.sourceCode,kind:"product" as const}));
 const extra=ADDITIONAL_VENDOR_BEANS.map(p=>({id:p.id,name:p.productName,country:clean(p.country),region:clean(p.region),variety:clean(p.variety),process:p.decaffeination?clean(p.decaffeination)+" 디카페인 · 기초 가공 미확인":clean(p.process),source:p.vendor+" 상품 참고",kind:"product" as const}));
 return Object.freeze([...legacy,...g2,...extra].map(p=>Object.freeze(p)));
}
const rows=referenceBeanRows();
const norm=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/\s+/g,"");
export function filterReferenceBeans(items:readonly ReferenceBean[],q:string){
 const needle=norm(q);
 return items.filter(p=>!needle||[p.name,p.country,p.region,p.variety,p.process].some(v=>v!==null&&norm(v).includes(needle)));
}
export default function ReferenceBeanPanel(){
 const [query,setQuery]=useState("");
 const [selected,setSelected]=useState("");
 const filtered=filterReferenceBeans(rows,query);
 const current=filtered.find(p=>p.id===selected);
 return <section className="data-panel" aria-label="공용 참고 원두">
  <details>
   <summary><strong>공용 참고 원두 {rows.length}종</strong> · 개인 재고와 별도</summary>
   <p className="form-guidance">기존 24종과 추가 상품 6종의 참고 자료입니다. 실제 구매·재고·개인 원두로 등록되지 않으며, 산지·품종·가공 정보 및 동일 원두 여부는 미검증입니다.</p>
   <div className="entry-form">
    <label>참고 원두 검색<input value={query} onChange={e=>{setQuery(e.target.value);setSelected("");}} placeholder="원두명·국가·품종·가공방식"/></label>
    <label>참고 원두 선택<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">선택해 주세요 ({filtered.length}종)</option>{filtered.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
   </div>
   {current&&<div className="record-list" aria-label="참고 원두 상세"><strong>{current.name}</strong><p>{current.kind==="blend"?"블렌드 참고":current.kind==="product"?"판매 상품 참고":"기존 원두 프로필 참고"}</p><p>국가: {current.country??"미기록"} · 지역: {current.region??"미기록"}</p><p>품종: {current.variety??"미기록"}</p><p>가공: {current.process??"미기록"}</p><small>출처: {current.source} · 실제 LOT 및 배전도 미확인</small>{current.kind!=="product"&&<small>원본 버전: {LEGACY_RECIPE_CATALOG_SOURCE.sourceDataVersion}</small>}</div>}
   <p className="form-guidance">참고만 가능합니다. 개인 원두와 자동 병합·자동 저장하지 않습니다.</p>
  </details>
 </section>;
}
