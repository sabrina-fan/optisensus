import React from 'react';
import {family as id,at,face,mono,center,styleVersion,ease,typeFit,trace,grid,folded,ripped,slash,musicBar,perforation} from './book-auto-family';
import {th as c} from './book-auto-look';
type CSS=React.CSSProperties;
export const editorial=['film','archive','magazine','minimal'].includes(id||'');
const loose=['comic','sticky','collage','sketch'].includes(id||'');
export const tech=['blueprint','terminal','neon'].includes(id||'');
const bold=['kinetic','news','swiss'].includes(id||'');
const dir=styleVersion===1?-1:1;
export const rotation=id==='comic'?-3:id==='collage'?2.4:id==='sticky'?-2:id==='kinetic'?-4:id==='archive'?1.2:id==='sketch'?-1.8:0;
const dots=`radial-gradient(${c.paper}45 3px, transparent 4px) 0 0 / 22px 22px`;
const lining=id==='comic'?dots:id==='blueprint'?grid(c.paper+'32',57):id==='terminal'||id==='film'?`repeating-linear-gradient(0deg,transparent 0 8px,${c.pop}16 8px 10px)`:id==='sticky'||id==='sketch'?`radial-gradient(${c.paper}39 2px,transparent 3px) 0 0 / 43px 43px`:id==='swiss'||id==='compare'?grid(c.paper+'19',124):id==='archive'||id==='collage'?`repeating-linear-gradient(160deg,transparent 0 16px,${c.paper}0a 16px 18px)`:id==='kinetic'?`repeating-linear-gradient(125deg,transparent 0 69px,${c.pop}1c 69px 94px)`:`radial-gradient(ellipse at 55% 52%,${c.line}99,transparent 76%)`;
export const wall=`${lining},linear-gradient(148deg,${c.base},${c.ink})`;
export const corners=id==='neon'?43:id==='route'?56:id==='minimal'?16:id==='comic'?12:0;
export const card:CSS={fontFamily:face,borderRadius:corners,boxShadow:id==='neon'?`0 0 26px ${c.hot}`:id==='comic'?`11px 14px ${c.ink}`:`0 17px 31px #070f1c55`,outline:id==='comic'?`7px solid ${c.ink}`:id==='neon'?`5px solid ${c.pop}`:id==='blueprint'?`4px solid ${c.line}`:undefined};
const clip=id==='sticky'?folded:id==='collage'?ripped:id==='news'||id==='kinetic'?slash:undefined;
const sep=(x:number,y:number,w:number,c:string)=> <div style={{...at(x,y,w,4),background:c}}/>;
// Marginalia stays outside the printed page. Page and selection coordinates never include it.
export function PageFlag({number,t,table}:{number:string;t:number;table:boolean}){
 const y=table?142:140,light=editorial||id==='collage'||id==='compare';
 const bar=id==='film'?perforation(c.pop):id==='terminal'||id==='kinetic'?musicBar(c.pop):id==='archive'?`repeating-linear-gradient(90deg,${c.pop} 0 4px,transparent 4px 11px,${c.pop} 11px 26px,transparent 26px 30px)`:undefined;
 return <div aria-label="印刷页码" style={{...at(65,y,950,112),opacity:t,transform:`translate(${dir*(t-1)*42}px,${(1-t)*14}px)`}}>
  <div style={{...at(0,5,925,100),display:'flex',alignItems:'center',gap:24,flexDirection:styleVersion===1?'row-reverse':'row'}}>
   {id==='route'?<div style={{width:39,height:39,borderRadius:30,border:`8px solid ${c.paper}`,background:c.hot}}/>:null}
   <div style={{...center,...typeFit(number,54,422),background:tech?c.base:light?c.paper:c.pop,color:tech?c.pop:c.ink,padding:'12px 46px 18px',clipPath:clip,borderRadius:corners,transform:`rotate(${rotation}deg)`,border:tech?`3px solid ${c.pop}`:'none',boxShadow:id==='neon'?`0 0 21px ${c.hot}`:id==='comic'?`7px 7px ${c.ink}`:'none'}}>{id==='terminal'?'› ':''}{number}</div>
   {bar?<div style={{background:bar,height:id==='archive'?45:25,width:355*t,marginLeft:'auto'}}/>:<div style={{height:id==='route'?12:id==='sketch'?5:4,flex:1,transform:`scaleX(${t})`,transformOrigin:'left',background:c.paper+'88'}}/>}
   {id==='swiss'||id==='compare'||id==='news'?<div style={{height:64,width:19,background:c.hot}}/>:null}
  </div></div>;
}
// Adapt to the meaning of the list: instructions remain in spoken order, never imply a result.
export function Diagram({spec,f}:{spec:any;f:number}){
 const [title,rows,,active]=spec,n=rows.length,start=ease(f,-2,10),k=(i:number)=>ease(f,1+i*4,10+i*4),h=181+154*n;
 const mount:CSS={...at(83,801-h/2,914,h),fontFamily:face,fontWeight:900,opacity:start,transform:`translateY(${(1-start)*60}px)`,filter:'drop-shadow(0 13px 15px #090f2052)'};
 const heading=(s:string,w=790)=>typeFit(s,67,w);
 const row=(s:string,w=676)=>typeFit(s,57,w);
 if(id==='compare'||id==='route'){
  const side=id==='compare'&&n===2;
  return <div aria-label="分步图解" style={mount}>
   <div style={{...at(0,0,913,126),...center,...heading(title),background:c.ink,color:c.paper,borderRadius:corners}}>{title}</div>
   {!side?<svg style={{...at(0,152,132,155*n),overflow:'visible'}}>{trace(`M61 63V${63+154*(n-1)}`,ease(f,2,10+4*n),c.pop,20)}</svg>:null}
   {rows.map((line:string,i:number)=>{const t=k(i),sel=i===active;return <div key={i} style={{...at(side?i*482:0,159+(side?0:154*i),side?431:900,side?274:128),...center,justifyContent:side?'center':'flex-start',gap:30,opacity:t,transform:`translate(${(1-t)*(side?0:88)}px,${(1-t)*(side?(i?77:-77):0)}px)`}}>
    {!side?<div style={{...center,width:74,height:74,marginLeft:14,border:`10px solid ${c.paper}`,borderRadius:'50%',background:sel?c.hot:c.ink,color:c.paper}}/>:null}
    <div style={{...center,...row(line,side?718:662),width:side?432:748,height:side?274:127,boxSizing:'border-box',background:sel?c.pop:c.paper,color:c.ink,padding:side?'16px 31px':'0 35px',whiteSpace:side?'normal':'nowrap',overflowWrap:'anywhere',textAlign:'center',borderRadius:corners}}>{line}</div>
   </div>})}
  </div>;
 }
 if(loose||bold){
  return <div aria-label="逐项讲解" style={mount}>
   <div style={{...at(0,0,911,136),...center,...heading(title,790),background:id==='sketch'?c.base:c.pop,color:id==='sketch'?c.pop:c.ink,clipPath:clip,transform:`rotate(${rotation}deg)`,border:id==='comic'?`7px solid ${c.ink}`:undefined}}>{title}</div>
   {rows.map((line:string,i:number)=>{const t=k(i),sel=i===active,sig=(i%2?1:-1)*dir;return <div key={i} style={{...at(loose?28+sig*31:0,163+i*156,loose?855:910,137),...center,justifyContent:'flex-start',gap:25,paddingLeft:52,background:sel?(id==='sticky'?c.hot:c.pop):c.paper,color:c.ink,borderRadius:corners,clipPath:clip,border:id==='comic'?`7px solid ${c.ink}`:undefined,borderLeft:bold?`18px solid ${sel?c.hot:c.line}`:undefined,opacity:t,transform:`translateX(${(1-t)*sig*150}px) rotate(${loose?sig*2.4:rotation}deg) scale(${1-(1-t)*.08})`}}>
    <span style={{font:`bold 49px ${mono}`,color:c.ink}}>0{i+1}</span><span style={row(line,648)}>{line}</span>
    {id==='sticky'?<div style={{...at(605,-4,117,30),background:'#fff8',transform:'rotate(4deg)'}}/>:null}
    {id==='sketch'&&sel?<svg style={at(134,93,635,50)}>{trace('M5 26Q250 3 586 17',ease(f,7+i*4,17+i*4),c.line,8)}</svg>:null}
   </div>})}
  </div>;
 }
 const light=editorial&&id!=='film',bg=light?c.paper:c.base,fg=light?c.ink:c.paper;
 return <div aria-label="重点清单" style={{...mount,...card,height:h+29,background:id==='blueprint'?`${grid(c.pop+'24')},${bg}`:bg,color:fg,transform:`translateY(${(1-start)*70}px) rotate(${rotation}deg)`}}>
  {id==='film'?[13,h-2].map(y=><div key={y} style={{...at(23,y,869,15),background:perforation(c.pop)}}/>):null}
  {id==='archive'?<div style={{...at(0,-36,331,39),background:c.pop,clipPath:'polygon(0 0,88% 0,100% 100%,0 100%)'}}/>:null}
  <div style={{...at(43,22,831,119),...center,...heading(title),justifyContent:tech?'flex-start':'center',color:light?c.ink:c.pop}}>{id==='terminal'?'› ':''}{title}</div>
  {sep(43,146,817*start,light?c.line:c.pop)}
  {rows.map((line:string,i:number)=>{const t=k(i),sel=i===active;return <div key={i} style={{...at(41,169+154*i,830,131),...center,...row(line),gap:29,justifyContent:'flex-start',paddingLeft:25,background:sel?c.pop:'transparent',color:sel?c.ink:fg,borderBottom:`2px solid ${fg}43`,opacity:t,clipPath:`inset(0 ${100*(1-t)}% 0 0)`,borderRadius:corners/2}}>
   {tech?<span style={{font:`bold 48px ${mono}`}}>{id==='terminal'?'>':'0'+(i+1)}</span>:<svg width="56" height="56"><circle cx="28" cy="28" r="25" stroke="currentColor" strokeWidth="3" fill="none"/>{trace('M15 28L26 39L42 17',ease(f,5+i*4,14+i*4),'currentColor',5)}</svg>}{line}
  </div>})}
 </div>;
}
