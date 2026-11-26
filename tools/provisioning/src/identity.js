const USER_ID_PATTERN = /^[A-Za-z0-9]{4,24}$/;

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

export function createProvisioningRequestId() {
  return `prv_${crypto.randomUUID()}`;
}
