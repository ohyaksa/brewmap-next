/**
 * BrewMotion Optional WebAudio Engine — layered brew soundscape.
 * User-enabled procedural audio. Renderer-owned only; never changes BrewSession/Timer Core.
 */
import { AudioSourceRegistry } from "./renderer-runtime.mjs";

const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));

export class BrewMotionAudioEngine {
  #AudioContextClass; #context=null; #registry=null; #enabled=false; #disposed=false;
  #brownBuffer=null; #pinkBuffer=null;
  #brownSource=null; #pinkSource=null;
  #brownFilter=null; #pinkFilter=null;
  #brownGain=null; #pinkGain=null;
  #brownPan=null; #pinkPan=null;
  #lastDripMs=0; #lastDripLevel=0;

  constructor({AudioContextClass=globalThis.AudioContext||globalThis.webkitAudioContext}={}) {
    this.#AudioContextClass=AudioContextClass;
  }
  get enabled(){return this.#enabled;}
  get available(){return typeof this.#AudioContextClass==="function";}
  get activeSourceCount(){return this.#registry?.size||0;}

  enable() {
    if(this.#disposed) throw new Error("Audio engine is disposed");
    if(!this.available) throw new Error("Web Audio API is unavailable");
    if(this.#enabled)return false;
    if(!this.#context){
      this.#context=new this.#AudioContextClass();
      this.#registry=new AudioSourceRegistry(this.#context);
      this.#brownBuffer=this.#createNoiseBuffer("brown");
      this.#pinkBuffer=this.#createNoiseBuffer("pink");
    }
    this.#enabled=true;
    this.#startSoundscape();
    this.playBeep(880,0.08,0.045);
    return true;
  }

  disable(){
    if(!this.#enabled&&!this.#registry?.size)return false;
    this.#enabled=false;
    this.stopSources();
    return true;
  }

  stopSources(){
    if(!this.#registry?.size&&!this.#brownSource&&!this.#pinkSource)return false;
    this.#registry?.stopAll({fadeSeconds:0.035});
    this.#disconnectSoundscape();
    return true;
  }

  update({
    isPouring=false,isRunning=false,flowRate=6.5,dropHeightCm=4,
    activeDrip=false,nowMs=0,pourPositionX=0,serverLevel=0,
    bloomIntensity=0
  }={}) {
    if(!this.#enabled||!this.#context)return;
    if(this.#context.state==="suspended"){
      try{const resume=this.#context.resume?.();resume?.catch?.(()=>{});}catch{}
    }
    const now=this.#context.currentTime;
    const flow=clamp(flowRate/12,0,1.5);
    const height=clamp(dropHeightCm/12,0,1);
    const x=clamp(pourPositionX,-1,1);
    const level=clamp(serverLevel,0,1);
    const bloom=clamp(bloomIntensity,0,1);
    if(this.#brownGain&&this.#pinkGain){
      const active=isPouring&&isRunning;
      const brownTarget=active?0.018+flow*0.035+height*0.012:0.0001;
      const pinkTarget=active?0.008+flow*0.025+height*0.018:0.0001;
      this.#brownGain.gain.setTargetAtTime(Math.min(0.085,brownTarget),now,0.075);
      this.#pinkGain.gain.setTargetAtTime(Math.min(0.065,pinkTarget),now,0.055);
      this.#brownFilter.frequency.setTargetAtTime(active?Math.min(620,180+flow*155):230,now,0.09);
      this.#pinkFilter.frequency.setTargetAtTime(active?Math.min(2100,720+height*540+flow*260):1050,now,0.07);
      this.#brownPan?.pan?.setTargetAtTime(x*0.82,now,0.08);
      this.#pinkPan?.pan?.setTargetAtTime(x*0.95,now,0.06);
    }
    if(activeDrip&&isRunning){
      const interval=isPouring?135:220;
      const levelFactor=0.72+level*0.55;
      if(nowMs-this.#lastDripMs>interval+Math.random()*90){
        this.#lastDripMs=nowMs;
        this.#triggerDroplet(levelFactor);
      }
    }
    if(bloom>0.02&&isRunning&&nowMs-this.#lastDripLevel>520){
      this.#lastDripLevel=nowMs;
      if(Math.random()<bloom*0.55)this.#triggerBubble(bloom);
    }
  }

  playBeep(frequency=880,duration=0.09,gainValue=0.06){
    if(!this.#enabled||!this.#context)return false;
    try{
      const osc=this.#context.createOscillator(),gain=this.#context.createGain(),now=this.#context.currentTime;
      osc.type="sine";osc.frequency.setValueAtTime(frequency,now);
      gain.gain.setValueAtTime(gainValue,now);
      gain.gain.exponentialRampToValueAtTime(0.001,now+duration);
      osc.connect(gain);gain.connect(this.#context.destination);
      this.#registry.register(osc,gain);osc.start(now);osc.stop(now+duration);
      return true;
    }catch{return false;}
  }

  dispose(){
    if(this.#disposed)return false;
    this.disable();this.#disconnectSoundscape();this.#disposed=true;
    // Shared AudioContext lifetime is owned by the application, not the Renderer.
    return true;
  }

  #createNoiseBuffer(kind){
    const length=this.#context.sampleRate*2;
    const buffer=this.#context.createBuffer(1,length,this.#context.sampleRate);
    const out=buffer.getChannelData(0);
    let brown=0,pinkB0=0,pinkB1=0,pinkB2=0;
    for(let i=0;i<length;i++){
      const white=Math.random()*2-1;
      brown=(brown+0.02*white)/1.02;
      pinkB0=0.99765*pinkB0+white*0.099046;
      pinkB1=0.963*pinkB1+white*0.2965164;
      pinkB2=0.57*pinkB2+white*1.0526913;
      const pink=(pinkB0+pinkB1+pinkB2+white*0.1848)*0.11;
      out[i]=kind==="brown"?brown*3.2:pink;
    }
    return buffer;
  }

  #startSoundscape(){
    if(!this.#context||this.#brownSource)return;
    const makeLayer=(buffer,filterType,frequency,q,panValue)=>{
      const source=this.#context.createBufferSource();
      const filter=this.#context.createBiquadFilter();
      const gain=this.#context.createGain();
      const panner=this.#context.createStereoPanner?.()||null;
      source.buffer=buffer;source.loop=true;
      filter.type=filterType;filter.frequency.value=frequency;filter.Q.value=q;
      gain.gain.value=0.0001;
      if(panner){panner.pan.value=panValue;source.connect(filter);filter.connect(gain);gain.connect(panner);panner.connect(this.#context.destination);}
      else{source.connect(filter);filter.connect(gain);gain.connect(this.#context.destination);}
      this.#registry.register(source,gain,{persistent:true});source.start();
      return {source,filter,gain,panner};
    };
    const brown=makeLayer(this.#brownBuffer,"lowpass",260,0.7,0);
    const pink=makeLayer(this.#pinkBuffer,"bandpass",980,0.85,0);
    this.#brownSource=brown.source;this.#brownFilter=brown.filter;this.#brownGain=brown.gain;this.#brownPan=brown.panner;
    this.#pinkSource=pink.source;this.#pinkFilter=pink.filter;this.#pinkGain=pink.gain;this.#pinkPan=pink.panner;
  }

  #triggerDroplet(levelFactor=1){
    if(!this.#context||!this.#registry)return;
    try{
      const osc=this.#context.createOscillator(),gain=this.#context.createGain();
      const base=580+Math.random()*280,now=this.#context.currentTime;
      const resonance=1+clamp(levelFactor,0.5,1.35)*0.12;
      osc.type="sine";osc.frequency.setValueAtTime(base*resonance,now);
      osc.frequency.exponentialRampToValueAtTime(base*1.65*resonance,now+0.045);
      gain.gain.setValueAtTime(0.014*levelFactor,now);
      gain.gain.exponentialRampToValueAtTime(0.0004,now+0.065);
      osc.connect(gain);gain.connect(this.#context.destination);
      this.#registry.register(osc,gain);osc.start(now);osc.stop(now+0.067);
    }catch{}
  }

  #triggerBubble(intensity){
    if(!this.#context||!this.#registry)return;
    try{
      const osc=this.#context.createOscillator(),gain=this.#context.createGain();
      const now=this.#context.currentTime,base=190+Math.random()*95;
      osc.type="sine";osc.frequency.setValueAtTime(base,now);
      osc.frequency.exponentialRampToValueAtTime(base*1.9,now+0.075);
      gain.gain.setValueAtTime(0.002+intensity*0.006,now);
      gain.gain.exponentialRampToValueAtTime(0.0002,now+0.09);
      osc.connect(gain);gain.connect(this.#context.destination);
      this.#registry.register(osc,gain);osc.start(now);osc.stop(now+0.095);
    }catch{}
  }

  #disconnectSoundscape(){
    for(const node of [this.#brownSource,this.#brownFilter,this.#brownGain,this.#brownPan,
      this.#pinkSource,this.#pinkFilter,this.#pinkGain,this.#pinkPan]){
      try{node?.disconnect?.();}catch{}
    }
    this.#brownSource=this.#brownFilter=this.#brownGain=this.#brownPan=null;
    this.#pinkSource=this.#pinkFilter=this.#pinkGain=this.#pinkPan=null;
  }
}
