import { describe, expect, it, vi } from "vitest";
import { createAuthBootstrapGate } from "./authBootstrap";

describe("Firebase auth bootstrap gate", () => {
  it("does not finish before both persisted auth and redirect checks complete", () => {
    const onReady = vi.fn();
    const gate = createAuthBootstrapGate(onReady);

    gate.markObserverReady();
    expect(onReady).not.toHaveBeenCalled();

    gate.markRedirectReady();
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("supports redirect resolution completing before the auth observer", () => {
    const onReady = vi.fn();
    const gate = createAuthBootstrapGate(onReady);

    gate.markRedirectReady();
    expect(onReady).not.toHaveBeenCalled();

    gate.markObserverReady();
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("finishes only once when either callback is repeated", () => {
    const onReady = vi.fn();
    const gate = createAuthBootstrapGate(onReady);

    gate.markObserverReady();
    gate.markObserverReady();
    gate.markRedirectReady();
    gate.markRedirectReady();

    expect(onReady).toHaveBeenCalledTimes(1);
  });
});
