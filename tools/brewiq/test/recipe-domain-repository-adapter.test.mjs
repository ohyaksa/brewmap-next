import test from "node:test";
import assert from "node:assert/strict";
import { createBrewIQRepositoryAdapter } from "../recipe-domain-repository-adapter.mjs";

test("bridges Recipe lookup to the logical Recipe repository", async () => {
  const calls=[];
  const adapter=createBrewIQRepositoryAdapter({
    domainRepository:{
      async get(input){calls.push(["get",input]);return {id:input.id,ownerUserId:"owner-a"};},
      async appendVersion(input){calls.push(["appendVersion",input]);return {id:"v2",parentId:input.parentId,ownerUserId:"owner-a"};},
      async createWithInitialVersion(input){calls.push(["createWithInitialVersion",input]);return {parent:{id:"r1",ownerUserId:"owner-a"},version:{id:"v1",parentId:"r1",versionNumber:1,ownerUserId:"owner-a"}};}
    }
  });
  const result=await adapter.getRecipe({authUid:"uid-a",recipeId:"recipe-1"});
  assert.equal(result.id,"recipe-1");
  assert.deepEqual(calls[0],["get",{entity:"Recipe",id:"recipe-1",authUid:"uid-a"}]);
});

test("bridges immutable RecipeVersion append and carries transformation provenance", async () => {
  let request;
  const adapter=createBrewIQRepositoryAdapter({
    domainRepository:{
      async get(){return null;},
      async appendVersion(input){request=input;return {id:"rv-2",parentId:input.parentId,ownerUserId:"owner-a"};},
      async createWithInitialVersion(){throw new Error("unused");}
    }
  });
  const result=await adapter.appendRecipeVersionAtomically({
    authUid:"uid-a",recipeId:"recipe-1",operationId:"append-2",
    recipeSnapshot:{dose_g:30},transformation:{kind:"PROPORTIONAL_MASS_SCALING"},
    sourceRecipeDigest:"a".repeat(64),candidateDigest:"b".repeat(64),
    provenance:{kind:"MANUAL_REVIEW"}
  });
  assert.equal(result.parentId,"recipe-1");
  assert.equal(request.entity,"RecipeVersion");
  assert.equal(request.parentId,"recipe-1");
  assert.equal(request.provenance.transformation.kind,"PROPORTIONAL_MASS_SCALING");
  assert.equal(request.provenance.sourceRecipeDigest,"a".repeat(64));
  assert.equal(request.provenance.candidateDigest,"b".repeat(64));
});

test("bridges atomic Recipe + initial RecipeVersion creation", async () => {
  let request;
  const adapter=createBrewIQRepositoryAdapter({
    domainRepository:{
      async get(){return null;},
      async appendVersion(){throw new Error("unused");},
      async createWithInitialVersion(input){
        request=input;
        return {
          parent:{id:"recipe-1",ownerUserId:"owner-a"},
          version:{id:"recipe-version-1",parentId:"recipe-1",versionNumber:1,ownerUserId:"owner-a"}
        };
      }
    }
  });
  const result=await adapter.createRecipeWithInitialVersionAtomically({
    authUid:"uid-a",operationId:"recipe-create-1",
    parentRecord:{displayName:"House Recipe"},
    recipeSnapshot:{dose_g:15,contact_water_g:250},
    provenance:{kind:"MANUAL_ENTRY"},
    recipeDigest:"c".repeat(64)
  });
  assert.equal(result.recipe.id,"recipe-1");
  assert.equal(result.version.versionNumber,1);
  assert.equal(request.parentEntity,"Recipe");
  assert.equal(request.parentRecord.displayName,"House Recipe");
  assert.equal(request.versionSnapshot.dose_g,15);
  assert.equal(request.provenance.recipeDigest,"c".repeat(64));
});

test("requires the complete domain repository port", () => {
  assert.throws(
    ()=>createBrewIQRepositoryAdapter({domainRepository:{get(){}}}),
    TypeError
  );
});

test("bridges RecipeVersion get/list reads through parent-bound domain methods", async () => {
  const calls=[];
  const adapter=createBrewIQRepositoryAdapter({
    domainRepository:{
      async get(input){calls.push(["get",input]);return {id:input.id,ownerUserId:"owner-a"};},
      async getVersion(input){calls.push(["getVersion",input]);return {id:input.id,parentId:input.parentId,versionNumber:2,ownerUserId:"owner-a"};},
      async listVersions(input){calls.push(["listVersions",input]);return [
        {id:"v1",parentId:input.parentId,versionNumber:1,ownerUserId:"owner-a"},
        {id:"v2",parentId:input.parentId,versionNumber:2,ownerUserId:"owner-a"}
      ];},
      async appendVersion(input){calls.push(["appendVersion",input]);return {id:"v2",parentId:input.parentId,ownerUserId:"owner-a"};},
      async createWithInitialVersion(){return {parent:{id:"r1",ownerUserId:"owner-a"},version:{id:"v1",parentId:"r1",versionNumber:1,ownerUserId:"owner-a"}};}
    }
  });
  const one=await adapter.getRecipeVersion({authUid:"uid-a",recipeId:"r1",versionId:"v2"});
  assert.equal(one.versionNumber,2);
  const list=await adapter.listRecipeVersions({authUid:"uid-a",recipeId:"r1"});
  assert.deepEqual(list.map((x)=>x.versionNumber),[1,2]);
  assert.deepEqual(calls.find((call)=>call[0]==="getVersion"),["getVersion",{entity:"RecipeVersion",parentId:"r1",id:"v2",authUid:"uid-a"}]);
  assert.equal(calls.find((call)=>call[0]==="listVersions")[0],"listVersions");
});
