import { describe, expect, it, vi } from "vitest";
import { selectGoogleSignInMode, runGoogleSignIn } from "./googleSignInMode";

describe("Google sign-in host policy", () => {
  it.each([
    ["https://ohyaksa.github.io", "brewmap-next.firebaseapp.com", "popup"],
    ["https://ohyaksa.github.io", "brewmap-next.web.app", "popup"],
    ["https://brewmap-next.web.app", "brewmap-next.web.app", "redirect"],
    ["https://brewmap-next.firebaseapp.com", "brewmap-next.firebaseapp.com", "redirect"],
    ["https://brewmap-next--galaxy-login-test-ida92brt.web.app", "brewmap-next--galaxy-login-test-ida92brt.web.app", "redirect"],
    ["https://brewmap-next.web.app", "brewmap-next.firebaseapp.com", "popup"],
    ["http://localhost:4173", "localhost", "popup"],
    ["https://ohyaksa.github.io", undefined, "popup"],
    ["https://ohyaksa.github.io", "invalid domain", "popup"]
  ] as const)("selects mode for %s and %s", (origin, domain, expected) => {
    expect(selectGoogleSignInMode(origin, domain)).toBe(expected);
  });
  it("calls popup immediately and never starts redirect on external hosting", async () => {
    const popup = vi.fn(async () => {});
    const redirect = vi.fn(async () => {});
    const pending = runGoogleSignIn("popup", {popup, redirect});
    expect(popup).toHaveBeenCalledTimes(1);
    await pending;
    expect(redirect).not.toHaveBeenCalled();
  });
  it("preserves same-origin redirect", async () => {
    const popup = vi.fn(async () => {});
    const redirect = vi.fn(async () => {});
    await runGoogleSignIn("redirect", {popup, redirect});
    expect(redirect).toHaveBeenCalledTimes(1);
    expect(popup).not.toHaveBeenCalled();
  });
  it("reports blocked or closed popup without redirect fallback", async () => {
    for (const code of ["auth/popup-blocked", "auth/popup-closed-by-user"]) {
      const error = {code};
      const redirect = vi.fn(async () => {});
      await expect(runGoogleSignIn("popup", {popup: async () => {throw error;}, redirect})).rejects.toBe(error);
      expect(redirect).not.toHaveBeenCalled();
    }
  });
});
