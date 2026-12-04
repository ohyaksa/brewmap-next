/**
 * BrewIQ ↔ BrewMap Domain Repository adapter.
 *
 * Bridges the Recipe Engine's focused repository contract to the 03-owned
 * provider-neutral BrewMap Domain Repository Ports. The supplied domain port
 * itself is backed by an injected 02-owned persistence adapter.
 */
function assertDomainRepository(domainRepository) {
  const required = ["get", "appendVersion", "createWithInitialVersion"];
  if (!domainRepository || required.some((name) => typeof domainRepository[name] !== "function")) {
    throw new TypeError("A BrewMap Domain Repository with get/appendVersion/createWithInitialVersion is required");
  }
}

export function createBrewIQRepositoryAdapter({ domainRepository } = {}) {
  assertDomainRepository(domainRepository);

  return Object.freeze({
    async getRecipe({ authUid, recipeId } = {}) {
      return domainRepository.get({
        entity: "Recipe",
        id: recipeId,
        authUid
      });
    },

    async getRecipeVersion({ authUid, recipeId, versionId } = {}) {
      return domainRepository.getVersion({
        entity: "RecipeVersion",
        parentId: recipeId,
        id: versionId,
        authUid
      });
    },

    async listRecipeVersions({ authUid, recipeId, criteria } = {}) {
      return domainRepository.listVersions({
        entity: "RecipeVersion",
        parentId: recipeId,
        criteria,
        authUid
      });
    },

    async appendRecipeVersionAtomically({
      authUid,
      recipeId,
      operationId,
      recipeSnapshot,
      transformation,
      sourceRecipeDigest,
      candidateDigest,
      provenance
    } = {}) {
      const record = await domainRepository.appendVersion({
        entity: "RecipeVersion",
        parentId: recipeId,
        operationId,
        snapshot: recipeSnapshot,
        provenance: {
          ...(provenance && typeof provenance === "object" ? provenance : {}),
          transformation: transformation ?? null,
          sourceRecipeDigest,
          candidateDigest
        },
        authUid
      });
      return record;
    },

    async createRecipeWithInitialVersionAtomically({
      authUid,
      operationId,
      parentRecord,
      recipeSnapshot,
      provenance,
      recipeDigest
    } = {}) {
      const result = await domainRepository.createWithInitialVersion({
        parentEntity: "Recipe",
        operationId,
        parentRecord,
        versionSnapshot: recipeSnapshot,
        provenance: {
          ...(provenance && typeof provenance === "object" ? provenance : {}),
          recipeDigest: recipeDigest ?? null
        },
        authUid
      });
      if (!result || !result.parent || !result.version) {
        throw new Error("BREWIQ_DOMAIN_REPOSITORY_RESULT_INVALID");
      }
      return {
        recipe: result.parent,
        version: result.version
      };
    }
  });
}
