/**
 * BrewMotion Renderer Host
 * Browser lifecycle adapter. It schedules visual frames only; it is not a brew timer.
 */
import { RendererSafeStop, isWebGLContextLost, observeWebGLContext } from "./renderer-runtime.mjs";
import { createImmutableRendererView } from "./renderer-view.mjs";

export class RendererHost {
  #canvas; #gl; #renderFrame; #getFrameState; #requestFrame; #cancelFrame; #ResizeObserver;
  #observer = null; #detachContextLoss = null; #safeStop; #running = false; #rafId = 0;
  #lastTimestamp = null; #width = 0; #height = 0; #pixelRatioCap; #onStatus; #visibilityTarget; #onVisibilityChange;
  #viewCache = new WeakMap(); #renderSamples=[]; #lastRenderMs=0; #averageRenderMs=0; #p95RenderMs=0; #fps=0; #fpsWindowStart=null; #fpsWindowFrames=0; #lastFrameIntervalMs=0;

  constructor({
    canvas, renderFrame, getFrameState = () => null,
    detachInputs = () => {}, stopAudio = () => {}, disposeTransient = () => {},
    requestFrame = globalThis.requestAnimationFrame?.bind(globalThis),
    cancelFrame = globalThis.cancelAnimationFrame?.bind(globalThis),
    ResizeObserverClass = globalThis.ResizeObserver, visibilityTarget = globalThis.document, pixelRatioCap = 2, onStatus = () => {}
  }) {
    if (!canvas || typeof canvas.getContext !== "function") throw new TypeError("A canvas element is required");
    if (typeof renderFrame !== "function") throw new TypeError("renderFrame callback is required");
    if (typeof requestFrame !== "function" || typeof cancelFrame !== "function") throw new Error("Animation frame APIs are unavailable");
    if (typeof getFrameState !== "function") throw new TypeError("getFrameState must be a function");
    if (!Number.isFinite(pixelRatioCap) || pixelRatioCap < 1) throw new RangeError("pixelRatioCap must be >= 1");
    this.#canvas = canvas; this.#renderFrame = renderFrame; this.#getFrameState = getFrameState;
    this.#requestFrame = requestFrame; this.#cancelFrame = cancelFrame; this.#ResizeObserver = ResizeObserverClass;
    this.#pixelRatioCap = pixelRatioCap; this.#onStatus = onStatus;
    this.#visibilityTarget=visibilityTarget;
    this.#onVisibilityChange=()=>this.#handleVisibilityChange();
    const gl = canvas.getContext("webgl", { alpha: true, antialias: true, preserveDrawingBuffer: false });
    if (!gl) throw new Error("WebGL is unavailable");
    this.#gl = gl;
    this.#safeStop = new RendererSafeStop({
      cancelFrame: id => this.#cancelFrame(id),
      detachInputs: () => { try { this.#detachObservers(); } finally { detachInputs(); } },
      stopAudio,
      disposeTransient,
      notifyUi: (reason, cleanupErrors) => this.#onStatus({ status: "stopped", reason, cleanupErrors })
    });
    this.#detachContextLoss = observeWebGLContext(canvas, gl, reason => this.stop(reason));
    this.#visibilityTarget?.addEventListener?.("visibilitychange",this.#onVisibilityChange);
    this.#installResizeObserver(); this.resize();
    this.#onStatus({ status: "ready", width: this.#width, height: this.#height });
  }

  get gl() { return this.#gl; }
  get running() { return this.#running; }
  get stopped() { return this.#safeStop.stopped; }
  get performanceSnapshot() {
    return Object.freeze({fps:this.#fps,lastRenderMs:this.#lastRenderMs,averageRenderMs:this.#averageRenderMs,p95RenderMs:this.#p95RenderMs,lastFrameIntervalMs:this.#lastFrameIntervalMs,sampleCount:this.#renderSamples.length});
  }

  start() {
    if (this.#safeStop.stopped) throw new Error("A stopped RendererHost cannot be restarted");
    if (isWebGLContextLost(this.#gl)) return this.stop("webgl-context-unavailable");
    if (this.#running) return false;
    this.#running = true; this.#lastTimestamp = null; this.#schedule();
    this.#onStatus({ status: "running" }); return true;
  }

  requestRender() {
    if (this.#safeStop.stopped) return false;
    if (!this.#running) { this.#running = true; this.#lastTimestamp = null; this.#schedule(); }
    return true;
  }

  resize() {
    if (this.#safeStop.stopped || isWebGLContextLost(this.#gl)) return false;
    const rect = this.#canvas.getBoundingClientRect?.();
    const cssWidth = Math.max(1, Math.floor(rect?.width || this.#canvas.clientWidth || 1));
    const cssHeight = Math.max(1, Math.floor(rect?.height || this.#canvas.clientHeight || 1));
    const dpr = Math.min(this.#pixelRatioCap, Math.max(1, globalThis.devicePixelRatio || 1));
    const width = Math.max(1, Math.floor(cssWidth * dpr)), height = Math.max(1, Math.floor(cssHeight * dpr));
    if (this.#canvas.width !== width || this.#canvas.height !== height) {
      this.#canvas.width = width; this.#canvas.height = height; this.#gl.viewport(0, 0, width, height);
    }
    this.#width = width; this.#height = height;
    this.#onStatus({ status: this.#running ? "running" : "ready", width, height });
    return true;
  }

  stop(reason = "host-stop") {
    if (this.#safeStop.stopped) return false;
    this.#running = false; this.#safeStop.stop(reason); return true;
  }

  #installResizeObserver() {
    if (typeof this.#ResizeObserver !== "function") return;
    this.#observer = new this.#ResizeObserver(() => { if (this.resize()) this.requestRender(); });
    this.#observer.observe(this.#canvas);
  }
  #detachObservers() {
    this.#observer?.disconnect(); this.#observer = null;
    this.#detachContextLoss?.(); this.#detachContextLoss = null;
    this.#visibilityTarget?.removeEventListener?.("visibilitychange",this.#onVisibilityChange);
  }
  #recordPerformance(timestamp,renderMs) {
    const value=Math.max(0,Number.isFinite(renderMs)?renderMs:0);
    this.#lastRenderMs=value;
    this.#renderSamples.push(value);
    if(this.#renderSamples.length>120)this.#renderSamples.shift();
    const sorted=[...this.#renderSamples].sort((a,b)=>a-b);
    this.#averageRenderMs=sorted.reduce((sum,n)=>sum+n,0)/sorted.length;
    this.#p95RenderMs=sorted[Math.min(sorted.length-1,Math.floor(sorted.length*0.95))];
    if(this.#fpsWindowStart===null){this.#fpsWindowStart=timestamp;this.#fpsWindowFrames=1;}
    else {
      this.#fpsWindowFrames++;
      const elapsed=timestamp-this.#fpsWindowStart;
      if(elapsed>=1000){this.#fps=this.#fpsWindowFrames*1000/elapsed;this.#fpsWindowStart=timestamp;this.#fpsWindowFrames=0;}
    }
  }

  #handleVisibilityChange() {
    if(this.#safeStop.stopped)return;
    if(this.#visibilityTarget?.hidden===true) {
      if(this.#rafId) {
        const id=this.#rafId;this.#rafId=0;
        try{this.#cancelFrame(id);}finally{this.#safeStop.setAnimationFrame(0);}
      }
      this.#lastTimestamp=null;
      this.#fpsWindowStart=null;this.#fpsWindowFrames=0;this.#fps=0;this.#lastFrameIntervalMs=0;
      return;
    }
    if(this.#running){this.#lastTimestamp=null;this.#schedule();}
  }

  #schedule() {
    if (!this.#running || this.#safeStop.stopped || this.#rafId || this.#visibilityTarget?.hidden===true) return;
    this.#rafId = this.#requestFrame(timestamp => this.#frame(timestamp));
    this.#safeStop.setAnimationFrame(this.#rafId);
  }
  #frame(timestamp) {
    this.#rafId = 0;
    if (!this.#running || this.#safeStop.stopped) return;
    if (this.#visibilityTarget?.hidden===true) { this.#lastTimestamp=null; return; }
    if (isWebGLContextLost(this.#gl)) return this.stop("webgl-context-lost");
    const previous = this.#lastTimestamp; this.#lastTimestamp = timestamp;
    this.#lastFrameIntervalMs=previous==null?0:Math.max(0,timestamp-previous);
    const deltaSeconds = previous == null ? 0 : Math.min(0.1, Math.max(0, (timestamp - previous) / 1000));
    const renderStartedAt=globalThis.performance?.now?.()??Date.now();
    try {
      const sourceView = this.#getFrameState();
      let frameState = sourceView;
      if (sourceView !== null) {
        if (typeof sourceView !== "object" || Array.isArray(sourceView)) throw new TypeError("Host frame view must be a plain object or null");
        frameState = this.#viewCache.get(sourceView);
        if (!frameState) {
          frameState = createImmutableRendererView(sourceView);
          this.#viewCache.set(sourceView, frameState);
        }
      }
      this.#renderFrame({ gl: this.#gl, width: this.#width, height: this.#height, timestampMs: timestamp, deltaSeconds, frameState });
      this.#recordPerformance(timestamp,(globalThis.performance?.now?.()??Date.now())-renderStartedAt);
    } catch (error) {
      this.#recordPerformance(timestamp,(globalThis.performance?.now?.()??Date.now())-renderStartedAt);
      this.#running = false; this.stop("render-frame-error");
      this.#onStatus({ status: "error", error }); return;
    }
    if (this.#running) this.#schedule();
  }
}
