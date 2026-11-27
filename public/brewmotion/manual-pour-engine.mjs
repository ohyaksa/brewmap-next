/**
 * BrewMotion Manual Pour Practice Engine
 * Pure local practice/scoring state. Never writes BrewSession, BrewLog or persistence.
 */
import { eventDuration,targetFor } from "./pour-path.mjs";

const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
const finite=(v,fallback=0)=>Number.isFinite(v)?v:fallback;

export function calculatePracticeRecipeState(timeSec,events,flowMode="min") {
  let current=null,water=0,active=false,progress=0,elapsed=0,remaining=0;
  for(const event of events) {
    const duration=eventDuration(event,flowMode),end=event.start+duration;
    if(timeSec>=end)water+=event.water;
    else if(timeSec>=event.start) {
      current=event;active=true;elapsed=timeSec-event.start;
      progress=clamp(elapsed/duration,0,1);
      water+=event.water*progress;remaining=end-timeSec;
      break;
    } else break;
  }
  let next=null;
  for(const event of events){if(timeSec<event.start){next=event;break;}}
  return Object.freeze({current,water,active,progress,elapsed,remaining,next});
}

export class ManualPourPracticeEngine {
  #events;#totalWater;#flowMode;#manualWater=0;#manualPos=[0,0];#manualPouring=false;
  #flowRate=6.5;#dropHeightCm=4;#trail=[];#scoreSamples=0;#pathScoreSum=0;#flowScoreSum=0;

  constructor({events,totalWaterG,flowMode="min"}) {
    if(!Array.isArray(events)||events.length===0)throw new TypeError("At least one recipe event is required");
    if(!Number.isFinite(totalWaterG)||totalWaterG<=0)throw new RangeError("totalWaterG must be positive");
    const sorted=[...events].sort((a,b)=>a.start-b.start);
    for(const event of sorted) {
      if(!Number.isFinite(event.start)||event.start<0||!Number.isFinite(event.water)||event.water<=0)throw new TypeError("Recipe events require valid start and water values");
      eventDuration(event,flowMode);
    }
    this.#events=sorted;this.#totalWater=totalWaterG;this.#flowMode=flowMode;
  }

  setPointer(x,z) {
    let px=finite(x),pz=finite(z),r=Math.hypot(px,pz);
    if(r>0.355){px=px/r*0.355;pz=pz/r*0.355;}
    this.#manualPos=[px,pz];
  }
  setPouring(enabled){this.#manualPouring=enabled===true;}
  setFlowRate(value){this.#flowRate=clamp(finite(value,6.5),0.5,20);}
  setDropHeightCm(value){this.#dropHeightCm=clamp(finite(value,4),0,12);}

  advance({dt,elapsedSec,playing=true}={}) {
    if(playing!==true)return this.snapshot(elapsedSec);
    const delta=clamp(finite(dt),0,0.5),state=calculatePracticeRecipeState(Math.max(0,finite(elapsedSec)),this.#events,this.#flowMode);
    if(state.current&&state.active) {
      const ideal=targetFor(state.current,state.progress);
      const distanceError=Math.hypot(this.#manualPos[0]-ideal[0],this.#manualPos[1]-ideal[2]);
      if(this.#manualPouring) {
        this.#manualWater=Math.min(this.#totalWater*1.15,this.#manualWater+this.#flowRate*delta);
        this.#appendTrail();
        const pathScore=clamp(100-distanceError*215,15,100);
        const dropDiff=Math.abs(this.#dropHeightCm-(Number.isFinite(state.current.dropCm)?state.current.dropCm:4));
        const flowDiff=this.#flowRate<state.current.flowMin?state.current.flowMin-this.#flowRate:
          this.#flowRate>state.current.flowMax?this.#flowRate-state.current.flowMax:0;
        const flowScore=clamp(100-dropDiff*7-flowDiff*15,0,100);
        this.#scoreSamples++;
        this.#pathScoreSum+=pathScore;this.#flowScoreSum+=flowScore;
      }
    } else if(this.#manualPouring) {
      this.#manualWater=Math.min(this.#totalWater*1.15,this.#manualWater+this.#flowRate*delta);
      this.#appendTrail();this.#scoreSamples++;
      this.#pathScoreSum+=50;this.#flowScoreSum+=15;
    }
    return this.snapshot(elapsedSec);
  }

  scores() {
    if(this.#scoreSamples===0)return Object.freeze({path:100,flow:100,water:100,total:100});
    const path=Math.round(this.#pathScoreSum/this.#scoreSamples),flow=Math.round(this.#flowScoreSum/this.#scoreSamples);
    const waterError=Math.abs(this.#manualWater-this.#totalWater)/this.#totalWater;
    const water=Math.round(clamp(100-waterError*130,0,100));
    return Object.freeze({path,flow,water,total:Math.round(path*0.45+flow*0.35+water*0.20)});
  }

  snapshot(elapsedSec=0) {
    const recipe=calculatePracticeRecipeState(Math.max(0,finite(elapsedSec)),this.#events,this.#flowMode);
    return Object.freeze({
      recipe,manualWater:this.#manualWater,totalWaterG:this.#totalWater,manualPosition:Object.freeze([...this.#manualPos]),
      manualPouring:this.#manualPouring,flowRate:this.#flowRate,dropHeightCm:this.#dropHeightCm,
      trail:Object.freeze(this.#trail.map(point=>Object.freeze([...point]))),scores:this.scores()
    });
  }

  reset() {
    this.#manualWater=0;this.#manualPos=[0,0];this.#manualPouring=false;this.#trail=[];
    this.#scoreSamples=0;this.#pathScoreSum=0;this.#flowScoreSum=0;
    return this.snapshot(0);
  }

  #appendTrail() {
    const last=this.#trail[this.#trail.length-1];
    if(last&&Math.hypot(this.#manualPos[0]-last[0],this.#manualPos[1]-last[1])<0.003)return;
    this.#trail.push([...this.#manualPos]);
    if(this.#trail.length>48)this.#trail.shift();
  }
}
