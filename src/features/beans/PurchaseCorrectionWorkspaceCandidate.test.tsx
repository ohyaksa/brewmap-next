// @vitest-environment jsdom
import {afterEach,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import PurchaseCorrectionWorkspaceCandidate from "./PurchaseCorrectionWorkspaceCandidate";
import type {CorrectionSnapshot,CorrectionRequest} from "./purchaseCorrectionCandidate";
import type {IsolatedCorrectionSession} from "./purchaseCorrectionSessionCandidate";
import type {MixedCorrectionRead} from "./purchaseCorrectionMixedViewCandidate";
afterEach(cleanup);
const form={id:"purchase-1",beanId:"bean-1",coffeeLotId:null,date:"2026-12-01",quantity:.25,unit:"kg",seller:"seller",product:"product",amount:"10000",currency:"KRW",roastDate:"",bestBefore:"",memo:""};
const snapshot=(revision=0):CorrectionSnapshot=>{
 const f=revision?{...form,quantity:500,unit:"g"}:form,weightG=revision?500:250;
 return {purchase:{id:f.id,beanId:f.beanId,form:f,weightG,price:10000,currency:"KRW",pricePer100:10000*100/weightG},inventory:{id:f.id,beanId:f.beanId,status:"user_recorded_review",weightG},correction:{revision,originalForm:form,latest:revision?{reason:"수정",occurredAt:"2026-12-13T00:00:00Z"}:null}};
};
it("renders confirmed correction and suppresses stale list after matching save receipt",async()=>{
 let revision=0,staleList=false,seq=0;
 const submit=vi.fn(async(req:CorrectionRequest)=>{revision=1;staleList=true;return {receipt:{event:{purchaseId:req.purchaseId,operationId:req.operationId,revision:1,after:req.changes,reason:req.reason},view:{purchaseId:req.purchaseId,revision:1}},snapshot:snapshot(1)};});
 const mixed=(rev:number):MixedCorrectionRead=>{const s=snapshot(rev);return {scope:"verified-account-record-scope",complete:true,purchases:[{id:form.id,beanId:form.beanId,label:"Direct",form:s.purchase.form,correctionRevision:rev},{id:"selected-1",beanId:form.beanId,label:"Selected",form:null}],inventory:[{...s.inventory,correctionRevision:rev},{id:"selected-1",beanId:form.beanId,status:"user_recorded_review",weightG:250}],usage:[{id:"use-1",beanId:form.beanId,purchaseId:form.id,doseG:30}],projections:[s]};};
 const session:IsolatedCorrectionSession={subscribe:()=>()=>{},getWriteState:()=>0,runManagement:async()=>{throw Error("UNEXPECTED_MANAGEMENT");},purchaseOptions:async()=>{throw Error("UNEXPECTED_OPTIONS");},createSelectedPurchase:async()=>{throw Error("UNEXPECTED_CREATE");},pending:async()=>[],pendingAll:async()=>[],createPurchase:async()=>{throw Error("UNEXPECTED_CREATE");},retryCreate:async()=>{throw Error("UNEXPECTED_CREATE");},read:async()=>snapshot(revision),readMixed:async()=>mixed(staleList?0:revision),listNative:async()=>({scope:"account-native-only",complete:true,projections:[snapshot(staleList?0:revision)],unsupportedIds:["selected-1"]}),submit,retry:async()=>{throw Error("UNEXPECTED_RETRY");}};
 render(<PurchaseCorrectionWorkspaceCandidate session={session} purchaseId={form.id} newOperationId={()=>"op-"+ ++seq} now={()=>"2026-12-13T00:00:00Z"}/>);
 await screen.findByText(/확인된 구매량 250g/);
 fireEvent.change(screen.getByLabelText("구매량"),{target:{value:"500"}});
 fireEvent.change(screen.getByLabelText("단위"),{target:{value:"g"}});
 fireEvent.change(screen.getByLabelText("수정 사유"),{target:{value:"수정"}});
 fireEvent.click(screen.getByLabelText("정정 내용을 확인했습니다."));
 fireEvent.click(screen.getByRole("button",{name:"정정 요청 준비"}));
 await waitFor(()=>expect(submit).toHaveBeenCalledTimes(1));
 expect(submit.mock.calls[0][0]).toMatchObject({expectedRevision:0,changes:{quantity:500,unit:"g"}});
 await waitFor(()=>expect(screen.queryByText(/확인된 구매량/)).toBeNull());
 await waitFor(()=>expect((screen.getByRole("button",{name:"다시 조회"}) as HTMLButtonElement).disabled).toBe(false));
 staleList=false;fireEvent.click(screen.getByRole("button",{name:"다시 조회"}));
 await screen.findByText(/확인된 구매량 500g/);
 expect(screen.getByText(/수정 제외 구매 1건/)).toBeTruthy();
 expect(screen.getByText(/원두별 구매 합계 750g.*720g/)).toBeTruthy();
});
