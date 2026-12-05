import {useMemo,useState} from "react";
import {buildQuickPlan,type QuickBean,type QuickSettings,type QuickParameters} from "./quickBrew";
type Prediction=ReturnType<typeof buildQuickPlan>["prediction"];
type Candidate={label:string;patch:Partial<QuickParameters>};
export function compareQuickConditions(bean:QuickBean,settings:QuickSettings,parameters:QuickParameters,current:Prediction){
 const scenarios:Candidate[]=[
  {label:"분쇄도 1단계 곱게",patch:{d:parameters.d-1}},
  {label:"분쇄도 1단계 굵게",patch:{d:parameters.d+1}},
  {label:"수온 +1°C",patch:{temp:parameters.temp+1}},
  {label:"수온 −1°C",patch:{temp:parameters.temp-1}},
  {label:"추출시간 +10초",patch:{time:parameters.time+10}},
  {label:"추출시간 −10초",patch:{time:parameters.time-10}},
  {label:"비율 +1",patch:{ratio:parameters.ratio+1}},
  {label:"비율 −1",patch:{ratio:parameters.ratio-1}}
 ];
 return scenarios.flatMap(s=>{
  try{
   const next={...parameters,...s.patch};
   const p=buildQuickPlan(bean,settings,next,{kind:"manual"}).prediction;
   const difference=(a:number|null,b:number|null)=>a===null||b===null?null:a-b;
   return [{...s,next,prediction:p,delta:{ey:p.eyPercent-current.eyPercent,tds:difference(p.tdsFinalPercent,current.tdsFinalPercent),cup:difference(p.beverageFinalG,current.beverageFinalG)}}];
  }catch{return [];}
 });
}
export type ComparisonGoal="all"|"lighter"|"stronger"|"golden";
export function filterComparisonGoal(rows:ReturnType<typeof compareQuickConditions>,goal:ComparisonGoal){
 return rows.filter(row=>goal==="all"||(goal==="lighter"&&row.delta.tds!==null&&row.delta.tds< -1e-9)||(goal==="stronger"&&row.delta.tds!==null&&row.delta.tds>1e-9)||(goal==="golden"&&row.prediction.goldenCupReference===true));
}
const delta=(value:number|null,decimals:number,unit:string)=>value===null?"미확정":(Math.abs(value)<.5*Math.pow(10,-decimals)?0:value)>0?"+"+value.toFixed(decimals)+unit:(Math.abs(value)<.5*Math.pow(10,-decimals)?0:value).toFixed(decimals)+unit;
export default function QuickConditionComparison({bean,settings,parameters,prediction,onApply}:{bean:QuickBean;settings:QuickSettings;parameters:QuickParameters;prediction:Prediction;onApply:(patch:Partial<QuickParameters>)=>void}){
 const rows=useMemo(()=>compareQuickConditions(bean,settings,parameters,prediction),[bean,settings,parameters,prediction]);
 const [goal,setGoal]=useState<ComparisonGoal>("all");
 const visible=filterComparisonGoal(rows,goal);
 return <details className="bm-comparison"><summary>조건 하나씩 바꿔 비교하기</summary>
  <p className="form-guidance">현재 원두·장비·용량은 유지하고 기존 예측식으로 다시 계산합니다. 추천 순위나 맛 개선 보장이 아니며, 제한 범위 밖 조건은 표시하지 않습니다.</p>
  {prediction.eyBasis==="FIXED_REFERENCE"&&<p className="form-guidance">현재 EY는 고정 기준 가정입니다. 조건에 따른 EY 차이를 예측할 수 없습니다.</p>}
  <label>비교 목표<select value={goal} onChange={e=>setGoal(e.target.value as ComparisonGoal)}><option value="all">전체 조건</option><option value="lighter">현재보다 낮은 예상 TDS</option><option value="stronger">현재보다 높은 예상 TDS</option><option value="golden">전통 Golden Cup 참고 범위</option></select></label>
  <p className="form-guidance">선택한 목표로 후보만 필터링합니다. 맛·기호의 최적화나 자동 추천은 아닙니다.</p>
  {!visible.length?<p>선택한 목표에 해당하는 비교 조건 없음</p>:visible.map(row=><div className="bm-comparison-row" key={row.label}>
    <strong>{row.label}</strong><div className="bm-comparison-metrics"><span>EY {row.prediction.eyPercent.toFixed(2)}% <small>({delta(row.delta.ey,2,"%p")})</small></span><span>TDS {row.prediction.tdsFinalPercent?.toFixed(2)??"미확정"}% <small>({delta(row.delta.tds,2,"%p")})</small></span><span>음료 {row.prediction.beverageFinalG?.toFixed(1)??"미확정"}g <small>({delta(row.delta.cup,1,"g")})</small></span></div>
    <button className="secondary-action" type="button" onClick={()=>onApply(row.patch)}>이 조건 적용</button>
  </div>)}
 </details>;
}
