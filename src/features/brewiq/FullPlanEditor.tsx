import {useState} from "react";
import type {BrewMethod} from "./analysisDraft";
import {GRINDER_CHOICES,reviewGrind,reviewStages,redistributeStageWater,decimal,type GrinderChoice,type StageInput} from "./fullPlanReview";
import {createPersonalPourReference} from "./pourPlanPreview";
export type PlanDetails=Readonly<{bypassWaterG:string;waterTempC:string;brewTimeSeconds:string;grinderChoice:GrinderChoice;grinderSetting:string;grinderScale:string;equipmentNote:string;stages:readonly StageInput[]}>;
export default function FullPlanEditor({details:d,method,dose,contactWater,onChange}:{details:PlanDetails;method:BrewMethod;dose?:string;contactWater:string;onChange:(d:PlanDetails)=>void}){
 const [showStages,setShowStages]=useState(false);
 const [presetError,setPresetError]=useState("");
 const [redistributionMessage,setRedistributionMessage]=useState("");
 function redistribute(){try{const stages=redistributeStageWater(d.stages,contactWater);onChange({...d,stages});setShowStages(true);setRedistributionMessage("기존 물량 비율대로 재배분했습니다. 붓기·대기시간은 그대로입니다. 유속과 뜸 물량을 확인하세요.");}catch(e){setRedistributionMessage(e instanceof Error?e.message:"재배분 실패");}}
 function applyPersonalReference(){
  try{if(d.stages.length)throw Error("기존 단계가 있으면 먼저 직접 삭제해 주세요.");const preset=createPersonalPourReference(dose??"",contactWater,d.brewTimeSeconds,method);onChange({...d,stages:preset.stages,brewTimeSeconds:preset.brewTimeSeconds});setShowStages(true);setPresetError("");}catch(e){setPresetError(e instanceof Error?e.message:"참고 계획 생성 불가");}
 }
 let grindText="미확정",stageText="단계 미입력",stageError="";
 try{const g=reviewGrind(d.grinderChoice,d.grinderSetting,method,d.grinderScale||null);if(g.standardD!==null)grindText="D"+g.standardD+" (raw D "+Number(g.rawD?.toFixed(3))+") · "+(g.basis==="public_starting_point"?"공개자료 참고 시작점":g.basis==="direct_standard"?"직접 입력":"사용자 환산 기준");}catch(e){grindText=e instanceof Error?e.message:"환산 불가";}
 if(d.stages.length){try{const w=decimal(contactWater),t=decimal(d.brewTimeSeconds);if(w===null||w<=0)throw Error("접촉수량을 확인해 주세요.");const v=reviewStages(d.stages,w,t,method);stageText="총 "+v.stages.at(-1)?.cumulativeG+"g / "+v.stageTimeS+"초"+(v.unallocatedTimeS!==null?" · 미배정 시간 "+v.unallocatedTimeS+"초":"");}catch(e){stageError=e instanceof Error?e.message:"단계 확인 필요";}}
 const update=(patch:Partial<PlanDetails>)=>onChange({...d,...patch});
 const step=(index:number,field:keyof StageInput,value:string)=>update({stages:d.stages.map((s,i)=>i===index?{...s,[field]:value}:s)});
 return <section className="recipe-detail">
  <h3>세부 추출 계획</h3><p className="form-guidance">빈 칸은 미확정입니다. 원본 레시피와 별도로 수정하며, 지원되는 푸어오버 연구 모델과 계획 미리보기에 사용되며 실제 측정값은 아닙니다.</p>
  <div className="form-grid two">
   <label>바이패스 물량 (g)<input inputMode="decimal" value={d.bypassWaterG} onChange={e=>update({bypassWaterG:e.target.value})} placeholder="없으면 0, 미확정은 빈 칸"/></label>
   <label>수온 (°C)<input inputMode="decimal" value={d.waterTempC} onChange={e=>update({waterTempC:e.target.value})}/></label>
   <label>전체 추출시간 (초)<input inputMode="decimal" value={d.brewTimeSeconds} onChange={e=>update({brewTimeSeconds:e.target.value})}/></label>
   <label>그라인더<select value={d.grinderChoice} onChange={e=>update({grinderChoice:e.target.value as GrinderChoice,grinderSetting:"",grinderScale:""})}>{GRINDER_CHOICES.map(g=><option key={g.id} value={g.id}>{g.label}</option>)}</select></label>
   <label>{d.grinderChoice==="standard_d"?"BrewMap 표준 D (1~40)":"그라인더 원래 눈금"}<input inputMode="decimal" value={d.grinderSetting} onChange={e=>update({grinderSetting:e.target.value})} placeholder="미확정"/></label>
   {d.grinderChoice==="unselected"&&<label>기존 눈금 체계<input value={d.grinderScale} onChange={e=>update({grinderScale:e.target.value})}/></label>}
   <label>장비 참고 메모<input value={d.equipmentNote} onChange={e=>update({equipmentNote:e.target.value})}/></label>
  </div>
  <p>표준입자도: {grindText}</p>
  {method==="POUR_OVER"&&<p className="form-guidance">핸드드립 권장 D10~D20, 기본 참고 D14. 물리 입자 지름과 동일한 단위가 아닙니다.</p>}
  {method==="POUR_OVER"&&<button type="button" className="secondary-action" onClick={()=>update({grinderChoice:"standard_d",grinderSetting:"14",grinderScale:""})}>표준 D14 직접 적용</button>}
  <h3>분할 주입 계획</h3>
  <p>{stageText}</p>{stageError&&<p className="form-guidance">{stageError}</p>}{method==="POUR_OVER"&&d.stages.length>0&&stageError.includes("주입량 합계")&&<div className="form-actions"><button type="button" className="secondary-action" onClick={redistribute}>접촉수량에 맞게 기존 단계 물량 재배분</button></div>}{redistributionMessage&&<p role="status">{redistributionMessage}</p>}
  {method==="POUR_OVER"&&<><button type="button" className="secondary-action" disabled={d.stages.length>0} onClick={applyPersonalReference}>개인 4단계 참고 계획 적용</button><p className="form-guidance">선택 적용: 뜸 2배 물량·10초 붓기/10초 대기, 나머지 3회 균등·15초 붓기/25초 대기. 합계 140초. 전체 시간이 비어 있을 때만 150초를 입력하며 남은 시간은 미배정으로 표시합니다. 기존 단계는 덮어쓰지 않습니다. 원본 레시피나 검증된 드리퍼 기본 동작이 아닙니다.</p>{presetError&&<p className="form-error" role="alert">{presetError}</p>}</>}
  <button type="button" className="secondary-action" onClick={()=>setShowStages(v=>!v)}>{showStages?"단계 편집 접기":"단계 편집 열기"}</button>
  {showStages&&<>
   <p className="form-guidance">붓기와 대기 시간은 각 단계의 지속 시간입니다. 첫 주입은 0초부터 계산합니다. 바이패스는 이 합계에 포함하지 않습니다. 단계가 없으면 자동으로 만들지 않습니다. 참고 계획은 위 버튼을 직접 선택할 때만 생성됩니다.</p>
   {d.stages.map((s,i)=>{const a=decimal(s.amountG),p=decimal(s.pourS),cumulative=d.stages.slice(0,i+1).map(x=>decimal(x.amountG)),prior=d.stages.slice(0,i).flatMap(x=>[decimal(x.pourS),decimal(x.waitS)]),start=prior.every(n=>n!==null)?prior.reduce<number>((sum,n)=>sum+(n??0),0):null;return <div key={i} className="recipe-detail"><strong>{i+1}단계</strong><p>시작 {start===null?"미확정":start.toFixed(1)+"초"} · 누적 {cumulative.every(n=>n!==null&&n>0)?cumulative.reduce<number>((sum,n)=>sum+(n??0),0).toFixed(1)+"g":"미확정"} · 평균 유속 {a!==null&&a>0&&p!==null&&p>0?(a/p).toFixed(2)+"g/s":"미확정"}</p><div className="form-grid two">
    <label>{i+1}단계 주입량 (g)<input inputMode="decimal" value={s.amountG} onChange={e=>step(i,"amountG",e.target.value)}/></label>
    <label>{i+1}단계 붓기 (초)<input inputMode="decimal" value={s.pourS} onChange={e=>step(i,"pourS",e.target.value)}/></label>
    <label>{i+1}단계 대기 (초)<input inputMode="decimal" value={s.waitS} onChange={e=>step(i,"waitS",e.target.value)}/></label>
   </div><button type="button" className="secondary-action" onClick={()=>update({stages:d.stages.filter((_,j)=>i!==j)})}>{i+1}단계 삭제</button></div>;})}
   <button type="button" className="secondary-action" disabled={method!=="POUR_OVER"||d.stages.length>=30} onClick={()=>update({stages:[...d.stages,{amountG:"",pourS:"",waitS:""}]})}>주입 단계 추가</button>
  </>}
 </section>;
}
