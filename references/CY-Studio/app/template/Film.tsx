import React from 'react';
import {AbsoluteFill, OffthreadVideo, Sequence, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import data from './data.json';
import {WarmPaper} from './WarmPaper';
import {DirectionFilm,type Direction} from './DirectionFilm';
import directions from './StyleDirections.json';
import {palette, captionSize, motionScale, type RevisionLook} from './RevisionLook';
import {ReplacementTrack} from './ReplacementTrack';
import {CursorFlyover, PaperStage, type SegmentEffect} from './Showcase';
import {LibraryFilm, type LibraryStyle} from './LibraryFilm';
import {SpeechEffect} from './SpeechEffect';
import library from './LibraryStyles.json';

type BaseStyle = 'route' | 'console' | 'archive';
export type Style = BaseStyle | 'warm-paper' | 'paper-stage' | Direction | LibraryStyle;
const themes = {
  route: {bg:'#ece8d9', ink:'#183b34', muted:'#556c5e', line:'#adba9b', accent:'#a04835', card:'#f6f2e5'},
  console: {bg:'#222827', ink:'#f8f0dc', muted:'#c0c8bb', line:'#586762', accent:'#e7ac63', card:'#303a37'},
  archive: {bg:'#e7edeb', ink:'#1c3f39', muted:'#526b62', line:'#9fb3aa', accent:'#285e54', card:'#f6f8f4'},
};
const smooth=(x:number)=>{const v=Math.max(0,Math.min(1,x));return v*v*v*(10+v*(-15+6*v));};
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;

export function Film({style,revision,segmentEffect}:{style:Style;revision?:RevisionLook;segmentEffect?:SegmentEffect|null}) {
  return <>
    <StyleFilm style={style} revision={revision}/>
    {segmentEffect&&<Sequence name={segmentEffect.id} style={{zIndex:5}} from={segmentEffect.from} durationInFrames={segmentEffect.to-segmentEffect.from}>
      {segmentEffect.id==='cursor-flyover' ? <CursorFlyover effect={segmentEffect} revision={revision}/> : <SpeechEffect effect={segmentEffect} revision={revision}/>}
    </Sequence>}
  </>;
}

function StyleFilm({style,revision}:{style:Style;revision?:RevisionLook}) {
  if (style === 'paper-stage') return <PaperStage revision={revision}/>;
  if (style === 'warm-paper') return <WarmPaper revision={revision}/>;
  if (Object.hasOwn(library,style)) return <LibraryFilm style={style as LibraryStyle} revision={revision}/>;
  if (Object.hasOwn(directions,style)) return <DirectionFilm style={style as Direction} revision={revision}/>;
  return <BaseFilm style={style as BaseStyle} revision={revision}/>;
}

function BaseFilm({style,revision}:{style:BaseStyle;revision?:RevisionLook}) {
  const f=useCurrentFrame();
  const {width:w,height:h}=useVideoConfig();
  const vertical=h>=w;
  const u=Math.min(w,h)/1080;
  const theme=palette(revision) ?? themes[style] ?? themes.route;
  const beats=data.beats;
  let index=0, camera=0;
  beats.forEach((b,i)=>{if(f>=b.frame)index=i;if(i>0)camera+=smooth((f-b.frame+12)/(34*motionScale(revision,i)));});
  const inset=smooth((f-12)/34)*(1-smooth((f-data.frames+40)/36));
  const dx=w*(vertical?.87:.54);
  const P=style==='console'?.61:style==='archive'?.60:.56;
  const VW=vertical?w*.84:w*.38, VH=vertical?h*(style==='archive'?.32:.36):h*.66;
  const vx=vertical?(w-VW)/2:w*.065, vy=vertical?h*P-VH/2:h*.13;
  const cap=data.captions.find(c=>c.from<=f && f<c.to);
  return <AbsoluteFill style={{background:theme.bg,color:theme.ink,fontFamily:'Microsoft YaHei, sans-serif',overflow:'hidden'}}>
    <AbsoluteFill style={{opacity:inset, backgroundImage:'linear-gradient('+theme.line+'33 1px, transparent 1px),linear-gradient(90deg,'+theme.line+'33 1px, transparent 1px)',backgroundSize:42*u+'px '+42*u+'px'}}/>
    <div style={{position:'absolute',left:w*.075,right:w*.075,top:h*.055,opacity:inset,display:'flex',justifyContent:'space-between',alignItems:'center',borderBottom:'1px solid '+theme.line,paddingBottom:19*u,fontSize:25*u,color:theme.muted,gap:18*u}}>
      <span style={{overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{revision?.header ?? data.title}</span>
      <strong style={{color:theme.accent,flexShrink:0}}>{String(index+1).padStart(2,'0')} / {String(Math.max(1,beats.length)).padStart(2,'0')}</strong>
    </div>
    <div style={{position:'absolute',left:vertical?w*.08:w*.51,top:vertical?h*.16:h*.25,width:vertical?w*.84:w*.41,height:h*.28,overflow:'hidden',opacity:inset}}>
      <div style={{position:'relative',left:-camera*dx,width:dx*Math.max(1,beats.length),height:'100%'}}>
        {beats.map((b,i)=><div key={i} style={{position:'absolute',left:i*dx,width:vertical?w*.8:w*.40,top:0,borderTop:Math.max(2,5*u)+'px solid '+theme.accent,paddingTop:20*u}}>
          <div style={{fontSize:25*u,fontFamily:'Consolas, monospace',fontWeight:700,color:theme.accent,marginBottom:18*u}}>{style==='archive'?'档案':style==='console'?'章节':'节点'} {String(i+1).padStart(2,'0')}</div>
          <div style={{fontFamily:style==='console'?'Microsoft YaHei, sans-serif':'SimSun, serif',fontWeight:900,fontSize:vertical?76*u:69*u,lineHeight:1.12,overflowWrap:'anywhere'}}>{b.title}</div>
        </div>)}
      </div>
    </div>
    <div style={{position:'absolute',left:mix(0,vx,inset),top:mix(0,vy,inset),width:mix(w,VW,inset),height:mix(h,VH,inset),overflow:'hidden',
      background:'#171b19',borderRadius:12*u*inset,boxShadow:'0 '+(18*u*inset)+'px '+(38*u*inset)+'px rgba(12,22,19,'+(.27*inset)+')',outline:3*u*inset+'px solid '+theme.line}}>
      {data.clips.map(c=><Sequence key={c.file} from={c.from} durationInFrames={c.length} name={c.file}>
        <OffthreadVideo src={staticFile(c.file)} style={{width:'100%',height:'100%',objectFit:'cover',objectPosition:vertical?'center 37%':'center'}}/>
      </Sequence>)}
      <ReplacementTrack revision={revision}/>
    </div>
    {beats.length>1&&<div style={{position:'absolute',top:h*(vertical?.79:.73),left:w*(vertical?.09:.51),width:w*(vertical?.82:.38),display:'flex',gap:7*u,opacity:inset}}>
      {beats.map((_,i)=><span key={i} style={{height:5*u,flex:1,background:i<=index?theme.accent:theme.line}}/>)}
    </div>}
    {cap&&<div style={{position:'absolute',zIndex:2,left:'9%',width:'82%',bottom:vertical?'10%':'7%',display:'flex',justifyContent:'center',textAlign:'center'}}>
      <span style={{color:'white',background:'#14211fee',borderRadius:8*u,padding:'.22em .48em',fontSize:46*u*captionSize(revision),fontWeight:750,lineHeight:1.24,overflowWrap:'anywhere'}}>{cap.text}</span>
    </div>}
  </AbsoluteFill>;
}
