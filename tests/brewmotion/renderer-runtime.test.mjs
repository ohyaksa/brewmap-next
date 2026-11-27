import test from "node:test";
import assert from "node:assert/strict";
import {
  ResourceScope, createOwnedBuffer, combineMeshesOutputFirst,
  RendererSafeStop, AudioSourceRegistry, observeWebGLContext,
  compileShader, linkProgram
} from "../../public/brewmotion/renderer-runtime.mjs";

test("ResourceScope disposes in reverse order and remains idempotent", () => {
  const calls = [];
  const scope = new ResourceScope();
  scope.defer(() => calls.push("first"));
  scope.defer(() => calls.push("second"));
  assert.deepEqual(scope.dispose(), []);
  assert.deepEqual(calls, ["second", "first"]);
  assert.deepEqual(scope.dispose(), []);
  assert.throws(() => scope.defer(() => {}), /already closed/);
});

test("ResourceScope continues cleanup after a disposer throws", () => {
  const calls = [];
  const scope = new ResourceScope();
  scope.defer(() => calls.push("a"));
  scope.defer(() => { throw new Error("cleanup"); });
  scope.defer(() => calls.push("c"));
  const errors = scope.dispose();
  assert.deepEqual(calls, ["c", "a"]);
  assert.equal(errors.length, 1);
});

test("createOwnedBuffer deletes failed candidate while context is healthy", () => {
  const calls = [];
  const gl = {
    NO_ERROR: 0, STATIC_DRAW: 1,
    isContextLost: () => false, getError: () => 0,
    createBuffer: () => ({ id: 1 }),
    bindBuffer: () => calls.push("bind"),
    bufferData: () => { calls.push("upload"); throw new Error("upload failed"); },
    deleteBuffer: () => calls.push("delete")
  };
  assert.throws(() => createOwnedBuffer(gl, 1, new Float32Array([1])), /upload failed/);
  assert.deepEqual(calls, ["bind", "upload", "delete"]);
});

test("createOwnedBuffer rejects null allocation", () => {
  const gl = { NO_ERROR: 0, STATIC_DRAW: 1, isContextLost: () => false, getError: () => 0, createBuffer: () => null };
  assert.throws(() => createOwnedBuffer(gl, 1, []), /returned null/);
});

test("combineMeshesOutputFirst preserves source on output failure", () => {
  let released = 0;
  assert.throws(() => combineMeshesOutputFirst({
    sources: [{ owned: true, release: () => { released += 1; } }],
    buildCpuMesh: () => ({ vertices: [] }),
    uploadMesh: () => { throw new Error("upload failure"); }
  }), /upload failure/);
  assert.equal(released, 0);
});

test("combineMeshesOutputFirst releases only owned sources after successful upload", () => {
  const calls = [];
  const output = combineMeshesOutputFirst({
    sources: [
      { owned: true, release: () => calls.push("owned") },
      { owned: false, release: () => calls.push("borrowed") }
    ],
    buildCpuMesh: () => ({ vertices: [] }),
    uploadMesh: () => { calls.push("upload"); return { id: "output" }; }
  });
  assert.equal(output.id, "output");
  assert.deepEqual(calls, ["upload", "owned"]);
});

test("RendererSafeStop latches first and continues all cleanup despite failures", () => {
  const calls = [];
  const stop = new RendererSafeStop({
    cancelFrame: () => calls.push("raf"),
    detachInputs: () => { calls.push("inputs"); throw new Error("input"); },
    stopAudio: () => calls.push("audio"),
    disposeTransient: () => calls.push("transient"),
    notifyUi: () => { calls.push("ui"); throw new Error("ui"); }
  });
  stop.setAnimationFrame(9);
  assert.equal(stop.stop("fault"), true);
  assert.equal(stop.stop("again"), false);
  assert.equal(stop.allowsMutation(), false);
  assert.deepEqual(calls, ["raf", "inputs", "audio", "transient", "ui"]);
  assert.equal(stop.lastCleanupErrors.length,2);
  assert.match(stop.lastCleanupErrors[0].message,/input/);
});

test("AudioSourceRegistry stops source/gain pairs without closing AudioContext", () => {
  const calls = [];
  const context = { currentTime: 3 };
  const registry = new AudioSourceRegistry(context);
  const source = { stop: (when) => calls.push(["stop", when]), addEventListener: () => {} };
  const gainNode = { gain: { setTargetAtTime: (value, when) => calls.push(["gain", value, when]) } };
  registry.register(source, gainNode, { persistent: true });
  assert.equal(registry.size, 1);
  registry.stopAll({ fadeSeconds: 0.03 });
  assert.equal(registry.size, 0);
  assert.deepEqual(calls, [["gain", 0, 3], ["stop", 3.03]]);
  assert.equal(typeof context.close, "undefined");
});

test("observeWebGLContext stops Renderer on context loss and detaches listener", () => {
  const listeners = new Map();
  const calls = [];
  const canvas = {
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: (name) => listeners.delete(name)
  };
  const detach = observeWebGLContext(canvas, {}, (reason) => calls.push(reason));
  listeners.get("webglcontextlost")();
  detach();
  assert.deepEqual(calls, ["webgl-context-lost"]);
  assert.equal(listeners.size, 0);
});

test("compileShader rejects failed compilation and deletes candidate", () => {
  const calls = [];
  const gl = {
    COMPILE_STATUS: 1, NO_ERROR: 0,
    isContextLost: () => false, getError: () => 0,
    createShader: () => ({}), shaderSource: () => {}, compileShader: () => {},
    getShaderParameter: () => false, getShaderInfoLog: () => "compile error",
    deleteShader: () => calls.push("delete")
  };
  assert.throws(() => compileShader(gl, 1, "void main(){}"), /compile error/);
  assert.deepEqual(calls, ["delete"]);
});

test("linkProgram rejects failed link and deletes candidate", () => {
  const calls = [];
  const gl = {
    LINK_STATUS: 1, NO_ERROR: 0,
    isContextLost: () => false, getError: () => 0,
    createProgram: () => ({}), attachShader: () => {}, linkProgram: () => {},
    getProgramParameter: () => false, getProgramInfoLog: () => "link error",
    deleteProgram: () => calls.push("delete")
  };
  assert.throws(() => linkProgram(gl, {}, {}), /link error/);
  assert.deepEqual(calls, ["delete"]);
});
