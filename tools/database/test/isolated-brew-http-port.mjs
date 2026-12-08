// Test-only Request/Response transport. Never listen, forward, or enable an
// operational worker. Service callbacks are the existing isolated real writers.
export const testRuntimeOrigin="https://brewmap-runtime.invalid";
const project="demo-brewmap-next",loop=/^(127\.0\.0\.1|localhost):\d+$/,id=/^[-A-Za-z0-9_]{1,150}$/;
const reply=(status,value)=>Response.json(value,{status,headers:{"cache-control":"no-store","x-content-type-options":"nosniff"}});
const fail=(status,error)=>reply(status,{status:"UNVERIFIED",error});
const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join(",")===keys.sort().join(",");
export function createIsolatedBrewHttpPort({mode,verifyToken,hostFor,resultFor,calculate,readMotion,readGate,readResults}={}){
 const ah=process.env.FIREBASE_AUTH_EMULATOR_HOST,fh=process.env.FIRESTORE_EMULATOR_HOST;
 const guard=()=>mode==="isolated_test"&&process.env.GCLOUD_PROJECT===project&&loop.test(ah??"")&&loop.test(fh??"")&&process.env.FIREBASE_AUTH_EMULATOR_HOST===ah&&process.env.FIRESTORE_EMULATOR_HOST===fh;
 if(!guard()||![verifyToken,hostFor,resultFor,calculate,readMotion,readGate,readResults].every(f=>typeof f==="function"))throw Error("BREW_HTTP_TEST_ONLY");
 return async function fetchIsolated(url,init){
  if(!guard())return fail(503,"TEST_ENV_CHANGED");
  let request;
  try{request=new Request(url,init);}catch{return fail(400,"INVALID_REQUEST");}
  const u=new URL(request.url);
  const library=u.pathname==="/v1/library";
  if(u.origin!==testRuntimeOrigin||u.username||u.password||u.hash||(library?!["?kind=results","?kind=beans","?kind=purchases","?kind=recipes"].includes(u.search):!!u.search))return fail(404,"NOT_FOUND");
  const root=u.pathname==="/v1/brew-sessions",calc=u.pathname==="/v1/brewiq/calculations",match=/^\/v1\/brew-sessions\/([-A-Za-z0-9_]{1,150})\/(timer|results|motion|gate)$/.exec(u.pathname);
  if(!root&&!calc&&!match&&!library)return fail(404,"NOT_FOUND");
  const readOnly=library||["motion","gate"].includes(match?.[2]);
  if(readOnly?request.method!=="GET":request.method!=="POST"&&!(match?.[2]==="timer"&&request.method==="GET"))return fail(405,"METHOD_NOT_ALLOWED");
  const token=/^Bearer ([A-Za-z0-9._-]{1,16384})$/.exec(request.headers.get("authorization")??"")?.[1];
  if(!token)return fail(401,"AUTH_REQUIRED");
  let uid;
  try{uid=await verifyToken(token);if(typeof uid!=="string"||!id.test(uid))return fail(401,"AUTH_REQUIRED");}catch{return fail(401,"AUTH_REQUIRED");}
  let body;
  if(request.method==="POST"){
   try{
    if(request.headers.get("content-type")!=="application/json")throw Error("TYPE");
    const raw=await request.arrayBuffer();if(raw.byteLength>32768||!raw.byteLength)throw Error("SIZE");
    body=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));
    if(!exact(body,root?["sessionId","operationId","sessionDraft"]:calc?["request","operationId","previousRequestId"]:match[2]==="timer"?["command","operationId","expectedSequence"]:["inputHash","input"]))throw Error("SHAPE");
   }catch{return fail(400,"INVALID_REQUEST");}
  }
  if(!guard())return fail(503,"TEST_ENV_CHANGED");
  try{
   if(library){
    const result=await readResults(token,uid,u.searchParams.get("kind"));
    if(!Array.isArray(result?.records)||result.records.length>20||!(result.nextCursor===null||id.test(result.nextCursor)))throw Error("LIBRARY_RESULT_UNVERIFIED");
    return reply(200,{status:"VERIFIED",...result});
   }
   if(calc){
    const out=await calculate(token,body);
    const ref=out?.calculationResultRef;
    if(out?.status!=="COMMITTED_ISOLATED"||out.executionEligible!==false||!ref||!out.prediction||!out.recommendation||ref.request_id!==out.prediction.request_id||ref.input_hash!==out.prediction.input_hash)throw Error("CALC_RESULT_UNVERIFIED");
    // Serialize the actual committed isolated result into the reviewed client
    // contract. This does not enable or attest the production server.
    return reply(200,{status:"COMMITTED_SERVER_CANDIDATE",executionEligible:false,calculationResultRef:ref,prediction:out.prediction,recommendation:out.recommendation});
   }
   if(root){
    const result=await hostFor(token).host.createBrewSession(body);
    // Mirror the existing production HTTP serializer, not a fabricated receipt.
    if(result?.sessionId!==body.sessionId||!["OPEN","START_COMMITTED","CANCEL_COMMITTED"].includes(result.gateStatus))throw Error("HOST_RESULT_UNVERIFIED");
    const response={status:"COMMITTED",sessionId:result.sessionId,gateStatus:result.gateStatus,replay:result.replay===true};
    return reply(response.replay?200:201,response);
   }
   const sessionId=match[1];
   if(match[2]==="motion"||match[2]==="gate"){
    const result=await (match[2]==="motion"?readMotion:readGate)(token,{verifiedUid:uid,sessionId});
    return reply(200,{status:"VERIFIED",...result});
   }
   if(match[2]==="results")return reply(200,await resultFor(token).save({sessionId,...body}));
   const authority=hostFor(token).timerAuthority;
   return reply(200,request.method==="GET"?await authority.readLifecycle({sessionId}):await authority.commitTransition({sessionId,...body}));
  }catch(e){if(library)console.error("ISOLATED_LIBRARY_SERVICE_FAILURE",u.searchParams.get("kind"),e?.message??"UNKNOWN");return fail(e?.message==="RESULT_EXISTING_CONFLICT"?409:503,"SERVICE_REJECTED");}
 };
}
