import React from 'react';
import {AbsoluteFill, useCurrentFrame, useVideoConfig} from 'remotion';
import data from './data.json';
import {captionSize, palette, type RevisionLook} from './RevisionLook';

type Card = {frame:number; title:string; x:number; y:number; zoom:number};
export type Camera = {from:number; to:number; returnFrames:number; cards:Card[]};
const clamp = (v:number) => Math.max(0,Math.min(1,v));
const ease = (v:number) => { const t=clamp(v); return t*t*t*(10+t*(-15+6*t)); };
const lerp = (a:number,b:number,t:number) => a+(b-a)*t;
const defaultTheme={bg:'#ece8df',card:'#fffdf8',ink:'#212a28',accent:'#a14832',line:'#b8b3a5',muted:'#535e59'};

export function CodexCamera({camera,revision}:{camera:Camera; revision?:RevisionLook}) {
  const f=useCurrentFrame();
  const {width:w,height:h,fps}=useVideoConfig();
  const duration=camera.to-camera.from;
  const intro=Math.min(.55*fps,duration*.15);
  const back=ease((f-(duration-1-camera.returnFrames))/camera.returnFrames);
  const enter=ease(f/intro);
  const theme=palette(revision)??revision?.effectColors??defaultTheme;
  const s=Math.min(w,h)/1080, portrait=h>=w;
  const anchorY=h*.47;
  const X=w*.92, Y=h*.62;
  const nodes=camera.cards.map(c=>({...c,t:c.frame-camera.from,px:c.x*X,py:c.y*Y}));
  const poses=[{t:0,px:0,py:0,zoom:.74},...nodes.map((node,i)=>({
    ...node,t:i===0 ? Math.max(intro,node.t) : Math.max(intro+1,node.t),
  }))];
  const i=Math.max(1,poses.findIndex((point,index)=>index>0 && f<=point.t));
  const a=f>poses.at(-1)!.t ? poses.at(-1)! : poses[i-1], b=f>poses.at(-1)!.t ? a : poses[i];
  const t=a===b ? 1 : ease((f-a.t)/(b.t-a.t));
  const x=lerp(lerp(a.px,b.px,t),0,back), y=lerp(lerp(a.py,b.py,t),0,back);
  const z=lerp(lerp(a.zoom,b.zoom,t),.74,back);
  const cap=data.captions.find(c=>c.from<=f+camera.from && f+camera.from<c.to);
  const cardW=w*(portrait?.61:.40), cardH=h*(portrait?.16:.25);
  return <AbsoluteFill style={{opacity:enter*(1-back),color:theme.ink,background:theme.bg,
    fontFamily:'Microsoft YaHei, sans-serif',overflow:'hidden'}}>
    <AbsoluteFill style={{backgroundImage:'radial-gradient('+theme.line+' 1px, transparent 1.5px)',
      backgroundSize:44*s*z+'px '+44*s*z+'px',backgroundPosition:((w/2-x*z)%(44*s*z))+'px '+((anchorY-y*z)%(44*s*z))+'px'}}/>
    <div style={{position:'absolute',left:w/2,top:anchorY,width:0,height:0,transform:'scale('+z+') translate('+(-x)+'px,'+(-y)+'px)'}}>
      <svg width={4*X} height={4*Y} viewBox={[-2*X,-2*Y,4*X,4*Y].join(' ')} style={{position:'absolute',left:-2*X,top:-2*Y,overflow:'visible'}}>
        <polyline points={nodes.map(n=>n.px+','+n.py).join(' ')} fill="none" stroke={theme.accent} strokeOpacity={.55} strokeWidth={3*s}/>
      </svg>
      {nodes.map((n,j)=> <div key={j} style={{position:'absolute',left:n.px-cardW/2,top:n.py-cardH/2,width:cardW,height:cardH,
        boxSizing:'border-box',background:theme.card,border:'1px solid '+theme.line,borderLeft:6*s+'px solid '+theme.accent,
        boxShadow:'0 '+12*s+'px '+36*s+'px #272e2920',padding:25*s,display:'flex',justifyContent:'center',flexDirection:'column',gap:12*s}}>
        <div style={{color:theme.accent,fontFamily:'Consolas, monospace',fontSize:23*s,fontWeight:750}}>{String(j+1).padStart(2,'0')}</div>
        <div style={{fontSize:(portrait?48:51)*s,lineHeight:1.18,fontWeight:800,overflowWrap:'anywhere'}}>{n.title}</div>
      </div>)}
    </div>
    {cap && <div style={{position:'absolute',bottom:portrait?'8%':'6%',left:'8%',right:'8%',textAlign:'center'}}>
      <span style={{background:'#19181af0',color:'#fffaf3',fontSize:42*s*captionSize(revision),lineHeight:1.45,
        fontWeight:750,padding:'.15em .42em',boxDecorationBreak:'clone',WebkitBoxDecorationBreak:'clone',overflowWrap:'anywhere'}}>{cap.text}</span>
    </div>}
  </AbsoluteFill>;
}
