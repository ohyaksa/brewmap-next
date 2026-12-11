// In-process demo-only request boundary. Not an HTTP endpoint or production authority.
import {createIsolatedMemberDirectory} from "./member-directory-emulator.js";
import {createIsolatedMemberLifecycle} from "./member-lifecycle-emulator.js";
const loop=/^(127\.0\.0\.1|localhost):\d+$/;
const exact=(v,names)=>v!==null&&typeof v==="object"&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).sort().join(",")===[...names].sort().join(",");
const actions=["RESET_PASSWORD","SUSPEND","REACTIVATE"];
const issuanceKeys=["action","userId","temporaryPassword","requestId","confirmed"];
const result=status=>Object.freeze({status});
export function createIsolatedMasterManagementPort(config={}){
 const {mode,auth,getVerifiedMaster}=config;
 const project="demo-brewmap-next",fh=process.env.FIRESTORE_EMULATOR_HOST,ah=process.env.FIREBASE_AUTH_EMULATOR_HOST;
 if(mode!=="isolated_test"||auth?.app?.options?.projectId!==project||process.env.GCLOUD_PROJECT!==project||!loop.test(fh??"")||!loop.test(ah??"")||typeof getVerifiedMaster!=="function")throw Error("MANAGEMENT_PORT_EMULATOR_ONLY");
 const directory=createIsolatedMemberDirectory(config);
 const lifecycle=createIsolatedMemberLifecycle({...config,resolveVerifiedTarget:directory.resolveVerifiedTarget});
 let busy=false;
 async function dispatch(input){
  if(!input||typeof input!=="object")return result("INVALID_REQUEST");
  const action=input.action;
  if(!(action==="LIST"?exact(input,["action"]):action==="ISSUE"?exact(input,issuanceKeys)&&input.confirmed===true&&typeof input.requestId==="string"&&/^prv_[a-f0-9-]{36}$/.test(input.requestId):actions.includes(action)&&exact(input,action==="RESET_PASSWORD"?["action","userId","temporaryPassword"]:["action","userId"])))return result("INVALID_REQUEST");
  if(process.env.GCLOUD_PROJECT!==project||process.env.FIRESTORE_EMULATOR_HOST!==fh||process.env.FIREBASE_AUTH_EMULATOR_HOST!==ah)return result("BOUNDARY_DISABLED");
  if(busy)return result("BUSY");
  busy=true;
  try{
   // Request arguments are never used to obtain or override Master authority.
   // Underlying directory/lifecycle recheck trusted authority and target.
   if(action==="LIST"){
    const r=await directory.list();
    return Object.freeze({status:"DIRECTORY_READY",members:Object.freeze(r.members.map(m=>Object.freeze({userId:m.userId,status:m.status}))),unverifiedCount:r.unverifiedCount,truncated:r.truncated});
   }
   if(action==="ISSUE"){
    if(typeof config.createIssuance!=="function")return result("BOUNDARY_DISABLED");
    const issuance=config.createIssuance({getVerifiedMaster});
    const r=await issuance.provision({userId:input.userId,temporaryPassword:input.temporaryPassword,requestId:input.requestId,confirmed:true});
    return result(r?.status==="COMPLETED"&&r.requestId===input.requestId?"MEMBER_ISSUED":"REQUEST_UNVERIFIED");
   }
   const r=await lifecycle.apply(input);
   return result(r.status);
  }catch{return result("REQUEST_UNVERIFIED");}
  finally{busy=false;}
 }
 return Object.freeze({dispatch});
}
