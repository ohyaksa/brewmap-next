import test from "node:test";
import assert from "node:assert/strict";
import {deriveOwnerUserIdV1,normalizeCanonicalUserId} from "../src/owner-id-allocator-v1.mjs";
const key=Uint8Array.from({length:32},(_,i)=>i);
const derive=(canonicalUserId,keyBytes=key)=>deriveOwnerUserIdV1({canonicalUserId,keyBytes});
test("exact v1 HMAC known answer from independent Python reference",()=>{
 assert.equal(derive("testuser"),"usr1_4OOVjVGrn7wa6w93pgMQOYSPPR1fSJMRnh2ueiBpkdg");
 assert.equal(derive(" TestUser "),derive("testuser"));
 assert.match(derive("testuser"),/^usr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/);
});
test("normalization preserves D-05 ASCII validation and boundaries",()=>{
 assert.equal(normalizeCanonicalUserId("A123"),"a123");
 assert.equal(normalizeCanonicalUserId("A".repeat(24)),"a".repeat(24));
 for(const x of ["abc","a".repeat(25),"a bcd","a-bcd","a_bcd","K123","한글1234","",null,1234])assert.throws(()=>normalizeCanonicalUserId(x),/CANONICAL_USER_ID_INVALID/);
});
test("different normalized identity or key changes owner ID; missing or malformed key fails closed",()=>{
 assert.notEqual(derive("testuser"),derive("testuser2"));
 assert.notEqual(derive("testuser"),derive("testuser",new Uint8Array(32).fill(7)));
 for(const x of [null,"synthetic-key",new Uint8Array(31),[],{}])assert.throws(()=>derive("testuser",x),/OWNER_ID_KEY_INVALID/);
 assert.throws(()=>deriveOwnerUserIdV1({canonicalUserId:"testuser"}),/OWNER_ID_KEY_INVALID/);
});
