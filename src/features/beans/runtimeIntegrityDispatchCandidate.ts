// Explicit loopback rehearsal transport only. Ordinary App entry never supplies
// this dependency. Request paths map to the unmounted Worker candidate;
// the caller injects the test HTTP transport, never a live URL or global fetch.
const paths=new Set(["/isolated/correction/read","/isolated/correction/read-mixed","/isolated/correction/list-native","/isolated/correction/purchase-options",
 "/isolated/correction/create-purchase","/isolated/correction/create-selected","/isolated/correction/write","/isolated/bean-edit/read","/isolated/bean-edit/write"]);
export function createRuntimeIntegrityDispatchCandidate(transport:(request:Request)=>Promise<Response>){
 if(!import.meta.env.DEV||!["localhost","127.0.0.1","[::1]"].includes(window.location.hostname))throw Error("INTEGRITY_TRANSPORT_ISOLATION_REQUIRED");
 return (request:Request)=>{
  const url=new URL(request.url);
  if(url.origin!=="https://isolated.invalid"||url.search||url.hash||request.method!=="POST"||!paths.has(url.pathname))throw Error("INTEGRITY_TRANSPORT_SCOPE");
  return transport(new Request("https://integrity-runtime.invalid/v1/library-integrity/"+url.pathname.slice("/isolated/".length),request));
 };
}
