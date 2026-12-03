import data from "./preferredVendorBeans.json";
export const PREFERRED_VENDOR_POLICY=data.policy_id;
export const PREFERRED_VENDOR_PRODUCTS=Object.freeze(data.products.map(p=>Object.freeze({...p})));
const byId=new Map(PREFERRED_VENDOR_PRODUCTS.map(p=>[p.legacyProfileId,p]));
export function preferredVendorBean(id:string){return byId.get(id)??null;}
export function preferredBeanLabel(id:string,legacyLabel:string){const p=preferredVendorBean(id);return p?p.productName+" · "+p.vendor:legacyLabel;}
export function preferredRecipeLabel(id:string,legacyLabel:string,originalTitle:string){
 const p=preferredVendorBean(id);return p&&originalTitle.startsWith(legacyLabel)?p.productName+" · "+p.vendor+originalTitle.slice(legacyLabel.length):originalTitle;
}

export function preferredComponentLabel(key:string){return key.startsWith("legacy:")?preferredBeanLabel(key.slice(7),key):key;}
