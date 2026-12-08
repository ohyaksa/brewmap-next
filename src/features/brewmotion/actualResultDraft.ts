// Actual input only; no prediction may fill a missing measurement.
export const ACTUAL_SCORE_KEYS=["acidity","sweetness","bitterness","body","balance","overall_rating"] as const;
export type ScoreKey=typeof ACTUAL_SCORE_KEYS[number];
export type ActualStageObservation={sequence:number;amountG:number|null;pourS:number|null;waitS:number|null};
export type ActualInput={doseG:string;contactWaterG:string;bypassWaterG:string;beverageG:string;tdsPercent:string;scores:Record<ScoreKey,string>;memo:string;stageObservations?:ActualStageObservation[]};
export function emptyActualInput():ActualInput{return {doseG:"",contactWaterG:"",bypassWaterG:"",beverageG:"",tdsPercent:"",scores:{acidity:"",sweetness:"",bitterness:"",body:"",balance:"",overall_rating:""},memo:""};}
function number(raw:string,label:string,max:number,positive=false,tenths=false){
 if(raw.trim()==="")return null;
 if(!/^\d+(?:\.\d+)?$/.test(raw.trim()))throw Error(label+"을 숫자로 입력하세요.");
 const n=Number(raw);
 if(!Number.isFinite(n)||n<0||n>max||positive&&n<=0||tenths&&Math.abs(n*10-Math.round(n*10))>1e-7)throw Error(label+" 범위 또는 입력 단위를 확인하세요.");
 return n;
}
export function reviewActualInput(input:ActualInput){
 const doseG=number(input.doseG,"실제 원두량",10000,true),contactWaterG=number(input.contactWaterG,"실제 접촉수량",100000,true),bypassWaterG=number(input.bypassWaterG,"실제 바이패스",100000),beverageG=number(input.beverageG,"최종 음료 중량",100000,true),tdsPercent=number(input.tdsPercent,"실측 TDS",100);
 const eyPercent=doseG!==null&&beverageG!==null&&tdsPercent!==null?tdsPercent*beverageG/doseG:null;
 if(eyPercent!==null&&eyPercent>100)throw Error("계산 EY가 100%를 초과합니다. 측정값을 확인하세요.");
 const scores=Object.fromEntries(ACTUAL_SCORE_KEYS.map(k=>[k,number(input.scores[k],k,5,false,true)])) as Record<ScoreKey,number|null>;
 if(input.memo.length>2000)throw Error("메모는 2,000자 이하로 입력하세요.");
 return Object.freeze({doseG,contactWaterG,bypassWaterG,beverageG,tdsPercent,eyPercent,scores,memo:input.memo.trim(),measurementBasis:"FINAL_BEVERAGE" as const,saveStatus:"LOCAL_DRAFT_ONLY" as const});
}
