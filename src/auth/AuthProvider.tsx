import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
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

type AuthContextValue = {
  user: User | null;
  loading: boolean;
  configured: boolean;
  authError: unknown;
  clearAuthError: () => void;
  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, password: string) => Promise<void>;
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
  signup: async () => undefined,
  loginWithGoogle: async () => undefined,
  logout: async () => undefined
});

function requireAuth() {
  if (!firebaseAuth) {
    throw new Error("Firebase Authentication is not configured.");
  }
  return firebaseAuth;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(Boolean(firebaseAuth));
  const [authError, setAuthError] = useState<unknown>(null);

  useEffect(() => {
    if (!firebaseAuth) return;
    const unsubscribe = onAuthStateChanged(firebaseAuth, (nextUser) => {
      setUser(nextUser);
      setLoading(false);
    });
    void getRedirectResult(firebaseAuth).catch((error: unknown) => {
      setAuthError(error);
    });
    return unsubscribe;
  }, []);

  async function login(email: string, password: string) {
    await signInWithEmailAndPassword(requireAuth(), email.trim(), password);
  }

  async function signup(email: string, password: string) {
    await createUserWithEmailAndPassword(requireAuth(), email.trim(), password);
  }

  async function loginWithGoogle() {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    await signInWithRedirect(requireAuth(), provider);
  }

  async function logout() {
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
      signup,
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
