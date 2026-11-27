/**
 * Contract-neutral gate between Host-published views and BrewMotion Renderer.
 *
 * Domain field names and revision semantics are intentionally supplied by the
 * Host contract through inspectView/compareRevision/verifyDigest. This module
 * does not define BrewSession or BrewInputSnapshot DTOs.
 */
import { createImmutableRendererView } from "./renderer-view.mjs";

export class RendererViewAdapter {
  #inspectView;
  #compareRevision;
  #verifyDigest;
  #activeSession = null;
  #lastAccepted = null;
  #acceptedView = null;
  #onReject;

  constructor({
    inspectView,
    compareRevision,
    verifyDigest,
    onReject = () => {},
  } = {}) {
    if (typeof inspectView !== "function") {
      throw new TypeError("inspectView contract mapper is required");
    }
    if (typeof compareRevision !== "function") {
      throw new TypeError("compareRevision contract comparator is required");
    }
    if (typeof verifyDigest !== "function") {
      throw new TypeError("verifyDigest contract verifier is required");
    }
    if (typeof onReject !== "function") {
      throw new TypeError("onReject must be a function");
    }
    this.#inspectView = inspectView;
    this.#compareRevision = compareRevision;
    this.#verifyDigest = verifyDigest;
    this.#onReject = onReject;
  }

  get acceptedView() {
    return this.#acceptedView;
  }

  get activeSession() {
    return this.#activeSession;
  }

  get lastAcceptedRevision() {
    return this.#lastAccepted?.revision ?? null;
  }

  /**
   * Session changes are explicit Host lifecycle operations. A larger revision
   * from another session can never implicitly switch the active session.
   */
  beginSession(sessionKey) {
    if (sessionKey === null || sessionKey === undefined || sessionKey === "") {
      throw new TypeError("A non-empty Host session key is required");
    }
    // Duplicate lifecycle delivery for the current session must not erase
    // an already accepted View or reopen its revision sequence.
    if (this.#activeSession === sessionKey) return;

    this.#activeSession = sessionKey;
    this.#lastAccepted = null;
    this.#acceptedView = null;
  }

  clearSession() {
    this.#activeSession = null;
    this.#lastAccepted = null;
    this.#acceptedView = null;
  }

  #reject(code, details = {}) {
    const result = Object.freeze({ accepted: false, code, ...details });
    try { this.#onReject(result); } catch { /* diagnostics cannot alter gate state */ }
    return result;
  }

  accept(sourceView) {
    if (this.#activeSession === null) {
      return this.#reject("NO_ACTIVE_SESSION");
    }
    if (!sourceView || typeof sourceView !== "object" || Array.isArray(sourceView)) {
      return this.#reject("INVALID_VIEW_OBJECT");
    }

    let envelope;
    try {
      envelope = this.#inspectView(sourceView);
    } catch (error) {
      return this.#reject("VIEW_INSPECTION_FAILED", { error });
    }

    if (!envelope || typeof envelope !== "object") {
      return this.#reject("INVALID_VIEW_ENVELOPE");
    }
    const { sessionKey, revision, digest, eligible } = envelope;

    if (eligible !== true) return this.#reject("VIEW_NOT_COMMITTED");
    if (sessionKey !== this.#activeSession) {
      return this.#reject("SESSION_MISMATCH");
    }
    if (revision === null || revision === undefined) {
      return this.#reject("REVISION_MISSING");
    }
    if (typeof digest !== "string" || digest.length === 0) {
      return this.#reject("VIEW_DIGEST_MISSING");
    }

    let digestValid = false;
    try {
      digestValid = this.#verifyDigest(sourceView, digest, envelope) === true;
    } catch (error) {
      return this.#reject("VIEW_DIGEST_VERIFICATION_FAILED", { error });
    }
    if (!digestValid) return this.#reject("VIEW_DIGEST_MISMATCH");

    if (this.#lastAccepted) {
      let order;
      try {
        order = this.#compareRevision(revision, this.#lastAccepted.revision);
      } catch (error) {
        return this.#reject("REVISION_COMPARISON_FAILED", { error });
      }
      // The Host contract comparator is tri-state. Reject every other
      // value (including NaN, undefined, strings, or magnitudes beyond one).
      if (order !== -1 && order !== 0 && order !== 1) {
        return this.#reject("INVALID_REVISION_COMPARISON");
      }
      if (order === 0) {
        if (digest === this.#lastAccepted.digest) {
          return Object.freeze({
            accepted: true,
            duplicate: true,
            view: this.#acceptedView,
            revision,
          });
        }
        return this.#reject("REVISION_CONFLICT");
      }
      if (order === -1) return this.#reject("STALE_VIEW");
    }

    let immutableView;
    try {
      immutableView = createImmutableRendererView(sourceView);
    } catch (error) {
      return this.#reject("IMMUTABLE_VIEW_CREATION_FAILED", { error });
    }

    // Atomic publication: accepted state changes only after every gate passes.
    this.#acceptedView = immutableView;
    this.#lastAccepted = Object.freeze({ revision, digest });
    return Object.freeze({
      accepted: true,
      duplicate: false,
      view: immutableView,
      revision,
    });
  }
}
