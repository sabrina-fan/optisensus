import React from 'react';
import plan from './plan.json';

// The render is completely local. A finished project only needs this file and its plan.
export const layouts={
 swiss:['#18191b','#121315','#ffdf55','#ff4839','#fffdf5','#c3271c'],
 comic:['#24163e','#1a1033','#ffe647','#ff405d','#fff9ee','#7628bc'],
 film:['#121315','#1a191b','#ffd890','#f58857','#fff9eb','#99572f'],
 blueprint:['#0c3673','#082450','#96f8fa','#ffcb59','#f3fbff','#175b9f'],
 terminal:['#051916','#092822','#6effad','#ffc151','#e9fff3','#007657'],
 collage:['#34283d','#291c2b','#ffed74','#fd6683','#fff9e4','#a3264d'],
 archive:['#243831','#213731','#ecd49c','#d96142','#fff9e7','#7b3927'],
 kinetic:['#151622','#15151f','#dfff36','#ff5a3b','#fcfff1','#5956c8'],
 news:['#091937','#0c2147','#ffe267','#ff3951','#ffffff','#1a4a9d'],
 magazine:['#381024','#351128','#ffd3cb','#ee5065','#fff8ed','#a40d48'],
 sticky:['#253941','#1c2934','#fff063','#86f4c4','#fff9e7','#1b7369'],
 route:['#09263a','#062733','#85f1c8','#ff933e','#f9ffff','#066e79'],
 minimal:['#232927','#17251e','#c6f695','#e07e51','#f7fbf2','#426352'],
 compare:['#161e36','#14223c','#83e4ff','#ff9a58','#fff9ee','#2851a3'],
 neon:['#150a2c','#190b35','#61f5fe','#ff6abb','#fff4ff','#6637cb'],
 sketch:['#123733','#102c2a','#ffe891','#f59c89','#fbffe9','#216250']
};
export type Family=keyof typeof layouts;
export type Palette={base:string;ink:string;pop:string;hot:string;paper:string;line:string};
const data=plan as any;
export const family=Object.prototype.hasOwnProperty.call(layouts,data.design)?data.design as Family:null;
export const palette=(base:Palette):Palette=>{
 const [background,ink,pop,hot,paper,line]=family?layouts[family]:[];
 const target:Palette=family?{base:background,ink,pop,hot,paper,line}:base;
 if(!data.stylePalette||Object.keys(data.stylePalette).length===0)return target;
 const custom={...target};
 for(const k of Object.keys(target) as (keyof Palette)[]){
  const c=data.stylePalette[k];if(typeof c!=='string')continue;
  if(/^#[a-f0-9]{6}$/i.test(c))custom[k]=c;else if(/^#[a-f0-9]{3}$/i.test(c))custom[k]=c.replace(/[^#]/g,x=>x+x);
 }
 // Caption and document contrast are more important than a supplied swatch.
 const lum=(c:string)=>[1,3,5].reduce((a,i,k)=>{const v=parseInt(c.slice(i,i+2),16)/255;return a+[.2126,.7152,.0722][k]*(v<.04045?v/12.92:((v+.055)/1.055)**2.4)},0);
 if(Math.min(lum(custom.pop),lum(custom.paper))+.05<4.5*(Math.max(lum(custom.ink),lum(custom.base))+.05))return target;
 if(lum(custom.line)>.16){
  custom.line='#'+[1,3,5].map(i=>Math.round(parseInt(custom.line.slice(i,i+2),16)*.78).toString(16).padStart(2,'0')).join('');
 }
 return custom;
};
export const styleVersion=(Math.abs(Number(data.styleVariant??data.art?.variant)||0)%3)|0;
export const bookName=String(data.title||'').split(/[：:｜|]/)[0].replace(/[《》]/g,'').trim();
export const bookLabel=bookName.length>0&&bookName.length<=13?bookName:'阅读笔记';
export const sim='"Noto Serif SC","SimSun",serif',kai='"KaiTi","STKaiti","SimSun",serif';
export const sans='"Microsoft YaHei","Noto Sans SC",sans-serif',mono='Consolas,"Microsoft YaHei",monospace';
export const face=['film','magazine','minimal','archive'].includes(family||'')?sim:family==='sketch'?kai:family==='terminal'?mono:sans;
export const length=(str:string)=>Array.from(str).reduce((l,ch)=>l+(/[A-Z0-9]/.test(ch)?.76:/[a-z\s,.:]/.test(ch)?.58:1),0);
export const typeFit=(text:string,limit:number,w:number,font=face):React.CSSProperties=>({fontFamily:font,fontWeight:900,whiteSpace:'nowrap',fontSize:Math.min(limit,Math.floor(w/Math.max(1,length(text)))),lineHeight:1.21});
export const center:React.CSSProperties={display:'flex',justifyContent:'center',alignItems:'center'};
export const at=(left:number,top:number,width:number,height:number):React.CSSProperties=>({position:'absolute',left,top,width,height,boxSizing:'border-box'});
export const ease=(f:number,start=0,stop=10)=>1-(1-Math.min(1,Math.max(0,(f-start)/(stop-start))))**3;
export const ripped='polygon(0 4%,9% 0,17% 5%,24% 2%,39% 4%,53% 1%,62% 4%,83% 0,94% 3%,100% 1%,99% 31%,100% 55%,99% 83%,100% 96%,94% 100%,74% 96%,55% 99%,36% 96%,19% 100%,2% 96%,0 74%,1% 53%)';
export const slash='polygon(3% 0, 100% 0, 97% 100%,0 100%)';
export const folded='polygon(0 0,100% 0,100% 82%,94% 100%,0 100%)';
export const dots='radial-gradient(#12082c47 2px, transparent 3px) 0 0 / 13px 13px';
export const musicBar=(color:string)=>`repeating-linear-gradient(110deg, ${color} 0 12px, transparent 12px 23px)`;
export const perforation=(color:string)=>`repeating-linear-gradient(90deg, ${color} 0 34px,transparent 34px 61px)`;
export const grid=(color:string,step=44)=>`linear-gradient(${color} 1.5px,transparent 1.5px) 0 0/${step}px ${step}px,linear-gradient(90deg,${color} 1.5px,transparent 1.5px) 0 0/${step}px ${step}px`;
export const trace=(d:string,t:number,c:string,w=8)=><path d={d} fill="none" stroke={c} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" pathLength="1" strokeDasharray="1" strokeDashoffset={1-t}/>;
// Treat the library as data. A catalog row can select texture and easing, never CSS.
export const art=data.art||{};
export const artPattern=(c:Palette)=>{
 const neutral=`${c.paper}36`,hi=`${c.pop}66`;
 switch(art.texture){
  case 'grid':return grid(neutral,45);
  case 'dots':return `radial-gradient(${neutral} 3px,transparent 4px) 0 0 / 23px 23px`;
  case 'fiber':return `repeating-linear-gradient(130deg,${neutral} 0 2px,transparent 2px 10px)`;
  case 'light':return `radial-gradient(at 15% 78%,${hi},transparent 56%)`;
  case 'ink':return `radial-gradient(ellipse at 19% 72%,${hi},transparent 31%),radial-gradient(ellipse at 81% 63%,${neutral},transparent 13%)`;
  case 'rules':return `repeating-linear-gradient(0deg,${neutral} 0 2px,transparent 2px 47px)`;
  case 'pixel':return `repeating-conic-gradient(${neutral} 0 25%,transparent 0 50%) 0 0 / 36px 36px`;
  case 'scan':return `repeating-linear-gradient(0deg,${neutral} 0 2px,transparent 2px 13px)`;
  default:return '';
 }
};
export const artEntry=(f:number):React.CSSProperties=>{
 const k=1-ease(f,-2,11+styleVersion),d=styleVersion===1?-1:1;
 switch(art.gesture){
  case 'print':return {transform:`scale(${1+.19*k}) rotate(${d*k*5}deg)`};
  case 'trace':return {transform:`translateX(${-31*k}px)`};
  case 'snap':return {transform:`scale(${1-.16*k}) rotate(${-3*d*k}deg)`};
  case 'orbit':return {transform:`rotate(${d*k*9}deg) translateY(${23*k}px)`};
  case 'step':return {transform:`translateY(${36*k}px)`};
  case 'drift':return {transform:`translate(${d*51*k}px,${23*k}px)`};
  case 'fold':return {transform:`perspective(1080px) rotateX(${26*k}deg)`};
  case 'wash':return {opacity:1-.42*k};
  case 'scan':return {transform:`scaleY(${1-.16*k})`};
  case 'slide':return {transform:`translateX(${95*k*d}px)`};
  default:return {};
 }
};
