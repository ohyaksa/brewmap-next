// Unified production candidate; deployment configuration defaults to disabled.
import validators from "../generated/runtime-validators.cjs";
import {recommendCommonInput,predictCommonInput} from "../../../src/features/brewiq/commonInputEngineReview.ts";
import {createActualResultWorker} from "./actual-result-worker.mjs";
import {createCalculationServerWorker} from "./calculation-server-worker.mjs";
import {createCalculatedHostServerWorker} from "../../timer-authority/src/calculated-host-server-worker.mjs";
import {createCommittedMotionReadWorker} from "../../timer-authority/src/committed-motion-read-worker.mjs";
import {createRuntimeDiagnostic} from "./runtime-diagnostic.mjs";
import {createMasterBrewRecordsWorker} from "./master-brew-records-worker.mjs";
import {createOwnerLibraryWorker} from "./owner-library-worker.mjs";
const diagnostic=createRuntimeDiagnostic();
const validateDefinition=(name,value)=>typeof validators[name]==="function"&&validators[name](value)===true;
const master=createMasterBrewRecordsWorker({validateDefinition});
const library=createOwnerLibraryWorker({validateDefinition});
const calc=createCalculationServerWorker({validateDefinition,recommendationReview:recommendCommonInput,predictionReview:predictCommonInput});
const host=createCalculatedHostServerWorker({validateDefinition});
const motion=createCommittedMotionReadWorker({validateDefinition});
const results=createActualResultWorker({validateDefinition});
export default {fetch(request,env){
 const path=new URL(request.url).pathname;
 if(path==="/v1/library"||path==="/v1/library/beans"||path==="/v1/library/purchases"||path==="/v1/library/recipes"||path==="/v1/library/products"||path==="/v1/library/selected-purchases"||path==="/v1/library/product-profiles"||path==="/v1/library/lots")return library(request,env);
 if(path==="/v1/master/access"||path==="/v1/master/brew-records")return master(request,env);
 if(path==="/v1/diagnostics/read-only")return diagnostic(request,env);
 if(/^\/v1\/brew-sessions\/[^/]+\/results$/.test(path))return results(request,env);
 if(path==="/v1/brewiq/calculations"||path==="/v1/brewiq/calculations/history")return calc(request,env);
 if(/^\/v1\/brew-sessions\/[^/]+\/(motion|gate)$/.test(path))return motion(request,env);
 if(path==="/v1/brew-sessions"||/^\/v1\/brew-sessions\/[^/]+\/(timer|cancel)$/.test(path))return host(request,env);
 return new Response(JSON.stringify({status:"UNVERIFIED",error:"NOT_FOUND"}),{status:404,headers:{"content-type":"application/json","cache-control":"no-store"}});
}};
