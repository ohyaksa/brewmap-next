import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import {
  createFirebaseIdTokenVerifier,
  createServiceAccountOAuthTokenProvider,
} from "../src/cloudflare-auth.js";

function b64url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}
function encodeJson(value) {
  return b64url(Buffer.from(JSON.stringify(value)));
}
async function makeKeyPair() {
  return webcrypto.subtle.generateKey({
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256",
  }, true, ["sign", "verify"]);
}
async function makeToken(privateKey, kid, claims) {
  const header = encodeJson({ alg: "RS256", typ: "JWT", kid });
  const payload = encodeJson(claims);
  const input = header + "." + payload;
  const signature = await webcrypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    privateKey,
    Buffer.from(input),
  );
  return input + "." + b64url(signature);
}

test("Firebase ID Token verifier validates RS256 signature and project claims", async () => {
  const pair = await makeKeyPair();
  const jwk = await webcrypto.subtle.exportKey("jwk", pair.publicKey);
  Object.assign(jwk, { kid: "kid-a", alg: "RS256", use: "sig" });
  const nowMs = 1_795_000_000_000;
  const token = await makeToken(pair.privateKey, "kid-a", {
    aud: "demo-brewmap-next",
    iss: "https://securetoken.google.com/demo-brewmap-next",
    sub: "firebase-uid-a",
    iat: Math.floor(nowMs / 1000) - 10,
    exp: Math.floor(nowMs / 1000) + 3600,
    auth_time: Math.floor(nowMs / 1000) - 20,
  });
  const verifier = createFirebaseIdTokenVerifier({
    projectId: "demo-brewmap-next",
    now: () => nowMs,
    cryptoImpl: webcrypto,
    fetchImpl: async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 }),
  });
  const result = await verifier.verifyIdToken(token);
  assert.equal(result.uid, "firebase-uid-a");
  assert.equal(result.claims.aud, "demo-brewmap-next");
});

test("Firebase ID Token verifier rejects wrong audience and invalid signatures", async () => {
  const pair = await makeKeyPair();
  const jwk = await webcrypto.subtle.exportKey("jwk", pair.publicKey);
  Object.assign(jwk, { kid: "kid-a", alg: "RS256", use: "sig" });
  const nowMs = 1_795_000_000_000;
  const token = await makeToken(pair.privateKey, "kid-a", {
    aud: "another-project",
    iss: "https://securetoken.google.com/another-project",
    sub: "uid-a",
    iat: Math.floor(nowMs / 1000) - 10,
    exp: Math.floor(nowMs / 1000) + 3600,
    auth_time: Math.floor(nowMs / 1000) - 20,
  });
  const verifier = createFirebaseIdTokenVerifier({
    projectId: "demo-brewmap-next",
    now: () => nowMs,
    cryptoImpl: webcrypto,
    fetchImpl: async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 }),
  });
  await assert.rejects(() => verifier.verifyIdToken(token), /FIREBASE_ID_TOKEN_CLAIMS_REJECTED/);
  await assert.rejects(() => verifier.verifyIdToken(token.slice(0, -1) + "A"), /SIGNATURE_INVALID/);
});

test("service account OAuth provider mints a datastore-scoped token and caches it", async () => {
  const pair = await makeKeyPair();
  const pkcs8 = await webcrypto.subtle.exportKey("pkcs8", pair.privateKey);
  const pem = "-----BEGIN PRIVATE KEY-----\n" +
    Buffer.from(pkcs8).toString("base64").match(/.{1,64}/g).join("\n") +
    "\n-----END PRIVATE KEY-----";
  let calls = 0;
  const provider = createServiceAccountOAuthTokenProvider({
    serviceAccountEmail: "worker@demo-brewmap-next.iam.gserviceaccount.com",
    privateKeyPem: pem,
    cryptoImpl: webcrypto,
    now: () => 1_795_000_000_000,
    fetchImpl: async (_url, init) => {
      calls += 1;
      const form = new URLSearchParams(init.body);
      assert.equal(form.get("grant_type"), "urn:ietf:params:oauth:grant-type:jwt-bearer");
      const assertion = form.get("assertion");
      assert.equal(assertion.split(".").length, 3);
      const payload = JSON.parse(Buffer.from(assertion.split(".")[1], "base64url").toString("utf8"));
      assert.equal(payload.scope, "https://www.googleapis.com/auth/datastore");
      return new Response(JSON.stringify({ access_token: "server-token", expires_in: 3600 }), { status: 200 });
    },
  });
  assert.equal(await provider.getAccessToken(), "server-token");
  assert.equal(await provider.getAccessToken(), "server-token");
  assert.equal(calls, 1);
});
