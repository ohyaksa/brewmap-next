// Direct purchases use B genesis; selected registered products retain the
// existing FORM-2 purchase contract and remain correction-excluded.
import {useEffect,useState,type FormEvent} from "react";
import {getLocalDateInputValue,validatePurchase} from "./beanValidation";
import {purchaseInputPreview} from "./purchaseMetrics";
import type {PurchaseRecordView,SelectedPurchaseInput,PurchaseRoastInput} from "../slice1/slice1Types";
import type {IsolatedCorrectionSession,PurchaseOptions} from "./purchaseCorrectionSessionCandidate";
type Props={beanId:string;session:IsolatedCorrectionSession;onSave:(input:Omit<PurchaseRecordView,"id">)=>void;onSelectedSave:(input:SelectedPurchaseInput)=>void};
export default function PurchaseAnchoredCreateCandidate({beanId,session,onSave,onSelectedSave}:Props){
 const [open,setOpen]=useState(false),[error,setError]=useState("");
 const [options,setOptions]=useState<PurchaseOptions|null>(null);
 const [draft,setDraft]=useState({date:getLocalDateInputValue(),quantity:"200",unit:"g",seller:"",product:"",amount:"",currency:"KRW",roastDate:"",bestBefore:"",memo:""});
 const [roastMode,setRoastMode]=useState<"none"|"existing"|"new">("none"),[roastId,setRoastId]=useState(""),[roastForm,setRoastForm]=useState({roasterName:"",roastLevel:"",batchCode:""});
 const resetRoast=()=>{setRoastMode("none");setRoastId("");setRoastForm({roasterName:"",roastLevel:"",batchCode:""});};
 const [lotId,setLotId]=useState(""),[productId,setProductId]=useState(""),[packageCount,setPackageCount]=useState("");
 useEffect(()=>{
  if(!open)return;let alive=true;setOptions(null);
  session.purchaseOptions(beanId).then(v=>{if(alive)setOptions(v);}).catch(()=>{if(alive)setError("기존 LOT·상품 조회를 확인하지 못했습니다. 다시 열어 주세요.");});
  return()=>{alive=false;};
 },[session,beanId,open]);
 const product=options?.products.find(x=>x.id===productId);
 const linkedLot=product?.lotId??(lotId||null);
 const roastChoices=options?.roasts.filter(r=>r.productId===product?.id&&r.lotId===linkedLot)??[];
 const existingRoast=roastChoices.find(r=>r.id===roastId);
 const change=(k:keyof typeof draft,v:string)=>{setDraft(d=>({...d,[k]:v}));setError("");};
 const packaged=!!product?.packageWeightG&&packageCount.trim()!=="";
 const count=packaged?Number(packageCount):null;
 const actual=packaged?{...draft,quantity:String((product?.packageWeightG??0)*Number(packageCount)),unit:"g"}:draft;
 const preview=purchaseInputPreview(actual);
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();const message=validatePurchase(actual);
  if(count!==null&&(!Number.isSafeInteger(count)||count<=0)||message||!preview||!draft.seller.trim()||!draft.product.trim()||!/^[-A-Za-z0-9_]{1,150}$/.test(beanId)||!/^[A-Z]{3}$/.test(draft.currency)||draft.amount.trim()!==""&&(!/^\d+(?:\.\d+)?$/.test(draft.amount.trim())||Number(draft.amount)>1e12)||draft.roastDate&&draft.roastDate>draft.date||productId&&!product){setError(message||"구매량·가격·판매처·상품 및 날짜를 확인해 주세요.");return;}
  const purchase={...actual,beanId,coffeeLotId:linkedLot,quantity:Number(actual.quantity)};
  let roast:PurchaseRoastInput|undefined;
  if(product&&roastMode!=="none"){
   if(!options?.roastEnabled||!purchase.roastDate){setError("로스트 및 로스팅일을 확인해 주세요.");return;}
   if(roastMode==="existing"){if(!existingRoast||existingRoast.roastDate!==purchase.roastDate){setError("기존 로스트 연결을 다시 확인해 주세요.");return;}roast={mode:"existing",id:existingRoast.id};}
   else{if(!roastForm.roasterName.trim()||!roastForm.roastLevel.trim()){setError("로스터명과 배전도를 입력해 주세요.");return;}roast={mode:"new",roasterName:roastForm.roasterName.trim(),roastLevel:roastForm.roastLevel.trim(),batchCode:roastForm.batchCode.trim()};}
  }
  if(product)onSelectedSave({vendorProductId:product.id,profileVersionId:product.profileVersionId,packageCount:count,purchase,...(roast?{roast}:{})});
  else onSave(purchase);
 }
 if(!open)return <button type="button" className="secondary-action" onClick={()=>setOpen(true)}>신규 구매 등록</button>;
 return <section aria-label="격리 신규 구매 등록">
  <p>시험 전용 · 직접 구매는 정정 지원, 기존 등록 상품 구매는 정정 제외 · LOT 선택 가능</p>
  <form className="entry-form" onSubmit={submit}>
   <label>기존 등록 상품 선택<select disabled={!options} value={productId} onChange={e=>{
    const p=options?.products.find(x=>x.id===e.target.value);resetRoast();setProductId(e.target.value);setPackageCount("");setLotId(p?.lotId??"");setDraft(d=>({...d,seller:p?.vendorName??"",product:p?.name??""}));setError("");
   }}><option value="">직접 구매</option>{options?.products.map(p=><option key={p.id} value={p.id}>{p.name} · {p.vendorName}</option>)}</select></label>
   <label>기존 LOT 선택<select disabled={!options||!!product?.lotId} value={linkedLot??""} onChange={e=>{setLotId(e.target.value);resetRoast();}}><option value="">LOT 미연결</option>{product?.lotId&&!options?.lots.some(l=>l.id===product.lotId)&&<option value={product.lotId}>상품 연결 LOT</option>}{options?.lots.map(l=><option key={l.id} value={l.id}>{l.code||l.id}</option>)}</select></label>
   {product?.packageWeightG&&<label>포장 개수 (선택 · {product.packageWeightG}g/개)<input inputMode="numeric" value={packageCount} onChange={e=>setPackageCount(e.target.value)}/></label>}
   <label>구매일<input type="date" required value={draft.date} onChange={e=>change("date",e.target.value)}/></label>
   <label>구매량<input inputMode="decimal" required value={actual.quantity} readOnly={packaged} onChange={e=>change("quantity",e.target.value)}/></label>
   <label>단위<select value={actual.unit} disabled={packaged} onChange={e=>change("unit",e.target.value)}><option value="g">g</option><option value="kg">kg</option></select></label>
   <label>판매처명<input required readOnly={!!product} maxLength={200} value={draft.seller} onChange={e=>change("seller",e.target.value)}/></label>
   <label>상품명<input required readOnly={!!product} maxLength={200} value={draft.product} onChange={e=>change("product",e.target.value)}/></label>
   <label>구매가격<input inputMode="decimal" value={draft.amount} onChange={e=>change("amount",e.target.value)}/></label>
   <label>통화<input maxLength={3} required value={draft.currency} onChange={e=>change("currency",e.target.value.toUpperCase())}/></label>
   {product&&<><label>로스트 연결<select disabled={!options?.roastEnabled} value={roastMode} onChange={e=>{setRoastMode(e.target.value as typeof roastMode);setRoastId("");}}><option value="none">로스트 미연결</option><option value="existing">기존 로스트 선택</option><option value="new">신규 로스트 등록</option></select></label>
   {roastMode==="existing"&&<label>기존 로스트 선택<select value={roastId} onChange={e=>{const r=roastChoices.find(x=>x.id===e.target.value);setRoastId(e.target.value);if(r)change("roastDate",r.roastDate);}}><option value="">선택</option>{roastChoices.map(r=><option key={r.id} value={r.id}>{r.roastDate} · {r.roasterName} · {r.batchCode}</option>)}</select></label>}
   {roastMode==="new"&&<>{([["roasterName","로스터명"],["roastLevel","배전도"],["batchCode","로스트 배치 코드"]] as const).map(([k,label])=><label key={k}>{label}<input maxLength={200} value={roastForm[k]} onChange={e=>setRoastForm(v=>({...v,[k]:e.target.value}))}/></label>)}</>}
   </>}
   <label>로스팅일<input type="date" readOnly={roastMode==="existing"} value={draft.roastDate} onChange={e=>change("roastDate",e.target.value)}/></label>
   <label>소비 권장기한<input type="date" value={draft.bestBefore} onChange={e=>change("bestBefore",e.target.value)}/></label>
   <label>메모<textarea maxLength={2000} value={draft.memo} onChange={e=>change("memo",e.target.value)}/></label>
   {preview&&<p>입력 미리보기: {preview.weightG}g · 100g당 {preview.pricePer100?.toLocaleString("ko-KR",{maximumFractionDigits:2})??"미기록"} {draft.currency}</p>}
   {error&&<p role="alert">{error}</p>}
   <button type="submit" className="primary-action">신규 구매 저장</button>
   <button type="button" className="secondary-action" onClick={()=>{setOpen(false);setError("");}}>취소</button>
  </form>
 </section>;
}
