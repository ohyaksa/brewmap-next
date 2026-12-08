import {expect,it} from "vitest";
import {isDemoNewPasswordValid} from "./memberPasswordPolicyCandidate";
it("matches approved v2 length and preserves valid Unicode without normalization",()=>{
 for(const p of ["123456","1234567","123456789012","한글비밀번호","😀".repeat(6),"😀".repeat(12)])expect(isDemoNewPasswordValid(p)).toBe(true);
 for(const p of ["12345","1234567890123","😀".repeat(13),"\uD800".repeat(6),null])expect(isDemoNewPasswordValid(p)).toBe(false);
});
