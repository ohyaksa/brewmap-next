/**
 * BrewMotion WebGL Mesh Uploader
 * Converts CPU geometry data to explicitly owned GPU buffers.
 */
import { createOwnedBuffer, isWebGLContextLost } from "./renderer-runtime.mjs";

export function uploadMeshData(gl, cpuMesh) {
  if (!cpuMesh || !(cpuMesh.data instanceof Float32Array)) throw new TypeError("cpuMesh.data must be Float32Array");
  if (!Number.isInteger(cpuMesh.vertexCount) || cpuMesh.vertexCount < 0) throw new TypeError("vertexCount must be a non-negative integer");
  const strideFloats = cpuMesh.strideFloats ?? 10;
  if (strideFloats !== 10 || cpuMesh.data.length !== cpuMesh.vertexCount * strideFloats) {
    throw new RangeError("CPU mesh data does not match the 10-float vertex contract");
  }
  if (cpuMesh.vertexCount === 0) {
    return { vertexCount: 0, buffer: null, strideBytes: 40, byteLength: 0, owned: true, release() {} };
  }
  const buffer = createOwnedBuffer(gl, gl.ARRAY_BUFFER, cpuMesh.data, gl.STATIC_DRAW);
  let released = false;
  return {
    vertexCount: cpuMesh.vertexCount,
    buffer,
    strideBytes: 40,
    byteLength: cpuMesh.data.byteLength,
    owned: true,
    release() {
      if (released) return false;
      released = true;
      if (!isWebGLContextLost(gl)) gl.deleteBuffer(buffer);
      return true;
    }
  };
}

export function combineCpuMeshes(meshes) {
  if (!Array.isArray(meshes)) throw new TypeError("meshes must be an array");
  const valid = meshes.filter(mesh => mesh && mesh.vertexCount > 0);
  for (const mesh of valid) {
    if (!(mesh.data instanceof Float32Array) || mesh.data.length !== mesh.vertexCount * 10) {
      throw new RangeError("Each CPU mesh must follow the 10-float vertex contract");
    }
  }
  const totalFloats = valid.reduce((sum, mesh) => sum + mesh.data.length, 0);
  const data = new Float32Array(totalFloats);
  let offset = 0;
  for (const mesh of valid) {
    data.set(mesh.data, offset);
    offset += mesh.data.length;
  }
  return { vertexCount: totalFloats / 10, strideFloats: 10, data };
}

/**
 * Upload the replacement first. If allocation/upload fails, source buffers remain untouched.
 * After output success, only explicitly owned sources are released.
 */
export function combineGpuMeshesOutputFirst(gl, sources) {
  if (!Array.isArray(sources)) throw new TypeError("sources must be an array");
  const cpu = combineCpuMeshes(sources);
  const output = uploadMeshData(gl, cpu);
  const released = new Set();
  const releaseErrors = [];
  for (const source of sources) {
    if (!source || source.owned !== true || typeof source.release !== "function" || released.has(source)) continue;
    released.add(source);
    try { source.release(); } catch (error) { releaseErrors.push(error); }
  }
  output.releaseErrors = releaseErrors;
  return output;
}

export class MeshOwner {
  #meshes = new Set();
  #disposed = false;

  own(mesh) {
    if (this.#disposed) throw new Error("MeshOwner is disposed");
    if (!mesh || mesh.owned !== true || typeof mesh.release !== "function") {
      throw new TypeError("MeshOwner accepts only explicitly owned meshes");
    }
    this.#meshes.add(mesh);
    return mesh;
  }

  release(mesh) {
    if (!this.#meshes.has(mesh)) return false;
    this.#meshes.delete(mesh);
    mesh.release();
    return true;
  }

  dispose() {
    if (this.#disposed) return [];
    this.#disposed = true;
    const errors = [];
    for (const mesh of [...this.#meshes]) {
      try { mesh.release(); } catch (error) { errors.push(error); }
    }
    this.#meshes.clear();
    return errors;
  }

  get size() { return this.#meshes.size; }
}
