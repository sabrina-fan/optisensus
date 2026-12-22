import React from 'react';
import theme from './plan.json';
import {AbsoluteFill as Fill} from 'remotion';
import {artEntry,artPattern,at,bookLabel,center,dots,ease,face,family,folded,grid,length,mono,musicBar,perforation,ripped,sans,sim,slash,styleVersion,trace,typeFit,Palette} from './book-auto-family';

type Style=React.CSSProperties;
const shadow='0 7px 23px #0308169c';
// Preserve common spoken units and Latin acronyms at the line break.
function phrases(text:string,inner=false){
 const s=Array.from(text);let pos=1,score=Infinity;
 const cut=(theme as any).heroBreak;
 if(!inner&&cut>0&&cut<s.length)return [s.slice(0,cut).join(''),s.slice(cut).join('')];
 for(let i=1;i<s.length;i++){
  const a=s.slice(0,i).join(''),b=s.slice(i).join('');
  const cost=Math.abs(length(a)-.89*length(b))+(/[A-Za-z0-9]$/.test(a)&&/^[A-Za-z0-9]/.test(b)?9:0)+(/^[，。、：？！》]/.test(b)?8:0)-(/^(宠物短视频|这本书|宠物|短视频|用AI|怎么|为什么|到底|拍视频|选品|带货)/.test(b)?3.4:0)-(/[，。？！：]$/.test(a)?2:0);
  const splitsToken=/(?:短视|宠|第|图|带|选|视频|猫抓|胸背|左下)$/.test(a)&&/^(?:频|物|[0-9]|书|货|品|号|板|带|角)/.test(b);
  const weighted=cost+(splitsToken?12:0)-(inner&&/^(带货|短视频|怎么|选品|链接|拍摄|商品|视频)/.test(b)?1.75:0);
  if(weighted<score){pos=i;score=weighted;}
 }
 return [s.slice(0,pos).join(''),s.slice(pos).join('')];
}
const Burst=({p,c}:{p:number;c:Palette})=><svg width="1060" height="557" viewBox="0 0 1060 557" style={{...at(-53,-76,1060,557),transform:`scale(${.86+.14*p})`}}>
 <path d="M43 111L234 119L188 46L388 94L518 10L589 88L854 29L815 94L1025 55L971 219L1053 293L962 319L1023 479L831 426L838 515L628 468L494 547L440 458L222 510L225 442L65 499L87 347L9 295L106 237Z" fill={c.pop} stroke={c.ink} strokeWidth={18}/>
 <path d="M56 69L146 91M924 475L999 527M907 68L985 19" stroke={c.hot} strokeWidth={15} strokeLinecap="round"/>
 </svg>;
export function BookHero({text,f,c}:{text:string;f:number;c:Palette}){
 const [a,b]=phrases(text),t=ease(f,-3,9),v=ease(f,2,13),h=ease(f,5,17),dir=styleVersion===1?-1:1;
 const line=(s:string,y:number,max:number,color:string=c.paper,opts:Style={},w=890,x=0)=><div style={{...at(x,y,w,max*1.28),...center,...typeFit(s,max,w-16),color,...opts}}>{s}</div>;
 const label=(s:string,w=590):Style=>({...typeFit(s,39,w,sans),letterSpacing:0});
 const into={transform:`translateY(${(1-t)*49}px)`},take={opacity:.38+.62*v,transform:`translateX(${dir*98*(1-v)}px)`};
 const left:Style={justifyContent:'flex-start'},right:Style={justifyContent:'flex-end'};
 const outline:Style={WebkitTextStroke:`13px ${c.ink}`,paintOrder:'stroke fill',textShadow:`1px 12px ${c.ink}`};
 const body=()=>{switch(family){
 case 'swiss':return <>
  <div style={{...at(0,1,93,365*t),background:c.hot}}/><div style={{...at(121,7,800*t,6),background:c.paper}}/>
  <div style={{...at(118,38,35,35),borderRadius:18,background:c.pop}}/>
  {line(a,76,89,c.paper,{...left,...into},790,119)}
  {line(b,188,129,c.ink,{...left,background:c.paper,paddingLeft:15,clipPath:`inset(0 ${(1-v)*100}% 0 0)`},816,119)}
 </>;
 case 'comic':return <div style={{...at(0,9,953,420),transform:`rotate(${-4-6*(1-t)}deg) scale(${.8+.2*t})`,filter:'drop-shadow(0 8px 2px #0005)'}}>
   <Burst p={t} c={c}/><div style={{...at(112,66,716,266),background:dots}}/>
   {line(a,71,93,c.paper,outline,762,92)}{line(b,197,133,c.paper,{...outline,color:c.hot,opacity:.45+.55*v,transform:`scale(${.77+.23*v})`},783,86)}
 </div>;
 case 'film':return <>
  {[0,385].map((y,i)=><div key={y} style={{...at(0,y,946,19),opacity:.84,background:perforation(c.paper),backgroundPosition:`${(i?-1:1)*f*1.2}px 0`}}/>)}
  {line(a,52,88,c.paper,{...into,letterSpacing:2,textShadow:shadow},930)}
  <div style={{...at(469-280*t,187,560*t,3),background:c.pop}}/>
  {line(b,215,102,c.pop,{letterSpacing:2,textShadow:shadow,clipPath:`inset(0 ${50*(1-v)}%)`},930)}
 </>;
 case 'blueprint':return <div style={{...at(0,6,943,395),background:`${grid('#e3f7ff24')},${c.base}e8`,border:`3px solid ${c.pop}`}}>
  <svg style={{...at(-14,-13,970,420),overflow:'visible'}}>{trace('M10 306V390H960V280M960 98V10H10V86',t,c.paper,5)}{trace('M86 198H885M96 180V216M866 180V216',v,c.pop,4)}{[16,945].map(x=><circle key={x} cx={x} cy="195" r="11" fill={c.hot}/>)}</svg>
  {line(a,27,99,c.paper,into,842,48)}{line(b,210,111,c.pop,{clipPath:`inset(0 ${100*(1-v)}% 0 0)`},842,48)}
 </div>;
 case 'terminal':return <div style={{...at(5,0,938,396),background:`${c.base}f7`,border:`4px solid ${c.pop}`,borderRadius:23,overflow:'hidden',...into}}>
  <div style={{...at(0,0,932,70),display:'flex',alignItems:'center',paddingLeft:29,gap:14,background:c.pop}}>{[c.ink,c.line,c.ink].map((x,i)=><i key={i} style={{width:19,height:19,borderRadius:11,background:x,opacity:1-i*.15}}/>)}<span style={{...label(bookLabel),color:c.ink,marginLeft:24,fontFamily:mono}}>{bookLabel}</span></div>
  {line('>',95,90,c.pop,{},83,19)}{line(a,96,89,c.paper,left,791,118)}
  {line(b,222,108,c.pop,{...left,clipPath:`inset(0 ${100*(1-v)}% 0 0)`},800,115)}
  <div style={{...at(52,232,32,99),opacity:.58+.42*Math.sin(f*.29),background:c.hot}}/>
 </div>;
 case 'collage':return <div style={{filter:'drop-shadow(3px 13px 10px #10072185)'}}>
   <div style={{...at(18,24,826,173),background:c.paper,clipPath:ripped,transform:`rotate(-5deg) translateX(${(t-1)*106}px)`}}>{line(a,19,104,c.ink,{fontFamily:sim},763,32)}</div>
   <div style={{...at(43,207,887,189),background:c.pop,clipPath:ripped,transform:`rotate(3deg) translateY(${(1-v)*80}px)`,opacity:.45+.55*v}}>{line(b,18,121,c.ink,{},816,37)}</div>
   <div style={{...at(684,5,209,59),background:`${c.hot}ea`,transform:'rotate(19deg)'}}/>
   <svg style={at(59,354,850,86)}>{trace('M54 56Q390 10 800 43L631 62',h,c.hot,14)}</svg>
 </div>;
 case 'archive':return <div style={{...at(6,3,935,412),...into,filter:'drop-shadow(0 13px 13px #060a0e61)'}}>
  <div style={{...at(0,0,697,91),background:c.pop,clipPath:'polygon(0 0,90% 0,100% 100%,0 100%)',padding:'15px 29px',...label(bookLabel,540),color:c.ink}}>{bookLabel}</div>
  <div style={{...at(0,76,935,325),background:c.paper,borderTop:`8px solid ${c.pop}`}}>
   {[87,840].map(x=><div key={x} style={{...at(x,18,25,25),background:c.ink,borderRadius:18}}/>)}
   {line(a,43,85,c.ink,{},851,44)}<div style={{...at(64,165,811,1),borderTop:`4px dashed ${c.ink}77`}}/>
   {line(b,176,96,c.line,{...take},843,46)}
  </div></div>;
 case 'kinetic':return <div style={{...at(5,15,935,401),transform:'skew(-7deg) rotate(-4deg)'}}>
   <div style={{...at(23,0,312*t,27),background:musicBar(c.pop)}}/>
   {line(a,33,114,c.paper,{...outline,...left,transform:`translateX(${-150*(1-t)}px)`},861,22)}
   {line(b,183,152,c.pop,{...outline,...right,transform:`translateX(${165*(1-v)}px)`},907,6)}
   <div style={{...at(307+580*(1-h),398,580*h,15),background:c.hot}}/>
 </div>;
 case 'news':return <div style={{...at(-52,41,1024,344),filter:'drop-shadow(0 10px 9px #0a102f75)'}}>
  <div style={{...at(0,-41,650,84),clipPath:slash,padding:'16px 44px',...label(bookLabel,532),background:c.line,color:c.paper}}>{bookLabel}</div>
  <div style={{...at(0,38,1004,136),background:c.paper,clipPath:`inset(0 ${100*(1-t)}% 0 0)`}}>{line(a,5,94,c.ink,left,900,55)}</div>
  <div style={{...at(0,174,980,151),background:c.ink,borderLeft:`25px solid ${c.hot}`,transform:`translateX(${95*(1-v)}px)`}}>{line(b,9,101,c.pop,left,854,35)}</div>
  <div style={{...at(0,324,924*h,10),background:c.hot}}/>
 </div>;
 case 'magazine':return <>
  <div style={{...at(0,-746,944,1115),border:`3px solid ${c.paper}b5`}}/>
  <div style={{...at(37,-711,847,82),...label(bookLabel,808),fontFamily:sim,fontSize:Math.min(58,817/length(bookLabel)),color:c.paper,borderBottom:`3px solid ${c.paper}`,textShadow:shadow}}>{bookLabel}</div>
  {line(a,23,93,c.paper,{...left,textShadow:shadow,...into},850,46)}{line(b,143,132,c.pop,{...left,textShadow:shadow,...take},850,46)}
  <div style={{...at(47,336,301*h,13),background:c.hot}}/>
 </>;
 case 'sticky':return <div style={{filter:'drop-shadow(0 11px 13px #0a142457)'}}>
  {[[a,c.hot,-5,1-t],[b,c.pop,4,1-v]].map(([s,bg,deg,k],i)=><div key={i} style={{...at(i?87:9,13+188*i,845,184),background:bg as string,clipPath:folded,transform:`rotate(${deg}deg) translateY(${-125*Number(k)}px)`,opacity:1-.55*Number(k)}}>
   {line(String(s),18,108,c.ink,{},770,33)}<div style={{...at(792,149,60,40),background:c.ink,opacity:.25}}/>
  </div>)}
  <div style={{...at(334,-19,208,64),background:'#fffeebb8',transform:'rotate(-8deg)'}}/>
 </div>;
 case 'route':return <>
  <svg style={{...at(0,-5,930,439),filter:'drop-shadow(0 3px 7px #091e37)'}}>{trace('M64 27 V196 Q64 218 97 237 L140 266 Q164 284 164 311 V404',t,c.pop,22)}{[[64,106],[164,318]].map(([x,y],i)=><g key={i}><circle cx={x} cy={y} r={41} fill={c.paper} stroke={c.ink} strokeWidth={7}/><circle cx={x} cy={y} r={20*(i?v:t)} fill={i?c.hot:c.line}/></g>)}</svg>
  {line(a,23,117,c.paper,{...left,textShadow:shadow,...into},767,148)}{line(b,240,105,c.ink,{borderRadius:72,background:c.pop,...take},716,213)}
 </>;
 case 'minimal':return <div style={{...at(36,29,870,354),background:c.paper,boxShadow:shadow,...into}}>
   {line(a,28,86,c.ink,{fontFamily:sans,fontWeight:500},780,43)}
   <div style={{...at(431-222*t,158,444*t,2),background:c.ink}}/>
   {line(b,183,103,c.line,{opacity:.42+.58*v,letterSpacing:2},765,53)}
 </div>;
 case 'compare':return <>
   <div style={{...at(0,24,455,322),background:c.paper,transform:`translateY(${(t-1)*78}px)`}}/>
   <div style={{...at(487,24,455,322),background:c.pop,transform:`translateY(${(1-v)*78}px)`}}/>
   {[a,b].map((s,i)=>{const [top,tail]=length(s)>4.85?phrases(s,true):[s,''],n=Math.max(1,length(top),length(tail));return <div key={i} style={{...at(22+i*487,32,412,303),...center,textAlign:'center',color:c.ink,fontSize:Math.min(105,366/n),fontWeight:900,lineHeight:1.23,opacity:i?.4+.6*v:t}}><span>{top}{tail?<><br/>{tail}</>:null}</span></div>})}
   <svg style={at(414,133,119,119)}><circle cx="59" cy="59" r="57" fill={c.ink}/>{trace('M29 60H89M63 34L89 60L63 86',v,c.paper,10)}</svg>
 </>;
 case 'neon':return <div style={{...at(15,0,909,378),background:`${c.ink}da`,border:`6px solid ${c.pop}`,borderRadius:61,boxShadow:`0 0 23px ${c.pop},inset 0 0 35px ${c.pop}8c`,transform:`perspective(1600px) rotateY(${(t-1)*29}deg)`}}>
   {line(a,41,95,c.paper,{textShadow:`0 0 18px ${c.hot}`},822,42)}{line(b,185,112,c.pop,{textShadow:`0 0 24px ${c.pop}9a`,opacity:.4+.6*v},823,42)}
   <div style={{...at(332,364,238*h,8),background:c.hot,boxShadow:`0 0 24px ${c.hot}`}}/>
 </div>;
 case 'sketch':return <div style={{...at(7,-21,930,430),transform:'rotate(-3deg)',background:`${c.base}dd`,border:`5px solid ${c.paper}bb`,borderRadius:16}}>
   {line(a,38,107,c.paper,into,852,34)}{line(b,184,134,c.pop,{clipPath:`inset(0 ${(1-v)*100}% 0 0)`},847,36)}
   <svg style={at(39,344,865,73)}>{trace('M32 49Q489 9 829 40L477 56',h,c.hot,9)}{trace('M52 53Q482 25 798 45',h,c.paper,3)}</svg>
 </div>;
 default:return null;
 }};
 return <><Fill style={{background:'linear-gradient(transparent 27%,#050b1617 42%,#030812ad 73%,#06101d28 90%)'}}/>{artPattern(c)?<Fill style={{background:artPattern(c),opacity:.54,maskImage:'linear-gradient(transparent 38%,black 72%,transparent 91%)'}}/>:null}<div aria-label="风格开场" style={{...at(64,1002,952,444),fontFamily:face,...artEntry(f)}}>{body()}</div></>;
}
