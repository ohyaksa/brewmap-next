import { getApp, getApps, initializeApp } from "firebase/app";
import { browserLocalPersistence, indexedDBLocalPersistence, browserPopupRedirectResolver, connectAuthEmulator, getAuth, initializeAuth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";

export const firebaseDemoEmulatorEnabled =
  import.meta.env.DEV && import.meta.env.VITE_BREWMAP_DEMO_EMULATOR === "true";

const demoConfig = {
  apiKey: "demo-api-key",
  authDomain: "localhost",
  projectId: "demo-brewmap-next",
  appId: "1:123456789:web:brewmap-demo"
};
const configuredFromEnvironment = Boolean(
  import.meta.env.VITE_FIREBASE_API_KEY &&
  import.meta.env.VITE_FIREBASE_AUTH_DOMAIN &&
  import.meta.env.VITE_FIREBASE_PROJECT_ID &&
  import.meta.env.VITE_FIREBASE_APP_ID
);
const firebaseConfig = firebaseDemoEmulatorEnabled
  ? demoConfig
  : {
      apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
      authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
      storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
      appId: import.meta.env.VITE_FIREBASE_APP_ID
    };
const configured = firebaseDemoEmulatorEnabled || configuredFromEnvironment;

const reuseApp=getApps().length>0;
export const firebaseApp = configured
  ? (reuseApp ? getApp() : initializeApp(firebaseConfig))
  : null;
// Use durable browser storage for every sign-in provider; do not configure
// sessionStorage persistence or an application inactivity timeout.
export const firebaseAuth = firebaseApp ? (reuseApp ? getAuth(firebaseApp) : initializeAuth(firebaseApp,{persistence:[indexedDBLocalPersistence,browserLocalPersistence],popupRedirectResolver:browserPopupRedirectResolver})) : null;
export const firebaseDb = firebaseApp ? getFirestore(firebaseApp) : null;

if (firebaseDemoEmulatorEnabled && firebaseAuth && firebaseDb) {
  connectAuthEmulator(firebaseAuth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(firebaseDb, "127.0.0.1", 8080);
}
