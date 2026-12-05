import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {createSchemaValidator} from "../src/schema-validator.js";
const load=name=>JSON.parse(fs.readFileSync(new URL("../../../docs/contracts/"+name,import.meta.url),"utf8"));
const old=createSchemaValidator(load("platform-support-identity-sidecar-schema-2.0-candidate.json"));
const validate=createSchemaValidator(load("platform-support-identity-sidecar-schema-2.1-google-adoption-candidate.json"));
const uid="synthetic_uid", owner="usr2_"+"A".repeat(43), t="2026-12-05T00:00:00Z", request="prv_12345678-1234-4123-8123-123456789abc";
const account=()=>({record_type:"USER_ACCOUNT",record:{owner_user_id:owner,canonical_user_id:"커피",internal_alias:null,account_lifecycle_status:"ACTIVE",auth_uid:uid,actor_id:null,active_provisioning_request_id:null,provisioning_lease_owner_id:null,provisioning_lease_expires_at:null,provisioning_lease_generation:0,created_at:t,updated_at:t}});
const receipt=()=>({record_type:"PROVISIONING_REQUEST",record:{request_id:request,owner_user_id:owner,canonical_user_id:"커피",status:"COMPLETED",auth_uid:uid,attempt_count:1,claim_generation:0,last_error_code:null,created_at:t,updated_at:t,completed_at:t,provisioning_kind:"EXISTING_GOOGLE"}});
test("Google candidate supports completed adoption records; prior schema unchanged",()=>{
 for(const d of [account(),receipt()]){assert.equal(old(d).valid,false);assert.equal(validate(d).valid,true,JSON.stringify(validate(d).errors));}
 const a=account();a.record.internal_alias="synthetic@example.invalid";const b=receipt();delete b.record.provisioning_kind;
 for(const d of [a,b]){assert.equal(old(d).valid,true);assert.equal(validate(d).valid,true);}
});
test("null alias requires active account without pending lease; adoption receipt must be complete",()=>{
 for(const [key,value] of [["auth_uid",null],["account_lifecycle_status","PENDING_ACTIVATION"],["active_provisioning_request_id",request],["provisioning_lease_owner_id","other"]]){const a=account();a.record[key]=value;assert.equal(validate(a).valid,false);}
 for(const [key,value] of [["auth_uid",null],["status","AUTH_CREATED"],["completed_at",null],["last_error_code","FAILED"],["provisioning_kind","OTHER"]]){const a=receipt();a.record[key]=value;assert.equal(validate(a).valid,false);}
});
