import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { initializeTestEnvironment, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc } from "firebase/firestore";

test("Firestore Emulator starts and denies all access until owner Rules are approved", async () => {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  assert.ok(host, "FIRESTORE_EMULATOR_HOST must be set by firebase emulators:exec");
  const [hostname, port] = host.split(":");
  const rules = await readFile(new URL("../firestore.rules", import.meta.url), "utf8");
  const testEnv = await initializeTestEnvironment({
    projectId: "demo-brewmap-next",
    firestore: { host: hostname, port: Number(port), rules }
  });
  try {
    const unauth = testEnv.unauthenticatedContext().firestore();
    const auth = testEnv.authenticatedContext("synthetic-auth-uid").firestore();
    await assertFails(getDoc(doc(unauth, "synthetic", "record")));
    await assertFails(setDoc(doc(auth, "synthetic", "record"), { owner_user_id: "synthetic-owner" }));
    await assertFails(getDoc(doc(auth, "synthetic", "record")));
  } finally {
    await testEnv.cleanup();
  }
});
