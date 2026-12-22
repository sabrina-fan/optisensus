// The clock, real media and spoken text remain editable independently of Codex art.
import React from 'react';
import {AbsoluteFill, Audio, Composition, Img, OffthreadVideo, Sequence, registerRoot, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import raw from './plan.json';
import {Creative,CaptionArt} from './creative';
import * as Home from './home/index';
import * as Partner from './partner/index';
const plan:any=raw;
const clamp=(x:number)=>Math.min(1,Math.max(0,x));
const pct=(x:number)=>`${100*x}%`;
const ease=(x:number)=>{const p=clamp(x);return p*p*(3-2*p)};
const cleanScene=(s:any)=>s&&({kind:s.kind,keyword:s.keyword||'',text:s.text||'',title:(plan.title||'').split(/[：:（(]/)[0]||plan.title,cta:s.cta||'',linkOffset:s.linkOffset||0,
  printedPage:s.printedPage??null,mediaType:s.mediaType,explain:s.explain?.[2]||null,
  role:s.mix.role,layout:s.mix.layout,at:s.mix.at,hold:s.mix.hold,caption:s.mix.caption,palette:{...Home.th}});
function Paper({s,f}:any){
  // Work in the printed page's coordinate system. Never scale a crop of a crop.
  const ar=s.pageAspect||.738, H=1080/ar, [x,y,w,h]=s.box||[0,0,1,1];
  const marks:number[][]=s.lineMarks?.length?s.lineMarks:(s.box&&h<.055?[s.box]:[]);
  const clock=(s.pageClock||0)+f, speed=Math.max(.35,Math.min(1,(s.pageDuration||s.to-s.from)/34));
  const a=ease((clock/speed-3)/16), ink=clamp((clock/speed-18)/14);
  const z=1+(Math.max(1,Math.min(marks.length?3.65:3.15,(marks.length ? .77 : .86)/Math.max(w,.01),1170/(H*Math.max(h,.01))))-1)*a;
  const px=Math.min(0,Math.max(1080-1080*z,540-(x+w/2)*1080*z));
  const py=(1920-H)/2*(1-a)+a*Math.max(Math.min(0,1920-H*z),Math.min(Math.max(0,1920-H*z),838-(y+h/2)*H*z));
  const focusY=py+(y+h/2)*H*z;
  const spread=Math.max(62,Math.min(375,h*H*z*.62+24));
  const read=ease((clock/speed-10)/11), point=s.cta==='link'?ease((f-(s.linkOffset||0))/7):0;
  const lines:number[][]=s.readingLines?.length===marks.length?s.readingLines:[];
  const readable=lines.length>0;
  const width=readable?Math.min(4120,928/Math.max(...lines.map(l=>l[2]))):1080;
  const clear=readable?'none':`linear-gradient(to bottom,#000 ${focusY-spread-120}px,transparent ${focusY-spread}px,transparent ${focusY+spread}px,#000 ${focusY+spread+120}px)`;
  return <AbsoluteFill style={{overflow:'hidden',background:'#f5f2ed'}}>
    <div aria-label="高清内页" style={{position:'absolute',width:1080,height:H,top:0,left:0,transformOrigin:'0 0',transform:`translate(${px}px,${py}px) scale(${z})`,boxShadow:'0 6px 48px #39280c24'}}>
      <Img src={staticFile(s.page)} style={{height:'100%',width:'100%',display:'block'}}/>
      {!readable&&marks.map(([mx,my,mw,mh],j)=>{
        const p=ease(ink*marks.length-j);
        return <div key={j} aria-label="原文荧光笔" style={{position:'absolute',left:pct(mx-.003),top:pct(my+mh*.19),width:pct(mw+.006),height:pct(mh*.94),background:'#ffe363',opacity:.82,mixBlendMode:'multiply',transformOrigin:'left center',transform:`scaleX(${p})`,clipPath:'polygon(1% 6%,100% 0%,99% 92%,0 100%)'}}/>;
      })}
    </div>
    {marks.length>0&&read>0&&<AbsoluteFill aria-label="书页景深" style={{opacity:read,backdropFilter:'blur(7px) saturate(.22)',background:readable?'linear-gradient(180deg,#f6f3e951 8%,#fffdf6ee 34%,#fffdf6fa 44%,#fffdf6ee 53%,#f6f3e9a0 77%)':'linear-gradient(180deg,rgba(247,244,236,.50),rgba(252,250,245,.22) 46%,rgba(244,240,228,.58) 66%,rgba(241,237,226,.80))',maskImage:clear,WebkitMaskImage:clear}}/>}
    {readable&&read>0&&<AbsoluteFill aria-label="原书短句" style={{mixBlendMode:'multiply'}}>
      {lines.map(([lx,ly,lw,lh],j)=>{
        const [mx,my,mw,mh]=marks[j], lineH=lh*width/ar;
        const reveal=ease((clock/speed-12-j*2)/7), p=ease(ink*marks.length-j);
        const rowHeight=Math.max(110,lineH*1.45);
        return <div key={j} style={{position:'absolute',overflow:'hidden',left:(1080-lw*width)/2,top:824+(j-(lines.length-1)/2)*rowHeight-lineH/2+22*(1-reveal),width:lw*width,height:lineH,opacity:reveal}}>
          <Img src={staticFile(s.page)} style={{position:'absolute',left:-lx*width,top:-ly*width/ar,width,height:width/ar,maxWidth:'none'}}/>
          <div aria-label="原文荧光笔" style={{position:'absolute',left:(mx-lx)*width-4,top:(my-ly+mh*.22)*width/ar,width:mw*width+8,height:mh*.77*width/ar,background:'#ffe362',mixBlendMode:'multiply',transformOrigin:'left center',transform:`scaleX(${p})`,clipPath:'polygon(0 6%,100% 0,99% 91%,1% 100%)'}}/>
        </div>;
      })}
    </AbsoluteFill>}
    {s.printedPage&&<div aria-label="印刷页码" style={{position:'absolute',top:192,left:70,fontSize:48,fontWeight:900,padding:'14px 30px 18px',background:Home.th.ink,color:Home.th.pop,boxShadow:`0 6px 0 ${Home.th.pop}`,transform:`translateY(${(ease(clock/12)-1)*16}px)`}}>第 {s.printedPage} 页</div>}
    {point>0&&<svg viewBox="0 0 1080 1920" aria-label="左下角链接" style={{position:'absolute',inset:0,width:1080,height:1920,opacity:point,transform:`translate(${20*(1-point)}px,${-21*(1-point)}px)`}}>
      <path d="M230 1562 Q172 1582 115 1665 L124 1617 M115 1665 L163 1658" stroke="#242019" strokeWidth="18" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M230 1562 Q172 1582 115 1665 L124 1617 M115 1665 L163 1658" stroke="#ffe582" strokeWidth="9" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>}
  </AbsoluteFill>;
}
function Media({scene:s,f,prev}:any){
  if(s.mediaType==='video')return <div aria-label="实拍镜头" style={{position:'absolute',inset:0,overflow:'hidden'}}><OffthreadVideo muted src={staticFile(s.video)} style={{width:'100%',height:'100%',objectFit:'cover'}}/></div>;
  const Layout=s.mix.layout===plan.mix.partner?Partner:Home;
  if(s.readingLines?.length||s.lineMarks?.length||s.cta==='link')return <Paper s={s} f={f}/>;
  return <Layout.ReadPage scene={s} prev={prev}/>;
}
function Shot({scene:s,i}:any){
  const f=useCurrentFrame(),{fps}=useVideoConfig(),duration=s.to-s.from,t=f/Math.max(1,duration-1);
  if(s.proof)return <AbsoluteFill style={{justifyContent:'center',alignItems:'center',paddingBottom:260,background:'#101622',gap:28,transform:`translateY(${(1-clamp(f/10))**3*56}px)`}}>
    <Img src={staticFile(s.proof)} style={{width:'93%',maxHeight:1080,objectFit:'contain'}}/>
    <div aria-label="截图说明" style={{fontSize:38,fontWeight:700,maxWidth:928,textAlign:'center'}}>{s.proofLabel}</div>
  </AbsoluteFill>;
  const media=<Media scene={s} f={f} prev={plan.scenes[i-1]}/>;
  const Layout=s.mix.layout===plan.mix.partner?Partner:Home;
  if(s.mediaType==='page')return media;
  return <AbsoluteFill style={{overflow:'hidden'}}><Creative s={cleanScene(s)} i={i} media={media} f={f} t={t} fps={fps} duration={duration} prev={cleanScene(plan.scenes[i-1])} total={plan.scenes.length}/><Layout.Decoration s={s}/></AbsoluteFill>;
}
function Caption({c,index}:any){
  const f=useCurrentFrame(),{fps}=useVideoConfig(),duration=c.to-c.from;
  const width=Array.from(c.text as string).reduce((n,v)=>n+(/[\x00-\xff]/.test(v)?.66:1),0);
  const size=Math.min(width<=5?103:94,Math.floor(881/Math.max(1,width+.24)));
  const accentAt=c.accentAt??0, dt=f-accentAt, key=c.keyword||'', j=key?c.text.indexOf(key):-1;
  const pulse=dt<0?0:Math.sin(Math.PI*clamp(dt/8));
  const letters=<span style={{color:'#fffefb',fontSize:size,fontWeight:900,letterSpacing:'-.018em',WebkitTextStroke:`${Math.round(size*.106)}px #181714`,paintOrder:'stroke fill',textShadow:'0 4px 1px #151617,0 6px 12px #0c090888',whiteSpace:'nowrap'}}>
    {j<0?c.text:<>{c.text.slice(0,j)}<span style={{display:'inline-block',transform:`translateY(${-3*pulse}px) scale(${1+.042*pulse})`,color:dt>=-1?'var(--inkAccent,#ffe176)':'inherit'}}>{key}</span>{c.text.slice(j+key.length)}</>}
  </span>;
  const plain=<div aria-label="口播字幕" style={{position:'absolute',left:48,top:1340,height:176,width:940,display:'flex',justifyContent:'center',alignItems:'center',fontSize:size,fontWeight:900,textAlign:'center',whiteSpace:'nowrap',lineHeight:1.28}}>
    {letters}
  </div>;
  const scene=plan.scenes[c.shot],Layout=c.treatment==='partner'?Partner:Home;
  const art=c.treatment==='plain'&&!c.hero?plain:<Layout.Caption c={c} hero={!!c.hero}/>;
  return <AbsoluteFill style={{pointerEvents:'none','--inkAccent':Home.th.pop} as React.CSSProperties}>
    <CaptionArt index={index} f={f} t={f/Math.max(1,duration-1)} fps={fps} duration={duration} text={c.text} size={size} keyword={key} accentAt={accentAt} hero={!!c.hero} role={scene.mix.role} layout={c.treatment==='plain'?'plain':plan.mix[c.treatment]}>{art}</CaptionArt>
  </AbsoluteFill>;
}
export const BookFilm=()=> <AbsoluteFill style={{background:'#101622',fontFamily:Home.cn,color:'white',overflow:'hidden'}}>
  {plan.scenes.map((s:any,i:number)=><Sequence key={s.from} name={`${i+1} · ${s.keyword||s.text.slice(0,15)||'实拍'}`} from={s.from} durationInFrames={s.to-s.from}><Shot scene={s} i={i}/></Sequence>)}
  {plan.captions.map((c:any,i:number)=><Sequence key={`c${i}`} from={c.from} durationInFrames={c.to-c.from} name={`字幕 · ${c.text}`}><Caption c={c} index={i}/></Sequence>)}
  <Audio src={staticFile(plan.audio)} name="配音、配乐与动作拟音"/>
</AbsoluteFill>;
const Root=()=> <Composition id="BookAuto" component={BookFilm} durationInFrames={plan.frames} width={plan.width} height={plan.height} fps={plan.fps}/>;
registerRoot(Root);
