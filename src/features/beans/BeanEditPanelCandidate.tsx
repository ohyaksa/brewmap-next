import {useEffect,useRef,useState,type FormEvent} from "react";
import {beanEditScalars,type BeanEditChanges,type BeanEditSession,type BeanEditSnapshot} from "./beanEditSessionCandidate";

const labels:Record<typeof beanEditScalars[number],string>={
 name:"원두명",country:"국가",region:"산지",subregion:"세부 산지",farm:"농장",producer:"생산자",altitude:"재배 고도",
 species:"종",cooperative:"협동조합",mill:"가공 시설"
};
type Props={session:BeanEditSession;beanId:string;newOperationId:()=>string;onSaved:()=>void;disabled?:boolean};
export default function BeanEditPanelCandidate(props:Props){return <Editor key={props.beanId} {...props}/>;}
function Editor({session,beanId,newOperationId,onSaved,disabled=false}:Props){
 const [open,setOpen]=useState(false);
 const [base,setBase]=useState<BeanEditSnapshot|null>(null),[draft,setDraft]=useState<BeanEditSnapshot|null>(null);
 const [url,setUrl]=useState(""),[excerpt,setExcerpt]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 const generation=useRef(0),lock=useRef(false);
 useEffect(()=>{
  generation.current++;setOpen(false);setBase(null);setDraft(null);setUrl("");setExcerpt("");setMessage("");setBusy(false);lock.current=false;
  return()=>{generation.current++;};
 },[session,beanId]);
 async function load(){
  if(lock.current||disabled)return;
  setOpen(true);setBusy(true);setMessage("");setBase(null);setDraft(null);setUrl("");setExcerpt("");lock.current=true;
  const g=generation.current;
  try{const r=await session.read(beanId);if(generation.current===g){setBase(r);setDraft(structuredClone(r));}}
  catch{if(generation.current===g)setMessage("수정할 원두를 확인할 수 없습니다.");}
  finally{if(generation.current===g){setBusy(false);lock.current=false;}}
 }
 function cancel(){
  if(lock.current)return;
  generation.current++;setOpen(false);setBase(null);setDraft(null);setUrl("");setExcerpt("");setMessage("");
 }
 async function save(e:FormEvent){
  e.preventDefault();if(lock.current||disabled||!draft||!base)return;
  const changes:BeanEditChanges={};
  for(const key of beanEditScalars)if(draft[key].trim()!==base[key])changes[key]=draft[key].trim();
  for(const key of ["varieties","process"] as const){
   const values=draft[key].map(v=>v.trim());
   if(JSON.stringify(values)!==JSON.stringify(base[key]))changes[key]=values;
  }
  if(!draft.name.trim()){setMessage("원두명을 입력해 주세요.");return;}
  if(!!url.trim()!==!!excerpt.trim()){setMessage("출처 주소와 참고 내용을 함께 입력해 주세요.");return;}
  if(!Object.keys(changes).length&&!url.trim()){setMessage("변경된 내용이 없습니다.");return;}
  lock.current=true;setBusy(true);setMessage("");const g=generation.current;
  try{
   const result=await session.save({beanId,expectedRevision:base.revision,operationId:newOperationId(),changes,source:url.trim()?{url:url.trim(),capturedText:excerpt.trim()}:null});
   if(generation.current!==g)return;
   setBase(result.snapshot);setDraft(result.snapshot?structuredClone(result.snapshot):null);setUrl("");setExcerpt("");
   setMessage(result.snapshot?"원두 수정 저장 확인":"저장 확인 · 원두 다시 조회 필요");onSaved();
  }catch{
   if(generation.current===g){setBase(null);setDraft(null);setMessage("저장 상태 또는 다른 기기 변경을 확인하려면 다시 조회해 주세요.");}
  }finally{if(generation.current===g){setBusy(false);lock.current=false;}}
 }
 return <section className="data-panel" aria-label="원두 정보 수정">
  <button className="secondary-action" type="button" disabled={busy||disabled} onClick={()=>void load()}>{open?"원두 다시 조회":"원두 정보 수정"}</button>
  {open&&<button className="secondary-action" type="button" disabled={busy} onClick={cancel}>수정 취소</button>}
  {message&&<p role="status">{message}</p>}
  {draft&&<form className="entry-form" onSubmit={save}>
   <p className="form-guidance">등록 ID와 구매 및 추출 이력의 연결을 유지합니다. 입력을 비우면 해당 정보가 미기록으로 표시됩니다.</p>
   <div className="form-grid">{beanEditScalars.map(k=><label key={k}>{labels[k]}<input disabled={busy||disabled} maxLength={200} required={k==="name"} value={draft[k]} onChange={e=>setDraft({...draft,[k]:e.target.value})}/></label>)}</div>
   {(["varieties","process"] as const).map(key=><div key={key}>
    <h4>{key==="varieties"?"품종":"가공방식"}</h4>
    {draft[key].map((v,i)=><label key={i}>{key==="varieties"?"품종":"가공방식"} {i+1}<input disabled={busy||disabled} maxLength={200} value={v} onChange={e=>setDraft({...draft,[key]:draft[key].map((x,j)=>j===i?e.target.value:x)})}/></label>)}
    <button className="secondary-action" type="button" disabled={busy||disabled||draft[key].length>=20} onClick={()=>setDraft({...draft,[key]:[...draft[key],""]})}>항목 추가</button>
   </div>)}
   <p>보존된 출처 {draft.sourceEvidenceRefs.length}건</p>
   <label>새 출처 URL<input disabled={busy||disabled} type="url" value={url} maxLength={2048} onChange={e=>setUrl(e.target.value)}/></label>
   <label>참고 내용<textarea disabled={busy||disabled} value={excerpt} maxLength={2000} onChange={e=>setExcerpt(e.target.value)}/></label>
   <button className="primary-action" disabled={busy||disabled} type="submit">원두 정보 저장</button>
  </form>}
 </section>;
}
