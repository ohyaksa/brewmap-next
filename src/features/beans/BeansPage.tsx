import { useState, type FormEvent } from "react";
type Bean={id:string;name:string;country:string;region:string;farm:string;producer:string;varieties:string;process:string;altitude:string};
type Purchase={id:string;beanId:string;date:string;quantity:number;unit:string;seller:string;product:string;amount:string;currency:string};
export default function BeansPage(){
 const [beans,setBeans]=useState<Bean[]>([]),[purchases,setPurchases]=useState<Purchase[]>([]);
 const [selected,setSelected]=useState("");
 const [bean,setBean]=useState({name:"",country:"",region:"",farm:"",producer:"",varieties:"",process:"",altitude:""});
 const [purchase,setPurchase]=useState({date:new Date().toISOString().slice(0,10),quantity:"200",unit:"g",seller:"",product:"",amount:"",currency:"KRW"});
 const [error,setError]=useState("");
 const active=beans.find(x=>x.id===selected),records=purchases.filter(x=>x.beanId===selected);
 function addBean(e:FormEvent){e.preventDefault();if(!bean.name.trim()){setError("원두명은 필수입니다.");return;}const id=crypto.randomUUID();setBeans(v=>[...v,{...bean,id}]);setSelected(id);setBean({name:"",country:"",region:"",farm:"",producer:"",varieties:"",process:"",altitude:""});setError("");}
 function addPurchase(e:FormEvent){e.preventDefault();const q=Number(purchase.quantity),a=purchase.amount===""?undefined:Number(purchase.amount);if(!active){setError("먼저 원두를 선택해 주세요.");return;}if(!purchase.date||!Number.isFinite(q)||q<=0){setError("구매일과 0보다 큰 구매량을 입력해 주세요.");return;}if(a!==undefined&&(!Number.isFinite(a)||a<0)){setError("가격을 확인해 주세요.");return;}if(a!==undefined&&!purchase.currency){setError("가격을 입력했다면 통화도 선택해야 합니다.");return;}setPurchases(v=>[...v,{...purchase,id:crypto.randomUUID(),beanId:selected,quantity:q}]);setPurchase(v=>({...v,seller:"",product:"",amount:""}));setError("");}
 const field=(label:string,key:keyof typeof bean,placeholder="")=><label>{label}<input value={bean[key]} onChange={e=>setBean(v=>({...v,[key]:e.target.value}))} placeholder={placeholder}/></label>;
 return <div className="beans-workspace">
  <div className="preview-notice"><strong>개발 미리보기 · 임시 데이터</strong><span>입력 내용은 현재 브라우저 메모리에만 유지됩니다. 새로고침·화면 종료 시 사라지며 Firebase에는 저장되지 않습니다.</span></div>
  <div className="bean-layout">
   <section className="data-panel"><div className="panel-heading"><div><p className="eyebrow">BEAN MASTER</p><h2>원두 기본 정보</h2></div><span className="count-pill">{beans.length}개</span></div>
    <form className="entry-form" onSubmit={addBean}>{field("원두명 · 필수","name","예: 에티오피아 구지")}<div className="form-grid two">{field("국가","country")}{field("지역","region")}</div><div className="form-grid two">{field("농장","farm")}{field("생산자","producer")}</div>{field("품종 · 쉼표로 구분","varieties","74110, 74112")}<div className="form-grid two">{field("재배 고도 (m)","altitude","예: 1800–2200")}{field("가공방식","process","워시드")}</div>{error&&<p className="form-error" role="alert">{error}</p>}<button className="primary-action">원두 마스터 추가</button></form>
    <div className="record-list"><div className="list-heading">등록한 원두 <span>{beans.length}</span></div>{beans.length===0?<p className="empty-state">아직 원두가 없습니다. 위에서 첫 원두를 등록해 보세요.</p>:beans.map(b=><button type="button" key={b.id} className={"bean-row "+(selected===b.id?"selected":"")} onClick={()=>{setSelected(b.id);setError("");}}><span><strong>{b.name}</strong><small>{[b.country,b.region,b.process].filter(Boolean).join(" · ")||"추가 정보 없음"}</small></span><span className="row-chevron">›</span></button>)}</div>
   </section>
   <section className="data-panel"><div className="panel-heading"><div><p className="eyebrow">PURCHASE RECORDS</p><h2>구매 이력</h2></div><span className="count-pill">{records.length}건</span></div>
    {!active?<p className="empty-state large">구매 이력을 입력하려면 먼저 원두를 등록하고 선택해 주세요.</p>:<><div className="selected-bean"><span>선택 원두</span><strong>{active.name}</strong></div><div className="lot-info"><strong>기존 LOT 연결</strong><p>기존 LOT 조회 연동 전입니다. 현재 확인된 LOT가 없으므로 신규 LOT를 만들지 않고 미연결로 진행합니다.</p><span>LOT 미연결</span></div>
    <form className="entry-form" onSubmit={addPurchase}><div className="form-grid two"><label>구매일 · 필수<input type="date" value={purchase.date} onChange={e=>setPurchase(v=>({...v,date:e.target.value}))}/></label><label>구매량 · 필수<div className="inline-input"><input inputMode="decimal" value={purchase.quantity} onChange={e=>setPurchase(v=>({...v,quantity:e.target.value}))}/><select value={purchase.unit} onChange={e=>setPurchase(v=>({...v,unit:e.target.value}))}><option value="g">g</option><option value="kg">kg</option></select></div></label></div>
    <div className="form-grid two"><label>판매처명<input value={purchase.seller} onChange={e=>setPurchase(v=>({...v,seller:e.target.value}))}/></label><label>상품명<input value={purchase.product} onChange={e=>setPurchase(v=>({...v,product:e.target.value}))}/></label></div>
    <div className="form-grid two"><label>가격<input inputMode="decimal" value={purchase.amount} onChange={e=>setPurchase(v=>({...v,amount:e.target.value}))} placeholder="선택 입력"/></label><label>통화<select value={purchase.currency} onChange={e=>setPurchase(v=>({...v,currency:e.target.value}))}><option value="KRW">KRW · 원</option><option value="USD">USD · 달러</option><option value="EUR">EUR · 유로</option><option value="JPY">JPY · 엔</option></select></label></div>
    {error&&<p className="form-error" role="alert">{error}</p>}<button className="primary-action">새 구매 기록 추가</button></form>
    <div className="record-list"><div className="list-heading">구매 이력 <span>{records.length}</span></div>{records.length===0?<p className="empty-state">이 원두의 구매 기록이 없습니다.</p>:records.map(r=><div className="purchase-row" key={r.id}><div><strong>{r.date}</strong><small>{r.seller||"판매처 미입력"}{r.product?" · "+r.product:""}</small></div><div className="purchase-value">{r.quantity} {r.unit}{r.amount&&<small>{Number(r.amount).toLocaleString()} {r.currency}</small>}</div></div>)}</div></>}
   </section>
  </div>
 </div>;
}
