// Each copy imports the selected layout with its own immutable palette and art direction.
import React from 'react';
import {AbsoluteFill,Sequence,useCurrentFrame} from 'remotion';
import {th,box,Corners,out,pen,smooth,look} from './book-auto-look';
import {family,bookName} from './book-auto-family';
import {ActionLayer} from './book-auto-actions';
import {Explain} from './book-auto-explain';
import {BookLabel,LinkPrompt} from './book-auto-overlays';
export {Caption,th,cn} from './book-auto-look';
export {ReadPage} from './book-auto-paper';

function Accent({s}:any){
 const f=useCurrentFrame(),{role,hold,at}=s.mix;
 const t=out(f,0,9),fade=role==='link'?1:1-smooth(f,Math.max(0,hold-6),hold);
 const label=bookName.length<=13?`《${bookName}》`:s.keyword;
 let element:React.ReactNode=null;
 if(role==='explain' && s.explain)element=<Explain spec={s.explain}/>;
 if(role==='action')element=<ActionLayer scene={{...s,from:s.from+at,to:s.from+at+hold}}/>;
 if(role==='focus')element=<div aria-label="取景合焦" style={{...box(154,399,750,753),opacity:t,transform:`scale(${1.09-.09*t})`}}><Corners w={750} h={753} t={t} color={look==='prism'||family?th.pop:'white'} len={family?74:104}/></div>;
 if(role==='cross')element=<svg aria-label="否定双笔" style={box(0,0,1080,1920)}>{['#fff',th.hot].map((color,i)=><g key={i}>{pen('M302 586 Q552 768 757 1029',smooth(f,4,12),color,i?24:38)}{pen('M744 558 Q576 762 323 1040',smooth(f,8,16),color,i?24:38)}</g>)}</svg>;
 if(role==='label' && label)element=family?<BookLabel text={label} f={f} c={th}/>:<div aria-label="书名批注" style={{position:'absolute',left:70,top:256,transform:`rotate(${look==='prism'?0:-3}deg) translateX(${(t-1)*49}px)`,opacity:t,padding:'13px 28px 19px',fontSize:Math.min(54,784/label.length),fontWeight:900,background:th.paper,color:th.ink,boxShadow:'0 8px 26px #0d102944'}}>{label}<svg style={{...box(0,67,310,44),width:'100%'}} viewBox="0 0 310 44" preserveAspectRatio="none">{pen('M12 26 Q156 9 296 19',smooth(f,15,27),th.hot,9)}</svg></div>;
 if(role==='link')element=family?<LinkPrompt text={s.text} f={f} c={th}/>:<svg aria-label="左下角链接" style={{...box(62,886,630,452),opacity:t}}>{[th.ink,th.pop].map((c,i)=><g key={i}>{pen(look==='prism'?'M328 226H195L55 375 M63 287L55 375L153 372':'M338 212 Q260 323 61 384 M113 296 L58 383 L174 397',smooth(f,2,14),c,i?18:32)}</g>)}<circle cx="59" cy="381" r={16+53*out(f,11,23)} stroke={th.pop} strokeWidth="8" fill="none" opacity={f<11?0:1-smooth(f,12,24)}/></svg>;
 return <AbsoluteFill style={{opacity:fade,pointerEvents:'none'}}>{element}</AbsoluteFill>;
}
export function Decoration({s}:any){
 const {role,at,hold}=s.mix;
 if(!['focus','cross','label','explain','action','link'].includes(role)||hold<1)return null;
 return <Sequence from={at} durationInFrames={hold} name={role}><Accent s={s}/></Sequence>;
}
