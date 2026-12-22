import {look,th,Paw,Codes,tear,box,flex,Corners,out,smooth,pen} from './book-auto-look';
import React from 'react';
import {family} from './book-auto-family';
import {Diagram,rotation,card,corners} from './book-auto-effects';
import raw from './plan.json';
const shortTitle=String((raw as any).title||'').split(/[：:｜|]/)[0].replace(/[《》]/g,'').trim();
import {useCurrentFrame,interpolate,Easing} from 'remotion';
const dark=th.ink,cream=th.paper,mint=family?th.pop:'#efdbff',yellow=th.pop;
const pos=(left:number,top:number,width:number,height:number):React.CSSProperties=>({position:'absolute',left,top,width,height});
const center:React.CSSProperties={display:'flex',alignItems:'center',justifyContent:'center'};
export const Explain=({spec}:{spec:any})=>{
 const f=useCurrentFrame(),[title,rows,mode,active]=spec;
 const rise=(delay:number,dur=10)=>interpolate(f,[delay,delay+dur],[0,1],{easing:Easing.bezier(.16,.86,.27,1),extrapolateLeft:'clamp',extrapolateRight:'clamp'});
 const a=rise(0),dog=mode==='dog',lace=mode==='lace',ruler=mode==='ruler',chart=dog||lace||ruler;
 if(!chart&&family)return <Diagram spec={spec} f={f}/>;
 if(!chart)return <Rows spec={spec} f={f}/>;
 return <div style={{...pos(0,0,1080,1920),fontFamily:'Microsoft YaHei, sans-serif',fontWeight:900,color:dark,background:`linear-gradient(175deg,#111a3200 5%,#101a3577 77%,#101a3522)`}}>
 <div style={{...pos(75,chart?415:552,930,chart?785:610),borderRadius:48,background:cream,boxShadow:'0 25px 53px #0a152b55',...(family?card:{}),transform:`translateY(${66*(1-a)}px) rotate(${(family?rotation:-1.3)+1.6*(1-a)}deg) scale(${.97+.03*a})`,opacity:a}}>
 <div style={{...pos(46,-53,832,141),...center}}><div style={{padding:'16px 50px 23px',fontSize:Math.min(69,732/title.length),color:dark,background:yellow,whiteSpace:'nowrap',borderRadius:family?corners:25,boxShadow:`0 10px 0 ${dark}`,transform:`rotate(${family?rotation:-2}deg)`}}>{title}</div></div>
 {chart?<svg width="880" height="464" viewBox="0 0 880 464" style={pos(25,115,880,464)}>
 {dog?<g stroke={dark} strokeWidth="12" strokeLinejoin="round" strokeLinecap="round">
 <path d="M599 255 Q750 258 754 139 Q775 140 780 170 Q798 296 636 315" fill="#f2b56d"/>
 <path d="M291 179 C330 228 400 226 554 216 C689 208 676 264 659 316 L687 400 Q697 440 641 436 L598 436 L566 334 Q465 360 381 340 L360 435 H277 L285 300 Q235 286 223 208Z" fill="#eaae65"/>
 <path d="M244 222 Q142 247 106 182 Q88 151 121 127 L158 121 Q191 25 284 42 Q361 52 339 153 L307 218" fill="#ffd28b"/>
 <path d="M275 61 Q331 28 363 124 Q362 221 301 174 Q262 140 275 61" fill="#95503a"/><circle cx="202" cy="119" r="10" fill={dark}/><path d="M111 134 L139 135 Q148 150 120 161Z" fill={dark}/><path d="M135 191 Q191 209 222 165" fill="none"/>
 <path d="M265 207 L381 271 L367 335 L284 279 Z" fill="#368ddc"/><path d="M356 209 L409 218 L396 348 L350 337Z" fill="#3e8cdc"/><circle cx="371" cy="276" r="16" fill={mint}/>
 <ellipse cx="386" cy="278" rx="67" ry="126" transform="rotate(7 386 278)" stroke="#f34a32" strokeWidth="13" strokeDasharray="1" strokeDashoffset={1-rise(4,22)} pathLength="1" fill="none"/>
 <g transform={`translate(${22*(1-rise(14))} 0)`} opacity={rise(14)}><path d="M648 93 Q540 48 441 153 L477 146 M441 153 L447 112" fill="none" stroke="#ea4b32"/><text x="566" y="160" fill={dark} fontSize="47" stroke="none">胸围</text></g></g>:null}
 {lace?<g><path d="M138 367 C217 290 187 88 339 91 C558 95 481 348 644 324 Q808 302 713 110" stroke={dark} strokeWidth="36" fill="none" pathLength="1" strokeDasharray="1" strokeDashoffset={1-rise(2,19)} strokeLinecap="round"/><path d="M138 367 C217 290 187 88 339 91 C558 95 481 348 644 324 Q808 302 713 110" stroke="#ff7448" strokeWidth="21" fill="none" pathLength="1" strokeDasharray="1" strokeDashoffset={1-rise(2,19)} strokeLinecap="round"/>{[[138,367],[713,110]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r={38+Math.sin(f/4)*7} stroke="#f34a32" strokeWidth="8" fill="none" opacity={rise(15)}/>)}</g>:null}
 {ruler?<g><rect x="43" y="203" width="794" height="160" rx="17" fill={yellow} stroke={dark} strokeWidth="9"/>{Array.from({length:41},(_,i)=><line key={i} x1={69+i*18.5} x2={69+i*18.5} y1="207" y2={i%5?248:304} stroke={dark} strokeWidth={i%5?4:7}/>)}<path d={`M69 160 H${69+552*rise(1,16)}`} stroke="#ed583b" strokeWidth="25" strokeLinecap="round"/><path d="M69 113 V272 M621 113 V272" stroke={dark} strokeDasharray="11 10" strokeWidth="7" opacity={rise(9)}/><path d="M609 67 L621 103 L633 67Z" fill="#ed583b" opacity={rise(14)}/></g>:null}
 </svg>:null}
 {rows.map((v:string,i:number)=>{const enter=rise(3+i*4),on=active===i;const y=chart?591:rows.length===2?149+i*193:128+i*149;return <div key={i} style={{...pos(48,y,834,chart?133:rows.length===2?151:123),...center,gap:22,background:on?mint:'#e8edf3',borderRadius:family?corners:26,fontSize:Math.min(60,732/v.length),whiteSpace:'nowrap',transform:`translateX(${(i%2?1:-1)*(1-enter)*140}px)`,opacity:enter}}>{v}</div>})}
 </div></div>;
};
function Rows({spec,f}:{spec:any;f:number}){
 const [title,rows,,active]=spec,n=rows.length,t=out(f,-1,11),h=257+n*142,entry=(i:number)=>out(f,2+i*6,11+i*6);
 const line=(v:string,a:number,b=732)=>({fontSize:Math.min(a,b/Math.max(1,v.length)),lineHeight:1.26,fontWeight:900,whiteSpace:'nowrap'} as React.CSSProperties);
 const shade='0 25px 53px #09132666';
 if(look==='ledger')return <div aria-label="拆解成本小票" style={{...box(94,839-h/2,889,h+74),filter:'drop-shadow(0 21px 20px #090f1e66)',transform:`translateY(${(1-t)*99}px) rotate(${-2+t*.8}deg)`,opacity:t}}>
 <div style={{...box(0,0,889,h+74),background:th.paper,color:th.ink,clipPath:tear}}>
 <div style={{...box(49,31,787,121),...flex,justifyContent:'space-between',borderBottom:'4px dashed #204437',...line(title,69,583)}}>{title}<Codes w={145}/></div>
 {rows.map((v:string,i:number)=>{const a=entry(i),on=i===active;return <div key={i} style={{...box(45,172+i*142,793,123),...flex,justifyContent:'flex-start',gap:29,opacity:a,transform:`translateX(${-42*(1-a)}px)`,paddingLeft:30,background:on?'#e5fa96':'transparent',borderBottom:'2px solid #0b423830',...line(v,61,608)}}><span style={{font:'bold 45px Consolas',color:on?'#9e3623':th.line}}>0{i+1}</span>{v}{on?<svg width="71" height="71" style={{marginLeft:'auto',marginRight:19}}>{pen('M8 37L27 55L64 13',smooth(f,6+i*6,16+i*6),th.hot,11)}</svg>:null}</div>})}
 <div style={{...box(51,h-71,785,63),...flex,justifyContent:'space-between',borderTop:'4px dashed #204437',fontSize:36,fontWeight:800}}>{shortTitle.length<=13&&shortTitle||'阅读笔记'} <span style={{display:'flex',gap:14}}>{[0,1,2].map(i=><span key={i} style={{width:23,height:23,borderRadius:'50%',background:i===active?th.hot:'#164a3b'}}/>)}</span></div></div></div>;
 if(look==='prism')return <div aria-label="实拍检查项" style={{...box(88,824-h/2,894,h),padding:'48px 54px',transform:`translateY(${80*(1-t)}px)`,opacity:t,background:'#0a1729ed',boxShadow:shade,color:'white'}}><Corners w={894} h={h} t={t} color={th.pop}/>
 <div style={{...line(title,72),color:th.pop,marginBottom:28}}>{title}</div>
 {rows.map((v:string,i:number)=>{const a=entry(i);return <div key={i} style={{...box(53,170+i*142,789,127),...flex,justifyContent:'flex-start',borderTop:'2px solid #bed7ee49',gap:22,opacity:a,transform:`translateX(${51*(1-a)}px)`,...line(v,60,668)}}><svg width="69" height="69"><circle cx="34" cy="34" r="29" stroke={th.pop} strokeWidth="4" fill="none"/>{pen('M18 35L30 45L51 22',smooth(f,6+i*6,13+i*6),th.pop,7)}</svg>{v}</div>})}
 <div style={{...box(53,h-50,789,6),background:'#cdeefe41'}}><div style={{width:`${100*smooth(f,4,21)}%`,background:th.pop,height:6}}/></div></div>;
 return <div aria-label="口播问答" style={{...box(68,831-h/2,925,h+60),color:th.ink,filter:'drop-shadow(0 14px 17px #1d10385c)'}}>
 <div style={{...line(title,63,704),...flex,width:'max-content',maxWidth:910,padding:'21px 36px 27px',gap:19,background:th.pop,borderRadius:'56px 56px 56px 7px',opacity:t,transform:`translateX(${(t-1)*60}px)`}}><Paw />{title}</div>
 {rows.map((v:string,i:number)=>{const a=entry(i);return <div key={i} style={{position:'absolute',right:i%2?32:0,top:174+i*146,...line(v,58,793),padding:'23px 42px',background:i===active?th.line:'#fff',color:i===active?'white':th.ink,borderRadius:'54px 54px 7px 54px',opacity:a,transform:`translate(${56*(1-a)}px,${20*(1-a)}px)`}}>{v}</div>})}</div>;
}
