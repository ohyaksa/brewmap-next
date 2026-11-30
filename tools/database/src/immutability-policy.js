import { DATA_ERROR_CODES as C, fail } from "./errors.js";

/**
 * Build an immutable-record classifier without assuming persisted field names
 * or status enums. The caller must supply predicates based on an approved
 * canonical adapter DTO.
 */
export function createImmutableRecordPolicy({ isRecipeVersion, isCommittedBrewInputSnapshot } = {}) {
  if (typeof isRecipeVersion !== "function" || typeof isCommittedBrewInputSnapshot !== "function") {
    fail(C.ADAPTER_CONTRACT_INVALID, "IMMUTABILITY_PREDICATES_REQUIRED");
  }
  return (record) => Boolean(isRecipeVersion(record) || isCommittedBrewInputSnapshot(record));
}
