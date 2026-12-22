import React from 'react';
import {AbsoluteFill, useCurrentFrame} from 'remotion';
import raw from './plan.json';
import {th,pen,cn} from './book-auto-look';

const art=(raw as any).art||{};
const ease=(x:number)=>1-(1-Math.min(1,Math.max(0,x)))**3;
const grain:Record<string,string>={
 grid:'linear-gradient(#fff3 2px,transparent 2px),linear-gradient(90deg,#fff3 2px,transparent 2px)',
 dots:'radial-gradient(#fff9 2px,transparent 3px)',pixel:'repeating-conic-gradient(#fff4 0 25%,transparent 0 50%)',
 rules:'linear-gradient(#fff4 1px,transparent 1px)',scan:'linear-gradient(#fff5 2px,transparent 2px)',
 ink:'radial-gradient(ellipse at 20% 50%,#fff9,transparent 65%)',fiber:'repeating-linear-gradient(108deg,#fff2 0 1px,transparent 1px 5px)',
 light:'linear-gradient(110deg,transparent 15%,#fffb 42%,transparent 75%)'};
const points=[0,1,2,3,4,5,6,7];
export function CueLayer({scene:s}:{scene:any}){
 const frame=useCurrentFrame();const cue=s.motionCue;
 if(!cue || s.proof || !s.text)return null;
 const {kind:k,variant:v}=cue,first=s.kind==='hook',page=!!s.page&&!s.video||['page','focus'].includes(s.kind);
 const inner=page||s.explain||['ai','phone','review'].includes(s.kind);
 const len=s.to-s.from;
 const f=frame-(s.kind==='end'?Math.max(0,Math.min(s.linkOffset||0,len-16)):k==='wipe'||k==='split'?0:inner?4:first?2:3);
 if(f<0||f>38)return null;
 const p=ease(f/12),h=ease((f-4)/12),a=Math.min(1,(len-frame)/5,Math.max(0,(34-f)/10));
 const flip=(s.ordinal+v+(art.opening||0))%2===1;
 const c=th.pop,d=th.ink,b=th.paper,t=th.hot;
 const tex={backgroundImage:grain[art.texture]||'none',backgroundSize:art.texture==='scan'?'100% 8px':art.texture==='pixel'?'16px 16px':art.texture==='light'?'100% 100%':'31px 31px'};
 if(k==='wipe'||k==='split'){
   // Short edge ribbons, never an opaque freeze between two consecutive shots.
   if(f>=13)return null;
   const q=ease(f/13),vx=flip?-1:1;
   return <AbsoluteFill style={{overflow:'hidden',pointerEvents:'none',opacity:1-q*.8,transform:'scaleX('+vx+')'}}>
     {k==='split'?[0,1].map(i=><div key={i} style={{position:'absolute',top:-130,bottom:-130,left:i?'auto':-190,right:i?-190:'auto',width:v===1?470:343,backgroundColor:i?d:c,...tex,borderInline:i?'12px solid '+c:'11px solid '+d,transform:'translateX('+((i?1:-1)*590*q)+'px) skewX('+(v===1?-12:v===2?5:0)+'deg)'}}/>):
      v===0?<div style={{position:'absolute',left:0,right:0,bottom:0,height:570*(1-q),backgroundColor:th.base,borderTop:'17px solid '+c,...tex}}/>:
      v===1?<div style={{position:'absolute',left:0,top:-30,bottom:-30,width:34,backgroundColor:c,boxShadow:'-29px 0 0 10px '+d,transform:'translateX('+(1210*q-70)+'px) skewX(-6deg)'}}/>:
      points.map(i=><div key={i} style={{position:'absolute',top:i*240,left:i%2?'auto':0,right:i%2?0:'auto',height:242,width:470*(1-ease((f-i*.35)/10)),backgroundColor:i%2?d:c,...tex}}/>)}
   </AbsoluteFill>;
 }
 // Keep the area reserved for the printed page number clear, including right-aligned flags.
 const x=inner?93:flip?785:114,y=inner?196:first?318:358;
 const dash=(path:string,w=10,col=c)=>pen(path,p,col,w);
 const ringSize=s.kind==='end'?44:58;
 const stage=page&&!s.explain?'translate(537 112) scale(.72)':'translate('+(x+84)+' '+(y+64)+')';
 const typ=[cn,'SimSun,serif',cn,'Consolas,'+cn][art.typography||0];
 const action=k==='type'?(s.keyword&&s.text.includes(s.keyword)?s.keyword:s.text.split(/[，、。！？]/)[0]).slice(0,7):'';
 const label=Array.from(String(action)).slice(0,Math.round(h*action.length)).join('');
 const wide=action.length*45+88;
 return <AbsoluteFill style={{opacity:a,pointerEvents:'none',overflow:'hidden'}}>
  <svg viewBox="0 0 1080 1920" width="1080" height="1920" style={{filter:'drop-shadow(0 2px 4px #0005)'}}>
   <g transform={stage}>
    {k==='ring'&&[0,1,2].map(i=>{const z=ease((f-3*i)/20);return <circle key={i} r={9+ringSize*1.55*z} fill="none" opacity={1-z} stroke={i===1?b:c} strokeWidth={v===0?10:6} strokeDasharray={v===2?'16 8':undefined}/>})}
    {k==='ring'&&v===1?<circle r={14*(1-h)} fill={c}/>:null}
    {k==='ring'&&v===2?<path d="M-103 0H-49M49 0H103M0 -103V-49M0 49V103" stroke={c} strokeWidth="6" opacity={p}/>:null}
    {k==='frame'&&<g transform={'scale('+(1.5-.5*p)+')'} opacity={p}>
      <path d="M-85 -17V-48H-46M46 -48H85V-17M85 17V48H46M-46 48H-85V17" stroke={c} strokeWidth={v===0?11:6} fill="none"/>
      {v===1?<path d="M-21 0H21M0 -21V21" stroke={b} strokeWidth="5"/>:v===2?<rect x="-72" y="-36" width="144" height="72" rx="9" stroke={t} fill="none" strokeWidth="5" pathLength="1" strokeDasharray="1" strokeDashoffset={1-h}/>:<circle r="9" fill={b}/>}
    </g>}
    {k==='pop'&&<g transform={'scale('+(p+.35*Math.sin(Math.PI*p))+')'}>{points.slice(0,v?8:4).map(i=><path key={i} d={'M0 -'+(16+19*h)+'V-'+(35+42*p)} transform={'rotate('+(i*(v?45:90)+v*16)+')'} stroke={i%2?b:c} strokeWidth={v?9:13} strokeLinecap="round" opacity={1-h*.58}/>)}<circle r={v?12:17} cy={v?0:-23*Math.sin(p*Math.PI)} fill={c}/></g>}
    {k==='stamp'&&<g transform={'rotate('+(v?-9:7)+') scale('+(1.65-.65*p+.09*Math.sin(f*.9)*(1-h))+')'} opacity={p}>
     {v?<rect x="-76" y="-47" width="152" height="94" rx="12" fill={c} stroke={d} strokeWidth="8"/>:<circle r="58" fill={th.base} stroke={c} strokeWidth="8"/>}
     {pen('M-28 0L-9 20L34 -24',h,v?d:c,13)}
    </g>}
    {k==='scan'&&<g opacity={p}>
      {v!==0?<path d="M-83 -15V-50H-53M53 -50H83V-15M83 15V50H53M-53 50H-83V15" stroke={b} strokeWidth="5" fill="none"/>:null}
      {[0,1,2,3].map(i=><rect key={i} x={-70+i*37} y="-38" width="27" height="76" rx="3" fill={c} opacity={.1+.4*ease((f-2*i)/9)}/>)}
      <path d={v===2?'M-90 0H90':'M0 -55V55'} transform={v===2?'translate(0 '+(105*h-52)+')':'translate('+(176*h-88)+' 0)'} stroke={c} strokeWidth="8"/>
    </g>}
    {k==='track'&&<g transform={'scale('+(flip&&!inner?-1:1)+' 1)'}>
      {dash(v===0?'M-63 42L4 -23H111':v===1?'M-65 -30C-21 78 69 -77 117 7':'M-67 24Q18 -52 42 14T120 6',8)}
      <circle cx="-63" cy={v===0?42:v===1?-30:24} r={13*p} stroke={d} fill={b} strokeWidth="5"/>
    </g>}
    {k==='line'&&<g>{dash(v===0?'M-86 6Q0 -9 92 2':v===1?'M-83 -14Q87 -29 82 -10L-68 15L88 5':'M-89 0H-32L-20 -22L-4 20L15 0H87',v===0?15:9)}{v===0?pen('M-55 23Q13 16 66 22',h,b,5):null}</g>}
    {k==='stack'&&[0,1,2].map(i=>{const z=ease((f-i*3)/9);return <g key={i} transform={'translate('+((1-z)*-35)+' '+((i-1)*(v===1?10:34))+') rotate('+(v===1?(i-1)*14:0)+') scale('+(z+(v===2?.1*Math.sin(z*Math.PI):0))+')'}><rect x="-78" y={v===1?-42:-14} width="156" height={v===1?84:28} rx="7" stroke={d} strokeWidth="3" fill={i===2?c:b}/><path d="M-61 0H-52M-35 0H47" stroke={d} strokeWidth="5" strokeLinecap="round"/></g>})}
    {k==='bar'&&[0,1,2,3,4].map(i=>{const z=ease((f-i*2)/10);return <g key={i} transform={'translate('+(i*36-73)+' 0)'}><rect x="-14" y={v===2?-12:-6} width="28" height={v===2?24:12} rx="5" fill={b} opacity=".52"/><rect x="-14" y={v===2?-12:-6} width={28*z} height={v===2?24:12} rx="5" fill={c}/>{v===1?<circle r={9*z} cy="-24" fill={b}/>:null}</g>})}
   </g>
   {k==='type'&&action?<g transform={'translate('+(inner?75:flip?972-wide:110)+' '+(inner?191:297)+')'} opacity={p}>
    <rect width={wide} height="83" rx={v===2?42:v?7:16} fill={v===1?b:th.base} stroke={c} strokeWidth="4"/>
    <text x="24" y="57" fontFamily={typ} fontSize="43" fontWeight="800" fill={v===1?d:b}>{label}</text>
    <rect x={29+label.length*44} y="18" width="6" height="48" fill={v===1?d:c} opacity={Math.floor(f/6)%2?0:1}/>
   </g>:null}
  </svg>
 </AbsoluteFill>;
}
