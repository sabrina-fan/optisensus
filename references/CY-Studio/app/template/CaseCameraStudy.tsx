import React from 'react';
import {AbsoluteFill, Easing, OffthreadVideo, Sequence, interpolate, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import data from './data.json';
import {palette, captionSize, motionScale, type RevisionLook} from './RevisionLook';
import {Illustration, ReplacementTrack} from './ReplacementTrack';

const ink = '#2b221e';
const paper = '#f9eddb';
const gold = '#f2cb88';
const peach = '#f7b697';
const route = [0, 1.09, 2.17];
const clamped = {extrapolateLeft:'clamp', extrapolateRight:'clamp'} as const;
const settle = Easing.bezier(.62, .05, .26, 1);

function useShotClock(revision?:RevisionLook) {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const t = frame / fps;
  const start = interpolate(t, [.26, 1.26], [0,1], {...clamped, easing:settle});
  const end = interpolate(t, [8.18, 9.28], [0,1], {...clamped, easing:settle});
  const pan = (a:number,b:number,index:number) => {
    const offset = (b-a)*(motionScale(revision,index)-1)/2;
    return interpolate(t, [a-offset,b+offset], [0,1], {...clamped, easing:settle});
  };
  const panB = pan(1.87,3.08,1);
  const panC = pan(5.28,6.80,2);
  const stage = start * (1-end);
  return {t, stage, panB, panC};
}

function Panel({index, width:w, height:h, focus, revision}:{index:number; width:number; height:number; focus:number;revision?:RevisionLook}) {
  const colors = palette(revision);
  const paperColor = colors?.ink ?? paper, goldColor = colors?.accent ?? gold;
  const u = w/1080;
  const key = index === 2 ? colors?.muted ?? peach : goldColor;
  const label = ['每天发三条','到手能有多少','上班八个小时'][index];
  const detail = ['宠物带货视频','这样的工作你不心动吗','一个月到手真没多少'][index];
  const {t} = useShotClock(revision);
  const sub = index === 1 ? interpolate(t,[3.27,3.64],[0,1],clamped) : index === 2 ? interpolate(t,[7.49,7.93],[0,1],clamped) : 1;
  // Keep the whole title legible at each stop and avoid clipped glyphs as it passes the frame edge.
  const titleOpacity = interpolate(Math.abs(focus-index),[0,.05,.3],[1,1,0],{...clamped,easing:Easing.inOut(Easing.quad)});
  return <div style={{position:'absolute',left:w*route[index],width:w,height:h,color:paperColor}}>
    <div style={{position:'absolute',left:w*.084,top:h*.061,display:'flex',alignItems:'center',gap:16*u,color:key,font:'700 '+30*u+'px Consolas'}}>
      <span style={{height:9*u,width:33*u,background:key}}/>{String(index+1).padStart(2,'0')}<span style={{opacity:.55}}>/ 03</span>
    </div>
    <div style={{position:'absolute',opacity:titleOpacity,inset:
      (index===1?h*.148:h*.125)+'px '+w*.074+'px auto '+w*.082+'px'}}>
      <div style={{fontSize:(index===0?143:index===1?124:122)*u,fontWeight:950,lineHeight:1.06,color:key,whiteSpace:'nowrap'}}>{label}</div>
      <div style={{fontSize:(index===0?64:49)*u,lineHeight:1.28,fontWeight:750,marginTop:21*u,opacity:sub,translate:'0 '+((1-sub)*18*u)+'px'}}>{detail}</div>
    </div>
    {index === 0 && <div style={{position:'absolute',left:w*.082,top:h*.322,display:'flex',gap:13*u,color:goldColor}}>
      {[1,2,3].map((n)=><div key={n} style={{width:44*u,height:19*u,border:'1px solid '+goldColor,backgroundColor:t>=(.84+.15*n)?goldColor:'transparent'}}/>)}
    </div>}
    {index === 1 && <div style={{position:'absolute',left:w*.074,top:h*.399,width:w*.337,height:w*.337,display:'grid',placeItems:'center'}}>
      <Illustration id="case-question" revision={revision}>
      <svg width="100%" height="100%" viewBox="0 0 360 360" style={{position:'absolute',inset:0}}>
        <circle cx="180" cy="180" r="159" fill="none" stroke={paperColor} strokeOpacity=".21" strokeWidth="1.5"/>
        <circle cx="180" cy="180" r="126" fill="none" stroke={goldColor} strokeOpacity=".55" strokeWidth="2" strokeDasharray="2 10"/>
        <path d="M 21 180 A 159 159 0 0 1 180 21" fill="none" stroke={goldColor} strokeWidth="5" strokeLinecap="round"/>
      </svg>
      <span style={{fontSize:220*u,fontWeight:800,lineHeight:1,color:goldColor}}>?</span>
      </Illustration>
    </div>}
    {index === 2 && <div style={{position:'absolute',left:w*.773,top:h*.405,width:w*.145,height:h*.115,textAlign:'center',color:key}}>
      <Illustration id="case-hours" revision={revision}>
      <div style={{fontFamily:'Consolas, monospace',fontSize:86*u,lineHeight:1,fontWeight:700}}>08</div>
      <div style={{fontSize:28*u,marginTop:5*u}}>小时</div>
      <div style={{marginTop:20*u,display:'grid',gap:8*u}}>{Array.from({length:8},(_,i)=><span key={i} style={{height:3*u,background:key,opacity:t>6.27+i*.14?.88:.16}}/>)}</div>
      </Illustration>
    </div>}
  </div>;
}

export function CameraStudy({revision}:{revision?:RevisionLook}) {
  const colors = palette(revision), grid = colors?.line ?? '#fae5cf13';
  const f = useCurrentFrame();
  const {width:w,height:h} = useVideoConfig();
  const u = w/1080;
  const {stage,panB,panC} = useShotClock(revision);
  const travel = route[1]*panB + (route[2]-route[1])*panC;
  // Pull out between stops so the incoming panel enters before the outgoing one leaves.
  const transit = Math.sin(panB*Math.PI)*.092 + Math.sin(panC*Math.PI)*.12;
  const scale = 1.035 - transit;
  const blend = (a:number,b:number,c:number) => a+(b-a)*panB+(c-b)*panC;
  const blendVideo = (full:number,a:number,b:number,c:number) => full+(blend(a,b,c)-full)*stage;
  const cap = data.captions.find(x=>x.from<=f && f<x.to);
  return <AbsoluteFill style={{overflow:'hidden',background:colors?.bg ?? ink,fontFamily:'Microsoft YaHei, sans-serif'}}>
    <AbsoluteFill style={{transformOrigin:'50% 48%',scale,opacity:stage}}>
      <AbsoluteFill style={{transformOrigin:'top left',translate:(-travel*w)+'px 0px',width:4*w}}>
        <AbsoluteFill style={{inset:'0 -100% 0 -100%',backgroundImage:'linear-gradient('+grid+' 1px,transparent 1px),linear-gradient(90deg,'+grid+' 1px,transparent 1px)',backgroundSize:(54*u)+'px '+(54*u)+'px'}}/>
        <svg viewBox={'0 0 '+(4*w)+' '+h} width={4*w} height={h} style={{position:'absolute',inset:0}}>
          <path d={'M '+(.082*w)+' '+(.825*h)+' H '+(.74*w)+' Q '+(.88*w)+' '+(.825*h)+' '+(.984*w)+' '+(.775*h)+' S '+(1.47*w)+' '+(.732*h)+' '+(1.91*w)+' '+(.81*h)+' S '+(2.66*w)+' '+(.836*h)+' '+(3.11*w)+' '+(.823*h)}
            fill="none" stroke={colors?.accent ?? gold} strokeOpacity=".56" strokeWidth={2.6*u} strokeDasharray={(7*u)+' '+(10*u)}/>
        </svg>
        {route.map((_,index)=><Panel key={index} index={index} width={w} height={h} focus={panB+panC} revision={revision}/>)}
      </AbsoluteFill>
    </AbsoluteFill>
    <div style={{position:'absolute',left:w*blendVideo(0,.081,.455,.081),top:h*blendVideo(0,.365,.34,.367),
      width:w*blendVideo(1,.838,.465,.658),height:h*blendVideo(1,.424,.464,.432),
      overflow:'hidden',background:colors?.card ?? '#352820',borderRadius:13*u*stage,
      boxShadow:stage?'0 '+18*u+'px '+48*u+'px #0006':undefined,outline:2*u*stage+'px solid '+(colors?.card ?? paper)}}>
      {data.clips.map(c=><Sequence key={c.file} from={c.from} durationInFrames={c.length} name={c.file}>
        <OffthreadVideo src={staticFile(c.file)} style={{width:'100%',height:'100%',objectFit:'cover',objectPosition:'50% '+(50-10*stage)+'%',filter:'sepia(0.18) saturate(1.03) brightness(1.025)'}}/>
      </Sequence>)}
      <ReplacementTrack revision={revision}/>
    </div>
    {cap && <div style={{position:'absolute',left:'8%',right:'8%',bottom:'8.1%',display:'flex',justifyContent:'center',textAlign:'center'}}>
      <span style={{fontSize:46*u*captionSize(revision),fontWeight:750,lineHeight:1.27,color:colors?.ink ?? '#fff8ef',background:colors?.card ?? '#211711ef',padding:'.27em .52em',borderRadius:6*u,overflowWrap:'anywhere'}}>{cap.text}</span>
    </div>}
  </AbsoluteFill>;
}
