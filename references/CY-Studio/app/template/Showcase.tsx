import React from 'react';
import {AbsoluteFill, OffthreadVideo, Sequence, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {captionSize, motionScale, palette, type RevisionLook} from './RevisionLook';
import {ReplacementTrack} from './ReplacementTrack';
import data from './data.json';

export type SegmentEffect = {id:string; from:number; to:number};
const paper = {bg:'#f0ebe1', card:'#fffdf8', ink:'#17130f', accent:'#ac3929', muted:'#63574d', line:'#d7cfc0'};
const clamp = (p:number) => Math.max(0, Math.min(1, p));
const smooth = (p:number) => { const x=clamp(p); return x*x*(3-2*x); };
const glide = (p:number) => { const x=clamp(p); return x*x*x*(10+x*(-15+6*x)); };
const mix = (a:number,b:number,p:number) => a+(b-a)*p;
const wrap:React.CSSProperties = {display:'-webkit-box',WebkitBoxOrient:'vertical',WebkitLineClamp:2,overflow:'hidden',overflowWrap:'anywhere'};

function Subtitle({frame,revision}:{frame:number;revision?:RevisionLook}) {
  const {width,height}=useVideoConfig();
  const cap=data.captions.find(c=>c.from<=frame && frame<c.to);
  if (!cap) return null;
  const u=Math.min(width,height)/1080;
  return <div style={{position:'absolute',zIndex:2,left:'8%',right:'8%',bottom:height>=width?'8%':'6%',textAlign:'center'}}>
    <span style={{background:'#19181af0',color:'#fffaf3',fontWeight:750,fontSize:43*u*captionSize(revision),
      borderRadius:6*u,lineHeight:1.42,padding:'.17em .43em',boxDecorationBreak:'clone',WebkitBoxDecorationBreak:'clone',overflowWrap:'anywhere'}}>{cap.text}</span>
  </div>;
}

export function PaperStage({revision}:{revision?:RevisionLook}) {
  const f=useCurrentFrame();
  const {fps,width:w,height:h,durationInFrames:n}=useVideoConfig();
  const v=h>=w, u=Math.min(w,h)/1080, theme=palette(revision)??paper;
  const index=data.beats.reduce((i,b,k)=>b.frame<=f?k:i,0);
  const beat=data.beats[index];
  const title=beat?.title || data.title;
  const focus=smooth((f-(beat?.frame??0))/(fps*.64*motionScale(revision,index)));
  const travel=glide((f-fps*.22)/(fps*.93))*(1-glide((f-n+fps*1.12)/(fps*.95)));
  const [x,y,bw,bh]=v?[.105,.225,.79,.435]:[.465,.128,.45,.68];
  return <AbsoluteFill style={{overflow:'hidden',color:theme.ink,fontFamily:'Microsoft YaHei, sans-serif',background:theme.bg}}>
    <AbsoluteFill style={{background:'linear-gradient(152deg,'+theme.card+' 0%, transparent 72%)'}}/>
    <svg width={w} height={h} style={{position:'absolute',opacity:travel*.52}}>
      <path d={v?'M '+.068*w+' '+.153*h+' H '+.93*w+' M '+.068*w+' '+.833*h+' H '+.93*w:
        'M '+.067*w+' '+.21*h+' H '+.39*w+' M '+.067*w+' '+.732*h+' H '+.39*w} stroke={theme.line} strokeWidth={Math.max(1,u*2)}/>
    </svg>
    <div style={{position:'absolute',left:(x+.032)*w,top:(y+.019)*h,width:bw*w,height:bh*h,
      background:theme.line,borderRadius:16*u,opacity:travel*.65,rotate:(2*travel)+'deg'}}/>
    <div style={{position:'absolute',left:mix(0,x*w,travel),top:mix(0,y*h,travel),width:mix(w,bw*w,travel),height:mix(h,bh*h,travel),
      overflow:'hidden',borderRadius:18*u*travel,background:theme.ink,boxShadow:travel?'0 '+(19*u*travel)+'px '+(42*u*travel)+'px #36292138':undefined}}>
      {data.clips.map(c=><Sequence key={c.file} from={c.from} durationInFrames={c.length} name={c.file}>
        <OffthreadVideo src={staticFile(c.file)} style={{width:'100%',height:'100%',objectFit:'cover',objectPosition:v?'center 37%':'center'}}/>
      </Sequence>)}
      <ReplacementTrack revision={revision}/>
    </div>
    <div style={{position:'absolute',top:(v?.094:.104)*h,left:w*.083,right:w*.083,opacity:travel,display:'flex',justifyContent:'space-between',gap:20*u,fontSize:27*u,fontWeight:750}}>
      <span style={{overflow:'hidden',whiteSpace:'nowrap',textOverflow:'ellipsis'}}>{revision?.header ?? data.title}</span>
      <span style={{color:theme.accent,flexShrink:0}}>{String(index+1).padStart(2,'0')}</span>
    </div>
    <div style={{position:'absolute',left:w*(v?.105:.07),top:h*(v?.684:.35),width:w*(v?.79:.35),
      opacity:travel*(.32+.68*focus),translate:'0 '+((1-focus)*22*u)+'px',borderLeft:5*u+'px solid '+theme.accent,paddingLeft:22*u}}>
      <div style={{...wrap,fontSize:(title.length>12?53:65)*u,lineHeight:1.18,fontWeight:850}}>{title}</div>
      <div style={{marginTop:14*u,height:3*u,width:(.13+.87*focus)*48*u,background:theme.accent}}/>
    </div>
    <Subtitle frame={f} revision={revision}/>
  </AbsoluteFill>;
}

export function CursorFlyover({effect,revision}:{effect:SegmentEffect;revision?:RevisionLook}) {
  const f=useCurrentFrame();
  const {width:w,height:h,fps}=useVideoConfig();
  const v=h>=w, u=Math.min(w,h)/1080;
  const theme=palette(revision)??revision?.effectColors??paper;
  const length=effect.to-effect.from;
  const p=f/Math.max(1,length-1);
  const alpha=glide(p/.058)*glide((1-p)/.062);
  const stage={top:h*.16,height:h*(v?.57:.64)};
  const cw=w*.386, ch=stage.height*.381;
  const slots=[[.273,.262],[.727,.262],[.727,.738],[.273,.738]];
  const cues=data.captions.filter(c=>c.to>effect.from && c.from<effect.to && c.text.trim());
  const labels:string[]=[];
  const heads=[.106,.294,.482,.670];
  for (let i=0, first=0;i<4;i++) {
    const aim=effect.from+(heads[i]+.134)*length;
    const last=cues.length>=4 ? cues.length-4+i : cues.length-1;
    let best=first, distance=Infinity;
    for(let k=first;k<=last;k++) {
      const cue=cues[k];
      const gap=Math.max(cue.from-aim,aim-cue.to,0);
      if(gap<distance){best=k;distance=gap;}
    }
    labels.push(cues[best]?.text ?? '');
    first=best+(cues.length>=4?1:0);
  }
  const center=[w/2,stage.height/2];
  let [cx,cy]=center, zoom=1, px=cx, py=cy;
  const clicks:number[]=[];
  const speed=clamp((motionScale(revision,0)-.66)/.78);
  const travel=.096+.050*speed;
  for (let i=0;i<4;i++) {
    const t=heads[i];
    const [ax,ay]=[w*slots[i][0],stage.height*slots[i][1]];
    const camera=glide((p-t-.016)/travel);
    const pointer=smooth((p-t)/(travel*.81));
    cx=mix(cx,ax,camera); cy=mix(cy,ay,camera);
    zoom=mix(zoom,1.95,camera)-(i>0?Math.sin(Math.PI*camera)*.105:0);
    const tx=ax+cw*.324, ty=ay+(v?.25:.23)*ch;
    const dx=tx-px,dy=ty-py;
    const size=Math.max(1,Math.hypot(dx,dy)), arc=Math.sin(Math.PI*pointer)*Math.min(size*.11,56*u);
    px=mix(px,tx,pointer)-dy/size*arc; py=mix(py,ty,pointer)+dx/size*arc;
    clicks.push(t+.019+travel);
  }
  const back=glide((p-.856)/.125);
  cx=mix(cx,center[0],back); cy=mix(cy,center[1],back); zoom=mix(zoom,1,back);
  const ox=center[0]-cx*zoom, oy=center[1]-cy*zoom;
  const last=p-[...clicks].reverse().find(t=>p>=t)!;
  const ripple=Number.isFinite(last) ? clamp(last*length/(fps*.44)) : 1;
  const pressed=1-.19*Math.sin(Math.PI*clamp(ripple*3));
  const cursorAlpha=smooth((p-.045)/.05)*(1-smooth((p-.865)/.07));
  return <AbsoluteFill style={{background:theme.bg,color:theme.ink,opacity:alpha,overflow:'hidden',fontFamily:'Microsoft YaHei, sans-serif'}}>
    <div style={{position:'absolute',left:w*.080,right:w*.080,top:h*.079,borderBottom:'1px solid '+theme.line,
      paddingBottom:12*u,display:'flex',justifyContent:'space-between',gap:20*u,fontSize:28*u,fontWeight:750}}>
      <span style={{textOverflow:'ellipsis',overflow:'hidden',whiteSpace:'nowrap'}}>{revision?.header ?? data.title}</span>
      <span style={{color:theme.accent,flexShrink:0}}>口播要点</span>
    </div>
    <div style={{position:'absolute',top:stage.top,width:w,height:stage.height,overflow:'hidden'}}>
      <div style={{position:'absolute',width:w,height:stage.height,transformOrigin:'0 0',translate:ox+'px '+oy+'px',scale:zoom}}>
        {slots.map(([x,y],i)=>{
          const hit=smooth((p-clicks[i])*(length/fps)/.25);
          return <div key={i} style={{position:'absolute',boxSizing:'border-box',left:w*x-cw/2,top:stage.height*y-ch/2,
            width:cw,height:ch,borderRadius:16*u,background:theme.card,overflow:'hidden',padding:(v?16:14)*u+'px '+20*u+'px',
            border:(1+2*hit)*u+'px solid '+(hit>.15?theme.accent:theme.line),boxShadow:'0 '+8*u+'px '+20*u+'px #15233b17'}}>
            <div style={{fontSize:25*u,fontWeight:750,color:theme.accent,marginBottom:8*u}}>{String(i+1).padStart(2,'0')}</div>
            {labels[i]&&<div style={{...wrap,fontSize:Math.min((v?36:38)*u,ch*.19),lineHeight:1.14,fontWeight:800}}>{labels[i]}</div>}
            <div style={{position:'absolute',bottom:ch*.21,left:20*u,width:mix(.11,.52,hit)*cw,height:3*u,background:hit>.2?theme.accent:theme.line}}/>
            <div style={{position:'absolute',left:cw*.824,top:ch*(v?.75:.73),translate:'-50% -50%',width:30*u,height:30*u,
              borderRadius:'50%',border:'1px solid '+theme.accent,background:hit>.25?theme.accent:theme.card,color:theme.card,
              display:'grid',placeItems:'center',fontSize:18*u,fontWeight:800}}>{hit>.25?'✓':''}</div>
          </div>;
        })}
      </div>
      <div style={{position:'absolute',left:ox+px*zoom,top:oy+py*zoom,opacity:cursorAlpha}}>
        <div style={{position:'absolute',width:54*u,height:54*u,border:2.5*u+'px solid '+theme.accent,borderRadius:'50%',
          opacity:1-ripple,translate:'-50% -50%',scale:.38+1.16*ripple}}/>
        <svg width={45*u} height={52*u} viewBox="0 0 36 42" style={{transformOrigin:'0 0',scale:pressed,filter:'drop-shadow(0 2px 2px #0c203873)'}}>
          <path d="M2 2 L28 22 L16 23 L22 35 L15 38 L9 26 L2 32 Z" fill={theme.card} stroke={theme.ink} strokeWidth="2.2" strokeLinejoin="round"/>
        </svg>
      </div>
    </div>
  </AbsoluteFill>;
}
