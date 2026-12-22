import React from 'react';
import {AbsoluteFill,OffthreadVideo,Sequence,staticFile,useCurrentFrame,useVideoConfig} from 'remotion';
import library from './LibraryStyles.json';
import data from './data.json';
import {captionSize,motionScale,palette,type RevisionLook} from './RevisionLook';
import {ReplacementTrack} from './ReplacementTrack';

export type LibraryStyle = keyof typeof library;
type Rect = readonly [number,number,number,number];
type Layout = {vertical:readonly [Rect,Rect]; wide:readonly [Rect,Rect]};
const layouts:Record<string,Layout> = {
  paper:{vertical:[[.12,.16,.76,.43],[.11,.65,.78,.17]],wide:[[.48,.14,.44,.70],[.09,.30,.33,.34]]},
  editorial:{vertical:[[.08,.39,.84,.42],[.09,.14,.82,.19]],wide:[[.48,.14,.44,.70],[.08,.28,.34,.34]]},
  comic:{vertical:[[.09,.18,.82,.45],[.14,.67,.74,.16]],wide:[[.09,.16,.48,.66],[.62,.33,.30,.31]]},
  interface:{vertical:[[.11,.17,.78,.44],[.10,.67,.80,.16]],wide:[[.08,.17,.55,.65],[.68,.34,.23,.32]]},
  canvas:{vertical:[[.18,.31,.64,.42],[.14,.135,.72,.16]],wide:[[.42,.20,.49,.64],[.09,.34,.28,.34]]},
  cinema:{vertical:[[.065,.15,.87,.59],[.11,.76,.78,.09]],wide:[[.07,.14,.86,.71],[.10,.67,.68,.14]]},
};
const limit=(x:number)=>Math.min(1,Math.max(0,x));
const ease=(v:number)=>{const x=limit(v);return x*x*x*(10+x*(-15+6*x));};
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;

export function LibraryFilm({style,revision}:{style:LibraryStyle;revision?:RevisionLook}) {
  const f=useCurrentFrame();
  const {width:w,height:h,fps}=useVideoConfig();
  const vertical=h>=w, u=Math.min(w,h)/1080;
  const preset=library[style], changed=palette(revision), theme={...preset,...changed,color:changed?.accent??preset.color};
  const rects=layouts[preset.family][vertical?'vertical':'wide'];
  const [x,y,vw,vh]=rects[0], [tx,ty,tw,th]=rects[1];
  const beats=data.beats;
  const index=beats.reduce((j,b,i)=>b.frame<=f?i:j,0);
  const beat=beats[index];
  const text=beat?.title || data.title;
  const enter=ease(f/(.85*fps)), exit=ease((data.frames-1-f)/(1.05*fps));
  const reveal=enter*exit;
  const start=beat?.frame??0;
  const period=(preset.motion==='drift'?1.25:.58+.10*preset.variant)*fps*motionScale(revision,index);
  const settle=ease((f-start)/period);
  const p=preset.motion==='step'?Math.floor(settle*7)/7:settle;
  const isCanvas=preset.family==='canvas';
  const dir=(index%2?-1:1)*(preset.variant%2?-1:1);
  const offset=(isCanvas?dir*.10*(1-p):0)*w*reveal;
  const texture=preset.texture;
  const grid=texture==='grid'||texture==='pixel';
  const bg=grid?'linear-gradient('+theme.color+'30 1px, transparent 1px), linear-gradient(90deg,'+theme.color+'30 1px, transparent 1px)':
    texture==='dots'?'radial-gradient('+theme.color+'4d 1px, transparent 2px)':
    texture==='ink'||texture==='light'?'radial-gradient(ellipse at '+(37+preset.variant*9)+'% 64%, '+theme.color+'55,transparent 67%)':
    'repeating-linear-gradient('+(texture==='scan'?0:135)+'deg,'+theme.color+'22 0px,transparent 1px,transparent '+(texture==='scan'?9:18)*u+'px)';
  const page=preset.family==='paper', comic=preset.family==='comic', ui=preset.family==='interface';
  const frameLeft=mix(0,x*w,reveal)+offset, frameTop=mix(0,y*h,reveal);
  const cap=data.captions.find(c=>c.from<=f&&f<c.to);
  const headlineSize=Math.min((preset.family==='cinema'?60:81)*u,tw*w/Math.max(5,Math.min(10,text.length))*.95,th*h*.46);
  const shift=(1-p)*(preset.motion==='slide'||preset.motion==='snap'?dir*w*.078:0);
  return <AbsoluteFill style={{background:theme.bg,color:theme.ink,overflow:'hidden',fontFamily:'Microsoft YaHei, sans-serif'}}>
    <AbsoluteFill style={{backgroundImage:bg,backgroundSize:grid?(42+preset.variant*8)*u+'px '+(42+preset.variant*8)*u+'px':texture==='dots'?18*u+'px '+18*u+'px':undefined,opacity:reveal}}/>
    {page&&[2,1].map(i=><div key={i} style={{position:'absolute',left:(x+.02*i)*w,top:(y+.015*i)*h,width:vw*w,height:vh*h,
      rotate:(i*(preset.variant%2?-2:2)+(1-p)*2)+'deg',background:i===2?theme.color:theme.card,opacity:reveal*(i===2?.34:.8)}}/>)}
    {isCanvas&&<svg width={w} height={h} viewBox={'0 0 '+w+' '+h} style={{position:'absolute',inset:0,opacity:reveal}}>
      <path d={'M '+.085*w+' '+.22*h+' H '+.13*w+' V '+.60*h+' Q '+.13*w+' '+.67*h+' '+.23*w+' '+.67*h+' H '+.93*w} stroke={theme.color} strokeWidth={3*u} fill="none" pathLength={1} strokeDasharray="1" strokeDashoffset={1-p}/>
    </svg>}
    <div style={{position:'absolute',left:frameLeft,top:frameTop,width:mix(w,vw*w,reveal),height:mix(h,vh*h,reveal),
      overflow:'hidden',borderRadius:(comic?1:ui?15:2)*u*reveal,outline:(comic?6:2)*u*reveal+'px solid '+theme.color,background:theme.card,
      boxShadow:reveal?'0 '+16*u+'px '+44*u+'px #13131544':undefined}}>
      {data.clips.map(c=><Sequence key={c.file} from={c.from} durationInFrames={c.length} name={c.file}>
        <OffthreadVideo src={staticFile(c.file)} style={{width:'100%',height:'100%',objectFit:'cover',objectPosition:vertical?'center 37%':'center',
          scale:preset.motion==='drift'?1+.04*reveal*p:1}}/>
      </Sequence>)}
      <ReplacementTrack revision={revision}/>
      {preset.motion==='scan'&&<div style={{position:'absolute',left:0,right:0,top:(8+84*p)+'%',height:2*u,background:theme.color,opacity:(1-p)*reveal}}/>}
    </div>
    <div style={{position:'absolute',left:'8%',right:'8%',top:'5.5%',display:'flex',justifyContent:'space-between',gap:22*u,
      borderBottom:'1px solid '+theme.color,opacity:reveal,fontSize:25*u,paddingBottom:9*u}}>
      <span style={{overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{revision?.header ?? data.title}</span>
      <strong style={{color:theme.color,flexShrink:0,fontFamily:'Consolas, monospace'}}>{String(index+1).padStart(2,'0')}</strong>
    </div>
    <div style={{position:'absolute',left:tx*w+shift,top:ty*h+(1-p)*(preset.motion==='fold'?h*.035:0),width:tw*w,maxHeight:th*h,
      boxSizing:'border-box',overflow:'hidden',padding:(preset.family==='cinema'?8:15)*u,background:page||comic||ui||preset.family==='cinema'?theme.card:theme.bg,
      borderLeft:Math.max(3,6*u)+'px solid '+theme.color,opacity:reveal*(.48+.52*p),
      clipPath:['wash','trace','print'].includes(preset.motion)?'inset(0 '+(1-p)*40+'% 0 0)':undefined}}>
      <div style={{fontFamily:page?'SimSun, serif':undefined,fontSize:headlineSize,fontWeight:850,lineHeight:1.12,
        display:'-webkit-box',WebkitBoxOrient:'vertical',WebkitLineClamp:preset.family==='cinema'?1:2,overflowWrap:'anywhere'}}>{text}</div>
      {ui&&<div style={{height:3*u,width:(32+48*p)+'%',background:theme.color,marginTop:14*u}}/>}
    </div>
    {cap&&<div style={{position:'absolute',left:'8%',right:'8%',bottom:vertical?'7.5%':'6%',textAlign:'center'}}>
      <span style={{background:'#17171bee',color:'#fff',fontSize:43*u*captionSize(revision),fontWeight:750,lineHeight:1.36,
        padding:'.16em .36em',boxDecorationBreak:'clone',WebkitBoxDecorationBreak:'clone',overflowWrap:'anywhere'}}>{cap.text}</span></div>}
  </AbsoluteFill>;
}
