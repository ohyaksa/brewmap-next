// Never deployed. A Wrangler dry-run checks compatibility with the existing
// Runtime flags. Even if accidentally invoked, this entry has no live transport.
import validators from "../generated/runtime-validators.cjs";
import {createRuntimeReleaseCandidate} from "./runtime-library-integrity-candidate.mjs";
const dispatch=createRuntimeReleaseCandidate({mode:"isolated_runtime_integrity_test",ordinaryRuntime:()=>new Response("REHEARSAL_ONLY",{status:503}),validateDefinition:(name,value)=>typeof validators[name]==="function"&&validators[name](value)===true,fetchImpl:()=>{throw Error("BUNDLE_REHEARSAL_NO_NETWORK");}});
export default {fetch:dispatch};
