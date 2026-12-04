import test from "node:test";
import assert from "node:assert/strict";
import {createCommitProbe} from "./commit-probe.mjs";
test("commit probe distinguishes successful commits, retries and lost responses",async()=>{
 let sent=0;const p=createCommitProbe({fetchImpl:async()=>{sent++;return new Response("{}",{status:200});}});
 p.abortNextCommit();assert.equal((await p.fetch("http://localhost/documents:commit",{})).status,409);assert.equal(sent,0);
 assert.equal(p.attempts,1);assert.equal(p.commits,0);assert.equal(p.aborted,1);
 await p.fetch("http://localhost/documents:commit",{});assert.equal(p.commits,1);
 p.loseResponseAt(2);await assert.rejects(p.fetch("http://localhost/documents:commit",{}),/SIMULATED_LOST_COMMIT_RESPONSE/);
 assert.deepEqual(p.snapshot(),{attempts:3,commits:2,aborted:1,otherFailures:0});assert.equal(sent,2);
});
