import type { Firestore } from "firebase/firestore";
type DomainRecord = Record<string, any>;
export type UserPorts = {
 listBeans():Promise<DomainRecord[]>;
 createBean(record:DomainRecord):Promise<DomainRecord>;
 listLots(beanId:string):Promise<DomainRecord[]>;
 createLot(record:DomainRecord):Promise<DomainRecord>;
 listPurchases(beanId:string):Promise<DomainRecord[]>;
 listAllPurchases():Promise<DomainRecord[]>;
 createPurchase(record:DomainRecord):Promise<DomainRecord>;
 listRecipes():Promise<Array<DomainRecord & {versions:DomainRecord[]}>>;
 createRecipe(parentRecord:DomainRecord,versionSnapshot:DomainRecord,operationId:string):Promise<{parent:DomainRecord;version:DomainRecord}>;
 appendRecipeVersion(parentId:string,snapshot:DomainRecord,operationId:string):Promise<DomainRecord>;
 probe():Promise<boolean>;
};
export function createSlice1DomainRuntime(options:{db:Firestore}):{forAuthUid(authUid:string):UserPorts};
