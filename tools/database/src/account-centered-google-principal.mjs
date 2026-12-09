// Trusted server Google principal verification. No role or write authorization.
// Reuse the existing signed Firebase token verifier. No client-supplied proof.
export function createAccountCenteredGooglePrincipalVerifier({idToken,verifyFirebaseIdToken,webApiKey,fetchImpl=globalThis.fetch}={}){
 if(typeof idToken!=="string"||!/^[-A-Za-z0-9._]{1,16384}$/.test(idToken)||typeof verifyFirebaseIdToken!=="function"||typeof webApiKey!=="string"||!webApiKey.trim()||typeof fetchImpl!=="function")throw Error("GOOGLE_PRINCIPAL_CONFIG_INVALID");
 return async()=>{
  const v=await verifyFirebaseIdToken(idToken),claims=v?.claims;
  if(typeof v?.uid!=="string"||claims?.sub!==v.uid||claims?.firebase?.sign_in_provider!=="google.com"||
     claims.email_verified!==true||typeof claims.email!=="string"||!Number.isSafeInteger(claims.auth_time))throw Error("GOOGLE_PRINCIPAL_INVALID");
  const response=await fetchImpl("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key="+encodeURIComponent(webApiKey.trim()),{
   method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({idToken}),redirect:"error"
  });
  if(!response.ok)throw Error("GOOGLE_ACCOUNT_LOOKUP_FAILED");
  const body=await response.json(),u=body?.users?.length===1?body.users[0]:null;
  if(!u||u.localId!==v.uid||u.disabled===true||u.email!==claims.email||u.emailVerified!==true||
    typeof u.validSince!=="string"||!/^\d+$/.test(u.validSince)||!Number.isSafeInteger(Number(u.validSince))||
    claims.auth_time<Number(u.validSince)||!Array.isArray(u.providerUserInfo)||
    !u.providerUserInfo.some(p=>p.providerId==="google.com"&&p.email===claims.email))throw Error("GOOGLE_LIVE_ACCOUNT_INVALID");
  return Object.freeze({uid:v.uid,email:claims.email,emailVerified:true,signInProvider:"google.com",
    liveAccountVerified:true,disabled:false,authTime:claims.auth_time});
 };
}
