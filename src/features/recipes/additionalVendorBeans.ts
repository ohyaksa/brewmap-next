import data from "./additionalVendorBeans.json";
export const ADDITIONAL_VENDOR_BEANS=Object.freeze(data.products.map(p=>Object.freeze({...p})));
export const additionalVendorBean=(id:string)=>ADDITIONAL_VENDOR_BEANS.find(p=>p.id===id)??null;
export const additionalBeanKey=(id:string)=>"catalog:"+id;
export const additionalProfileId=(key:string)=>ADDITIONAL_VENDOR_BEANS.find(p=>additionalBeanKey(p.id)===key)?.id??null;
