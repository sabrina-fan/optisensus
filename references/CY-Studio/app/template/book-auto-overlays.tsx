import React from 'react';
import {AbsoluteFill as Fill} from 'remotion';
import {at,center,dots,ease,family,folded,grid,mono,perforation,ripped,slash,styleVersion,trace,typeFit,Palette} from './book-auto-family';

type CSS=React.CSSProperties;
export const trimStyle=(c:Palette):CSS=>{
 const dark={color:c.paper,background:c.ink},light={color:c.ink,background:c.paper},accent={color:c.ink,background:c.pop};
 const trim=`5px solid ${c.pop}`;
 switch(family){
  case 'swiss':return {...light,borderLeft:`21px solid ${c.hot}`};
  case 'comic':return {...accent,border:`7px solid ${c.ink}`,boxShadow:`9px 10px ${c.ink}`,transform:'rotate(-2deg) skew(-5deg)'};
  case 'film':return {...dark,borderTop:`3px solid ${c.pop}`,borderBottom:`3px solid ${c.pop}`};
  case 'blueprint':return {...dark,background:`${grid('#ffffff15',28)},${c.base}`,outline:`3px solid ${c.pop}`,outlineOffset:-9};
  case 'terminal':return {...dark,borderLeft:trim,borderRadius:9,boxShadow:`0 4px ${c.line}`};
  case 'collage':return {...light,clipPath:ripped,transform:'rotate(-1.6deg)'};
  case 'archive':return {...light,borderBottom:`7px dashed ${c.line}`,borderRadius:'15px 15px 0 0'};
  case 'kinetic':return {...dark,clipPath:slash,transform:'skewX(-4deg)'};
  case 'news':return {...dark,background:c.line,borderBottom:`10px solid ${c.hot}`};
  case 'magazine':return {...light,borderRight:`18px solid ${c.hot}`};
  case 'sticky':return {...accent,clipPath:folded,transform:'rotate(2deg)'};
  case 'route':return {...dark,borderRadius:74,border:trim};
  case 'minimal':return {...light,borderRadius:16};
  case 'compare':return {...dark,boxShadow:`-12px 0 ${c.pop},12px 0 ${c.hot}`};
  case 'neon':return {...dark,border:trim,borderRadius:25,boxShadow:`0 0 23px ${c.hot}, inset 0 0 17px ${c.pop}75`};
  case 'sketch':return {...dark,border:`4px solid ${c.paper}`,borderRadius:'13px 23px 13px 7px',transform:'rotate(-1.5deg)'};
  default:return dark;
 }
};
export function BookSubtitle({text,content,f,c}:{text:string;content:(s:string)=>React.ReactNode;f:number;c:Palette}){
 const t=ease(f,-1,6),h=ease(f,0,11),style=trimStyle(c),size=typeFit(text,79,826);
 const light=style.color===c.ink,plain=['film','kinetic','magazine','comic'].includes(family||'');
 const foreground=plain?c.paper:style.color;
 const key=plain?c.pop:light?c.line:family==='news'?'#fff07b':c.pop;
 const deco:CSS=plain?{color:c.paper,WebkitTextStroke:`${family==='comic'?13:9}px ${c.ink}`,paintOrder:'stroke fill',textShadow:`0 ${family==='comic'?9:6}px ${c.ink},0 9px 15px #0009`,transform:family==='kinetic'?'rotate(-2deg) skew(-8deg)':undefined}:style;
 const left=family==='swiss'||family==='news'||family==='terminal';
 const delta=styleVersion===2?14*(1-t):0;
 return <><Fill style={{background:'linear-gradient(transparent 67%, #08131e37 77%, transparent 91%)'}}/>
 <div aria-label="口播字幕" style={{...at(57,1379,966,156),...center,justifyContent:left?'flex-start':'center',filter:'drop-shadow(0 6px 8px #05091663)',transform:`translate(${left?-(1-t)*27:delta}px,${(1-t)*11}px)`}}>
  <div style={{position:'relative',...center,gap:15,padding:plain?'10px 12px':'14px 36px 19px',...size,...deco,color:foreground}}>
   {family==='terminal'?<span style={{color:c.pop,fontFamily:mono}}>›</span>:family==='route'?<div style={{width:26,height:26,borderRadius:20,border:`6px solid ${c.paper}`,background:c.hot}}/>:null}
   {content(key)}
   {family==='magazine'||family==='sketch'||family==='kinetic'?<svg viewBox="0 0 840 45" preserveAspectRatio="none" style={{position:'absolute',left:'5%',top:'90%',width:'90%',height:30,overflow:'visible'}}>{trace(family==='sketch'?'M6 23Q412 2 810 25L707 37':'M0 23H835',h,family==='sketch'?c.pop:c.hot,family==='kinetic'?13:8)}</svg>:null}
   {family==='film'?<div style={{position:'absolute',width:`${41*h}%`,height:4,bottom:-4,background:c.pop}}/>:null}
  </div></div></>;
}
// Only animate on actual cut cues. No frozen frame, audio retiming or extra source seeks.
export function CutAccent({scene:s,prev,f,c}:{scene:any;prev?:any;f:number;c:Palette}){
 if(!family||!prev||['split','wipe'].includes(s.motionCue?.kind)||s.proof||prev.proof||s.to-s.from<20||prev.page&&prev.page===s.page||s.kind==='end')return null;
 const ordinal=Number(s.ordinal)||0,variant=(styleVersion+ordinal)%3;
 if(!['flip','swipe','snap','focus'].includes(s.effect)||s.effect==='focus'&&variant!==0||s.effect==='swipe'&&variant===2)return null;
 const dur=variant===0?10:variant===1?12:9;
 if(f>=dur)return null;
 const u=f/dur,h=u*u*(3-2*u),dist=1420*h-270,reverse=variant===1;
 const color=variant===2?c.hot:c.pop;
 const group:CSS={overflow:'hidden',opacity:Math.sin(Math.PI*u)*.87,transform:reverse?'scaleX(-1)':undefined};
 if(family==='film')return <Fill style={group}>
  <div style={{...at(0,2240*h-250,1080,192),background:c.ink,padding:'20px 0'}}>{[20,143].map(y=><div key={y} style={{...at(0,y,1080,29),background:perforation(c.paper)}}/>)}</div></Fill>;
 if(family==='blueprint'||family==='terminal'||family==='news')return <Fill style={group}>
  <div style={{...at(0,2120*h-161,1080,151),background:family==='blueprint'?grid(`${color}91`):`linear-gradient(transparent,${color}4f)`,borderBottom:`9px solid ${color}`}}/>
  {family==='news'?<div style={{...at(0,2120*h-190,1080,21),background:c.hot}}/>:null}
 </Fill>;
 if(family==='route'||family==='neon'||family==='sketch')return <Fill style={group}>
  <svg width="1080" height="1920" style={{filter:family==='neon'?`drop-shadow(0 0 20px ${color})`:undefined}}>
   <path d={family==='route'?'M-98 1450H270L845 431H1220':'M-150 1573Q618 1455 1203 217'} fill="none" stroke={color} strokeWidth={family==='sketch'?35:17} strokeLinecap="round" pathLength="1" strokeDasharray=".36 1.3" strokeDashoffset={.36-h*1.37}/>
  </svg></Fill>;
 if(family==='minimal'||family==='magazine'||family==='compare')return <Fill style={group}>
  {[1,-1].map(d=><div key={d} style={{...at(d>0?dist:1024-dist,d>0?0:960,56,960),background:family==='compare'&&d<0?c.hot:c.paper}}/>)}
 </Fill>;
 const paper=family==='collage'||family==='archive'||family==='sticky';
 return <Fill style={group}>
  <div style={{...at(dist-81+146*h,-280,175,2466),background:paper?c.paper:family==='comic'?`${dots},${color}`:color,clipPath:paper?ripped:undefined,transform:family==='swiss'?'none':'skew(-12deg)'}}/>
  <div style={{...at(dist+136+146*h,-280,38,2466),background:c.hot,transform:family==='swiss'?'none':'skew(-12deg)'}}/>
 </Fill>;
}
export function BookLabel({text,f,c}:{text:string;f:number;c:Palette}){
 const t=ease(f,0,10),style=trimStyle(c),right=styleVersion===1&&!['terminal','news','route'].includes(family||'');
 return <div aria-label="实拍批注" style={{...at(69,252,928,143),display:'flex',alignItems:'center',justifyContent:right?'flex-end':'flex-start',opacity:t,transform:`translateX(${(right?1:-1)*(1-t)*67}px)`,filter:'drop-shadow(0 8px 12px #0e122952)'}}>
  <div style={{...style,...typeFit(text,55,756),padding:'15px 38px 22px',...center,gap:16}}>
   {family==='terminal'?<span style={{color:c.pop,fontFamily:mono}}>&gt;</span>:family==='route'?<span style={{width:26,height:26,borderRadius:'50%',background:c.hot}}/>:null}{text}
  </div></div>;
}
export function LinkPrompt({text,f,c}:{text:string;f:number;c:Palette}){
 const t=ease(f,0,7),draw=ease(f,2,14),spark=ease(f,11,24),style=trimStyle(c);
 const label=/左下角/.test(text)?'左下角链接':'下方商品链接';
 const technical=['terminal','blueprint','swiss','news','archive','compare'].includes(family||'');
 const hand=['collage','sticky','magazine','sketch'].includes(family||'');
 const path=technical?'M335 178H207L58 343M60 252L58 343L148 339':hand?'M370 176C312 287 142 164 232 164C321 165 234 321 58 343M110 256L58 343L173 361':'M353 184Q250 311 58 343M127 259L58 343L169 368';
 return <div aria-label="链接引导" style={{...at(57,946,684,420),opacity:t,filter:'drop-shadow(0 9px 16px #06133465)'}}>
  <div style={{...at(83,21,500,124),...center,transform:`translateY(${(1-t)*47}px)`}}>
   <div style={{...style,...typeFit(label,61,420),padding:'17px 43px 23px'}}>{label}</div>
  </div>
  <svg style={{...at(0,0,672,420),overflow:'visible',filter:family==='neon'?`drop-shadow(0 0 18px ${c.hot})`:undefined}}>
   {trace(path,draw,c.ink,36)}{trace(path,draw,c.pop,18)}
   {f>=11?<circle cx="58" cy="343" r={14+49*spark} fill="none" stroke={c.pop} opacity={1-spark} strokeWidth="7"/>:null}
   {family==='route'?<circle cx="353" cy="184" r={18*t} fill={c.hot} stroke={c.paper} strokeWidth="7"/>:null}
  </svg></div>;
}
