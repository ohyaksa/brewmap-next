const FIREBASE_CERT_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const FIRESTORE_SCOPE = "https://www.googleapis.com/auth/datastore";

function fail(code, message = code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function requiredText(value, code) {
  if (typeof value !== "string" || !value.trim() || value.trim() !== value) throw fail(code);
  return value;
}

function decodeBase64Url(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw fail("JWT_SEGMENT_INVALID");
  }
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - value.length % 4) % 4);
  const binary = atob(base64);
  const output = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) output[i] = binary.charCodeAt(i);
  return output;
}

function encodeBase64Url(bytes) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeJsonSegment(segment) {
  try {
    return JSON.parse(new TextDecoder().decode(decodeBase64Url(segment)));
  } catch (error) {
    if (error?.code) throw error;
    throw fail("JWT_JSON_INVALID");
  }
}

function pemToDer(pem, label) {
  if (typeof pem !== "string") throw fail("SERVICE_ACCOUNT_PRIVATE_KEY_INVALID");
  const normalized = pem.replace(/\\n/g, "\n").replace(/\r/g, "");
  const match = normalized.match(new RegExp("-----BEGIN " + label + "-----([\\s\\S]+?)-----END " + label + "-----"));
  if (!match) throw fail("SERVICE_ACCOUNT_PRIVATE_KEY_INVALID");
  const binary = atob(match[1].replace(/\s/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function readDer(bytes, offset) {
  if (offset >= bytes.length) throw fail("FIREBASE_CERT_DER_INVALID");
  const tag = bytes[offset];
  let cursor = offset + 1;
  if (cursor >= bytes.length) throw fail("FIREBASE_CERT_DER_INVALID");
  let length = bytes[cursor++];
  if (length & 0x80) {
    const count = length & 0x7f;
    if (count === 0 || count > 4 || cursor + count > bytes.length) {
      throw fail("FIREBASE_CERT_DER_INVALID");
    }
    length = 0;
    for (let i = 0; i < count; i += 1) length = (length * 256) + bytes[cursor++];
  }
  const end = cursor + length;
  if (end > bytes.length) throw fail("FIREBASE_CERT_DER_INVALID");
  return { tag, start: offset, contentStart: cursor, end };
}

function derChildren(bytes, parent) {
  const output = [];
  let cursor = parent.contentStart;
  while (cursor < parent.end) {
    const child = readDer(bytes, cursor);
    output.push(child);
    cursor = child.end;
  }
  if (cursor !== parent.end) throw fail("FIREBASE_CERT_DER_INVALID");
  return output;
}

function extractSubjectPublicKeyInfo(certPem) {
  const der = pemToDer(certPem, "CERTIFICATE");
  const certificate = readDer(der, 0);
  if (certificate.tag !== 0x30 || certificate.end !== der.length) {
    throw fail("FIREBASE_CERT_DER_INVALID");
  }
  const certificateParts = derChildren(der, certificate);
  const tbs = certificateParts[0];
  if (!tbs || tbs.tag !== 0x30) throw fail("FIREBASE_CERT_DER_INVALID");
  const fields = derChildren(der, tbs);
  let index = fields[0]?.tag === 0xa0 ? 1 : 0;
  // X.509 TBSCertificate order: serial, signature, issuer, validity, subject, SPKI.
  index += 5;
  const spki = fields[index];
  if (!spki || spki.tag !== 0x30) throw fail("FIREBASE_CERT_SPKI_MISSING");
  const spkiParts = derChildren(der, spki);
  if (spkiParts.length !== 2 || spkiParts[0].tag !== 0x30 || spkiParts[1].tag !== 0x03) {
    throw fail("FIREBASE_CERT_SPKI_INVALID");
  }
  return der.slice(spki.start, spki.end);
}

function maxAgeMs(cacheControl) {
  const match = /(?:^|,)\s*max-age=(\d+)/i.exec(cacheControl || "");
  if (!match) return 5 * 60 * 1000;
  return Math.max(0, Number(match[1]) * 1000 - 30_000);
}

export function createCloudflareFirebaseAuth({
  projectId,
  serviceAccountEmail,
  serviceAccountPrivateKey,
  fetchImpl = globalThis.fetch,
  cryptoImpl = globalThis.crypto,
  now = () => Date.now(),
  certUrl = FIREBASE_CERT_URL,
  tokenUrl = GOOGLE_TOKEN_URL,
} = {}) {
  requiredText(projectId, "FIREBASE_PROJECT_ID_REQUIRED");
  requiredText(serviceAccountEmail, "FIRESTORE_SERVICE_ACCOUNT_EMAIL_REQUIRED");
  requiredText(serviceAccountPrivateKey, "FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY_REQUIRED");
  if (typeof fetchImpl !== "function") throw new TypeError("FETCH_IMPLEMENTATION_REQUIRED");
  if (!cryptoImpl?.subtle) throw new TypeError("WEB_CRYPTO_REQUIRED");

  let cachedCertificates = null;
  let certificatesExpireAt = 0;
  let importedServiceKey = null;
  let cachedAccessToken = null;
  let accessTokenExpiresAt = 0;

  async function loadCertificates({ forceRefresh = false } = {}) {
    const current = now();
    if (!forceRefresh && cachedCertificates && current < certificatesExpireAt) return cachedCertificates;
    const response = await fetchImpl(certUrl, { method: "GET" });
    if (!response.ok) throw fail("FIREBASE_CERTIFICATE_FETCH_FAILED");
    const certificates = await response.json();
    if (!certificates || typeof certificates !== "object" || Array.isArray(certificates)) {
      throw fail("FIREBASE_CERTIFICATE_RESPONSE_INVALID");
    }
    cachedCertificates = certificates;
    certificatesExpireAt = current + maxAgeMs(response.headers?.get?.("cache-control"));
    return certificates;
  }

  async function verifyFirebaseIdToken(idToken) {
    requiredText(idToken, "FIREBASE_ID_TOKEN_REQUIRED");
    const parts = idToken.split(".");
    if (parts.length !== 3) throw fail("FIREBASE_ID_TOKEN_INVALID");
    const header = decodeJsonSegment(parts[0]);
    const claims = decodeJsonSegment(parts[1]);
    if (header?.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
      throw fail("FIREBASE_ID_TOKEN_HEADER_INVALID");
    }

    const nowSeconds = Math.floor(now() / 1000);
    const clockSkewSeconds = 60;
    if (claims?.aud !== projectId ||
        claims?.iss !== "https://securetoken.google.com/" + projectId ||
        typeof claims?.sub !== "string" || !claims.sub || claims.sub.length > 128 ||
        !Number.isSafeInteger(claims.exp) || claims.exp <= nowSeconds ||
        !Number.isSafeInteger(claims.iat) || claims.iat > nowSeconds + clockSkewSeconds ||
        !Number.isSafeInteger(claims.auth_time) || claims.auth_time > nowSeconds + clockSkewSeconds ||
        claims.exp <= claims.iat ||
        (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > nowSeconds + clockSkewSeconds))) {
      throw fail("FIREBASE_ID_TOKEN_CLAIMS_INVALID");
    }

    let certificates = await loadCertificates();
    let certPem = certificates[header.kid];
    // Firebase signing keys rotate. A valid cached cert set may not contain a
    // newly issued kid; refresh once before denying the token.
    if (typeof certPem !== "string") {
      certificates = await loadCertificates({ forceRefresh: true });
      certPem = certificates[header.kid];
    }
    if (typeof certPem !== "string") throw fail("FIREBASE_ID_TOKEN_KEY_UNKNOWN");
    const spki = extractSubjectPublicKeyInfo(certPem);
    const publicKey = await cryptoImpl.subtle.importKey(
      "spki",
      spki,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const signature = decodeBase64Url(parts[2]);
    const signedContent = new TextEncoder().encode(parts[0] + "." + parts[1]);
    const valid = await cryptoImpl.subtle.verify(
      { name: "RSASSA-PKCS1-v1_5" },
      publicKey,
      signature,
      signedContent,
    );
    if (!valid) throw fail("FIREBASE_ID_TOKEN_SIGNATURE_INVALID");
    return Object.freeze({ uid: claims.sub, claims });
  }

  async function getImportedServiceKey() {
    if (importedServiceKey) return importedServiceKey;
    const pkcs8 = pemToDer(serviceAccountPrivateKey, "PRIVATE KEY");
    importedServiceKey = await cryptoImpl.subtle.importKey(
      "pkcs8",
      pkcs8,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["sign"],
    );
    return importedServiceKey;
  }

  async function getFirestoreAccessToken() {
    const current = now();
    if (cachedAccessToken && current < accessTokenExpiresAt - 60_000) {
      return cachedAccessToken;
    }

    const issuedAt = Math.floor(current / 1000);
    const header = encodeBase64Url(new TextEncoder().encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
    const payload = encodeBase64Url(new TextEncoder().encode(JSON.stringify({
      iss: serviceAccountEmail,
      scope: FIRESTORE_SCOPE,
      aud: tokenUrl,
      iat: issuedAt,
      exp: issuedAt + 3600,
    })));
    const signingInput = header + "." + payload;
    const key = await getImportedServiceKey();
    const signature = await cryptoImpl.subtle.sign(
      { name: "RSASSA-PKCS1-v1_5" },
      key,
      new TextEncoder().encode(signingInput),
    );
    const assertion = signingInput + "." + encodeBase64Url(signature);
    const form = new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    });
    const response = await fetchImpl(tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    if (!response.ok) throw fail("FIRESTORE_OAUTH_TOKEN_REQUEST_FAILED");
    const tokenResponse = await response.json();
    if (typeof tokenResponse?.access_token !== "string" ||
        !Number.isSafeInteger(tokenResponse.expires_in) || tokenResponse.expires_in < 60) {
      throw fail("FIRESTORE_OAUTH_TOKEN_RESPONSE_INVALID");
    }
    cachedAccessToken = tokenResponse.access_token;
    accessTokenExpiresAt = current + tokenResponse.expires_in * 1000;
    return cachedAccessToken;
  }

  return Object.freeze({
    verifyFirebaseIdToken,
    getFirestoreAccessToken,
  });
}
