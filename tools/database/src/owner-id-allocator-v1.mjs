// Trusted server-only pure allocator, implementing the approved v1 design.
 // Not wired to any runtime route or secret provider. No I/O or persistence.
import {createHmac} from "node:crypto";
import {assertCanonicalOwnerUserId} from "./user-account-actor-binding.mjs";

export function normalizeCanonicalUserId(value){
 if(typeof value!=="string")throw new TypeError("CANONICAL_USER_ID_INVALID");
 const trimmed=value.trim();
 if(!/^[A-Za-z0-9]{4,24}$/.test(trimmed))throw new TypeError("CANONICAL_USER_ID_INVALID");
 return trimmed.toLowerCase();
}

export function deriveOwnerUserIdV1({canonicalUserId,keyBytes}={}){
 const id=normalizeCanonicalUserId(canonicalUserId);
 // Explicit raw bytes only. No decoding guess, environment read or fallback.
 // Require at least 256-bit key material; actual custody remains separately gated.
 if(!(keyBytes instanceof Uint8Array)||keyBytes.byteLength<32)throw new TypeError("OWNER_ID_KEY_INVALID");
 const digest=createHmac("sha256",keyBytes).update("BrewMap.OwnerUserId.v1","ascii").update(Buffer.from([0])).update(id,"ascii").digest("base64url");
 return assertCanonicalOwnerUserId("usr1_"+digest);
}
