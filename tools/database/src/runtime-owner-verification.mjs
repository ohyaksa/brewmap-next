// Server-only. Preserve legacy V1 resolver when V2 has not been enabled.
import {deriveCandidateOwnerId} from "./identity-credential-policy-v2.mjs";
import {timingSafeEqual} from "node:crypto";
export function runtimeOwnerVerification(env={}){
 const flag=env.BM_IDENTITY_V2_REVIEWED??"false";
 if(flag==="false")return Object.freeze({});
 if(flag!=="true"||env.FIREBASE_PROJECT_ID!=="brewmap-next")throw Error("OWNER_VERIFICATION_NOT_CONFIGURED");
 const raw=env.BM_OWNER_ID_HMAC_KEY;
 if(typeof raw!=="string"||! /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(raw))throw Error("OWNER_VERIFICATION_NOT_CONFIGURED");
 const keyBytes=Uint8Array.from(Buffer.from(raw,"base64url"));
 if(keyBytes.byteLength!==32)throw Error("OWNER_VERIFICATION_NOT_CONFIGURED");
 return Object.freeze({verifyCandidateV2Identity:({canonicalUserId,ownerUserId})=>{
  try{
   if(typeof ownerUserId!=="string"||!ownerUserId.startsWith("usr2_"))return false;
   const a=Buffer.from(deriveCandidateOwnerId({loginId:canonicalUserId,keyBytes}),"utf8"),b=Buffer.from(ownerUserId,"utf8");
   return a.length===b.length&&timingSafeEqual(a,b);
  }catch{return false;}
 }});
}
