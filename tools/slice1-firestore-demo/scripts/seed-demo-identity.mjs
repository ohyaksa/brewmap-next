import { initializeApp } from "firebase/app";
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword } from "firebase/auth";
import { getFirestore, connectFirestoreEmulator, doc, setDoc } from "firebase/firestore";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { readFile } from "node:fs/promises";

const email = process.env.AUTH_EMULATOR_EMAIL;
const password = process.env.AUTH_EMULATOR_PASSWORD;
if (!email || !password) throw new Error("Set AUTH_EMULATOR_EMAIL and AUTH_EMULATOR_PASSWORD.");
const projectId = "demo-brewmap-next";
const app = initializeApp({
  apiKey: "demo-api-key", authDomain: "localhost", projectId,
  appId: "1:123456789:web:brewmap-demo"
}, "brewmap-demo-seed");
const auth = getAuth(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, "127.0.0.1", 8080);
let credential;
try {
  credential = await createUserWithEmailAndPassword(auth, email, password);
} catch (error) {
  if (error?.code !== "auth/email-already-in-use") throw error;
  credential = await signInWithEmailAndPassword(auth, email, password);
}
const uid = credential.user.uid;
const ownerUserId = "demo-owner-" + uid;
const env = await initializeTestEnvironment({
  projectId,
  firestore: { rules: await readFile(new URL("../firestore.rules", import.meta.url), "utf8") }
});
try {
  await env.withSecurityRulesDisabled(async (context) => {
    const adminDb = context.firestore();
    await setDoc(doc(adminDb, "demoIdentityCrosswalk", uid), { authUid: uid, ownerUserId });
    await setDoc(doc(adminDb, "demoUserAccounts", ownerUserId), { ownerUserId, lifecycleStatus: "ACTIVE" });
  });
} finally {
  await env.cleanup();
  await auth.signOut();
  await app.delete();
}
process.stdout.write(JSON.stringify({ email, authUid: uid, ownerUserId, projectId }, null, 2) + "\\n");
