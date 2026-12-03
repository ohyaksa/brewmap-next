import {additionalVendorBean,additionalBeanKey,additionalProfileId} from "./additionalVendorBeans";
import data from "./preferredVendorBeans.json";
export const PREFERRED_VENDOR_POLICY=data.policy_id;
export const PREFERRED_VENDOR_PRODUCTS=Object.freeze(data.products.map(p=>Object.freeze({...p})));
const byId=new Map(PREFERRED_VENDOR_PRODUCTS.map(p=>[p.legacyProfileId,p]));
export function preferredVendorBean(id:string){return byId.get(id)??additionalVendorBean(id)??null;}
export function preferredBeanLabel(id:string,legacyLabel:string){const p=preferredVendorBean(id);return p?p.productName+" · "+p.vendor:legacyLabel;}
export function preferredRecipeLabel(id:string,legacyLabel:string,originalTitle:string){
 const p=preferredVendorBean(id);return p&&originalTitle.startsWith(legacyLabel)?p.productName+" · "+p.vendor+originalTitle.slice(legacyLabel.length):originalTitle;
}

export const G2_PROFILE_ID="yirgacheffe_g2";
export const G2_SEARCH_KEY="catalog:gdero_yirgacheffe_g2";
export function preferredComponentLabel(key:string){const additional=additionalProfileId(key);return additional?preferredBeanLabel(additional,key):key===G2_SEARCH_KEY?preferredBeanLabel(G2_PROFILE_ID,key):key.startsWith("legacy:")?preferredBeanLabel(key.slice(7),key):key;}
export function beanSearchKey(id:string){return id===G2_PROFILE_ID?G2_SEARCH_KEY:additionalVendorBean(id)?additionalBeanKey(id):"legacy:"+id;}
