import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {createSchemaValidator} from "../src/schema-validator.js";
const schema=JSON.parse(fs.readFileSync(new URL("../../../docs/contracts/platform-support-identity-sidecar-schema-2.0-candidate.json",import.meta.url),"utf8"));
const validate=createSchemaValidator(schema);
const t="2026-12-05T00:00:00Z", uid="synthetic_uid", request="prv_12345678-1234-4123-8123-123456789abc";
const owner=v=>"usr"+v+"_"+"A".repeat(43);
const account=(id,v)=>({record_type:"USER_ACCOUNT",record:{owner_user_id:owner(v),canonical_user_id:id,internal_alias:"synthetic@example.invalid",account_lifecycle_status:"ACTIVE",auth_uid:uid,actor_id:null,active_provisioning_request_id:null,provisioning_lease_owner_id:null,provisioning_lease_expires_at:null,provisioning_lease_generation:0,created_at:t,updated_at:t}});
const receipt=(id,v)=>({record_type:"PROVISIONING_REQUEST",record:{request_id:request,owner_user_id:owner(v),canonical_user_id:id,status:"COMPLETED",auth_uid:uid,attempt_count:1,claim_generation:1,last_error_code:null,created_at:t,updated_at:t,completed_at:t}});
const crosswalk=v=>({record_type:"IDENTITY_CROSSWALK",record:{auth_uid:uid,owner_user_id:owner(v),provisioning_request_id:request,created_at:t}});
test("candidate schema keeps legacy records and accepts new canonical IDs",()=>{
 for(const [id,v] of [["a".repeat(24),1],["testuser",1],["1234",1],["커피",2],["커피ab12",2],["ab",2],["12",2],["가".repeat(8),2]])for(const doc of [account(id,v),receipt(id,v),crosswalk(v)])assert.equal(validate(doc).valid,true,JSON.stringify(validate(doc).errors));
});
test("canonical ID and owner version mismatch or invalid stored values rejected",()=>{
 for(const [id,v] of [["커피",1],["testuser",2],["ab",1],["A12",2],["가",2],["가".repeat(9),2],["커 피",2],["커피".normalize("NFD"),2],["ab\n",2],["a".repeat(25),1]])for(const doc of [account(id,v),receipt(id,v)])assert.equal(validate(doc).valid,false);
 for(const v of [0,3])assert.equal(validate(crosswalk(v)).valid,false);
 const malformed=crosswalk(2);malformed.record.owner_user_id=owner(2).slice(0,-1)+"B";assert.equal(validate(malformed).valid,false);
});
test("no silent lifecycle or alias amendment, no extra secret fields",()=>{
 const missingAlias=account("커피",2);missingAlias.record.internal_alias=null;assert.equal(validate(missingAlias).valid,false);
 const pwd=account("커피",2);pwd.record.password="synthetic";assert.equal(validate(pwd).valid,false);
 const newKind=receipt("커피",2);newKind.record.provisioning_kind="EXISTING_GOOGLE";assert.equal(validate(newKind).valid,false);
});
