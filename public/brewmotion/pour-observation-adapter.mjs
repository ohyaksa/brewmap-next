/**
 * Renderer-side manual Pour Observation collector.
 *
 * This produces transient input observations only. It does not create
 * BrewSession.execution_events, durable event IDs/sequences, water-mass facts,
 * or Confirmed events. Host delivery completion is reported separately from
 * local Observation creation.
 */
function clientTime(value) {
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function noObservation(code) {
  return Object.freeze({
    observationCreated: false,
    deliveryStatus: "NOT_ATTEMPTED",
    code
  });
}

function deliveryResult(status, fields = {}) {
  return Object.freeze({ status, ...fields });
}

export class RendererPourObservationAdapter {
  #getSessionId;
  #onObservation;
  #createObservationId;
  #maxSamples;
  #active = null;

  constructor({
    getSessionId = () => null,
    onObservation = null,
    createObservationId = () => globalThis.crypto?.randomUUID?.() ?? null,
    maxSamples = 512
  } = {}) {
    if (typeof getSessionId !== "function" ||
        (onObservation !== null && typeof onObservation !== "function") ||
        typeof createObservationId !== "function") {
      throw new TypeError("Session resolver, optional Host callback, and ID factory must be functions");
    }
    if (!Number.isSafeInteger(maxSamples) || maxSamples < 2) {
      throw new RangeError("maxSamples must be an integer >= 2");
    }
    this.#getSessionId = getSessionId;
    this.#onObservation = onObservation;
    this.#createObservationId = createObservationId;
    this.#maxSamples = maxSamples;
  }

  get active() { return this.#active !== null; }

  begin({ pointerId, pointerType = "unknown", bedX, bedZ, clientObservedAtMs } = {}) {
    if (this.#active) return Object.freeze({ accepted: false, code: "GESTURE_ALREADY_ACTIVE" });
    if (!Number.isFinite(pointerId)) return Object.freeze({ accepted: false, code: "POINTER_ID_INVALID" });
    if (!Number.isFinite(bedX) || !Number.isFinite(bedZ)) {
      return Object.freeze({ accepted: false, code: "INITIAL_SAMPLE_INVALID" });
    }
    const sessionId = this.#getSessionId();
    if (typeof sessionId !== "string" || sessionId.trim() === "") {
      return Object.freeze({ accepted: false, code: "NO_ACTIVE_COMMITTED_SESSION" });
    }
    const observationId = this.#createObservationId();
    if (typeof observationId !== "string" || observationId.trim() === "") {
      return Object.freeze({ accepted: false, code: "OBSERVATION_ID_UNAVAILABLE" });
    }
    const sample = Object.freeze({
      sampleSequence: 1,
      bedX,
      bedZ,
      clientObservedAtMs: clientTime(clientObservedAtMs)
    });
    this.#active = {
      sessionId,
      observationId,
      pointerId,
      inputKind: typeof pointerType === "string" && pointerType ? pointerType : "unknown",
      startedAtClientMs: clientTime(clientObservedAtMs),
      samples: [sample],
      overflow: false
    };
    return Object.freeze({ accepted: true, observationId });
  }

  update({ pointerId, bedX, bedZ, clientObservedAtMs } = {}) {
    const active = this.#active;
    if (!active) return Object.freeze({ accepted: false, code: "NO_ACTIVE_GESTURE" });
    if (pointerId !== active.pointerId) return Object.freeze({ accepted: false, code: "POINTER_ID_MISMATCH" });
    if (!Number.isFinite(bedX) || !Number.isFinite(bedZ)) {
      return Object.freeze({ accepted: false, code: "SAMPLE_COORDINATE_INVALID" });
    }
    if (active.samples.length >= this.#maxSamples) {
      active.overflow = true;
      return Object.freeze({ accepted: false, code: "SAMPLE_LIMIT_EXCEEDED" });
    }
    active.samples.push(Object.freeze({
      sampleSequence: active.samples.length + 1,
      bedX,
      bedZ,
      clientObservedAtMs: clientTime(clientObservedAtMs)
    }));
    return Object.freeze({ accepted: true, sampleSequence: active.samples.length });
  }

  end({ pointerId, reason = "unknown", clientObservedAtMs } = {}) {
    const active = this.#active;
    if (!active) return noObservation("NO_ACTIVE_GESTURE");
    if (pointerId !== active.pointerId) return noObservation("POINTER_ID_MISMATCH");
    // Clear the local gesture before any Host callback; delivery failure must
    // never leave the pointer/practice interaction active.
    this.#active = null;

    if (active.overflow) return noObservation("SAMPLE_LIMIT_EXCEEDED");
    const currentSessionId = this.#getSessionId();
    if (currentSessionId !== active.sessionId) {
      return noObservation("SESSION_CHANGED_DURING_GESTURE");
    }

    const observation = Object.freeze({
      sessionId: active.sessionId,
      observationId: active.observationId,
      inputKind: active.inputKind,
      startedAtClientMs: active.startedAtClientMs,
      samples: Object.freeze([...active.samples]),
      endReason: typeof reason === "string" && reason ? reason : "unknown",
      endedAtClientMs: clientTime(clientObservedAtMs)
    });

    if (typeof this.#onObservation !== "function") {
      const delivery = Promise.resolve(deliveryResult("FAILED", { code: "HOST_DELIVERY_NOT_CONFIGURED" }));
      return Object.freeze({
        observationCreated: true,
        observation,
        deliveryStatus: "FAILED",
        delivery
      });
    }

    let hostReturn;
    try {
      hostReturn = this.#onObservation(observation);
    } catch (error) {
      const delivery = Promise.resolve(deliveryResult("FAILED", { code: "HOST_CALLBACK_THROW", error }));
      return Object.freeze({
        observationCreated: true,
        observation,
        deliveryStatus: "FAILED",
        delivery
      });
    }

    let then;
    if ((typeof hostReturn === "object" && hostReturn !== null) || typeof hostReturn === "function") {
      try {
        // Read the accessor once. Promise.resolve(hostReturn) would read a
        // stateful then getter a second time and could throw outside this
        // Adapter's explicit delivery-failure boundary.
        then = hostReturn.then;
      } catch (error) {
        const delivery = Promise.resolve(deliveryResult("FAILED", { code: "HOST_CALLBACK_RESULT_INVALID", error }));
        return Object.freeze({
          observationCreated: true,
          observation,
          deliveryStatus: "FAILED",
          delivery
        });
      }
    }

    if (typeof then !== "function") {
      const delivery = Promise.resolve(deliveryResult("DELIVERED", { hostResult: hostReturn }));
      return Object.freeze({
        observationCreated: true,
        observation,
        deliveryStatus: "DELIVERED",
        delivery
      });
    }

    // Invoke the captured method instead of passing the original object
    // through Promise.resolve(), so its then accessor is not re-read.
    const hostDelivery = new Promise((resolve, reject) => {
      try {
        Reflect.apply(then, hostReturn, [resolve, reject]);
      } catch (error) {
        reject(error);
      }
    });
    const delivery = hostDelivery.then(
      hostResult => deliveryResult("DELIVERED", { hostResult }),
      error => deliveryResult("FAILED", { code: "HOST_CALLBACK_REJECTED", error })
    );
    return Object.freeze({
      observationCreated: true,
      observation,
      deliveryStatus: "PENDING",
      delivery
    });
  }

  cancel(reason = "cancelled") {
    const active = this.#active;
    if (!active) return noObservation("NO_ACTIVE_GESTURE");
    return this.end({
      pointerId: active.pointerId,
      reason,
      clientObservedAtMs: null
    });
  }
}
