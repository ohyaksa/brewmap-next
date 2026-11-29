import test from "node:test";
import assert from "node:assert/strict";
import { createCloudflareFirebaseAuth } from "../../tools/timer-authority/src/cloudflare-worker-auth.mjs";

function response(status, payload, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] || null },
    async json() { return payload; },
  };
}

function b64url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}

function der(tag, body) {
  const bytes = Buffer.from(body);
  if (bytes.length < 128) return Buffer.concat([Buffer.from([tag, bytes.length]), bytes]);
  const parts = [];
  let length = bytes.length;
  while (length > 0) {
    parts.unshift(length & 255);
    length >>>= 8;
  }
  return Buffer.concat([Buffer.from([tag, 0x80 | parts.length, ...parts]), bytes]);
}

function certFixture() {
  const oid = der(0x06, Buffer.from([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01]));
  const algorithm = der(0x30, oid);
  const publicKeyBits = der(0x03, Buffer.from([0x00, 0x01, 0x02, 0x03]));
  const spki = der(0x30, Buffer.concat([algorithm, publicKeyBits]));
  const emptySequence = der(0x30, Buffer.alloc(0));
  const serial = der(0x02, Buffer.from([0x01]));
  const tbs = der(0x30, Buffer.concat([
    serial, algorithm, emptySequence, emptySequence, emptySequence, spki,
  ]));
  const signature = der(0x03, Buffer.from([0x00, 0x01]));
  const certificate = der(0x30, Buffer.concat([tbs, algorithm, signature]));
  return "-----BEGIN CERTIFICATE-----\n" +
    certificate.toString("base64").match(/.{1,64}/g).join("\n") +
    "\n-----END CERTIFICATE-----";
}

function fakeCrypto() {
  return {
    subtle: {
      async importKey() { return { testKey: true }; },
      async verify() { return true; },
      async sign() { return Uint8Array.from([9, 8, 7, 6]).buffer; },
    },
  };
}

test("Firebase ID token validates claims, loads signing certificate and verifies signature", async () => {
  const calls = [];
  const now = 1_800_000_000_000;
  const idHeader = b64url(Buffer.from(JSON.stringify({ alg: "RS256", kid: "firebase-kid-1" })));
  const idPayload = b64url(Buffer.from(JSON.stringify({
    aud: "demo-brewmap-next",
    iss: "https://securetoken.google.com/demo-brewmap-next",
    sub: "auth-user-1",
    exp: Math.floor(now / 1000) + 3600,
    iat: Math.floor(now / 1000),
    auth_time: Math.floor(now / 1000) - 10,
  })));
  const idToken = idHeader + "." + idPayload + "." + b64url(Buffer.from([1, 2, 3]));
  const auth = createCloudflareFirebaseAuth({
    projectId: "demo-brewmap-next",
    serviceAccountEmail: "worker@demo-brewmap-next.iam.gserviceaccount.com",
    serviceAccountPrivateKey: "unused",
    cryptoImpl: fakeCrypto(),
    now: () => now,
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes("metadata/x509")) {
        return response(200, { "firebase-kid-1": certFixture() }, { "cache-control": "public, max-age=3600" });
      }
      throw new Error("UNEXPECTED_URL:" + url);
    },
  });

  const verified = await auth.verifyFirebaseIdToken(idToken);
  assert.equal(verified.uid, "auth-user-1");
  assert.equal(verified.claims.aud, "demo-brewmap-next");
  assert.equal(calls.length, 1);
});

test("Firebase ID token with the wrong audience is rejected before certificate lookup", async () => {
  let fetchCount = 0;
  const now = 1_800_000_000_000;
  const header = b64url(Buffer.from(JSON.stringify({ alg: "RS256", kid: "kid" })));
  const payload = b64url(Buffer.from(JSON.stringify({
    aud: "wrong-project",
    iss: "https://securetoken.google.com/demo-brewmap-next",
    sub: "uid",
    exp: Math.floor(now / 1000) + 100,
    iat: Math.floor(now / 1000),
    auth_time: Math.floor(now / 1000) - 1,
  })));
  const auth = createCloudflareFirebaseAuth({
    projectId: "demo-brewmap-next",
    serviceAccountEmail: "worker@demo-brewmap-next.iam.gserviceaccount.com",
    serviceAccountPrivateKey: "unused",
    cryptoImpl: fakeCrypto(),
    now: () => now,
    fetchImpl: async () => { fetchCount += 1; return response(200, {}); },
  });
  await assert.rejects(auth.verifyFirebaseIdToken(header + "." + payload + "." + b64url(Buffer.from([1]))),
    (error) => error.code === "FIREBASE_ID_TOKEN_CLAIMS_INVALID");
  assert.equal(fetchCount, 0);
});

test("unsigned Firebase Auth Emulator ID token is rejected by the Production RS256 verifier", async () => {
  let fetchCount = 0;
  const now = 1_800_000_000_000;
  const header = b64url(Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })));
  const payload = b64url(Buffer.from(JSON.stringify({
    aud: "demo-brewmap-next",
    iss: "https://securetoken.google.com/demo-brewmap-next",
    sub: "auth-emulator-user",
    exp: Math.floor(now / 1000) + 3600,
    iat: Math.floor(now / 1000),
    auth_time: Math.floor(now / 1000) - 1,
  })));
  const unsignedEmulatorToken = header + "." + payload + ".";

  const auth = createCloudflareFirebaseAuth({
    projectId: "demo-brewmap-next",
    serviceAccountEmail: "worker@demo-brewmap-next.iam.gserviceaccount.com",
    serviceAccountPrivateKey: "unused",
    cryptoImpl: fakeCrypto(),
    now: () => now,
    fetchImpl: async () => {
      fetchCount += 1;
      return response(200, {});
    },
  });

  await assert.rejects(
    auth.verifyFirebaseIdToken(unsignedEmulatorToken),
    error => error.code === "FIREBASE_ID_TOKEN_HEADER_INVALID"
  );
  assert.equal(fetchCount, 0,
    "an unsigned Auth Emulator token must fail before production signing-certificate lookup");
});

test("service-account OAuth access token is exchanged and cached per Worker isolate", async () => {
  let tokenCalls = 0;
  const now = 1_800_000_000_000;
  const privateKey = "-----BEGIN PRIVATE KEY-----\n" +
    Buffer.from([1, 2, 3, 4]).toString("base64") +
    "\n-----END PRIVATE KEY-----";
  const auth = createCloudflareFirebaseAuth({
    projectId: "demo-brewmap-next",
    serviceAccountEmail: "worker@demo-brewmap-next.iam.gserviceaccount.com",
    serviceAccountPrivateKey: privateKey,
    cryptoImpl: fakeCrypto(),
    now: () => now,
    fetchImpl: async (url, init) => {
      assert.equal(url, "https://oauth2.googleapis.com/token");
      assert.equal(init.method, "POST");
      const form = new URLSearchParams(init.body);
      assert.equal(form.get("grant_type"), "urn:ietf:params:oauth:grant-type:jwt-bearer");
      assert.ok(form.get("assertion").split(".").length === 3);
      tokenCalls += 1;
      return response(200, { access_token: "test-access-token", expires_in: 3600 });
    },
  });

  assert.equal(await auth.getFirestoreAccessToken(), "test-access-token");
  assert.equal(await auth.getFirestoreAccessToken(), "test-access-token");
  assert.equal(tokenCalls, 1);
});
