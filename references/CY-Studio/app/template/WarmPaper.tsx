import React from 'react';
import {AbsoluteFill, OffthreadVideo, Sequence, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import data from './data.json';
import {palette, captionSize, motionScale, type RevisionLook} from './RevisionLook';
import {Illustration, ReplacementTrack} from './ReplacementTrack';

const paper = '#f4eee2';
const ink = '#2e221b';
const red = '#c3422f';
const pencil = '#8a7664';
const ease = (n:number) => {const t = Math.min(1, Math.max(0,n)); return t*t*(3-2*t);};
const lerp = (a:number,b:number,t:number) => a+(b-a)*t;

function Doodle({variant, progress}:{variant:number;progress:number}) {
  const sketches = [
    {path:'M25 31 Q24 23 35 23 L94 23 Q105 24 105 35 L105 75 Q104 84 95 84 L65 84 L43 101 L46 84 L35 84 Q25 82 25 72 Z M40 44 L88 44 M40 60 L78 60', mark:'M76 102 L85 108 L102 92'},
    {path:'M69 20 Q42 15 35 43 Q32 58 45 70 Q51 77 51 86 L75 86 Q75 77 84 66 Q96 54 92 40 Q87 24 69 20 Z M53 94 L74 94 M56 102 Q64 108 71 102 M63 83 L63 57 L74 45 M63 57 L53 47', mark:'M19 44 L10 40 M104 26 L113 17 M107 56 L119 58'},
    {path:'M23 31 L24 91 L105 92 M40 76 L40 64 L52 64 L52 76 Z M64 76 L64 53 L76 53 L76 76 Z M88 76 L88 39 L100 39 L100 76 Z', mark:'M36 51 Q58 43 91 20 M81 21 L94 18 L92 30'},
  ];
  const sketch = sketches[variant % sketches.length];
  return <svg width="100%" height="100%" viewBox="0 0 128 118" aria-hidden="true">
    <path d={sketch.path} pathLength={1} fill="none" stroke={ink} strokeWidth="3.8" strokeLinecap="round" strokeLinejoin="round" strokeDasharray={1} strokeDashoffset={1-progress}/>
    <path d={sketch.mark} pathLength={1} fill="none" stroke={red} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" strokeDasharray={1} strokeDashoffset={1-ease((progress-.48)/.52)}/>
  </svg>;
}

export function WarmPaper({revision}:{revision?:RevisionLook}) {
  const colors = palette(revision);
  const paperColor = colors?.bg ?? paper, inkColor = colors?.ink ?? ink;
  const accent = colors?.accent ?? red;
  const f = useCurrentFrame();
  const {width:w,height:h,fps} = useVideoConfig();
  const tall = h > w*1.1;
  const u = Math.min(w,h)/1080;
  const beats = data.beats;
  const index = beats.reduce((at,beat,i) => f>=beat.frame ? i : at,0);
  const track = beats.slice(1).reduce((position,b,i) => position+ease((f-b.frame+fps*.14)/(fps*.58*motionScale(revision,i+1))),0);
  const inkOn = ease((f-(beats[index]?.frame ?? 0)+fps*.08)/(fps*.7));
  const inset = ease(f/(fps*.9))*ease((data.frames-1-f)/(fps*.8));
  const cap = data.captions.find(c => c.from<=f && f<c.to);
  const vw = w*(tall?.80:.45), vh = h*(tall?.43:.57);
  const vx = w*(tall?.085:.49), vy = h*(tall?.39:.195);
  const tx = w*.07, tw = w*(tall?.86:.37), top = h*(tall?.115:.235);
  const cardStep = tall ? w*.92 : w*.51;
  const maxTitle = Math.max(1, ...beats.map(b => Array.from(b.title).length));
  const titleSize = Math.min((tall?91:93)*u,tw/(maxTitle>8 ? 7.1 : 5.1));
  const hasBeats = beats.length>0;
  return <AbsoluteFill style={{backgroundColor:paperColor,color:inkColor,fontFamily:'Microsoft YaHei, sans-serif',overflow:'hidden'}}>
    <AbsoluteFill style={{opacity:inset*.26,backgroundImage:'radial-gradient(#b9a58d 0.7px, transparent 1px)',backgroundSize:8*u+'px '+8*u+'px'}}/>
    <div style={{position:'absolute',display:'flex',alignItems:'center',gap:18*u,left:tx,right:w*.07,top:h*.057,opacity:inset,borderBottom:'1px solid #c7b7a2',paddingBottom:16*u}}>
      <div style={{width:34*u,height:4*u,background:accent,flexShrink:0}}/>
      <span style={{flex:1,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',fontSize:24*u,fontWeight:750}}>{revision?.header ?? data.title}</span>
      {hasBeats && <span style={{fontFamily:'Consolas, monospace',fontSize:23*u,color:pencil,flexShrink:0}}>{String(index+1).padStart(2,'0')} / {String(beats.length).padStart(2,'0')}</span>}
    </div>
    {hasBeats && <div style={{position:'absolute',left:tx,top,width:tw,height:h*(tall?.245:.46),overflow:'hidden',opacity:inset}}>
      {beats.map((beat,i) => <div key={i} style={{position:'absolute',width:tw,left:(i-track)*cardStep,top:3*u}}>
        <div style={{fontFamily:'Consolas, monospace',fontSize:22*u,color:accent,marginBottom:14*u}}>NOTE {String(i+1).padStart(2,'0')}</div>
        <div style={{fontSize:titleSize,fontWeight:900,lineHeight:1.17,overflowWrap:'anywhere',display:'-webkit-box',WebkitBoxOrient:'vertical',WebkitLineClamp:2,overflow:'hidden'}}>{beat.title}</div>
        <svg width="86%" height={18*u} viewBox="0 0 352 18" preserveAspectRatio="none" style={{display:'block',marginTop:11*u,overflow:'visible'}} aria-hidden="true">
          <path d="M3 11 Q54 6 114 9 T239 7 Q289 6 347 4" pathLength={1} fill="none" stroke={accent} strokeWidth="5" strokeLinecap="round" strokeDasharray={1} strokeDashoffset={i<index?0:i===index?1-inkOn:1}/>
          <path d="M12 14 Q120 12 211 10 T329 8" pathLength={1} fill="none" stroke={accent} strokeWidth="2" opacity=".43" strokeLinecap="round" strokeDasharray={1} strokeDashoffset={i<index?0:i===index?1-inkOn:1}/>
        </svg>
      </div>)}
    </div>}
    <div style={{position:'absolute',left:lerp(0,vx,inset),top:lerp(0,vy,inset),width:lerp(w,vw,inset),height:lerp(h,vh,inset),background:colors?.card ?? '#fff9ef',padding:16*u*inset,paddingBottom:26*u*inset,boxShadow:'0 '+(11*u*inset)+'px '+(34*u*inset)+'px #6040213a',rotate:(-2*inset)+'deg'}}>
      <div style={{position:'relative',width:'100%',height:'100%',background:'#251e19',overflow:'hidden'}}>
        {data.clips.map(c => <Sequence key={c.file} name={c.file} from={c.from} durationInFrames={c.length}>
          <OffthreadVideo src={staticFile(c.file)} style={{width:'100%',height:'100%',objectFit:'cover',objectPosition:tall?'center 43%':'center'}}/>
        </Sequence>)}
        <ReplacementTrack revision={revision}/>
      </div>
    </div>
    {hasBeats && <div style={{position:'absolute',left:w*(tall?.72:.82),top:h*(tall?.72:.65),width:w*(tall?.20:.145),height:h*(tall?.119:.22),padding:(tall?13:16)*u,backgroundColor:colors?.card ?? '#fffaf0',border:'1px solid '+(colors?.line ?? '#e4d6c2'),boxShadow:'0 '+(7*u)+'px '+(23*u)+'px #694c2825',rotate:(5+2*Math.sin(f/(fps*1.65)))+'deg',opacity:inset}}>
      <span style={{position:'absolute',width:'55%',height:18*u,left:'22%',top:-8*u,rotate:'-7deg',background:'#e3b78288'}}/>
      <div style={{position:'relative',width:'100%',height:'100%'}}>
        <Illustration id={'paper-'+index} revision={revision}><Doodle variant={index} progress={inkOn}/></Illustration>
      </div>
    </div>}
    {cap && <div style={{position:'absolute',zIndex:2,display:'flex',justifyContent:'center',left:'7%',width:'86%',bottom:tall?'5%':'6%',textAlign:'center'}}>
      <span style={{maxWidth:w*(tall?.86:.72),padding:'.25em .64em',color:'#fffaf4',background:'#30231eed',borderRadius:5*u,fontSize:(tall?42:43)*u*captionSize(revision),fontWeight:750,lineHeight:1.25,overflowWrap:'anywhere'}}>{cap.text}</span>
    </div>}
  </AbsoluteFill>;
}
