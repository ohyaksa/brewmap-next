/**
 * BrewMotion Optional WebAudio Engine
 * User-enabled procedural ASMR. Never closes AudioContext or changes BrewSession/Timer Core.
 */
import { AudioSourceRegistry } from "./renderer-runtime.mjs";

export class BrewMotionAudioEngine {
  #AudioContextClass; #context=null; #registry=null; #enabled=false; #noiseBuffer=null;
  #loopSource=null; #loopFilter=null; #loopGain=null; #lastDripMs=0; #disposed=false;

  constructor({AudioContextClass=globalThis.AudioContext||globalThis.webkitAudioContext}={}) {
    this.#AudioContextClass=AudioContextClass;
  }
  get enabled(){return this.#enabled;}
  get available(){return typeof this.#AudioContextClass==="function";}
  get activeSourceCount(){return this.#registry?.size||0;}

  enable() {
    if(this.#disposed) throw new Error("Audio engine is disposed");
    if(!this.available) throw new Error("Web Audio API is unavailable");
    if(this.#enabled) return false;
    if(!this.#context) {
      this.#context=new this.#AudioContextClass();
      this.#registry=new AudioSourceRegistry(this.#context);
      this.#noiseBuffer=this.#createNoiseBuffer();
    }
    this.#enabled=true;
    this.#startLoop();
    this.playBeep(880,0.08,0.055);
    return true;
  }

  disable() {
    if(!this.#enabled&&!this.#registry?.size)return false;
    this.#enabled=false;
    this.stopSources();
    return true;
  }

  stopSources() {
    if(!this.#registry?.size&&!this.#loopSource)return false;
    this.#registry?.stopAll({fadeSeconds:0.025});
    this.#disconnectLoop();
    return true;
  }

  update({isPouring=false,isRunning=false,flowRate=6.5,dropHeightCm=4,activeDrip=false,nowMs=0}={}) {
    if(!this.#enabled||!this.#context)return;
    if(this.#context.state==="suspended") {
      try { const resume=this.#context.resume?.(); resume?.catch?.(()=>{}); } catch {}
    }
    const now=this.#context.currentTime;
    if(this.#loopFilter&&this.#loopGain) {
      if(isPouring&&isRunning) {
        const frequency=Math.min(1650,Math.max(480,520+dropHeightCm*75+flowRate*22));
        const gain=Math.min(0.14,Math.max(0.025,(flowRate/12)*0.09+(dropHeightCm/10)*0.03));
        this.#loopFilter.frequency.setTargetAtTime(frequency,now,0.06);
        this.#loopGain.gain.setTargetAtTime(gain,now,0.06);
      } else {
        this.#loopGain.gain.setTargetAtTime(0.0001,now,0.06);
      }
    }
    if(activeDrip&&isRunning) {
      const interval=isPouring?135:220;
      // Match the 1.95 procedural droplet cadence, including its natural timing variation.
      if(nowMs-this.#lastDripMs>interval+Math.random()*90) {
        this.#lastDripMs=nowMs;
        this.#triggerDroplet();
      }
    }
  }

  playBeep(frequency=880,duration=0.09,gainValue=0.08) {
    if(!this.#enabled||!this.#context)return false;
    try {
      const oscillator=this.#context.createOscillator(),gain=this.#context.createGain();
      const now=this.#context.currentTime;
      oscillator.type="sine";
      oscillator.frequency.setValueAtTime(frequency,now);
      gain.gain.setValueAtTime(gainValue,now);
      gain.gain.exponentialRampToValueAtTime(0.001,now+duration);
      oscillator.connect(gain);gain.connect(this.#context.destination);
      this.#registry.register(oscillator,gain);
      oscillator.start(now);oscillator.stop(now+duration);
      return true;
    } catch { return false; }
  }

  dispose() {
    if(this.#disposed)return false;
    this.disable();
    this.#disconnectLoop();
    this.#disposed=true;
    // The context remains open by design; Renderer Safe-Stop must not close shared audio state.
    return true;
  }

  #createNoiseBuffer() {
    const length=this.#context.sampleRate*2;
    const buffer=this.#context.createBuffer(1,length,this.#context.sampleRate);
    const output=buffer.getChannelData(0);
    let b0=0,b1=0,b2=0;
    for(let i=0;i<length;i++) {
      const white=Math.random()*2-1;
      b0=0.997*b0+white*0.029;b1=0.985*b1+white*0.032;b2=0.95*b2+white*0.048;
      output[i]=(b0+b1+b2+white*0.18)*0.35;
    }
    return buffer;
  }

  #startLoop() {
    if(!this.#context||this.#loopSource)return;
    const source=this.#context.createBufferSource();
    const filter=this.#context.createBiquadFilter();
    const gain=this.#context.createGain();
    source.buffer=this.#noiseBuffer;source.loop=true;
    filter.type="bandpass";filter.frequency.value=780;filter.Q.value=1.8;
    gain.gain.value=0.0001;
    source.connect(filter);filter.connect(gain);gain.connect(this.#context.destination);
    this.#registry.register(source,gain,{persistent:true});
    source.start();
    this.#loopSource=source;this.#loopFilter=filter;this.#loopGain=gain;
  }

  #triggerDroplet() {
    if(!this.#context||!this.#registry)return;
    try {
      const oscillator=this.#context.createOscillator(),gain=this.#context.createGain();
      const base=580+Math.random()*280,now=this.#context.currentTime;
      oscillator.type="sine";
      oscillator.frequency.setValueAtTime(base,now);
      oscillator.frequency.exponentialRampToValueAtTime(base*1.65,now+0.045);
      gain.gain.setValueAtTime(0.018,now);
      gain.gain.exponentialRampToValueAtTime(0.0005,now+0.05);
      oscillator.connect(gain);gain.connect(this.#context.destination);
      this.#registry.register(oscillator,gain);
      oscillator.start(now);oscillator.stop(now+0.052);
    } catch {}
  }

  #disconnectLoop() {
    for(const node of [this.#loopSource,this.#loopFilter,this.#loopGain]) {
      try { node?.disconnect?.(); } catch {}
    }
    this.#loopSource=null;this.#loopFilter=null;this.#loopGain=null;
  }
}
