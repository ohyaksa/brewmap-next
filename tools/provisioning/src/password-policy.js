const TEMPORARY_PASSWORD_LENGTH = 6;
const USER_PASSWORD_MIN_LENGTH = 6;
const USER_PASSWORD_MAX_LENGTH = 12;

export function validateTemporaryPassword(value) {
  if (typeof value !== "string" || value.length !== TEMPORARY_PASSWORD_LENGTH) {
    throw new Error("TEMPORARY_PASSWORD_EXACTLY_6_REQUIRED");
  }
  return true;
}

export function validateUserPassword(value) {
  if (typeof value !== "string" || value.length < USER_PASSWORD_MIN_LENGTH || value.length > USER_PASSWORD_MAX_LENGTH) {
    throw new Error("USER_PASSWORD_LENGTH_MUST_BE_6_TO_12");
  }
  return true;
}

// Password policy intentionally permits numeric-only passwords as approved.
// No password content is normalized, logged, or persisted by these validators.
