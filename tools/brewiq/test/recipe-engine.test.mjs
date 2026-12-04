import test from "node:test";
import assert from "node:assert/strict";
import { createRecipeEngine } from "../recipe-engine.mjs";
import { scaleRecipeMasses } from "../recipe-scaling.js";

const sourceRecipe = Object.freeze({
  brew_method: "POUR_OVER",
  dose_g: 15,
  contact_water_g: 250,
  water_temp_c: 93,
  brew_time_s: 150,
  grinder_setting: "Model-X / 18",
  pour_steps: Object.freeze([
    Object.freeze({ label: "Bloom", amount_g: 45 }),
    Object.freeze({ label: "Main", amount_g: 205 })
  ])
});

function createMemoryRecipeRepository() {
  const recipes = new Map();
  const versions = new Map();
  const operations = new Map();
  const createOperations = new Map();
  let nextRecipe = 1;
  let nextVersion = 1;

  return {
    async getRecipe({ authUid, recipeId }) {
      const item = recipes.get(recipeId);
      return item && item.ownerUid === authUid ? { id: item.id } : null;
    },

    async getRecipeVersion({authUid,recipeId,versionId}) {
      const parent=recipes.get(recipeId);
      if (!parent || parent.ownerUid!==authUid) return null;
      return (versions.get(recipeId) ?? []).find((version)=>version.id===versionId) ?? null;
    },

    async listRecipeVersions({authUid,recipeId}) {
      const parent=recipes.get(recipeId);
      if (!parent || parent.ownerUid!==authUid) return null;
      return structuredClone(versions.get(recipeId) ?? []);
    },

    async appendRecipeVersionAtomically(input) {
      const parent = recipes.get(input.recipeId);
      if (!parent || parent.ownerUid !== input.authUid) {
        const error = new Error("Recipe not found");
        error.code = "BREWIQ_RECIPE_NOT_FOUND";
        throw error;
      }

      const request = JSON.stringify({
        recipeId: input.recipeId,
        recipeSnapshot: input.recipeSnapshot,
        transformation: input.transformation,
        sourceRecipeDigest: input.sourceRecipeDigest,
        candidateDigest: input.candidateDigest,
        provenance: input.provenance
      });
      const key = input.authUid + "|" + input.recipeId + "|" + input.operationId;
      if (operations.has(key)) {
        const previous = operations.get(key);
        if (previous.request !== request) {
          const error = new Error("operation conflict");
          error.code = "OPERATION_ID_CONFLICT";
          throw error;
        }
        return structuredClone(previous.result);
      }

      const prior = versions.get(input.recipeId) ?? [];
      const record = {
        id: "version-" + nextVersion++,
        recipeId: input.recipeId,
        versionNumber: prior.length + 1,
        snapshot: structuredClone(input.recipeSnapshot),
        transformation: structuredClone(input.transformation),
        provenance: structuredClone(input.provenance)
      };
      prior.push(record);
      versions.set(input.recipeId, prior);
      operations.set(key, { request, result: structuredClone(record) });
      return structuredClone(record);
    },

    async createRecipeWithInitialVersionAtomically(input) {
      const request = JSON.stringify({
        parentRecord: input.parentRecord,
        recipeSnapshot: input.recipeSnapshot,
        provenance: input.provenance,
        recipeDigest: input.recipeDigest
      });
      const key = input.authUid + "|" + input.operationId;
      if (createOperations.has(key)) {
        const previous = createOperations.get(key);
        if (previous.request !== request) {
          const error = new Error("manual create operation conflict");
          error.code = "OPERATION_ID_CONFLICT";
          throw error;
        }
        return structuredClone(previous.result);
      }
      const recipeId = "recipe-" + nextRecipe++;
      const version = {
        id: "version-" + nextVersion++,
        recipeId,
        versionNumber: 1,
        snapshot: structuredClone(input.recipeSnapshot),
        provenance: structuredClone(input.provenance)
      };
      const recipe = {
        ...structuredClone(input.parentRecord),
        id: recipeId,
        ownerUid: input.authUid
      };
      recipes.set(recipeId, recipe);
      versions.set(recipeId, [version]);
      const result = { recipe, version };
      createOperations.set(key, { request, result:structuredClone(result) });
      return structuredClone(result);
    },

    inspect() {
      return structuredClone({
        recipes: [...recipes.values()],
        versions: [...versions.entries()],
        operations: [...operations.entries()]
      });
    }
  };
}

function confirmed(candidate, extra = {}) {
  return {
    userConfirmed: true,
    candidateDigest: candidate.candidateDigest,
    ...extra
  };
}

async function createManualRecipe(engine, authUid, operationId, recipeSnapshot) {
  const candidate = engine.createManualRecipeCandidate({
    recipeRecord:{displayName:"Manual " + operationId},
    recipeSnapshot
  });
  return engine.createManualRecipeWithInitialVersion({
    authUid,
    operationId,
    candidate,
    confirmation: { userConfirmed:true, recipeDigest:candidate.recipeDigest }
  });
}

test("creates a deterministic, immutable scaling candidate with content digest", () => {
  const engine = createRecipeEngine({ repository:createMemoryRecipeRepository() });
  const candidate = engine.createScalingCandidate({ recipe:sourceRecipe, targetDoseG:30 });
  assert.equal(candidate.recipe.dose_g,30);
  assert.equal(candidate.recipe.contact_water_g,500);
  assert.equal(candidate.sourceRecipeDigest.length,64);
  assert.equal(candidate.candidateDigest.length,64);
  assert.equal(candidate.candidateStatus,"REVIEW_REQUIRED");
  assert.equal(Object.isFrozen(candidate.recipe.pour_steps[0]),true);
  assert.notEqual(candidate.recipe.pour_steps,sourceRecipe.pour_steps);
});

test("requires explicit confirmation of the exact candidate before appending", async () => {
  const repository=createMemoryRecipeRepository();
  const engine=createRecipeEngine({repository});
  const candidate=engine.createScalingCandidate({recipe:sourceRecipe,targetDoseG:30});
  await assert.rejects(
    () => engine.appendReviewedCandidate({
      authUid:"uid-1",recipeId:"recipe-1",operationId:"op-1",candidate,
      confirmation:{userConfirmed:true,candidateDigest:"0".repeat(64),pourStepsReviewed:true}
    }),
    (error) => error.code==="BREWIQ_USER_CONFIRMATION_REQUIRED"
  );
});

test("requires explicit review of unchanged pour_steps before version save", async () => {
  const repository=createMemoryRecipeRepository();
  const engine=createRecipeEngine({repository});
  const created=await createManualRecipe(engine,"uid-1","create-1",sourceRecipe);
  const recipeId=created.record.recipe.id;
  const candidate=engine.createScalingCandidate({recipe:sourceRecipe,targetDoseG:30});
  await assert.rejects(
    () => engine.appendReviewedCandidate({
      authUid:"uid-1",recipeId,operationId:"append-1",candidate,
      confirmation:confirmed(candidate)
    }),
    (error) => error.code==="BREWIQ_POUR_STEPS_REVIEW_REQUIRED"
  );
  const saved=await engine.appendReviewedCandidate({
    authUid:"uid-1",recipeId,operationId:"append-1",candidate,
    confirmation:confirmed(candidate,{pourStepsReviewed:true})
  });
  assert.equal(saved.status,"APPENDED");
  assert.equal(saved.record.versionNumber,2);
});

test("creates a manual Recipe and its initial immutable RecipeVersion atomically through the DB port", async () => {
  const repository=createMemoryRecipeRepository();
  const engine=createRecipeEngine({repository});
  const manualCandidate=engine.createManualRecipeCandidate({
    recipeRecord:{displayName:"Travel Recipe"},
    recipeSnapshot:sourceRecipe,
    provenance:{kind:"MANUAL_ENTRY"}
  });
  const created=await engine.createManualRecipeWithInitialVersion({
    authUid:"uid-7",operationId:"manual-create-1",
    candidate:manualCandidate,
    confirmation:{userConfirmed:true,recipeDigest:manualCandidate.recipeDigest}
  });
  assert.equal(created.status,"CREATED");
  assert.equal(created.record.version.recipeId,created.record.recipe.id);
  assert.equal(created.record.version.versionNumber,1);
  assert.equal(Object.isFrozen(created.record.version.snapshot.pour_steps[0]),true);
});

test("appends new versions without exposing update/delete methods", async () => {
  const repository=createMemoryRecipeRepository();
  const engine=createRecipeEngine({repository});
  const created=await createManualRecipe(engine,"uid-1","create",sourceRecipe);
  const recipeId=created.record.recipe.id;
  const candidate=engine.createScalingCandidate({
    recipe:{brew_method:"POUR_OVER",dose_g:15,contact_water_g:250},
    targetDoseG:30
  });
  const saved=await engine.appendReviewedCandidate({
    authUid:"uid-1",recipeId,operationId:"append-2",candidate,
    confirmation:confirmed(candidate)
  });
  assert.equal(saved.record.versionNumber,2);
  assert.equal(typeof engine.updateRecipeVersion,"undefined");
  assert.equal(typeof engine.deleteRecipeVersion,"undefined");
});

test("operation replay returns the original version result; changed reuse conflicts", async () => {
  const repository=createMemoryRecipeRepository();
  const engine=createRecipeEngine({repository});
  const created=await createManualRecipe(engine,"uid-1","create",sourceRecipe);
  const recipeId=created.record.recipe.id;
  const candidate=engine.createScalingCandidate({
    recipe:{brew_method:"POUR_OVER",dose_g:15,contact_water_g:250},
    targetDoseG:30
  });
  const input={
    authUid:"uid-1",recipeId,operationId:"stable-op",candidate,
    confirmation:confirmed(candidate)
  };
  const first=await engine.appendReviewedCandidate(input);
  const replay=await engine.appendReviewedCandidate(input);
  assert.deepEqual(replay,first);
  assert.equal(repository.inspect().versions[0][1].length,2);

  const other=engine.createScalingCandidate({
    recipe:{brew_method:"POUR_OVER",dose_g:15,contact_water_g:300},
    targetDoseG:30
  });
  await assert.rejects(
    () => engine.appendReviewedCandidate({...input,candidate:other,confirmation:confirmed(other)}),
    (error) => error.code==="OPERATION_ID_CONFLICT"
  );
});

test("foreign/missing Recipe is not appendable", async () => {
  const engine=createRecipeEngine({repository:createMemoryRecipeRepository()});
  const candidate=engine.createScalingCandidate({
    recipe:{brew_method:"POUR_OVER",dose_g:15,contact_water_g:250},
    targetDoseG:30
  });
  await assert.rejects(
    () => engine.appendReviewedCandidate({
      authUid:"uid-foreign",recipeId:"unknown",operationId:"op",candidate,
      confirmation:confirmed(candidate)
    }),
    (error) => error.code==="BREWIQ_RECIPE_NOT_FOUND"
  );
});

test("candidate tampering is detected before any repository mutation", async () => {
  const repository=createMemoryRecipeRepository();
  const engine=createRecipeEngine({repository});
  const created=await createManualRecipe(engine,"uid-1","create",sourceRecipe);
  const candidate=engine.createScalingCandidate({
    recipe:{brew_method:"POUR_OVER",dose_g:15,contact_water_g:250},
    targetDoseG:30
  });
  const altered={
    ...candidate,
    recipe:{...candidate.recipe,contact_water_g:999}
  };
  await assert.rejects(
    () => engine.appendReviewedCandidate({
      authUid:"uid-1",recipeId:created.record.recipe.id,operationId:"op",candidate:altered,
      confirmation:confirmed(altered)
    }),
    (error) => error.code==="BREWIQ_CANDIDATE_DIGEST_MISMATCH"
  );
  assert.equal(repository.inspect().versions[0][1].length,1);
});

test("rejects incomplete persistence ports at construction", () => {
  assert.throws(() => createRecipeEngine({repository:{}}), TypeError);
});

test("manual Recipe candidate requires explicit confirmation of its exact digest", async () => {
  const repository=createMemoryRecipeRepository();
  const engine=createRecipeEngine({repository});
  const candidate=engine.createManualRecipeCandidate({recipeSnapshot:sourceRecipe});
  await assert.rejects(
    () => engine.createManualRecipeWithInitialVersion({
      authUid:"uid-1",operationId:"manual",candidate,
      confirmation:{userConfirmed:false,recipeDigest:candidate.recipeDigest}
    }),
    (error) => error.code==="BREWIQ_USER_CONFIRMATION_REQUIRED"
  );
  assert.equal(repository.inspect().recipes.length,0);
});

test("concurrent appends receive sequential RecipeVersion numbers through the atomic repository port", async () => {
  const repository=createMemoryRecipeRepository();
  const engine=createRecipeEngine({repository});
  const created=await createManualRecipe(engine,"uid-1","create",sourceRecipe);
  const recipeId=created.record.recipe.id;
  const base={brew_method:"POUR_OVER",dose_g:15,contact_water_g:250};
  const first=engine.createScalingCandidate({recipe:base,targetDoseG:20});
  const second=engine.createScalingCandidate({recipe:base,targetDoseG:25});
  const results=await Promise.all([
    engine.appendReviewedCandidate({
      authUid:"uid-1",recipeId,operationId:"parallel-a",candidate:first,confirmation:confirmed(first)
    }),
    engine.appendReviewedCandidate({
      authUid:"uid-1",recipeId,operationId:"parallel-b",candidate:second,confirmation:confirmed(second)
    })
  ]);
  assert.deepEqual(results.map(x=>x.record.versionNumber).sort((a,b)=>a-b),[2,3]);
});
 
test("manual Recipe create is idempotent and changed operation reuse conflicts", async () => {
  const repository=createMemoryRecipeRepository();
  const engine=createRecipeEngine({repository});
  const candidate=engine.createManualRecipeCandidate({recipeSnapshot:sourceRecipe});
  const input={
    authUid:"uid-1",operationId:"manual-id",
    candidate,
    confirmation:{userConfirmed:true,recipeDigest:candidate.recipeDigest}
  };
  const first=await engine.createManualRecipeWithInitialVersion(input);
  const replay=await engine.createManualRecipeWithInitialVersion(input);
  assert.deepEqual(replay,first);
  assert.equal(repository.inspect().recipes.length,1);

  const changed=engine.createManualRecipeCandidate({
    recipeSnapshot:{...sourceRecipe,dose_g:20}
  });
  await assert.rejects(
    () => engine.createManualRecipeWithInitialVersion({
      ...input,
      candidate:changed,
      confirmation:{userConfirmed:true,recipeDigest:changed.recipeDigest}
    }),
    (error) => error.code==="OPERATION_ID_CONFLICT"
  );
  assert.equal(repository.inspect().recipes.length,1);
});

test("reads one owner-scoped RecipeVersion and lists a strictly increasing history", async () => {
  const repository=createMemoryRecipeRepository();
  const engine=createRecipeEngine({repository});
  const created=await createManualRecipe(engine,"uid-1","create",sourceRecipe);
  const recipeId=created.record.recipe.id;
  const base={brew_method:"POUR_OVER",dose_g:15,contact_water_g:250};
  const firstCandidate=engine.createScalingCandidate({recipe:base,targetDoseG:20});
  const first=await engine.appendReviewedCandidate({
    authUid:"uid-1",recipeId,operationId:"append-1",candidate:firstCandidate,
    confirmation:confirmed(firstCandidate)
  });
  const secondCandidate=engine.createScalingCandidate({recipe:base,targetDoseG:25});
  const second=await engine.appendReviewedCandidate({
    authUid:"uid-1",recipeId,operationId:"append-2",candidate:secondCandidate,
    confirmation:confirmed(secondCandidate)
  });
  const readOne=await engine.getRecipeVersion({
    authUid:"uid-1",recipeId,versionId:first.record.id
  });
  assert.equal(readOne.id,first.record.id);
  const history=await engine.listRecipeVersions({authUid:"uid-1",recipeId});
  assert.deepEqual(history.map((v)=>v.versionNumber),[1,2,3]);
  assert.equal(history[2].id,second.record.id);
});

test("RecipeVersion reads fail closed on foreign Recipe or malformed history order", async () => {
  const repository=createMemoryRecipeRepository();
  const engine=createRecipeEngine({repository});
  const created=await createManualRecipe(engine,"uid-1","create",sourceRecipe);
  assert.deepEqual(
    await engine.listRecipeVersions({authUid:"uid-2",recipeId:created.record.recipe.id}),
    []
  );
  assert.equal(await engine.getRecipeVersion({
    authUid:"uid-2",recipeId:created.record.recipe.id,versionId:"hidden-version"
  }),null);
  const badRepository={
    ...repository,
    async getRecipe(input){return repository.getRecipe(input);},
    async listRecipeVersions(){return [
      {id:"v2",recipeId:"r1",versionNumber:2},
      {id:"v1",recipeId:"r1",versionNumber:1}
    ];}
  };
  const badEngine=createRecipeEngine({repository:badRepository});
  await assert.rejects(
    ()=>badEngine.listRecipeVersions({authUid:"uid-1",recipeId:created.record.recipe.id}),
    (error)=>error.code==="BREWIQ_VERSION_HISTORY_INVALID"
  );
});

test("rejects array or provider-specific Recipe provenance values", () => {
  const repository=createMemoryRecipeRepository();
  const engine=createRecipeEngine({repository});
  assert.throws(
    ()=>engine.createManualRecipeCandidate({
      recipeSnapshot:sourceRecipe,
      provenance:["not","a","record"]
    }),
    /plain JSON object or null/
  );
});


test("append rejects repository versions missing exact Recipe identity or version sequence", async () => {
  const base=createMemoryRecipeRepository();
  const engineForCreate=createRecipeEngine({repository:base});
  const created=await createManualRecipe(engineForCreate,"uid-1","create-for-malformed",sourceRecipe);
  const recipeId=created.record.recipe.id;
  const malformedRepository={
    ...base,
    async appendRecipeVersionAtomically(input) {
      return {
        id:"version-malformed",
        recipeId:input.recipeId
      };
    }
  };
  const engine=createRecipeEngine({repository:malformedRepository});
  const candidate=engine.createScalingCandidate({recipe:sourceRecipe,targetDoseG:30});
  await assert.rejects(
    ()=>engine.appendReviewedCandidate({
      authUid:"uid-1",recipeId,operationId:"malformed-append",candidate,
      confirmation:confirmed(candidate,{pourStepsReviewed:true})
    }),
    (error)=>error.code==="BREWIQ_VERSION_HISTORY_INVALID"
  );
});

test("single and list RecipeVersion reads reject omitted or mismatched identity", async () => {
  const base=createMemoryRecipeRepository();
  const engineForCreate=createRecipeEngine({repository:base});
  const created=await createManualRecipe(engineForCreate,"uid-1","create-for-read",sourceRecipe);
  const recipeId=created.record.recipe.id;

  const badSingleRepository={
    ...base,
    async getRecipeVersion() {
      return {id:"wrong-version",recipeId:"another-recipe",versionNumber:1};
    }
  };
  const badSingleEngine=createRecipeEngine({repository:badSingleRepository});
  await assert.rejects(
    ()=>badSingleEngine.getRecipeVersion({authUid:"uid-1",recipeId,versionId:"expected-version"}),
    (error)=>error.code==="BREWIQ_VERSION_HISTORY_INVALID"
  );

  const badListRepository={
    ...base,
    async listRecipeVersions() {
      return [{recipeId,versionNumber:1}];
    }
  };
  const badListEngine=createRecipeEngine({repository:badListRepository});
  await assert.rejects(
    ()=>badListEngine.listRecipeVersions({authUid:"uid-1",recipeId}),
    (error)=>error.code==="BREWIQ_VERSION_HISTORY_INVALID"
  );
});

test("manual Recipe creation rejects an initial version attached to another Recipe", async () => {
  const base=createMemoryRecipeRepository();
  const malformedRepository={
    ...base,
    async createRecipeWithInitialVersionAtomically() {
      return {
        recipe:{id:"recipe-new"},
        version:{id:"version-1",recipeId:"recipe-other",versionNumber:1}
      };
    }
  };
  const engine=createRecipeEngine({repository:malformedRepository});
  const candidate=engine.createManualRecipeCandidate({recipeSnapshot:sourceRecipe});
  await assert.rejects(
    ()=>engine.createManualRecipeWithInitialVersion({
      authUid:"uid-1",operationId:"malformed-manual-create",candidate,
      confirmation:{userConfirmed:true,recipeDigest:candidate.recipeDigest}
    }),
    (error)=>error.code==="BREWIQ_VERSION_HISTORY_INVALID"
  );
});


test("uses the configured scaler consistently during candidate creation and save validation", async () => {
  const repository=createMemoryRecipeRepository();
  const customScaler=({recipe,targetDoseG})=>{
    const scaled=scaleRecipeMasses({recipe,targetDoseG});
    return {
      ...scaled,
      transformation:{...scaled.transformation,scalerRevision:"TEST-REV-1"},
      limitations:[...scaled.limitations,"Test scaler metadata."]
    };
  };
  const engine=createRecipeEngine({repository,scaler:customScaler});
  const created=await createManualRecipe(engine,"uid-1","custom-scaler-create",sourceRecipe);
  const candidate=engine.createScalingCandidate({
    recipe:{brew_method:"POUR_OVER",dose_g:15,contact_water_g:250},
    targetDoseG:30
  });
  const saved=await engine.appendReviewedCandidate({
    authUid:"uid-1",
    recipeId:created.record.recipe.id,
    operationId:"custom-scaler-append",
    candidate,
    confirmation:confirmed(candidate)
  });
  assert.equal(saved.status,"APPENDED");
  assert.equal(saved.record.versionNumber,2);
  assert.equal(saved.record.transformation.scalerRevision,"TEST-REV-1");
});

test("candidate validation rejects tampered limitations even when the digest is recomputed", async () => {
  const {createHash}=await import("node:crypto");
  const {canonicalJson}=await import("../recipe-value.js");
  const repository=createMemoryRecipeRepository();
  const engine=createRecipeEngine({repository});
  const created=await createManualRecipe(engine,"uid-1","metadata-create",sourceRecipe);
  const candidate=engine.createScalingCandidate({
    recipe:{brew_method:"POUR_OVER",dose_g:15,contact_water_g:250},
    targetDoseG:30
  });
  const altered={
    ...candidate,
    limitations:[...candidate.limitations,"This extra claim was not produced by the scaler."]
  };
  const payload={
    kind:altered.kind,
    candidateVersion:altered.candidateVersion,
    sourceRecipeDigest:altered.sourceRecipeDigest,
    sourceRecipeSnapshot:altered.sourceRecipeSnapshot,
    recipe:altered.recipe,
    transformation:altered.transformation,
    requiresManualPourStepReview:altered.requiresManualPourStepReview,
    candidateStatus:altered.candidateStatus,
    unchangedFields:altered.unchangedFields,
    limitations:altered.limitations
  };
  altered.candidateDigest=createHash("sha256").update(canonicalJson(payload),"utf8").digest("hex");
  await assert.rejects(
    ()=>engine.appendReviewedCandidate({
      authUid:"uid-1",recipeId:created.record.recipe.id,operationId:"metadata-tamper",
      candidate:altered,confirmation:confirmed(altered)
    }),
    (error)=>error.code==="BREWIQ_CANDIDATE_INVALID"
  );
  assert.equal(repository.inspect().versions[0][1].length,1);
});
