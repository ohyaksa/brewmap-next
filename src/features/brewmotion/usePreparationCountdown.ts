import {useEffect,useRef,useState} from "react";
// Preparation clock only. It never advances the extraction clock or sends
// server commands except through the explicitly supplied guarded callback.
export const PREPARATION_SECONDS=10;
export function usePreparationCountdown(enabled:boolean,onFinish:()=>void){
 const [remaining,setRemaining]=useState<number|null>(null);
 const timer=useRef<number|null>(null),deadline=useRef<number|null>(null),finish=useRef(onFinish),allowed=useRef(enabled);
 finish.current=onFinish;allowed.current=enabled;
 function clear(){if(timer.current!==null)window.clearInterval(timer.current);timer.current=null;deadline.current=null;}
 function cancel(){clear();setRemaining(null);}
 function start(){
  if(!allowed.current||document.hidden||deadline.current!==null)return false;
  deadline.current=performance.now()+PREPARATION_SECONDS*1000;setRemaining(PREPARATION_SECONDS);
  timer.current=window.setInterval(()=>{
   if(!allowed.current||document.hidden){cancel();return;}
   if(deadline.current===null)return;
   const left=Math.max(0,Math.ceil((deadline.current-performance.now())/1000));
   if(left>0){setRemaining(left);return;}
   clear();setRemaining(null);finish.current();
  },50);
  return true;
 }
 useEffect(()=>{if(!enabled)cancel();},[enabled]);
 useEffect(()=>{const hidden=()=>{if(document.hidden)cancel();};document.addEventListener("visibilitychange",hidden);return()=>{document.removeEventListener("visibilitychange",hidden);clear();};},[]);
 return {remaining,start,cancel};
}
