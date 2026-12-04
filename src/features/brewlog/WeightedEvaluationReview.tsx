import {useMemo,useState} from "react";
import {QUALITY_KEYS,weightedQuality,type QualityKey} from "../recipes/weightedRecipeRanking";
import {BRI_REVIEW_POLICY} from "../recipes/recommendationReviewPolicy";
import "./weightedEvaluation.css";
const LABELS:Record<QualityKey,string>={aroma_satisfaction:"향 만족도",acidity_quality:"산미의 품질·조화",sweetness_satisfaction:"단맛 만족도",bitterness_quality:"쓴맛의 품질·조화",body_satisfaction:"바디 만족도",balance_satisfaction:"전체 밸런스",finish_satisfaction:"후미 만족도"};
const INTENSITY_KEYS=["acidity","sweetness","bitterness"] as const;
type IntensityKey=typeof INTENSITY_KEYS[number];
const INTENSITY_LABELS:Record<IntensityKey,string>={acidity:"산미 강도",sweetness:"단맛 강도",bitterness:"쓴맛 강도"};
const choices=Array.from({length:51},(_,i)=>(i/10).toFixed(1));
function emptyQuality(){return Object.fromEntries(QUALITY_KEYS.map(k=>[k,null])) as Record<QualityKey,number|null>;}
function emptyIntensity(){return {acidity:null,sweetness:null,bitterness:null} as Record<IntensityKey,number|null>;}
export function createQualityAssessmentDraft(scores:Record<QualityKey,number|null>){
 const value=weightedQuality(scores,BRI_REVIEW_POLICY);
 return Object.freeze({policy_version:BRI_REVIEW_POLICY.version,policy_status:"review_only" as const,score_basis:"weighted_personal_quality" as const,scores:Object.freeze({...scores}),weights:BRI_REVIEW_POLICY.weights,assessment_status:value===null?"incomplete" as const:"complete" as const,weighted_quality_score:value});
}
function ScoreControl({label,value,onChange}:{label:string;value:number|null;onChange:(v:number|null)=>void}){
 return <label className="we-control"><span>{label}</span><select value={value===null?"":value.toFixed(1)} onChange={e=>onChange(e.target.value===""?null:Number(e.target.value))}><option value="">미평가</option>{choices.map(v=><option key={v} value={v}>{v}</option>)}</select></label>;
}
export default function WeightedEvaluationReview(){
 const [scores,setScores]=useState(emptyQuality);
 const [intensity,setIntensity]=useState(emptyIntensity);
 const [overall,setOverall]=useState<number|null>(null);
 const assessment=useMemo(()=>createQualityAssessmentDraft(scores),[scores]);
 const count=QUALITY_KEYS.filter(k=>scores[k]!==null).length;
 const reset=()=>{setScores(emptyQuality());setIntensity(emptyIntensity());setOverall(null);};
 return <section className="data-panel we-panel">
  <div className="panel-heading"><div><p className="eyebrow">WEIGHTED SENSORY REVIEW</p><h2>관능평가 입력 검토</h2></div><span className="count-pill">미저장</span></div>
  <p className="form-guidance">현재는 평가 입력 및 계산을 검토하는 독립 화면입니다. 이전 추출의 관능평가를 재작성하지 않으며, 신규 추출 세션에 등록하거나 추천 순위에 반영하지 않습니다.</p>
  <h3>감각의 강도 (선택)</h3><p>0 = 느껴지지 않음, 5 = 매우 강함. 품질점수에는 직접 합산하지 않습니다.</p>
  <div className="we-grid">{INTENSITY_KEYS.map(k=><ScoreControl key={k} label={INTENSITY_LABELS[k]} value={intensity[k]} onChange={v=>setIntensity(old=>({...old,[k]:v}))}/>)}</div>
  <h3>관능 품질·만족도</h3><p>0 = 매우 불만족, 3 = 보통, 5 = 매우 만족. 평가하지 않은 항목은 미평가 상태로 남깁니다.</p>
  <div className="we-grid">{QUALITY_KEYS.map(k=><ScoreControl key={k} label={LABELS[k]+" ("+BRI_REVIEW_POLICY.weights[k]+"%)"} value={scores[k]} onChange={v=>setScores(old=>({...old,[k]:v}))}/>)}</div>
  <h3>직접 종합 만족도 (선택)</h3><ScoreControl label="종합 만족도" value={overall} onChange={setOverall}/>
  <div className="we-result" aria-live="polite">
   <p>품질 평가 완료 {count}/7 · {assessment.policy_version}</p>
   {assessment.weighted_quality_score===null?<p>가중 관능 품질점수: 산정 보류 (미평가 항목 존재)</p>:<>
    <p>가중 관능 품질점수: <strong>{assessment.weighted_quality_score.toFixed(3)} / 5</strong></p>
    <p>BRI 환산 미리보기: <strong>{(assessment.weighted_quality_score*20).toFixed(1)} / 100</strong></p>
    <p>{assessment.weighted_quality_score>=BRI_REVIEW_POLICY.goodQualityThreshold?"우수 개인 평가 기준 충족":"우수 개인 평가 기준 미달"}</p>
   </>}
   <p>직접 종합 만족도: {overall===null?"미평가":overall.toFixed(1)+" / 5"} · 가중 계산과 별도</p>
  </div>
  <button type="button" className="secondary-action" onClick={reset}>평가 입력 초기화</button>
  <p className="form-guidance">현재 입력은 화면 메모리에만 유지됩니다. 저장 및 평가 확정은 실제 추출 세션·사용자 검증과 운영 Writer 연결 이후 가능합니다.</p>
 </section>;
}
