// @vitest-environment jsdom
import {afterEach,describe,it,expect,vi} from "vitest";
import {cleanup,render,screen,fireEvent} from "@testing-library/react";
import {buildQuickPlan,DEFAULT_QUICK,QUICK_CATALOG,quickDefaults} from "../dashboard/quickBrew";
import {createMotionPreview} from "../brewmotion/planMotionPreview";
import {emptyActualInput} from "../brewmotion/actualResultDraft";
import {calibrationPlan,observationComparison,reviewCalibration,saveLocalObservation,readLocalObservations,validateObservation,type LocalObservation} from "./localCalibration";
import LocalMeasurementForm from "./LocalMeasurementForm";
import CalibrationReviewPanel from "./CalibrationReviewPanel";
const bean=QUICK_CATALOG[0],settings={...DEFAULT_QUICK,dose:"25"};
const q=buildQuickPlan(bean,settings,quickDefaults(bean,settings).parameters),preview=createMotionPreview(q.plan,settings.device)!;
const p=calibrationPlan(preview,bean.key);
function row(i:number,error=.8):LocalObservation{
 const cup=p.prediction.cup!;
 return {version:1,id:"guide-"+i,at:new Date(Date.UTC(2026,11,i+1)).toISOString(),plan:p,actual:{...emptyActualInput(),doseG:String(p.doseG),contactWaterG:String(p.waterG),bypassWaterG:String(p.bypassG),beverageG:String(cup),tdsPercent:String((p.prediction.ey+error)*p.doseG/cup)},conditionsConfirmed:true,protocol:"synthetic refractometer protocol"};
}
afterEach(()=>{cleanup();localStorage.clear();});
describe("local calibration evidence",()=>{
 it("computes measured EY and signed error, excludes missing or changed conditions",()=>{
  const r=row(0),c=observationComparison(r);
  expect(c.eligibleEY).toBe(true);expect(c.metrics.find(x=>x.key==="ey")?.error).toBeCloseTo(.8);
  const noMeter={...r,actual:{...r.actual,tdsPercent:""}};
  expect(observationComparison(noMeter).eligibleEY).toBe(false);
  expect(observationComparison(noMeter).metrics.find(x=>x.key==="ey")?.actual).toBeNull();
  expect(reviewCalibration([noMeter]).metrics.cup?.n).toBe(1);
  expect(reviewCalibration([noMeter]).metrics.ey).toBeNull();
  expect(observationComparison({...r,actual:{...r.actual,bypassWaterG:""}}).matched).toBe(false);
  expect(observationComparison({...r,conditionsConfirmed:false}).matched).toBe(false);
  expect(observationComparison({...r,protocol:""}).eligibleEY).toBe(false);
 });
 it("requires disjoint chronological training and held-out records, does not activate model",()=>{
  const rows=Array.from({length:8},(_,i)=>row(i));
  expect(reviewCalibration(rows.slice(0,7)).repeatGroups[0].biasCandidate).toBeNull();
  const a=reviewCalibration([...rows].reverse()),g=a.repeatGroups[0];
  expect(g.train).toBe(5);expect(g.holdout).toBe(3);expect(g.biasCandidate).toBeCloseTo(.8);
  expect(g.before?.mae).toBeCloseTo(.8);expect(g.after?.mae).toBeCloseTo(0);expect(g.improved).toBe(true);expect(a.status).toBe("RESEARCH_ONLY");
  const worse=reviewCalibration(rows.map((r,i)=>i<5?r:row(i,-.8))).repeatGroups[0];expect(worse.improved).toBe(false);
  const other=rows.map((r,i)=>i<5?r:{...r,plan:{...p,beanKey:"other"}});
  expect(reviewCalibration(other).repeatGroups.every(g=>g.biasCandidate===null)).toBe(true);
  expect(reviewCalibration([...rows,rows[0]]).total).toBe(8);
 });
 it("retains exact original prediction, prevents overwrite and isolates accounts",()=>{
  const r=row(0);expect(saveLocalObservation("alice",r,localStorage)).toBe(true);
  expect(saveLocalObservation("alice",{...r,at:new Date().toISOString()},localStorage)).toBe(false);
  expect(()=>saveLocalObservation("alice",row(0,1.1),localStorage)).toThrow();
  expect(readLocalObservations("alice",localStorage).records).toEqual([r]);expect(readLocalObservations("bob",localStorage).records).toEqual([]);
  expect(()=>validateObservation({...r,plan:{...p,prediction:{...p.prediction,ey:99}}})).toThrow();
 });
 it("form never fills planned values as measurements; review shows saved observations",()=>{
  const save=vi.fn();
  render(<LocalMeasurementForm plan={p} id="guide-0" onSave={save}/>);
  fireEvent.click(screen.getByText("실측 결과 기록 (선택)"));
  const cup=screen.getByLabelText(/최종 음료 중량/),tds=screen.getByLabelText(/실측 TDS/);
  expect((cup as HTMLInputElement).value).toBe("");expect((tds as HTMLInputElement).value).toBe("");
  fireEvent.change(cup,{target:{value:"300"}});fireEvent.click(screen.getByRole("button",{name:"실측값 기기에 저장"}));
  expect(save.mock.calls[0][0].actual.doseG).toBe("");expect(save.mock.calls[0][0].actual.tdsPercent).toBe("");
  cleanup();saveLocalObservation("alice",row(0),localStorage);render(<CalibrationReviewPanel uid="alice"/>);
  expect(screen.getByText("실측 기반 예측 오차 검토")).toBeTruthy();expect(screen.getByText("반복 자료 부족 · 후보 미산출")).toBeTruthy();
 });
});
