const USER_ID_PATTERN = /^[A-Za-z0-9]{4,24}$/;
const REQUEST_ID_PATTERN = /^prv_([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/;
const PROVISIONING_AUTH_UID_PREFIX = "bma1_";

export function normalizeUserId(value) {
  if (typeof value !== "string") throw new TypeError("userId must be a string");
  const trimmed = value.trim();
  if (!USER_ID_PATTERN.test(trimmed)) throw new Error("userId must contain 4-24 ASCII letters or digits");
  return trimmed.toLowerCase();
}

export function createVirtualEmailAlias(userId, domain) {
  const normalizedId = normalizeUserId(userId);
  if (typeof domain !== "string" || !domain.trim()) {
    throw new Error("BREWMAP_AUTH_ALIAS_DOMAIN must be configured explicitly");
  }
  const normalizedDomain = domain.trim().toLowerCase();
  if (normalizedDomain.includes("@") || normalizedDomain.startsWith(".") ||
      normalizedDomain.endsWith(".") || normalizedDomain.includes("..") ||
      !/^[a-z0-9.-]+$/.test(normalizedDomain)) {
    throw new Error("Alias domain is invalid");
  }
  const reserved = ["example.com", "example.org", "example.net", "localhost"];
  if (reserved.includes(normalizedDomain) ||
      [".invalid", ".example", ".test", ".localhost"].some(suffix => normalizedDomain.endsWith(suffix))) {
    throw new Error("Placeholder alias domains cannot be used for provisioning");
  }
  return `${normalizedId}@${normalizedDomain}`;
}

/**
 * Derive the version-1 Firebase Auth UID from an immutable Provisioning Request ID.
 * The request and Auth UID remain distinct identifier namespaces.
 */
export function deriveProvisioningAuthUid(requestId) {
  const match = typeof requestId === "string" ? REQUEST_ID_PATTERN.exec(requestId) : null;
  if (!match) throw new TypeError("REQUEST_ID_FORMAT_INVALID");
  return PROVISIONING_AUTH_UID_PREFIX + match[1];
}

export function createProvisioningRequestId() {
  return `prv_${crypto.randomUUID()}`;
}
