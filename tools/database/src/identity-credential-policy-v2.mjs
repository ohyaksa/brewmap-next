// Isolated candidate contract for new enrollment only. No I/O, no runtime wiring.
import {createHmac} from "node:crypto";
import {deriveOwnerUserIdV1} from "./owner-id-allocator-v1.mjs";

// NFC accepts modern decomposed Hangul, not compatibility jamo or lookalikes.
// No spaces, punctuation or invisible characters; no NFKC compatibility fold.
export function normalizeNewLoginId(value){
 if(typeof value!=="string"||! /^[A-Za-z0-9가-힣\u1100-\u1112\u1161-\u1175\u11A8-\u11C2]+$/u.test(value))throw new TypeError("LOGIN_ID_INVALID");
 const id=value.normalize("NFC").toLowerCase();
 if(!/^[a-z0-9가-힣]{2,8}$/u.test(id))throw new TypeError("LOGIN_ID_INVALID");
 return id;
}

// New password enrollment/change only. Do not constrain legacy sign-in.
// Do not trim, normalize, persist, or log any password.
export function validateNewPassword(value){
 if(typeof value!=="string"||/[\uD800-\uDFFF]/u.test(value))throw new TypeError("PASSWORD_POLICY_INVALID");
 const length=Array.from(value).length;
 if(length<6||length>12)throw new TypeError("PASSWORD_POLICY_INVALID");
 return true;
}

// Candidate routing: reuse v1 for overlap to preserve canonical namespace.
// New non-v1 IDs use a separate v2 domain and prefix, not accepted by v1 resolvers.
// Operational key custody, alias mapping and collision/uniqueness transaction
// must be approved and integrated before this helper is used in a writer.
export function deriveCandidateOwnerId({loginId,keyBytes}={}){
 const id=normalizeNewLoginId(loginId);
 if(!(keyBytes instanceof Uint8Array)||keyBytes.byteLength<32)throw new TypeError("OWNER_ID_KEY_INVALID");
 if(/^[a-z0-9]{4,8}$/.test(id))return deriveOwnerUserIdV1({canonicalUserId:id,keyBytes});
 const digest=createHmac("sha256",keyBytes).update("BrewMap.OwnerUserId.v2","ascii").update(Buffer.from([0])).update(id,"utf8").digest("base64url");
 return "usr2_"+digest;
}
