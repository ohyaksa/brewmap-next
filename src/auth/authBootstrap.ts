export type AuthBootstrapGate = {
  markObserverReady: () => void;
  markRedirectReady: () => void;
};

/**
 * Keeps the protected application behind the loading screen until both
 * Firebase's persisted-auth observer and any pending redirect resolution
 * have completed their initial checks.
 */
export function createAuthBootstrapGate(onReady: () => void): AuthBootstrapGate {
  let observerReady = false;
  let redirectReady = false;
  let completed = false;

  function completeIfReady() {
    if (completed || !observerReady || !redirectReady) return;
    completed = true;
    onReady();
  }

  return {
    markObserverReady() {
      observerReady = true;
      completeIfReady();
    },
    markRedirectReady() {
      redirectReady = true;
      completeIfReady();
    }
  };
}
