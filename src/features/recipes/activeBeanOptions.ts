import {LEGACY_BEAN_PROFILES} from "./originalRecipeCatalog";
import {ADDITIONAL_VENDOR_BEANS} from "./additionalVendorBeans";
import {G2_PROFILE_ID,preferredVendorBean} from "./preferredVendorBeans";
// The new catalog identity is not a legacy or verified BeanMaster ID.
// Numeric starting conditions may be borrowed from G1; actual G2 roast, flavor and LOT remain unknown.
const g2=preferredVendorBean(G2_PROFILE_ID)!;
export const ACTIVE_BEAN_OPTIONS=Object.freeze([...Object.entries(LEGACY_BEAN_PROFILES).map(([key,b])=>({key,name:b.name,roastScope:b.roastLevel})),{key:G2_PROFILE_ID,name:g2.productName,roastScope:"판매사 배전도 미확인"},...ADDITIONAL_VENDOR_BEANS.map(p=>({key:p.id,name:p.productName,roastScope:"판매사 배전도 미확인"}))]);
