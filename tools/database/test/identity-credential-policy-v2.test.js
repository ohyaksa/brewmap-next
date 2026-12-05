import test from "node:test";
import assert from "node:assert/strict";
import {normalizeNewLoginId,validateNewPassword,deriveCandidateOwnerId} from "../src/identity-credential-policy-v2.mjs";
import {deriveOwnerUserIdV1} from "../src/owner-id-allocator-v1.mjs";
const key=Uint8Array.from({length:32},(_,i)=>i);
test("new login ID accepts 2–8 Hangul ASCII letters digits and NFC",()=>{
 for(const [input,expected] of [["커피","커피"],["커피123","커피123"],["BM2027","bm2027"],["12","12"],["가".repeat(8),"가".repeat(8)],["커피".normalize("NFD"),"커피"]])assert.equal(normalizeNewLoginId(input),expected);
 for(const id of ["가","a".repeat(9)," 커피","커피 ","커 피","커피!","ㄱㅏ","ＡＢ","K123","😀😀","a\u200Bb","a\n","ab\n","커피\r",null,12])assert.throws(()=>normalizeNewLoginId(id),/LOGIN_ID_INVALID/);
});
test("new password permits numeric-only 6–12 and rejects wrong length",()=>{
 for(const p of ["123456","012345678901","aB3!xy","한글암호12","😀".repeat(6)])assert.equal(validateNewPassword(p),true);
 for(const p of ["12345","1234567890123","",null,123456,"\ud80012345"])assert.throws(()=>validateNewPassword(p),/PASSWORD_POLICY_INVALID/);
});
test("legacy overlap keeps exact v1 owner ID; new canonical equivalents match",()=>{
 const derive=loginId=>deriveCandidateOwnerId({loginId,keyBytes:key});
 assert.equal(derive("TestUser"),deriveOwnerUserIdV1({canonicalUserId:"testuser",keyBytes:key}));
 assert.equal(derive("커피AB"),derive("커피".normalize("NFD")+"ab"));
 assert.match(derive("커피"),/^usr2_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/);
 assert.notEqual(derive("커피"),derive("커피1"));
 assert.match(derive("12"),/^usr2_/);
 assert.throws(()=>deriveCandidateOwnerId({loginId:"커피",keyBytes:new Uint8Array(31)}),/OWNER_ID_KEY_INVALID/);
});
