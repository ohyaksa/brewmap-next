/**
 * BrewMotion Renderer Runtime Foundation
 * Internal module for BrewMap Next. Renderer-only ownership; never mutates BrewSession/Timer Core.
 * No persistence, Firebase, recipe, or lifecycle semantics are defined here.
 */

export class ResourceScope {
  #entries = [];
  #closed = false;
  get closed() { return this.#closed; }

  own(resource, disposer) {
    if (this.#closed) throw new Error("ResourceScope is already closed");
    if (resource == null) throw new TypeError("Cannot own a null resource");
    if (typeof disposer !== "function") throw new TypeError("A disposer is required");
    this.#entries.push(() => disposer(resource));
    return resource;
  }

  defer(disposer) {
    if (this.#closed) throw new Error("ResourceScope is already closed");
    if (typeof disposer !== "function") throw new TypeError("A disposer is required");
    this.#entries.push(disposer);
  }

  dispose() {
    if (this.#closed) return [];
    this.#closed = true;
    const errors = [];
    for (let i = this.#entries.length - 1; i >= 0; i -= 1) {
      try { this.#entries[i](); } catch (error) { errors.push(error); }
    }
    this.#entries.length = 0;
    return errors;
  }
}

export function isWebGLContextLost(gl) {
  try { return !gl || (typeof gl.isContextLost === "function" && gl.isContextLost()); }
  catch { return true; }
}

function assertGlHealthy(gl, operation) {
  if (isWebGLContextLost(gl)) throw new Error("WebGL context lost during " + operation);
  if (typeof gl.getError === "function") {
    const error = gl.getError();
    if (error !== gl.NO_ERROR) {
      throw new Error("WebGL error 0x" + Number(error).toString(16) + " during " + operation);
    }
  }
}

export function createOwnedBuffer(gl, target, data, usage = gl?.STATIC_DRAW) {
  if (!gl || typeof gl.createBuffer !== "function") throw new TypeError("A WebGL context is required");
  assertGlHealthy(gl, "buffer allocation preflight");
  const buffer = gl.createBuffer();
  if (!buffer) throw new Error("WebGL createBuffer returned null");
  let committed = false;
  try {
    gl.bindBuffer(target, buffer);
    gl.bufferData(target, data, usage);
    assertGlHealthy(gl, "buffer upload");
    committed = true;
    return buffer;
  } finally {
    if (!committed && !isWebGLContextLost(gl)) {
      try { gl.deleteBuffer(buffer); } catch { /* best-effort candidate cleanup */ }
    }
  }
}

/** Build and upload a replacement before releasing any source mesh. */
export function combineMeshesOutputFirst({ sources, buildCpuMesh, uploadMesh }) {
  if (!Array.isArray(sources) || typeof buildCpuMesh !== "function" || typeof uploadMesh !== "function") {
    throw new TypeError("Invalid combineMeshes arguments");
  }
  const cpuMesh = buildCpuMesh(sources);
  if (cpuMesh == null) throw new Error("CPU mesh builder returned no output");
  const output = uploadMesh(cpuMesh);
  if (output == null) throw new Error("Output mesh upload did not produce a mesh");
  const released = new Set();
  for (const source of sources) {
    if (!source || source.owned !== true || typeof source.release !== "function") continue;
    if (released.has(source)) continue;
    released.add(source);
    source.release();
  }
  return output;
}

export class RendererSafeStop {
  #stopped = false;
  #rafId = 0;
  #cancelFrame;
  #detachInputs;
  #stopAudio;
  #disposeTransient;
  #notifyUi;
  #lastCleanupErrors = [];

  constructor({ cancelFrame, detachInputs, stopAudio, disposeTransient, notifyUi } = {}) {
    this.#cancelFrame = cancelFrame;
    this.#detachInputs = detachInputs;
    this.#stopAudio = stopAudio;
    this.#disposeTransient = disposeTransient;
    this.#notifyUi = notifyUi;
  }

  get stopped() { return this.#stopped; }
  get lastCleanupErrors() { return [...this.#lastCleanupErrors]; }
  setAnimationFrame(id) {
    if (this.#stopped) return false;
    this.#rafId = id || 0;
    return true;
  }
  allowsMutation() { return !this.#stopped; }

  stop(reason = "renderer-stop") {
    if (this.#stopped) return false;
    this.#stopped = true;
    const cleanupErrors = [];
    const runCore = (fn, ...args) => {
      if (typeof fn !== "function") return;
      try { fn(...args); } catch (error) { cleanupErrors.push(error); }
    };
    if (this.#rafId) runCore(this.#cancelFrame, this.#rafId);
    this.#rafId = 0;
    runCore(this.#detachInputs);
    runCore(this.#stopAudio);
    runCore(this.#disposeTransient);
    try { this.#notifyUi?.(reason, [...cleanupErrors]); } catch (error) { cleanupErrors.push(error); }
    this.#lastCleanupErrors = cleanupErrors;
    return true;
  }
}

export class AudioSourceRegistry {
  #context;
  #sources = new Map();

  constructor(audioContext) {
    if (!audioContext) throw new TypeError("AudioContext is required");
    this.#context = audioContext;
  }

  register(source, gainNode, { persistent = false } = {}) {
    if (!source || !gainNode) throw new TypeError("Both source and gain node are required");
    const entry = { source, gainNode, persistent, stopped: false };
    this.#sources.set(source, entry);
    source.addEventListener?.("ended", () => this.#sources.delete(source), { once: true });
    return () => this.#stopEntry(entry, 0);
  }

  stopAll({ fadeSeconds = 0.025 } = {}) {
    for (const entry of [...this.#sources.values()]) this.#stopEntry(entry, fadeSeconds);
  }
  get size() { return this.#sources.size; }

  #stopEntry(entry, fadeSeconds) {
    if (entry.stopped) return;
    entry.stopped = true;
    const now = Number.isFinite(this.#context.currentTime) ? this.#context.currentTime : 0;
    try {
      const gain = entry.gainNode.gain;
      if (gain && typeof gain.setTargetAtTime === "function") {
        gain.setTargetAtTime(0, now, Math.max(0.001, fadeSeconds / 3));
      } else if (gain) gain.value = 0;
    } catch { /* source stop still proceeds */ }
    try { entry.source.stop(now + Math.max(0, fadeSeconds)); } catch { /* already stopped */ }
    this.#sources.delete(entry.source);
  }
}

/** Context loss is terminal for this Renderer instance; no automatic restoration/restart. */
export function observeWebGLContext(canvas, gl, safeStop) {
  if (!canvas?.addEventListener || typeof safeStop !== "function") {
    throw new TypeError("Canvas and Safe-Stop callback are required");
  }
  const onLost = () => safeStop("webgl-context-lost");
  canvas.addEventListener("webglcontextlost", onLost, false);
  return () => canvas.removeEventListener("webglcontextlost", onLost, false);
}

export function compileShader(gl, type, source) {
  if (!gl || isWebGLContextLost(gl)) throw new Error("WebGL context is unavailable");
  const shader = gl.createShader(type);
  if (!shader) throw new Error("WebGL createShader returned null");
  try {
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    assertGlHealthy(gl, "shader compilation");
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) || "Shader compilation failed");
    }
    return shader;
  } catch (error) {
    if (!isWebGLContextLost(gl)) {
      try { gl.deleteShader(shader); } catch { /* best-effort */ }
    }
    throw error;
  }
}

export function linkProgram(gl, vertexShader, fragmentShader) {
  if (!gl || isWebGLContextLost(gl)) throw new Error("WebGL context is unavailable");
  const program = gl.createProgram();
  if (!program) throw new Error("WebGL createProgram returned null");
  try {
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    assertGlHealthy(gl, "program link");
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || "Program link failed");
    }
    return program;
  } catch (error) {
    if (!isWebGLContextLost(gl)) {
      try { gl.deleteProgram(program); } catch { /* best-effort */ }
    }
    throw error;
  }
}
