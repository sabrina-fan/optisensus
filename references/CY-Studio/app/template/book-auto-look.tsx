import React from 'react';
import {AbsoluteFill as Fill,useCurrentFrame} from 'remotion';
import raw from './plan.json';
import {family,palette,Family,artEntry,artPattern} from './book-auto-family';
import {BookHero} from './book-auto-hero';
import {BookSubtitle} from './book-auto-overlays';
type Original='ledger'|'prism'|'paper'|'stride';
export type Look=Original|Family;
const original:Original=['paper','stride','ledger','prism'].includes((raw as any).design)?(raw as any).design:'paper';
export const look:Look=family||original;
export const themes={
 ledger:{base:'#0c362e',ink:'#11332d',pop:'#dcff62',hot:'#f57241',paper:'#fffcef',line:'#298060'},
 prism:{base:'#101724',ink:'#0d2234',pop:'#63f6ea',hot:'#fa6152',paper:'#effdff',line:'#089b9c'},
 paper:{base:'#193c39',ink:'#103b35',pop:'#ffe06a',hot:'#da4729',paper:'#fff9e9',line:'#bf3821'},
 stride:{base:'#332151',ink:'#271945',pop:'#ffc087',hot:'#fd714b',paper:'#fff9f1',line:'#653cd6'}
};
export const th=palette(themes[original]);
export const cn='"Noto Sans SC","Microsoft YaHei",sans-serif';
export const serif='"Noto Serif SC","SimSun",serif';
export const box=(left:number,top:number,width:number,height:number):React.CSSProperties=>({position:'absolute',left,top,width,height,boxSizing:'border-box'});
export const flex:React.CSSProperties={display:'flex',alignItems:'center',justifyContent:'center'};
export const u=(f:number,a=0,b=10)=>Math.max(0,Math.min(1,(f-a)/Math.max(1,b-a)));
export const smooth=(f:number,a=0,b=10)=>{const t=u(f,a,b);return t*t*(3-2*t)};
export const out=(f:number,a=0,b=10)=>1-(1-u(f,a,b))**3;
export const pen=(d:string,t:number,color:string,width=13)=><path d={d} stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" pathLength="1" fill="none" strokeDasharray="1" strokeDashoffset={1-t}/>;
const jag=Array.from({length:35},(_,i)=>[(100-i*100/34)+'% 100%',(100-(i+.5)*100/34)+'% 97.8%']).flat().slice(0,-1).join(',');
export const tear='polygon(0 0,100% 0,'+jag+')';
export const Codes=({w=170}:{w?:number})=><div style={{width:w,height:40,background:'repeating-linear-gradient(90deg,currentColor 0 4px,transparent 4px 9px,currentColor 9px 12px,transparent 12px 14px,currentColor 14px 23px,transparent 23px 29px,currentColor 29px 31px,transparent 31px 36px)'}}/>;
export const Corners=({w,h,t,color='#fff',len=78}:{w:number;h:number;t:number;color?:string;len?:number})=><svg width={w} height={h} style={{...box(0,0,w,h),overflow:'visible'}}>{[[0,0,1,1],[w,0,-1,1],[w,h,-1,-1],[0,h,1,-1]].map(([x,y,a,b],i)=><g key={i} transform={`translate(${x} ${y}) scale(${a} ${b})`}>{pen('M0 '+len+' V0 H'+len,t,color,8)}</g>)}</svg>;
export const Paw=({color=th.ink}:{color?:string})=><svg width="76" height="76" viewBox="0 0 76 76" fill={color}><path d="M18 47C40 13 63 46 62 56C60 72 45 65 37 65C29 65 14 73 12 60Q10 54 18 47Z"/>{[[10,32,6],[27,18,8],[48,16,8],[65,31,7]].map(([x,y,r],i)=><ellipse key={i} cx={x} cy={y} rx={r} ry={r*1.35} transform={`rotate(${-27+18*i} ${x} ${y})`}/>)}</svg>;
function Headline({str,f}:{str:string;f:number}){
 const t=out(f,-2,10),v=out(f,4,16);
 let at=str.indexOf('宠物短视频');if(at<1)at=str.includes('视频')&&str.indexOf('视频')+2<str.length-2?str.indexOf('视频')+2:Math.ceil(str.length/2);
 const cut=(raw as any).heroBreak;
 if(cut>0&&cut<Array.from(str).length)at=Array.from(str).slice(0,cut).join('').length;
 const a=str.slice(0,at),b=str.slice(at);
 const heading=(s:string,max:number,w=884)=>({fontSize:Math.min(max,w/Math.max(1,s.length)),fontWeight:950,letterSpacing:'-.025em',lineHeight:1.23,whiteSpace:'nowrap'} as React.CSSProperties);
 if(look==='ledger')return <div aria-label="开场小票" style={{...box(86,1040,896,412),transform:`translateY(${62*(1-t)}px) rotate(-4deg)`,filter:'drop-shadow(0 16px 7px #061d2155)'}}>
 <div style={{...box(0,0,896,412),padding:'38px 45px',background:th.paper,color:th.ink,clipPath:tear}}>
 <div style={{...flex,justifyContent:'space-between',borderBottom:'4px dashed #214a46',paddingBottom:19,fontSize:39,fontWeight:800}}><span>《{String((raw as any).title||'').split(/[：:]/)[0].slice(0,12)||'书中案例'}》</span><Codes/></div>
 <div style={{...heading(str,143,790),...flex,height:205,transform:`translateX(${-46*(1-t)}px)`}}>{str}</div><div style={{height:14,width:800*v,background:th.hot}}/></div></div>;
 if(look==='stride')return <div aria-label="开场对话" style={{...box(59,944,959,516),fontWeight:950}}>
 <div style={{...heading(a,99,749),...flex,background:'#fff',color:th.ink,borderRadius:'64px 64px 64px 9px',padding:'26px 43px',width:'max-content',gap:21,transform:`translateX(${-100*(1-t)}px)`,boxShadow:'0 12px 0 #31185355'}}><Paw color={th.line}/>{a}</div>
 <div style={{...heading(b,150,750),position:'absolute',right:16,top:207,padding:'16px 50px 25px',background:th.pop,borderRadius:'65px 65px 8px 65px',color:th.ink,transform:`translateX(${110*(1-v)}px) rotate(-3deg)`,opacity:v,boxShadow:'0 14px 0 #31185355'}}>{b}</div></div>;
 if(look==='prism')return <><div aria-label="相机开场" style={box(78,274,918,1100)}><Corners w={918} h={1100} t={out(f,0,9)} color={th.pop}/><div style={{...box(38,31,560,53),font:'bold 38px Consolas',color:'white',letterSpacing:3,textShadow:'0 2px 5px #121927'}}> <span style={{color:th.hot}}>●</span> REC　00:00:0{Math.floor(f/30)}</div></div>
 <div style={{...box(120,937,864,392),textShadow:'0 8px 19px #0c192dd9'}}><div style={{...heading(a,112,784),transform:`translateX(${(t-1)*53}px)`}}>{a}</div><div style={{...heading(b,129,808),marginTop:13,color:th.pop,clipPath:`inset(0 ${100*(1-v)}% 0 0)`}}>{b}</div></div></>;
 return <div aria-label="手写开篇" style={{...box(66,961,948,510),fontFamily:serif,transform:'rotate(-3deg)',textShadow:'0 5px 11px #000b,0 2px 40px #18140eab'}}>
 <div style={{...heading(a,109),transform:`translateY(${44*(1-t)}px)`}}>{a}</div><div style={{...heading(b,156,918),color:th.pop,opacity:v,transform:`translateY(${32*(1-v)}px)`}}>{b}</div>
 <svg style={box(0,291,933,100)} viewBox="0 0 933 100">{pen('M19 57 Q396 3 900 47 L725 69',smooth(f,10,25),'#ff6e45',17)}</svg></div>;
}
const pick=/AI宠物经济|除味喷雾|猫抓板|胸背带|一件代发|商品图|尺码表|胸围|左下角|宠物视频|第[0-9]+页|短视频|DeepSeek|AI|拍法|直尺|鞋带|评论区|商品|图文|流量|普通人|这本书|选品/;
export function Caption({c,hero}:{c:any;hero:boolean}){
 const f=useCurrentFrame(),str=c.text||'',key=(str.match(pick)||[])[0]||(c.keyword&&str.includes(c.keyword)?c.keyword:''),k=key?str.indexOf(key):0;
 const t=out(f,-1,6),letters=Array.from(str).reduce((acc:number,ch:any)=>acc+(/[\u0000-\u00ff]/.test(ch)?.62:1),0);
 const size=Math.min(look==='paper'?84:79,Math.floor(879/Math.max(1,letters+.45)));
 const body=(color:string)=><span>{key?<>{str.slice(0,k)}<span style={{color}}>{key}</span>{str.slice(k+key.length)}</>:str}</span>;
 if(family)return hero?<BookHero text={str} f={f} c={th}/>:<BookSubtitle text={str} f={f} c={th} content={body}/>;
 if(hero)return <><Fill style={{background:'linear-gradient(transparent 33%,#08101a08 40%,#050a1399 78%,#19162744)'}}/>{artPattern(th)?<Fill style={{background:artPattern(th),opacity:.54,maskImage:'linear-gradient(transparent 38%,black 72%,transparent 91%)'}}/>:null}<Fill style={artEntry(f)}><Headline str={str} f={f}/></Fill></>;
 const compact=look==='ledger'||look==='stride';
 return <><Fill style={{background:'linear-gradient(transparent 65%,#070e1633 78%,transparent 92%)'}}/>
 <div aria-label="口播字幕" style={{...box(32,1372,1016,168),...flex,fontSize:size,fontWeight:920,lineHeight:1.32,whiteSpace:'nowrap',letterSpacing:'-.015em',transform:`translateY(${(1-t)*10}px)`}}>
 {compact?<div style={{display:'flex',alignItems:'center',gap:19,padding:'11px 30px 18px',background:look==='ledger'?'#0b342ef5':'#2b194cf0',color:'white',borderRadius:look==='ledger'?8:'37px 37px 37px 7px',boxShadow:look==='ledger'?'0 7px 0 #b2d13d':'0 7px 0 #f9bc83'}}>{look==='ledger'?<span style={{width:10,height:size*.83,background:th.pop}}/>:null}{body(th.pop)}</div>:
 <div style={{fontFamily:look==='paper'?serif:cn,WebkitTextStroke:look==='paper'?'10px #151a18':'9px #091827',paintOrder:'stroke fill',textShadow:'0 8px 13px #041218b0'}}>{body(th.pop)}</div>}
 </div></>;
}
