const FIREBASE_JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const GOOGLE_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const DATASTORE_SCOPE = "https://www.googleapis.com/auth/datastore";
const JWT_BEARER_GRANT = "urn:ietf:params:oauth:grant-type:jwt-bearer";

function requireString(value, label) {
  if (typeof value !== "string" || !value.trim() || value.trim() !== value) {
    throw new TypeError(label + " must be a non-empty string");
  }
  return value;
}

function encodeBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeBase64Url(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error("JWT_BASE64URL_INVALID");
  }
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  const binary = atob(base64);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function parseJsonSegment(segment, label) {
  try {
    const value = JSON.parse(new TextDecoder().decode(decodeBase64Url(segment)));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("not-object");
    return value;
  } catch {
    throw new Error(label + "_INVALID");
  }
}

function pemPkcs8Bytes(pem) {
  requireString(pem, "privateKeyPem");
  const normalized = pem.replace(/\\n/g, "\n").trim();
  const match = normalized.match(/^-----BEGIN PRIVATE KEY-----([\s\S]+)-----END PRIVATE KEY-----$/);
  if (!match) throw new Error("SERVICE_ACCOUNT_PRIVATE_KEY_FORMAT_INVALID");
  const binary = atob(match[1].replace(/\s/g, ""));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function importServiceAccountKey(privateKeyPem, cryptoImpl) {
  return cryptoImpl.subtle.importKey(
    "pkcs8",
    pemPkcs8Bytes(privateKeyPem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

async function signJwt(payload, privateKeyPem, cryptoImpl) {
  const header = { alg: "RS256", typ: "JWT" };
  const encodedHeader = encodeBase64Url(new TextEncoder().encode(JSON.stringify(header)));
  const encodedPayload = encodeBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signingInput = encodedHeader + "." + encodedPayload;
  const key = await importServiceAccountKey(privateKeyPem, cryptoImpl);
  const signature = await cryptoImpl.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(signingInput),
  );
  return signingInput + "." + encodeBase64Url(new Uint8Array(signature));
}

/**
 * Verifies Firebase Auth ID tokens using Google's published Secure Token JWKS.
 * Cache the returned verifier in the Worker isolate; never accept a caller UID.
 */
export function createFirebaseIdTokenVerifier({
  projectId,
  fetchImpl = globalThis.fetch,
  cryptoImpl = globalThis.crypto,
  now = () => Date.now(),
  jwksUrl = FIREBASE_JWKS_URL,
  allowedClockSkewSeconds = 60,
}) {
  requireString(projectId, "projectId");
  if (typeof fetchImpl !== "function" || !cryptoImpl?.subtle) throw new TypeError("Fetch and Web Crypto are required");
  let jwksPromise;

  async function getJwks() {
    if (!jwksPromise) {
      jwksPromise = (async () => {
        const response = await fetchImpl(jwksUrl, { method: "GET" });
        if (!response.ok) throw new Error("FIREBASE_JWKS_UNAVAILABLE");
        const value = await response.json();
        if (!Array.isArray(value?.keys) || value.keys.length === 0) throw new Error("FIREBASE_JWKS_INVALID");
        return value.keys;
      })().catch((error) => {
        jwksPromise = null;
        throw error;
      });
    }
    return jwksPromise;
  }

  return Object.freeze({
    async verifyIdToken(token) {
      requireString(token, "idToken");
      const parts = token.split(".");
      if (parts.length !== 3) throw new Error("FIREBASE_ID_TOKEN_MALFORMED");
      const header = parseJsonSegment(parts[0], "FIREBASE_ID_TOKEN_HEADER");
      const claims = parseJsonSegment(parts[1], "FIREBASE_ID_TOKEN_CLAIMS");
      if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
        throw new Error("FIREBASE_ID_TOKEN_HEADER_REJECTED");
      }
      const keys = await getJwks();
      const jwk = keys.find((item) => item.kid === header.kid && item.kty === "RSA" && item.use === "sig");
      if (!jwk) throw new Error("FIREBASE_ID_TOKEN_KEY_NOT_FOUND");
      const key = await cryptoImpl.subtle.importKey(
        "jwk",
        jwk,
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"],
      );
      const validSignature = await cryptoImpl.subtle.verify(
        "RSASSA-PKCS1-v1_5",
        key,
        decodeBase64Url(parts[2]),
        new TextEncoder().encode(parts[0] + "." + parts[1]),
      );
      if (!validSignature) throw new Error("FIREBASE_ID_TOKEN_SIGNATURE_INVALID");

      const currentSeconds = Math.floor(now() / 1000);
      const skew = allowedClockSkewSeconds;
      if (claims.aud !== projectId ||
          claims.iss !== "https://securetoken.google.com/" + projectId ||
          typeof claims.sub !== "string" || !claims.sub ||
          claims.sub.length > 128 ||
          !Number.isSafeInteger(claims.exp) ||
          !Number.isSafeInteger(claims.iat) ||
          !Number.isSafeInteger(claims.auth_time) ||
          claims.exp <= currentSeconds - skew ||
          claims.iat > currentSeconds + skew ||
          claims.auth_time > currentSeconds + skew) {
        throw new Error("FIREBASE_ID_TOKEN_CLAIMS_REJECTED");
      }
      return Object.freeze({ uid: claims.sub, claims: Object.freeze({ ...claims }) });
    },
  });
}

/**
 * Mints and isolate-caches a narrow Firestore Datastore-scope OAuth token.
 * The service-account private key must be supplied only through Worker Secrets.
 */
export function createServiceAccountOAuthTokenProvider({
  serviceAccountEmail,
  privateKeyPem,
  fetchImpl = globalThis.fetch,
  cryptoImpl = globalThis.crypto,
  now = () => Date.now(),
  tokenUrl = GOOGLE_OAUTH_TOKEN_URL,
}) {
  requireString(serviceAccountEmail, "serviceAccountEmail");
  requireString(privateKeyPem, "privateKeyPem");
  if (typeof fetchImpl !== "function" || !cryptoImpl?.subtle) throw new TypeError("Fetch and Web Crypto are required");
  let cached = null;

  return Object.freeze({
    async getAccessToken() {
      const currentSeconds = Math.floor(now() / 1000);
      if (cached && cached.expiresAtSeconds > currentSeconds + 60) return cached.accessToken;
      const assertion = await signJwt({
        iss: serviceAccountEmail,
        scope: DATASTORE_SCOPE,
        aud: tokenUrl,
        iat: currentSeconds,
        exp: currentSeconds + 3600,
      }, privateKeyPem, cryptoImpl);
      const body = new URLSearchParams({
        grant_type: JWT_BEARER_GRANT,
        assertion,
      }).toString();
      const response = await fetchImpl(tokenUrl, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body,
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || typeof result?.access_token !== "string" ||
          !Number.isSafeInteger(result.expires_in) || result.expires_in <= 0) {
        throw new Error("SERVICE_ACCOUNT_OAUTH_TOKEN_UNAVAILABLE");
      }
      cached = {
        accessToken: result.access_token,
        expiresAtSeconds: currentSeconds + result.expires_in,
      };
      return cached.accessToken;
    },
  });
}
