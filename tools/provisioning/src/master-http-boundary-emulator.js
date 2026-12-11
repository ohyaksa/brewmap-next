import {masterManagementAuthorized} from "../../database/src/master-management-authorization.mjs";
// Isolated HTTP-shaped boundary for the existing management port.
// No listener, production route, CORS grant, logging, or live configuration.
import {createIsolatedMasterManagementPort} from "./master-management-port-emulator.js";
const project="demo-brewmap-next",loop=/^(127\.0\.0\.1|localhost):\d+$/;
const endpoint="http://127.0.0.1:4173/__isolated/master-management";
const origin=new URL(endpoint).origin,limit=4096;
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
async function parse(request){
 if(request.headers.get("content-type")?.toLowerCase()!=="application/json")throw Error("TYPE");
 const len=request.headers.get("content-length");
 if(len!==null&&(!/^\d+$/.test(len)||Number(len)>limit))throw Error("SIZE");
 if(!request.body)throw Error("EMPTY");
 const reader=request.body.getReader();let length=0;const chunks=[];
 try{
  while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>limit)throw Error("SIZE");chunks.push(value);}
 }catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
 if(!length||len!==null&&Number(len)!==length)throw Error("SIZE");
 const bytes=new Uint8Array(length);let offset=0;
 for(const c of chunks){bytes.set(c,offset);offset+=c.byteLength;}
 return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
}
export function createIsolatedMasterHttpBoundary(config={}){
 const {mode,auth,verifyRequestMaster}=config,fh=process.env.FIRESTORE_EMULATOR_HOST,ah=process.env.FIREBASE_AUTH_EMULATOR_HOST;
 if(mode!=="isolated_test"||auth?.app?.options?.projectId!==project||process.env.GCLOUD_PROJECT!==project||!loop.test(fh??"")||!loop.test(ah??"")||typeof verifyRequestMaster!=="function")throw Error("MASTER_HTTP_EMULATOR_ONLY");
 let busy=false;
 return Object.freeze({async handle(request){
  if(process.env.GCLOUD_PROJECT!==project||process.env.FIRESTORE_EMULATOR_HOST!==fh||process.env.FIREBASE_AUTH_EMULATOR_HOST!==ah)return reply(503,{status:"BOUNDARY_DISABLED"});
  if(!(request instanceof Request)||request.url!==endpoint)return reply(404,{status:"NOT_FOUND"});
  if(request.method!=="POST")return reply(405,{status:"METHOD_NOT_ALLOWED"});
  if(request.headers.get("origin")!==origin)return reply(403,{status:"REQUEST_DENIED"});
  const header=request.headers.get("authorization")??"";
  if(header.length>8192||!/^Bearer [A-Za-z0-9._~-]+$/.test(header))return reply(401,{status:"AUTH_REQUIRED"});
  if(busy)return reply(409,{status:"BUSY"});
  busy=true;
  try{
   // Same token is reverified by the trusted harness for each underlying
   // authority check. No browser supplied principal, role or target UID.
   const getVerifiedMaster=()=>verifyRequestMaster(header.slice(7));
   let principal;
   try{principal=await getVerifiedMaster();}catch{return reply(401,{status:"AUTH_REQUIRED"});}
   if(!masterManagementAuthorized(principal,config.masterUid))return reply(403,{status:"REQUEST_DENIED"});
   let body;
   try{body=await parse(request);}catch{return reply(400,{status:"INVALID_REQUEST"});}
   if(["ISSUE","RESET_PASSWORD","SUSPEND","REACTIVATE"].includes(body?.action)&&!masterManagementAuthorized(principal,config.masterUid,{sensitive:true}))return reply(403,{status:"REQUEST_DENIED"});
   const port=createIsolatedMasterManagementPort({...config,getVerifiedMaster});
   const out=await port.dispatch(body);
   if(["DIRECTORY_READY","MEMBER_ISSUED","PASSWORD_RESET","ACCOUNT_SUSPENDED","ACCOUNT_REACTIVATED"].includes(out.status))return reply(200,out);
   if(out.status==="BOUNDARY_DISABLED")return reply(503,out);
   if(out.status==="INVALID_REQUEST"||out.status==="INVALID_CREDENTIAL_POLICY")return reply(400,out);
   if(out.status==="MASTER_VERIFICATION_REQUIRED"||out.status==="REQUEST_UNVERIFIED"||out.status==="TARGET_UNVERIFIED")return reply(403,out);
   // An ambiguous mutation result must never trigger automatic retry.
   return reply(409,out);
  }catch{return reply(503,{status:"REQUEST_UNVERIFIED"});}
  finally{busy=false;}
 }});
}
