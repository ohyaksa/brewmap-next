/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_BREWMAP_ACCOUNT_ACTOR_UI_ENABLED?: string;
  readonly VITE_BREWMAP_LIBRARY_READ_UI_ENABLED?: string;
  readonly VITE_BREWMAP_FIRST_LIBRARY_SAVE_UI_ENABLED?: string;
  readonly VITE_BREWMAP_RUNTIME_UI_ENABLED?: string;
  readonly VITE_BREWMAP_RUNTIME_API_URL?: string;
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
  readonly VITE_FIREBASE_STORAGE_BUCKET?: string;
  readonly VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  readonly VITE_FIREBASE_APP_ID?: string;
}
interface ImportMeta { readonly env: ImportMetaEnv; }
declare const __APP_VERSION__: string;
declare const __BUILD_DATETIME__: string;
