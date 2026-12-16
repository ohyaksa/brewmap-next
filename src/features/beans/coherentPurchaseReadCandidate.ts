// One account-scoped, validated read per visible generation. No original-only
// fallback. Consumers of the same view share the exact snapshot promise.
import type {Slice1ScreenRepository,PurchaseRecordView,InventoryInputs} from "../slice1/slice1Types";
import type {IsolatedCorrectionSession} from "./purchaseCorrectionSessionCandidate";
import {validMixedCorrectionRead,type MixedCorrectionRead} from "./purchaseCorrectionMixedViewCandidate";
export type CoherentPurchaseView={read:()=>Promise<MixedCorrectionRead>;fresh:()=>Promise<MixedCorrectionRead>};
export function createCoherentPurchaseReadView(session:IsolatedCorrectionSession|undefined,current:()=>boolean):CoherentPurchaseView{
 const generation=session?.getWriteState();
 const check=()=>{if(!session||!current()||generation!==session.getWriteState()||generation%2===1)throw Error("COHERENT_PURCHASE_VIEW_UNAVAILABLE");return session;};
 let cached:Promise<MixedCorrectionRead>|undefined;
 async function load(){
  const active=check(),snapshot=await active.readMixed();
  check();if(!validMixedCorrectionRead(snapshot))throw Error("COHERENT_PURCHASE_VIEW_INVALID");
  return snapshot;
 }
 return Object.freeze({
  async read(){check();const snapshot=await (cached??=load());check();return structuredClone(snapshot);},
  async fresh(){const snapshot=await load();check();return structuredClone(snapshot);}
 });
}
export function coherentPurchaseForms(snapshot:MixedCorrectionRead):PurchaseRecordView[]{
 if(!validMixedCorrectionRead(snapshot))throw Error("COHERENT_PURCHASE_VIEW_INVALID");
 const inventory=new Map(snapshot.inventory.map(x=>[x.id,x]));
 // Never promote unidentified or unknown-weight forms into executable purchase
 // selection. The mixed history still shows their recorded label/unknown state.
 return snapshot.purchases.flatMap(row=>{
  const i=inventory.get(row.id);
  return row.form&&i?.status==="user_recorded_review"&&i.weightG!==null?[structuredClone(row.form)]:[];
 });
}
export function createCoherentPurchaseRepository(base:Slice1ScreenRepository,view:CoherentPurchaseView):Slice1ScreenRepository{
 const all=async()=>coherentPurchaseForms(await view.read());
 const inventory=async():Promise<InventoryInputs>=>{const s=await view.read();return {purchases:s.inventory,usage:s.usage};};
 const blocked=async()=>{throw Error("COHERENT_PURCHASE_WRITER_REQUIRED");};
 return Object.freeze({...base,listAllPurchases:all,listPurchases:async(beanId:string)=>(await all()).filter(x=>x.beanId===beanId),listInventoryInputs:inventory,
  createPurchase:blocked,createSelectedPurchase:blocked});
}
