import {
  browserLocalPersistence,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User
} from "firebase/auth";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from "react";
import { firebaseAuth } from "../firebase";
import { createAuthBootstrapGate } from "./authBootstrap";
import { selectGoogleSignInMode, runGoogleSignIn } from "./googleSignInMode";

const GOOGLE_REDIRECT_PENDING_KEY = "brewmap.googleRedirectPending";
const GOOGLE_REDIRECT_PENDING_TTL_MS = 5 * 60 * 1000;

type AuthContextValue = {
  user: User | null;
  loading: boolean;
  configured: boolean;
  authError: unknown;
  clearAuthError: () => void;
  login: (email: string, password: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: false,
  configured: false,
  authError: null,
  clearAuthError: () => undefined,
  login: async () => undefined,
  loginWithGoogle: async () => undefined,
  logout: async () => undefined
});

function requireAuth() {
  if (!firebaseAuth) {
    throw new Error("Firebase Authentication is not configured.");
  }
  return firebaseAuth;
}

function markGoogleRedirectPending() {
  try {
    window.sessionStorage.setItem(GOOGLE_REDIRECT_PENDING_KEY, String(Date.now()));
  } catch {
    // Browser storage can be disabled; Firebase auth remains authoritative.
  }
}

function hasRecentGoogleRedirectPending() {
  try {
    const value = window.sessionStorage.getItem(GOOGLE_REDIRECT_PENDING_KEY);
    if (!value) return false;
    const startedAt = Number(value);
    const isRecent =
      Number.isFinite(startedAt) &&
      startedAt <= Date.now() &&
      Date.now() - startedAt <= GOOGLE_REDIRECT_PENDING_TTL_MS;
    if (!isRecent) window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
    return isRecent;
  } catch {
    return false;
  }
}

function clearGoogleRedirectPending() {
  try {
    window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
  } catch {
    // Ignore unavailable browser storage.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(Boolean(firebaseAuth));
  const [authError, setAuthError] = useState<unknown>(null);

  useEffect(() => {
    if (!firebaseAuth) return;
    const auth = firebaseAuth;

    let active = true;
    const hadPendingGoogleRedirect = hasRecentGoogleRedirectPending();
    const gate = createAuthBootstrapGate(() => {
      if (active) setLoading(false);
    });

    const unsubscribe = onAuthStateChanged(
      auth,
      (nextUser) => {
        if (!active) return;
        setUser(nextUser);
        gate.markObserverReady();
      },
      (error: unknown) => {
        if (!active) return;
        setAuthError(error);
        gate.markObserverReady();
      }
    );

    // External hosts use popup auth; don't wait for a cross-site redirect result.
    // Discard only our obsolete redirect marker, never Firebase user/session data.
    if (selectGoogleSignInMode(window.location.origin, auth.app.options.authDomain) === "popup") {
      clearGoogleRedirectPending();
      gate.markRedirectReady();
      return () => { active = false; unsubscribe(); };
    }

    let redirectUser: User | null = null;
    let redirectError: unknown = null;

    void getRedirectResult(auth)
      .then((result) => {
        redirectUser = result?.user ?? null;
        if (active && redirectUser) setUser(redirectUser);
      })
      .catch((error: unknown) => {
        redirectError = error;
        if (active) setAuthError(error);
      })
      .finally(() => {
        clearGoogleRedirectPending();

        if (
          active &&
          hadPendingGoogleRedirect &&
          !redirectUser &&
          !auth.currentUser &&
          !redirectError
        ) {
          setAuthError({ code: "auth/redirect-no-result" });
        }

        gate.markRedirectReady();
      });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  async function login(email: string, password: string) {
    await signInWithEmailAndPassword(requireAuth(), email.trim(), password);
  }

  async function loginWithGoogle() {
    const auth = requireAuth();
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });

    const mode = selectGoogleSignInMode(window.location.origin, auth.app.options.authDomain);
    // Call popup directly from the click handler; Firebase's browser default
    // persists the authenticated session. Do not await unrelated work before opening.
    await runGoogleSignIn(mode, {
      popup: async () => {
        clearGoogleRedirectPending();
        await signInWithPopup(auth, provider);
        // onAuthStateChanged remains the authority for workspace access.
      },
      redirect: async () => {
        await setPersistence(auth, browserLocalPersistence);
        markGoogleRedirectPending();
        try {
          await signInWithRedirect(auth, provider);
        } catch (error) {
          clearGoogleRedirectPending();
          throw error;
        }
      }
    });
  }

  async function logout() {
    clearGoogleRedirectPending();
    await signOut(requireAuth());
  }

  const value = useMemo(
    () => ({
      user,
      loading,
      configured: Boolean(firebaseAuth),
      authError,
      clearAuthError: () => setAuthError(null),
      login,
      loginWithGoogle,
      logout
    }),
    [user, loading, authError]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
