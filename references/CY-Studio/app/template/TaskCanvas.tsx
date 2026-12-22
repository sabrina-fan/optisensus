import React from 'react';
import {AbsoluteFill, Freeze, Img, OffthreadVideo, Sequence, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import data from './data.json';

export type Stop = {frame:number;x:number;y:number;zoom:number;bend:number;title:string;detail:string;media?:string;mediaFrames?:number};
export type Route = {from:number;to:number;stops:Stop[]};
const clamp=(x:number)=>Math.min(1,Math.max(0,x));
const ease=(x:number)=>{const t=clamp(x);return t*t*t*(10+t*(-15+6*t));};
const mix=(x:number,y:number,t:number)=>x+(y-x)*t;

export function TaskCanvas({route,colors}:{route:Route;colors?:Record<string,string>}) {
  const f=useCurrentFrame(),{width:w,height:h,fps}=useVideoConfig();
  const t=f+route.from, p=h>=w, u=Math.min(w,h)/1080;
  const c={bg:'#142521',card:'#243b34',ink:'#f5f1df',accent:'#bce2a5',line:'#668a76',...colors};
  const stops=route.stops, tail=stops[stops.length-1];
  const fade=ease(f/(fps*.70))*ease((route.to-1-t)/(fps*.87));
  const j=stops.findIndex(s=>s.frame>t), a=j<0?tail:stops[Math.max(0,j-1)], b=j<0?tail:stops[j];
  const s=a===b?0:ease((t-a.frame)/(b.frame-a.frame));
  const distance=Math.hypot(b.x-a.x,b.y-a.y)||1;
  const arc=4*s*(1-s)*b.bend;
  const x=mix(a.x,b.x,s)-(b.y-a.y)/distance*arc;
  const y=mix(a.y,b.y,s)+(b.x-a.x)/distance*arc;
  const z=mix(a.zoom,b.zoom,s)*(1-.13*Math.sin(Math.PI*s));
  const dw=w*(p?.79:.61), dh=h*(p?.48:.65), ax=w*(p?.5:.37), ay=h*(p?.39:.46);
  const coords=(node:Stop):[number,number]=>[node.x*w,node.y*h];
  const cap=data.captions.find(k=>k.from<=t&&t<k.to);
  if (!fade) return null;
  return <AbsoluteFill style={{background:c.bg,opacity:fade,overflow:'hidden',fontFamily:'Microsoft YaHei, sans-serif',color:c.ink}}>
    <AbsoluteFill style={{backgroundImage:
      'linear-gradient('+c.line+'30 1px,transparent 1px),linear-gradient(90deg,'+c.line+'30 1px,transparent 1px)',
      backgroundSize:54*u*z+'px '+54*u*z+'px',backgroundPosition:(ax-x*w*z)+'px '+(ay-y*h*z)+'px'}}/>
    <div style={{position:'absolute',inset:p?'0 0 33% 0':'0 32% 0 0',overflow:'hidden'}}>
    <div style={{position:'absolute',left:ax,top:ay,transformOrigin:'0 0',transform:'scale('+z+') translate('+(-x*w)+'px,'+(-y*h)+'px)'}}>
      <svg style={{position:'absolute',overflow:'visible'}} width={1} height={1}>
        {stops.slice(1).map((n,i)=>{
          const [x0,y0]=coords(stops[i]),[x1,y1]=coords(n),d=Math.hypot(n.x-stops[i].x,n.y-stops[i].y)||1;
          const qx=(x0+x1)/2-2*(n.y-stops[i].y)/d*n.bend*w,qy=(y0+y1)/2+2*(n.x-stops[i].x)/d*n.bend*h;
          return <path key={n.frame} d={`M${x0},${y0} Q${qx},${qy} ${x1},${y1}`} fill="none"
            stroke={c.accent} strokeWidth={4*u} strokeDasharray={18*u+' '+10*u} opacity={.72}/>;
        })}
      </svg>
      {stops.map((n,i)=>{
        const [nx,ny]=coords(n), focus=1-clamp(Math.hypot(n.x-x,n.y-y)*.8);
        const titleSize=Math.min(82*u,dw*.82/Math.max(6,n.title.length));
        return <section key={n.frame} style={{position:'absolute',left:nx-dw/2,top:ny-dh/2,width:dw,height:dh,
          boxSizing:'border-box',padding:36*u,background:c.card,border:'2px solid '+c.line,
          boxShadow:'0 '+18*u+'px '+44*u+'px #0005',opacity:.53+.47*focus}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',paddingBottom:19*u,borderBottom:'2px solid '+c.line,color:c.accent,font:'700 '+31*u+'px Consolas'}}>
            <span>{String(i+1).padStart(2,'0')} / {String(stops.length).padStart(2,'0')}</span><span>{'▰ '.repeat(i+1)+'▱ '.repeat(stops.length-i-1)}</span>
          </div>
          <div style={{fontSize:titleSize,fontWeight:900,lineHeight:1.13,marginTop:24*u,whiteSpace:'nowrap'}}>{n.title}</div>
          <div style={{fontSize:34*u,lineHeight:1.23,marginTop:13*u,height:86*u,overflow:'hidden'}}>{n.detail}</div>
          <div style={{position:'absolute',left:36*u,right:36*u,top:240*u,bottom:32*u,overflow:'hidden',background:c.bg}}>
            {n.media?.endsWith('.png') ? <Img src={staticFile(n.media)} style={{width:'100%',height:'100%',objectFit:'cover'}}/> :
              n.media ? <Freeze frame={Math.min(f,Math.max(0,n.frame-route.from)+(n.mediaFrames??1)-1)}>
                <Sequence from={Math.min(f,n.frame-route.from)} layout="none">
                  <OffthreadVideo muted src={staticFile(n.media)} style={{width:'100%',height:'100%',objectFit:'cover'}}/>
                </Sequence>
              </Freeze> : <svg width="100%" height="100%" viewBox="0 0 600 260" aria-hidden="true">
                {i===0 ? <g transform="translate(300 130)"><circle r="94" fill="none" stroke={c.line} strokeWidth="16"/><path d="M0 -94 A94 94 0 0 1 82 47" fill="none" stroke={c.accent} strokeWidth="17"/>
                  <path d="M0 -56 V0 L44 22" fill="none" stroke={c.ink} strokeWidth="9" strokeLinecap="round"/></g> : i%3===1 ?
                  [0,1,2].map(k=><g key={k} transform={'translate('+(176+k*69)+' '+(31+(2-k)*29)+')'}><rect width="143" height="158" rx="4" fill={c.card} stroke={k===2?c.accent:c.line} strokeWidth="4"/><path d="M18 36H123 M18 66H76 M18 119H103" stroke={c.accent} strokeWidth="4"/></g>) :
                  <g>{[0,1,2].map(k=><g key={k} transform={'translate('+(138+k*150)+' 120)'}><circle r="42" fill={c.card} stroke={c.accent} strokeWidth="4"/><path d="M-16 3l11 11 23-28" fill="none" stroke={c.ink} strokeWidth="6"/></g>)}<path d="M180 120H246 M330 120H396" stroke={c.line} strokeWidth="5"/></g>}
              </svg>}
          </div>
        </section>;
      })}
    </div></div>
    <div style={{position:'absolute',left:p?w*.085:w*.71,top:p?h*.725:h*.20,width:w*(p?.39:.23),
      borderTop:2*u+'px solid '+c.line,paddingTop:22*u,font:'700 '+28*u+'px Consolas',lineHeight:1.7,color:c.accent}}>
      {String((a===b?stops.length:j)).padStart(2,'0')} / {String(stops.length).padStart(2,'0')}
      <div style={{marginTop:14*u,display:'flex',gap:8*u}}>{stops.map((n,i)=><i key={n.frame} style={{height:5*u,flex:1,background:i<=(a===b?stops.length-1:j-1)?c.accent:c.line}}/>)}</div>
    </div>
    <div style={{position:'absolute',left:p?w*.58:w*.71,top:p?h*.703:h*.31,width:w*(p?.34:.23),height:h*(p?.166:.47),
      outline:3*u+'px solid '+c.accent,overflow:'hidden',background:c.card,boxShadow:'0 10px 26px #0005'}}>
      {data.clips.filter(k=>k.from<route.to && k.from+k.length>route.from).map(k=>{
        const start=Math.max(k.from,route.from);
        return <Sequence key={k.file} from={start-route.from} durationInFrames={Math.min(route.to,k.from+k.length)-start} name="口播原画">
          <OffthreadVideo muted src={staticFile(k.file)} trimBefore={start-k.from} style={{width:'100%',height:'100%',objectFit:'cover',objectPosition:'50% 34%'}}/>
        </Sequence>;
      })}
    </div>
    {cap&&fade>.999&&<div style={{position:'absolute',bottom:p?'9%':'6.5%',left:'6%',right:'6%',textAlign:'center'}}><b style={{fontSize:Math.min(43*u,w*.8/Math.max(6,cap.text.length)),whiteSpace:'nowrap',background:'#141719',color:'#fff',padding:'.2em .5em'}}>{cap.text}</b></div>}
  </AbsoluteFill>;
}
