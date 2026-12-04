// Test-only instrumentation: distinguish attempted HTTP commits from committed transactions.
// Successful server response is counted before simulated response loss.
export function createCommitProbe({fetchImpl=globalThis.fetch}={}){
 let attempts=0,commits=0,aborted=0,otherFailures=0,loseAt=0,abortNext=false;
 return Object.freeze({
  async fetch(url,init){
   if(!String(url).endsWith(":commit"))return fetchImpl(url,init);
   attempts++;
   if(abortNext){abortNext=false;aborted++;return new Response(JSON.stringify({error:{status:"ABORTED",message:"Injected retryable test conflict"}}),{status:409,headers:{"content-type":"application/json"}});}
   const r=await fetchImpl(url,init);
   if(r.ok){commits++;if(commits===loseAt){loseAt=0;throw Error("SIMULATED_LOST_COMMIT_RESPONSE");}}
   else {let status;try{status=(await r.clone().json())?.error?.status;}catch{}if(["ABORTED","FAILED_PRECONDITION"].includes(status))aborted++;else otherFailures++;}
   return r;
  },
  get attempts(){return attempts;},get commits(){return commits;},get aborted(){return aborted;},get otherFailures(){return otherFailures;},
  loseResponseAt(n){loseAt=n;},abortNextCommit(){abortNext=true;},
  snapshot(){return {attempts,commits,aborted,otherFailures};}
 });
}
