import React from 'react';
import {AbsoluteFill, Sequence, OffthreadVideo, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import data from './data.json';
import {captionSize,palette,type RevisionLook} from './RevisionLook';
import type {SegmentEffect} from './Showcase';

const clamp=(v:number)=>Math.max(0,Math.min(1,v));
const ease=(v:number)=>{const p=clamp(v);return p*p*p*(10+p*(-15+6*p));};
const themeDefault={bg:'#182321',ink:'#f7f5e9',card:'#263832',accent:'#edbd73',line:'#759185'};

export function SpeechEffect({effect,revision}:{effect:SegmentEffect;revision?:RevisionLook}) {
  const f=useCurrentFrame(), {width:w,height:h,fps}=useVideoConfig();
  const v=h>=w, u=Math.min(w,h)/1080, len=effect.to-effect.from;
  const beatFrame=effect.from+f, remaining=len-1-f, t=f/Math.max(1,len-1);
  const alpha=ease(f/(fps*.34))*ease(remaining/(fps*.58));
  const theme=palette(revision)??revision?.effectColors??themeDefault;
  const cues=data.captions.filter(c=>c.from<effect.to&&c.to>effect.from&&c.text.trim());
  const cap=cues.find(c=>c.from<=beatFrame&&beatFrame<c.to);
  const index=Math.max(0,cues.indexOf(cap??cues[0]));
  const lead=data.beats.find(b=>b.frame>=effect.from&&b.frame<effect.to)?.title || cues[0]?.text || '';
  const primary=Array.from(lead).slice(0,12).join('');
  const sub=(cap?.text||'');
  const font=Math.min(74*u,w*.82/Math.max(6,primary.length));
  const stage:React.CSSProperties={position:'absolute',inset:v?'18% 9% 22%':'14% 13% 19%',overflow:'hidden'};
  const card:React.CSSProperties={background:theme.card,color:theme.ink,border:'1px solid '+theme.line,boxSizing:'border-box',padding:Math.round(34*u),boxShadow:'0 15px 44px #0004'};
  const rows=cues.slice(0,5);
  const id=effect.id;
  const textBox=(x:string,y:string,s:string=primary)=> <strong style={{position:'absolute',left:x,top:y,fontSize:font,lineHeight:1.13,overflowWrap:'anywhere',maxWidth:'91%'}}>{s}</strong>;
  let visual:React.ReactNode;
  if(id==='crash-zoom') {
    const actual=cues.find(c=>c.from>=effect.from+fps*.65&&c.from<effect.to-fps*.85);
    const punch=actual?actual.from-effect.from:Math.round(len*.37);
    const impulse=1-.065*ease((f-punch+8)/8)+.70*ease((f-punch)/7)-.085*ease((f-punch-7)/8);
    const zoom=1+(impulse-1)*ease(remaining/(fps*.85));
    visual=<AbsoluteFill style={{overflow:'hidden',background:theme.bg}}>
      {data.clips.filter(c=>c.from<effect.to&&c.from+c.length>effect.from).map(c=>{
        const from=Math.max(c.from,effect.from);
        return <Sequence key={c.file} from={from-effect.from} durationInFrames={Math.min(c.from+c.length,effect.to)-from} name={c.file}>
          <OffthreadVideo muted src={staticFile(c.file)} trimBefore={from-c.from} style={{width:'100%',height:'100%',objectFit:'cover',transformOrigin:v?'50% 38%':'50% 43%',scale:zoom}}/>
        </Sequence>;
      })}
      <div style={{position:'absolute',left:'8%',top:'14%',background:theme.bg,color:theme.ink,borderLeft:'5px solid '+theme.accent,padding:14*u,fontSize:font*.64,fontWeight:800,opacity:ease((f-punch)/11)*ease(remaining/(fps*.85))}}>{actual?.text.slice(0,12)||primary}</div>
    </AbsoluteFill>;
  } else if(id==='spatial-steps') {
    const stops=rows.filter((c,i)=>i===0||c.from-rows[i-1].from>=fps*.52).slice(0,3);
    const cards=stops.length?stops:[{from:effect.from,text:primary}];
    let camera=0;
    cards.slice(1).forEach((c,i)=>{camera=easedMix(camera,i+1,ease((beatFrame-c.from+fps*.43)/(fps*.77)));});
    const back=ease((t-.78)/.17), zoom=1-.53*back;
    visual=<div style={{...stage,perspective:Math.max(w,h)*1.6}}>
      <div style={{position:'absolute',inset:0,transformOrigin:'50% 50%',scale:zoom}}>
      {cards.map((c,i)=>{const d=i-camera;return <div key={i} style={{...card,position:'absolute',left:(14+65*d)+'%',top:(21+19*Math.sin(d*.95))+'%',width:'72%',height:'55%',
        transform:'rotateY('+(-d*27)+'deg) rotateZ('+(d*9)+'deg) scale('+(1-.14*Math.min(1,Math.abs(d)))+')',opacity:.32+.68*(1-Math.min(1,Math.abs(d)))*(1-back)+back*.35}}>
        <div style={{fontSize:26*u,color:theme.accent}}>{String(i+1).padStart(2,'0')}</div>{textBox('8%','37%',c.text.slice(0,15))}
      </div>;})}</div>
    </div>;
  } else if(id==='line-carry') {
    const pan=ease((t-.22)/.38), close=ease((t-.58)/.17), end=rows.find(c=>c.from>effect.from+len*.43)?.text.slice(0,14)||primary;
    const path=close===0?'M 12 59 H '+(78+97*pan):'M 12 59 H 175 V '+(59-35*close)+' H '+(175-53*close)+' V '+(24+64*close)+' H '+(122+53*close)+' V '+(88-29*close);
    visual=<div style={{...stage,overflow:'hidden'}}>
      <div style={{position:'absolute',inset:0,transform:'translateX('+(-100*pan)+'%)'}}>
        <svg viewBox="0 0 200 100" preserveAspectRatio="none" width="200%" height="100%" style={{position:'absolute',inset:0,overflow:'visible'}}>
          <path d={path} fill="none" stroke={theme.accent} strokeWidth=".7" strokeLinejoin="round"/>
          {close===0&&<circle cx={78+97*pan} cy={59} r="1.35" fill={theme.accent}/>}
        </svg>
        {textBox('12%','34%')}
        <strong style={{position:'absolute',left:'125%',width:'44%',top:'36%',fontSize:font*.77,lineHeight:1.22,opacity:ease((t-.72)/.07)}}>{end}</strong>
      </div>
    </div>;
  } else if(['scan-brackets','hat-scanline','document-reveal','hat-typewriter'].includes(id)) {
    const doc=id==='document-reveal', type=id==='hat-typewriter', scan=!doc&&!type;
    const cursor=(t*4)%1, sweep=50-44*Math.cos(4*Math.PI*clamp((t-.14)/.76));
    visual=<div style={{...stage,display:'grid',alignItems:'center',perspective:1200}}>
      <div style={{...card,position:'relative',overflow:'hidden',minHeight:v?'48%':'52%',padding:36*u,
        transform:doc?'rotateY('+(-12*(1-ease(t/.48)))+'deg) scale('+(1.06-.06*ease(t/.6))+')':undefined}}>
        {scan&&<svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{position:'absolute',inset:'6%',height:'88%',width:'88%',opacity:ease(t/.2)}}>
          <path d="M0 15V0H10M90 0H100V15M100 85V100H90M10 100H0V85" fill="none" stroke={theme.accent} vectorEffect="non-scaling-stroke" strokeWidth={Math.max(2,3*u)}/>
        </svg>}
        <div style={{position:'relative',fontSize:font*.7,color:theme.accent,fontWeight:800,marginBottom:20*u}}>{type?primary.slice(0,Math.ceil(primary.length*ease(t/.52)))+(cursor<.58?'▍':''):primary}</div>
        {!type&&rows.map((row,i)=>{const p=ease((t-.12-i*.09)/.21);return <div key={i} style={{position:'relative',fontSize:31*u,lineHeight:1.6,whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis',
          opacity:doc?1:.66+.34*(index===i?1:0),clipPath:doc?'inset(0 '+(100-100*p)+'% 0 0)':undefined,
          background:id==='hat-scanline'&&i===index?theme.accent+'48':'transparent'}}>{row.text}</div>;})}
        {scan&&<div style={{position:'absolute',left:'6%',right:'6%',top:sweep+'%',height:3*u,background:theme.accent,boxShadow:'0 0 20px '+theme.accent,opacity:ease((t-.14)/.08)}}/>}
      </div>
    </div>;
  } else {
    const outline=id==='outline-fill', marker=id==='marker-underline';
    const pen=ease((t-.24)/.34), filled=t>.51;
    visual=<div style={{...stage,display:'grid',placeItems:'center'}}>
      {outline&&<div style={{position:'absolute',width:'38%',aspectRatio:1,borderRadius:'50%',border:'2px dashed '+theme.accent,scale:1.78-.78*ease(t/.54),rotate:(38*t)+'deg'}}/>}
      <div style={{position:'relative',width:'92%',textAlign:'center',padding:(v?64:36)*u+'px '+(12*u)+'px',fontSize:font,fontWeight:outline?600:850,
        color:outline&&!filled?'transparent':theme.ink,WebkitTextStroke:outline&&!filled?Math.max(1,2*u)+'px '+theme.accent:undefined,scale:outline?2.1-1.1*ease(t/.23):1,
        background:(!outline&&!marker)?theme.card+'aa':undefined}}>
        {primary}
        {marker&&<div style={{position:'absolute',left:'13%',right:'13%',bottom:'23%',height:Math.max(4,9*u),background:theme.accent,
          clipPath:'polygon(0 30%, 31% 8%, 74% 0, 100% 22%, 97% 65%, 66% 88%, 28% 97%, 0 78%)',transform:'scaleX('+pen+') rotate(-2deg)',transformOrigin:'left'}}/>}
        {!outline&&!marker&&<svg viewBox="0 0 100 30" preserveAspectRatio="none" style={{position:'absolute',inset:0,width:'100%',height:'100%'}}>
          <rect x="1" y="1" width="98" height="28" rx="2" pathLength={1} strokeDasharray="1" strokeDashoffset={1-pen} fill="none" stroke={theme.accent} vectorEffect="non-scaling-stroke" strokeWidth={Math.max(2,4*u)}/>
        </svg>}
      </div>
    </div>;
  }
  return <AbsoluteFill style={{background:theme.bg,color:theme.ink,opacity:alpha,overflow:'hidden',fontFamily:'Microsoft YaHei, sans-serif'}}>
    {visual}
    {sub&&<div style={{position:'absolute',left:'8%',right:'8%',bottom:v?'7.5%':'6%',textAlign:'center'}}><span style={{background:'#17171bf0',color:'white',fontSize:43*u*captionSize(revision),fontWeight:750,lineHeight:1.34,padding:'.16em .36em',boxDecorationBreak:'clone',WebkitBoxDecorationBreak:'clone',overflowWrap:'anywhere'}}>{sub}</span></div>}
  </AbsoluteFill>;
}
const easedMix=(a:number,b:number,p:number)=>a+(b-a)*p;
