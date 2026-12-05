import {useEffect,useRef,useState} from "react";
type Sentinel={released:boolean;release:()=>Promise<void>;addEventListener:(name:string,fn:()=>void)=>void};
type ScreenWake={request:(type:"screen")=>Promise<Sentinel>};
export type WakeStatus="inactive"|"requesting"|"active"|"unavailable"|"released";
export function useGuideWakeLock(active:boolean){
 const [status,setStatus]=useState<WakeStatus>("inactive");
 useEffect(()=>{
  if(!active){setStatus("inactive");return;}
  const api=(navigator as Navigator&{wakeLock?:ScreenWake}).wakeLock;
  if(!api){setStatus("unavailable");return;}
  let live=true,lease:Sentinel|null=null,requesting=false;
  const acquire=async()=>{
   if(!live||document.hidden||requesting||lease&&!lease.released)return;
   requesting=true;setStatus("requesting");
   try{
    const s=await api.request("screen");
    if(!live||document.hidden){await s.release();return;}
    lease=s;setStatus(s.released?"released":"active");
    s.addEventListener("release",()=>{if(live&&lease===s){lease=null;setStatus("released");}});
   }catch{if(live)setStatus("unavailable");}
   finally{requesting=false;}
  };
  const visibility=()=>{if(document.hidden){const s=lease;lease=null;void s?.release().catch(()=>{});if(live)setStatus("released");}else void acquire();};
  void acquire();document.addEventListener("visibilitychange",visibility);
  return()=>{live=false;document.removeEventListener("visibilitychange",visibility);const s=lease;lease=null;void s?.release().catch(()=>{});};
 },[active]);
 return status;
}
type AudioGuide={setAudioEnabled:(x:boolean)=>boolean;playAudioCue:(frequency:number,duration:number,gain:number)=>boolean};
export function useGuideAnnouncements({enabled,playing,complete,cueKey,cue,renderer}:{enabled:boolean;playing:boolean;complete:boolean;cueKey:string;cue:string;renderer:{current:AudioGuide|null}}){
 const [sound,setSound]=useState(false),[voice,setVoice]=useState(false),[message,setMessage]=useState("");
 const last=useRef(""),ownedSpeech=useRef<SpeechSynthesisUtterance|null>(null);
 function stopVoice(){if(ownedSpeech.current){window.speechSynthesis?.cancel();ownedSpeech.current=null;}}
 function toggleSound(){try{if(!renderer.current)throw Error("3D 준비 후 소리를 켜 주세요.");renderer.current.setAudioEnabled(!sound);setSound(!sound);setMessage("");}catch(e){setMessage(e instanceof Error?e.message:"소리를 사용할 수 없습니다.");}}
 function toggleVoice(){
  if(!window.speechSynthesis||typeof SpeechSynthesisUtterance==="undefined"){setMessage("이 브라우저에서는 음성 안내를 지원하지 않습니다.");return;}
  if(voice){stopVoice();setVoice(false);}else{last.current="";setVoice(true);}setMessage("");
 }
 useEffect(()=>{
  if(!enabled||document.hidden||!playing&&!complete)return;
  const key=cueKey;if(last.current===key)return;last.current=key;
  if(sound)renderer.current?.playAudioCue(complete?660:cueKey.startsWith("POUR")?1040:740,.12,.06);
  if(voice&&window.speechSynthesis&&typeof SpeechSynthesisUtterance!=="undefined"){
   stopVoice();const u=new SpeechSynthesisUtterance(cue);u.lang="ko-KR";u.rate=1;ownedSpeech.current=u;
   u.onend=()=>{if(ownedSpeech.current===u)ownedSpeech.current=null;};
   u.onerror=()=>{if(ownedSpeech.current===u){ownedSpeech.current=null;setMessage("음성 안내를 재생하지 못했습니다.");}};
   try{window.speechSynthesis.speak(u);}catch{ownedSpeech.current=null;setMessage("음성 안내를 재생하지 못했습니다.");}
  }
 },[enabled,playing,complete,cueKey,cue,sound,voice,renderer]);
 useEffect(()=>{if(!playing&&!complete){stopVoice();}},[playing,complete]);
 useEffect(()=>{const hidden=()=>{if(document.hidden)stopVoice();};document.addEventListener("visibilitychange",hidden);return()=>{document.removeEventListener("visibilitychange",hidden);stopVoice();};},[]);
 return {sound,voice,message,toggleSound,toggleVoice,reset:()=>{last.current="";stopVoice();}};
}
