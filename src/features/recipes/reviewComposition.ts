import type {Component} from "./recipeSimilarity";
// Exact basis points, no silent normalization or substitute bean.
export function buildReviewComposition(primary:string,additional:readonly {key:string;percent:string}[],available:readonly string[]):Component[]{
 const allowed=new Set(available),seen=new Set([primary]);
 if(!allowed.has(primary)||additional.length>2)throw Error("원두 구성을 확인해 주세요.");
 let sum=0;const rows:Component[]=[];
 for(const {key,percent} of additional){
  if(!key||!allowed.has(key)||seen.has(key)||!/^\d+(?:\.\d{1,2})?$/.test(percent.trim()))throw Error("블렌딩 원두와 비율을 확인해 주세요.");
  const bp=Math.round(Number(percent)*100);
  if(!Number.isSafeInteger(bp)||bp<=0||bp>=10000)throw Error("블렌딩 비율은 0% 초과, 100% 미만입니다.");
  seen.add(key);sum+=bp;rows.push({beanKey:key,ratioBp:bp});
 }
 if(sum>=10000)throw Error("추가 원두의 합계는 100% 미만이어야 합니다.");
 return [{beanKey:primary,ratioBp:10000-sum},...rows];
}
export function reviewDoseAllocation(doseG:number,components:readonly Component[]){
 if(!Number.isFinite(doseG)||doseG<=0||components.length<1||components.length>3||new Set(components.map(x=>x.beanKey)).size!==components.length||components.some(x=>!Number.isInteger(x.ratioBp)||x.ratioBp<=0)||components.reduce((s,x)=>s+x.ratioBp,0)!==10000)throw Error("원두량 또는 비율을 확인해 주세요.");
 // Exact mathematical targets, not independently rounded scale readings.
 return components.map(c=>({...c,plannedDoseG:doseG*c.ratioBp/10000}));
}
