// Firebase redirect requires same-origin auth helper storage on supported hosting.
export type GoogleSignInMode = "popup" | "redirect";

export function selectGoogleSignInMode(appOrigin: string, authDomain?: string): GoogleSignInMode {
  if (!authDomain) return "popup";
  try {
    const app = new URL(appOrigin);
    const auth = new URL("https://" + authDomain);
    return app.protocol === "https:" && app.origin === auth.origin &&
      auth.pathname === "/" && !auth.search && !auth.hash && !auth.username && !auth.password
      ? "redirect" : "popup";
  } catch {
    return "popup";
  }
}

export async function runGoogleSignIn(
  mode: GoogleSignInMode,
  actions: Record<GoogleSignInMode, () => Promise<void>>
): Promise<void> {
  // Never retry a failed popup via cross-origin redirect.
  await actions[mode]();
}
