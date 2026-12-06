import type { RecipeInput } from "../recipes/recipeValidation";
export type BeanMasterView = { id:string; name:string; country:string; region:string; farm:string; producer:string; varieties:string; process:string; altitude:string; subregion?:string; cooperative?:string; mill?:string; species?:string };
export type CoffeeLotView = { id:string; beanId:string; code:string; harvestYear:string; cropSeason:string; variety:string; process:string };
export type PurchaseRecordView = { id:string; beanId:string; coffeeLotId?:string|null; date:string; quantity:number; unit:string; seller:string; product:string; amount:string; currency:string; roastDate:string; bestBefore:string; memo:string };
export type InventoryPurchase={id:string;beanId:string|null;status:string;weightG:number|null};
export type InventoryUsage={id:string;beanId:string|null;purchaseId:string|null;doseG:number|null};
export type InventoryInputs={purchases:InventoryPurchase[];usage:InventoryUsage[]};
export type LotRegistrationInput={beanId:string;code:string;harvestYear:string;harvestPeriod:string;producerLotRef:string;processingLotRef:string;process:string};
export type RegisteredVendor={id:string;name:string};
export type SellerProfileFieldView={value:string;sourceStatus:string|null;effectiveStatus:string|null;unit:string|null};
export type SellerEvidenceView={id:string;url:string;excerpt:string;verificationStatus:string};
export type RegisteredProduct={id:string;name:string;beanId:string|null;lotId:string|null;vendorId:string;vendorName:string;profileVersionId:string|null;packageWeightG:number|null;roastLevel:string;originGrade:string;cuppingNotes:string;accessScope?:"catalog"|"private";profileVersionNo?:number|null;sku?:string;profileStatus?:string|null;profileDetails?:Record<string,SellerProfileFieldView>;evidence?:SellerEvidenceView[];evidenceCount?:number};
export type ProductProfileDetails=Partial<Record<"productNameEn"|"qualityGrade"|"sellerRoastGroup"|"originGradeCriteria"|"sellerOrigin"|"sellerAltitude"|"sellerVariety"|"sellerProcess"|"growingSeason"|"roastPoint"|"roastStrategy"|"cuppingScore"|"flavorTags"|"tagline"|"description"|"acidity"|"sweetness"|"bitterness"|"body"|"aroma"|"balance",string>>;
export type ProductRegistrationInput={beanId:string;vendorId:string|null;vendorName:string;productName:string;sku:string;packageWeightG:number|null;roastLevel:string;originGrade:string;cuppingNotes:string;details?:ProductProfileDetails;source?:{url:string;capturedText:string}};
export type ProductProfileAppendInput={productId:string;expectedProfileId:string;cuppingNotes:string;details:ProductProfileDetails};
export type RoastBatchView={id:string;beanId:string;productId:string;lotId:string|null;roasterName:string;roastDate:string;roastLevel:string;batchCode:string};
export type PurchaseRoastInput={mode:"existing";id:string}|{mode:"new";roasterName:string;roastLevel:string;batchCode:string};
export type SelectedPurchaseInput={vendorProductId:string;profileVersionId:string|null;packageCount:number|null;purchase:Omit<PurchaseRecordView,"id">;roast?:PurchaseRoastInput};
export type ProductLibraryView={products:RegisteredProduct[];vendors:RegisteredVendor[];productWriteEnabled:boolean;selectedPurchaseWriteEnabled:boolean;profileWriteEnabled?:boolean;lotWriteEnabled?:boolean;roastWriteEnabled?:boolean;roasts?:RoastBatchView[];roastError?:boolean;catalogError?:boolean};
export type RecipeVersionView = Readonly<RecipeInput> & { readonly id:string; readonly versionNo:number; readonly publishedAt:string };
export type RecipeView = { readonly id:string; readonly name:string; readonly versions:readonly RecipeVersionView[] };
export interface Slice1ScreenRepository {
 listBeans():Promise<BeanMasterView[]>;
 createBean(input:Omit<BeanMasterView,"id">,operationId:string,createdAt:string):Promise<BeanMasterView>;
 listLots(beanId:string):Promise<CoffeeLotView[]>;
 listPurchases(beanId:string):Promise<PurchaseRecordView[]>;
 /** Optional authenticated owner-wide read to avoid repeating paginated purchase queries for every bean. */
 listAllPurchases?():Promise<PurchaseRecordView[]>;
 createPurchase(input:Omit<PurchaseRecordView,"id">,operationId:string,createdAt:string):Promise<PurchaseRecordView>;
 /** New v2 flow is independently gated; legacy repository remains supported. */
 listCatalogBeans?():Promise<BeanMasterView[]>;
 listInventoryInputs?():Promise<InventoryInputs>;
 listProductLibrary?():Promise<ProductLibraryView>;
 createLot?(input:LotRegistrationInput,operationId:string):Promise<{id:string;duplicateCandidate:boolean}>;
 createProduct?(input:ProductRegistrationInput,operationId:string):Promise<{id:string;profileVersionId:string;duplicateCandidate?:boolean}>;
 appendProductProfile?(input:ProductProfileAppendInput,operationId:string):Promise<{id:string;profileVersionId:string;version:number}>;
 createSelectedPurchase?(input:SelectedPurchaseInput,operationId:string):Promise<PurchaseRecordView>;
 listRecipes():Promise<RecipeView[]>;
 createRecipe(input:RecipeInput,operationId:string,publishedAt:string):Promise<RecipeView>;
 appendRecipeVersion(recipeId:string,input:RecipeInput,operationId:string,publishedAt:string):Promise<RecipeVersionView>;
}
