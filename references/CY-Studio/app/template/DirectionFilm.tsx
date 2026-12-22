import React from 'react';
import {AbsoluteFill, OffthreadVideo, Sequence, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import directions from './StyleDirections.json';
import data from './data.json';
import {palette, captionSize, motionScale, type RevisionLook} from './RevisionLook';
import {ReplacementTrack} from './ReplacementTrack';

export type Direction = keyof typeof directions;
type Rect = readonly [number, number, number, number];
type Layout = {video: Rect; text: Rect; wideVideo: Rect; wideText: Rect; motion: 'slide'|'rise'|'zoom'|'wipe'; shape: 'rule'|'grid'|'solid'|'dots'|'card'|'layers'|'path'|'light'|'track'|'stack'|'spine'|'terminal'};
const layouts: Record<Direction, Layout> = {
  'swiss-grid':       {video:[.08,.39,.84,.38],text:[.08,.14,.84,.20],wideVideo:[.49,.13,.44,.65],wideText:[.07,.26,.35,.38],motion:'slide',shape:'rule'},
  'blueprint':        {video:[.13,.27,.74,.43],text:[.09,.73,.82,.13],wideVideo:[.08,.19,.50,.56],wideText:[.63,.34,.29,.29],motion:'wipe',shape:'grid'},
  'kinetic-type':     {video:[0,.08,1,.69],text:[.055,.56,.89,.26],wideVideo:[.26,0,.74,1],wideText:[.045,.38,.63,.43],motion:'slide',shape:'solid'},
  'comic-panels':     {video:[.08,.20,.84,.47],text:[.13,.61,.73,.21],wideVideo:[.08,.18,.50,.64],wideText:[.54,.44,.38,.31],motion:'zoom',shape:'dots'},
  'minimal-ui':       {video:[.10,.15,.80,.48],text:[.11,.66,.78,.17],wideVideo:[.43,.18,.49,.60],wideText:[.07,.30,.29,.32],motion:'rise',shape:'card'},
  'paper-layers':     {video:[.18,.28,.70,.46],text:[.08,.11,.76,.17],wideVideo:[.45,.20,.46,.59],wideText:[.08,.23,.38,.31],motion:'wipe',shape:'layers'},
  'whiteboard':       {video:[.56,.49,.36,.30],text:[.085,.19,.78,.25],wideVideo:[.65,.43,.29,.34],wideText:[.08,.23,.52,.33],motion:'wipe',shape:'path'},
  'spotlight':        {video:[.13,.30,.74,.48],text:[.08,.12,.84,.17],wideVideo:[.32,.29,.54,.49],wideText:[.095,.14,.80,.18],motion:'zoom',shape:'light'},
  'cut-timeline':     {video:[.07,.17,.86,.39],text:[.08,.72,.84,.12],wideVideo:[.08,.16,.55,.50],wideText:[.67,.29,.27,.31],motion:'slide',shape:'track'},
  'outcome-collage':  {video:[.10,.23,.66,.49],text:[.27,.63,.66,.20],wideVideo:[.10,.19,.49,.63],wideText:[.56,.28,.36,.36],motion:'rise',shape:'stack'},
  'cover-story':      {video:[.075,.16,.85,.63],text:[.075,.09,.85,.18],wideVideo:[.33,.10,.59,.70],wideText:[.07,.20,.39,.39],motion:'rise',shape:'spine'},
  'terminal-notes':   {video:[.49,.44,.42,.36],text:[.085,.20,.81,.24],wideVideo:[.62,.26,.30,.47],wideText:[.065,.23,.49,.47],motion:'wipe',shape:'terminal'},
};
const ease=(x:number)=>{const p=Math.max(0,Math.min(x,1));return p*p*(3-2*p);};
const mix=(a:number,b:number,p:number)=>a+(b-a)*p;

export function DirectionFilm({style,revision}:{style:Direction;revision?:RevisionLook}) {
  const f=useCurrentFrame();
  const {width:w,height:h,fps}=useVideoConfig();
  const vertical=h>=w, u=Math.min(w,h)/1080;
  const colors=palette(revision), spec={...directions[style],...colors,...(colors ? {color:colors.accent} : {})}, layout=layouts[style];
  const [x,y,vw,vh]=vertical?layout.video:layout.wideVideo;
  const [tx,ty,tw,th]=vertical?layout.text:layout.wideText;
  const beats=data.beats;
  let at=0;
  beats.forEach((beat,i)=>{if(f>=beat.frame) at=i;});
  const beat=beats[at];
  const reveal=ease((f-fps*.18)/(fps*.87))*(1-ease((f-data.frames+fps*.94)/(fps*.8)));
  const step=at===0?reveal:ease((f-(beat?.frame??0))/(fps*(layout.motion==='zoom'?.5:.43)*motionScale(revision,at)));
  const zoom=layout.motion==='zoom'?1+(1-step)*.065:1;
  const cap=data.captions.find(c=>f>=c.from&&f<c.to);
  const progress=beats.length>1?(at+step)/(beats.length):Math.max(0,f/data.frames);
  const grid=layout.shape==='grid'||layout.shape==='rule';
  const track=layout.shape==='track';
  const papers=['layers','stack'].includes(layout.shape);
  const mono=layout.shape==='terminal'||layout.shape==='grid';
  const textPanel=['dots','card','stack','spine','solid'].includes(layout.shape);
  const emphasis=layout.shape==='dots' ? spec.ink : spec.color;
  const photoSize={left:mix(0,x*w,reveal),top:mix(0,y*h,reveal),width:mix(w,vw*w,reveal),height:mix(h,vh*h,reveal)};
  const title=beat?.title || data.title;
  return <AbsoluteFill style={{overflow:'hidden',background:spec.bg,color:spec.ink,fontFamily:'Microsoft YaHei, sans-serif'}}>
    {grid&&<AbsoluteFill style={{backgroundImage:'linear-gradient('+spec.color+'27 1px,transparent 1px),linear-gradient(90deg,'+spec.color+'27 1px,transparent 1px)',backgroundSize:Math.round(48*u)+'px '+Math.round(48*u)+'px',opacity:reveal}}/>}
    {layout.shape==='dots'&&<AbsoluteFill style={{backgroundImage:'radial-gradient('+spec.ink+'53 1.4px,transparent 1.6px)',backgroundSize:18*u+'px '+18*u+'px',opacity:reveal*.7}}/>}
    {layout.shape==='light'&&<AbsoluteFill style={{background:'radial-gradient(ellipse at 52% 56%,'+spec.color+'65,transparent 61%)',opacity:reveal}}/>}
    {papers&&[2,1].map(i=><div key={i} style={{position:'absolute',left:(x+.021*i)*w,top:(y+.014*i)*h,width:vw*w,height:vh*h,background:i===1?spec.card:spec.color,rotate:(i%2?-1:1)*i*3+'deg',opacity:reveal*.84}}/>)}
    {layout.shape==='spine'&&<div style={{position:'absolute',right:0,top:0,width:w*.145,height:h,background:spec.color,opacity:reveal}}/>}
    <div style={{position:'absolute',...photoSize,overflow:'hidden',background:spec.card,
      borderRadius:(layout.shape==='card'?23:layout.shape==='light'?6:1)*u*reveal,
      outline:(layout.shape==='dots'?6:2)*u*reveal+'px solid '+emphasis,
      boxShadow:reveal?'0 '+(14*reveal*u)+'px '+(45*reveal*u)+'px #16181448':undefined}}>
      {data.clips.map(c=><Sequence key={c.file} from={c.from} durationInFrames={c.length} name={c.file}>
        <OffthreadVideo src={staticFile(c.file)} style={{width:'100%',height:'100%',objectFit:'cover',objectPosition:vertical?'center 35%':'center',scale:zoom}}/>
      </Sequence>)}
      <ReplacementTrack revision={revision}/>
    </div>
    {layout.shape==='grid'&&<div style={{position:'absolute',left:x*w,top:y*h,width:vw*w,height:Math.max(2,3*u),background:spec.color,opacity:reveal*.6,translate:'0 '+(vh*h*(.08+.83*progress))+'px'}}/>}
    {layout.shape==='path'&&<svg viewBox={'0 0 '+w+' '+h} width={w} height={h} style={{position:'absolute',inset:0,opacity:reveal}}>
      <path d={vertical?'M '+.095*w+' '+.49*h+' H '+.38*w+' Q '+.47*w+' '+.49*h+' '+.47*w+' '+.56*h+' V '+.64*h+' H '+.54*w:'M '+.10*w+' '+.62*h+' H '+.51*w+' Q '+.56*w+' '+.62*h+' '+.59*w+' '+.59*h+' L '+.63*w+' '+.55*h} fill="none" stroke={spec.color} strokeWidth={4*u} strokeLinecap="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1-step}/>
    </svg>}
    {track&&<div style={{position:'absolute',left:w*.08,top:h*(vertical?.607:.72),width:w*.83,height:h*.085,display:'grid',gap:8*u,paddingTop:11*u,borderTop:'1px solid '+spec.color,opacity:reveal}}>
      {[0,1,2].map(row=><div key={row} style={{display:'flex',gap:8*u}}>{Array.from({length:Math.max(4,Math.min(8,beats.length))},(_,i)=><span key={i} style={{flex:1+(i+row)%3,background:(i===at%Math.max(4,beats.length)?spec.color:spec.card),borderRadius:2*u}}/>)}</div>)}
      <div style={{position:'absolute',left:Math.min(.985,progress)*100+'%',top:-4*u,bottom:0,width:3*u,background:'#ffffff'}}/>
    </div>}
    <div style={{position:'absolute',left:w*.075,right:w*.075,top:h*.052,display:'flex',alignItems:'center',justifyContent:'space-between',gap:22*u,
      fontFamily:mono?'Consolas, monospace':undefined,opacity:reveal,fontSize:24*u,fontWeight:700,borderBottom:'1px solid '+spec.color,paddingBottom:9*u}}>
      <span style={{overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{revision?.header ?? data.title}</span>
      <span style={{flexShrink:0,color:emphasis}}>{mono?'[ ':''}{String(at+1).padStart(2,'0')}{mono?' ]':''}</span>
    </div>
    <div style={{position:'absolute',left:tx*w,top:ty*h,width:tw*w,maxHeight:th*h,overflow:'hidden',opacity:reveal*(.68+.32*step),
      translate:(layout.motion==='slide'?(1-step)*w*.18:0)+'px '+(layout.motion==='rise'?(1-step)*h*.08:0)+'px',
      scale:layout.motion==='zoom'?(.92+.08*step):1,transformOrigin:'left center',
      clipPath:layout.motion==='wipe'?'inset(0 '+((1-step)*31)+'% 0 0)':undefined,
      background:textPanel?spec.card:undefined,borderLeft:Math.max(2,7*u)+'px solid '+spec.color,
      borderRadius:layout.shape==='card'?18*u:undefined,boxShadow:layout.shape==='stack'?'8px 8px 0 '+spec.color:undefined,
      padding:(vertical?9:12)*u+'px '+(layout.shape==='solid'?16:20)*u+'px'}}>
      <div style={{color:emphasis,fontWeight:800,fontFamily:mono?'Consolas, monospace':undefined,fontSize:21*u,marginBottom:7*u}}>{mono?'> ':''}{spec.name}</div>
      <div style={{fontFamily:layout.shape==='spine'?'SimSun, serif':undefined,fontSize:(layout.shape==='solid'?104:title.length>10?58:73)*u,fontWeight:900,lineHeight:1.1,overflowWrap:'anywhere',display:'-webkit-box',WebkitBoxOrient:'vertical',WebkitLineClamp:2,overflow:'hidden'}}>{title}</div>
    </div>
    {cap&&<div style={{position:'absolute',zIndex:2,left:'8%',width:'84%',bottom:vertical?'9%':'6.5%',textAlign:'center'}}><span style={{color:'#fff',background:'#151a1aee',borderRadius:6*u,padding:'.18em .42em',fontSize:43*u*captionSize(revision),fontWeight:750,lineHeight:1.34,overflowWrap:'anywhere',boxDecorationBreak:'clone',WebkitBoxDecorationBreak:'clone'}}>{cap.text}</span></div>}
  </AbsoluteFill>;
}
