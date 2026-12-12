import {getLocalDateInputValue} from "./beanValidation";
const DAY=86400000;
function calendarDay(value:string):number|null{
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
 const ms=Date.parse(value+"T00:00:00Z");
 return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===value?ms/DAY:null;
}
export function purchaseMetrics(input:{date:string;quantity:number;unit:string;amount:string;roastDate:string;bestBefore:string},today=getLocalDateInputValue()){
 const weightG=Number.isFinite(input.quantity)&&input.quantity>0&&(input.unit==="g"||input.unit==="kg")?input.quantity*(input.unit==="kg"?1000:1):null;
 const raw=input.amount.trim(),price=/^\d+(?:\.\d+)?$/.test(raw)?Number(raw):null;
 const day=calendarDay(today),purchase=calendarDay(input.date),roast=calendarDay(input.roastDate),best=calendarDay(input.bestBefore);
 const pricePer100=weightG!==null&&Number.isFinite(weightG)&&price!==null&&Number.isFinite(price)&&Number.isFinite(price*100/weightG)?price*100/weightG:null;
 return {weightG,pricePer100,purchaseDays:day!==null&&purchase!==null&&day>=purchase?day-purchase:null,roastDays:day!==null&&roast!==null&&day>=roast?day-roast:null,bestBeforeDays:day!==null&&best!==null?best-day:null};
}

/** Display-only preview. Never modifies a submitted purchase or guesses its unit. */
export function purchaseInputPreview(input:{quantity:string;unit:string;amount:string}){
 const raw=input.quantity.trim();
 if(!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw))return null;
 const quantity=Number(raw),weightG=quantity*(input.unit==="kg"?1000:1);
 if(!["g","kg"].includes(input.unit)||!Number.isFinite(weightG)||weightG<=0||weightG>1000000)return null;
 const amountText=input.amount.trim(),amount=/^\d+(?:\.\d+)?$/.test(amountText)?Number(amountText):null;
 const pricePer100=amount!==null&&Number.isFinite(amount)&&amount<=1e12?amount*100/weightG:null;
 return {weightG,weightKg:weightG/1000,pricePer100:pricePer100!==null&&Number.isFinite(pricePer100)?pricePer100:null};
}
