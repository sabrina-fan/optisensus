import React from 'react';
import {AbsoluteFill as Fill,Audio,Composition,Img,OffthreadVideo,Sequence,registerRoot,staticFile,useCurrentFrame,interpolate} from 'remotion';
import raw from './plan.json';
import {CueLayer} from './book-auto-cue';
import {Explain} from './book-auto-explain';
import {Caption,cn,look,th,Corners,Paw,pen,smooth,box,flex,out} from './book-auto-look';
import {ActionLayer} from './book-auto-actions';
import {ReadPage} from './book-auto-paper';
import {family,styleVersion} from './book-auto-family';
import {BookLabel,CutAccent,LinkPrompt} from './book-auto-overlays';

const shortTitle=String((raw as any).title||'').split(/[：:｜|]/)[0].replace(/[《》]/g,'').trim();
type Scene={cta?:string;linkOffset?:number;from:number;to:number;kind:string;text:string;keyword:string;variant:number;effect:string;video?:string;page?:string;proof?:string;proofLabel?:string;explain?:any;mark?:string;ordinal?:number;foleyVisual?:any};
const plan=raw as {audio:string;scenes:Scene[];captions:{from:number;to:number;text:string;keyword?:string}[];frames:number;width:number;height:number;fps:number};
const lemon='#ffde3e',mint='#86f4ce',ink='#101113';
const unit=(f:number,a:number,b:number)=>interpolate(f,[a,b],[0,1],{extrapolateLeft:'clamp',extrapolateRight:'clamp'});
const ease=(f:number,a:number,b:number)=>1-(1-unit(f,a,b))**3;
const pop=(f:number)=>1-Math.cos(Math.max(0,f)*.32)*Math.exp(-Math.max(0,f)*.23);
const txt=(size:number,color='white',stroke=0):React.CSSProperties=>({fontFamily:'"Microsoft YaHei", "Noto Sans SC", sans-serif',fontWeight:1000,fontSize:size,letterSpacing:'-.022em',whiteSpace:'nowrap',lineHeight:1.21,color,WebkitTextStroke:`${stroke}px ${ink}`,paintOrder:'stroke fill',textShadow:stroke?`0 ${stroke*.48}px ${ink},0 ${stroke*.9}px ${stroke*1.5}px #06071052`:undefined});
const rect=(left:number,top:number,width:number,height:number):React.CSSProperties=>({position:'absolute',left,top,width,height});
const cover:React.CSSProperties={width:'100%',height:'100%',objectFit:'cover'};
const center:React.CSSProperties={display:'flex',justifyContent:'center',alignItems:'center'};
const Draw=({d,f,c=lemon,width=14}:{d:string;f:number;c?:string;width?:number})=><path d={d} pathLength={1} strokeDasharray="1" strokeDashoffset={1-ease(f,0,10)} stroke={c} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" fill="none"/>;
const Picture=({scene:s}:{scene:Scene})=>{
 const f=useCurrentFrame(),p=out(f,-2,15),label=s.proofLabel||'';
 return <Fill style={{background:'linear-gradient(153deg,#152652,#0e1734)'}}>
  <Img src={staticFile(s.proof!)} style={{...cover,opacity:.27,filter:'blur(44px)',transform:'scale(1.25)'}}/>
  <div aria-label="原始截图与口径" style={{...rect(24,202,1032,1120),...center,flexDirection:'column',gap:37,transform:`translateY(${155*(1-p)}px) rotate(${(p-1)*6}deg) scale(${.8+.2*p+.028*unit(f,13,105)})`}}>
   {label&&label!=='用户提供的截图'?<div style={{...txt(Math.min(58,949/label.length),'white',8)}}>{label.split('·').map((a,i)=><span key={i} style={{color:i?lemon:'white'}}>{i?' · ':''}{a.trim()}</span>)}</div>:null}
   <div style={{position:'relative',...center,boxShadow:'0 30px 65px #04102988',borderRadius:23,overflow:'hidden',background:'white',padding:6}}><Img src={staticFile(s.proof!)} style={{maxHeight:926,maxWidth:974,objectFit:'contain',borderRadius:18}}/></div>
  </div></Fill>;
};
const Shot=({scene:s,prev}:{scene:Scene;prev?:Scene})=>{
 const f=useCurrentFrame(),p=unit(f,0,Math.max(1,s.to-s.from-1)),v=s.variant%2?1:-1;
 if(s.proof)return <Picture scene={s}/>;
 const paper=s.page&&(s.kind==='page'||s.kind==='focus'||!s.video);
 const slow=p*p*(3-2*p),slide=s.effect==='swipe'?v*22*(1-smooth(f,-1,16)):0;
 const handheld=['cover','flip','page'].includes(s.foleyVisual?.category);
 const scale=(s.effect==='swipe'?1.049:1.011)+(handheld?.013:.031)*(v===1?1-slow:slow);
 const drift=slide+(handheld?0:4*v*Math.sin(Math.PI*p));
 const marked=s.mark,corner=marked==='viewfinder'||s.effect==='focus'||(s.effect==='snap'&&s.kind!=='hook');
 const aFrame=f-(s.linkOffset||0);
 const arrow=s.kind==='end'&&(s.cta==='link'||/左下角|点击下方|点下方|下方链接|小黄车/.test(s.text));
 const note=marked==='store'?'主页橱窗':marked==='note'?s.keyword:marked==='book'&&shortTitle&&shortTitle.length<=13?'《'+shortTitle+'》':'';
 const z=out(f,2,11),hold=1-smooth(f,23,39);
 return <Fill style={{overflow:'hidden',background:th.base}}>
  {paper?<ReadPage scene={s} prev={prev}/>:s.video?<div aria-label="实拍镜头" style={{...rect(0,0,1080,1920),transform:`translateX(${drift}px) scale(${scale})`}}><OffthreadVideo src={staticFile(s.video)} muted style={cover}/></div>:null}
  {s.explain?<Explain spec={s.explain}/>:['ai','phone','review'].includes(s.kind)?<ActionLayer scene={s}/>:!paper?<>
   {corner&&!arrow?<div aria-label="取景合焦" style={{...box(154,399,750,753),opacity:z*hold,transform:`scale(${1.09-.09*z})`}}><Corners w={750} h={753} t={z} color={look==='prism'||family?th.pop:'white'} len={family?64+styleVersion*23:104}/></div>:null}
   {marked==='cross'?<svg aria-label="排除错误选项" style={box(0,0,1080,1920)}>{['white',th.hot].map((c,i)=><g key={c}>{pen('M277 575 Q511 729 798 1076',smooth(f,4,12),c,i?29:45)}{pen('M762 553 Q558 768 291 1078',smooth(f,8,16),c,i?29:45)}</g>)}</svg>:null}
   {family&&note&&!arrow?<BookLabel text={note} f={f} c={th}/>:null}
   {!family&&note&&!arrow?<div aria-label="实拍批注" style={{position:'absolute',left:72,top:261,transform:`rotate(${look==='prism'?0:-3}deg) translateX(${(z-1)*49}px)`,opacity:z,padding:'14px 30px 22px',fontSize:Math.min(54,777/note.length),fontWeight:900,lineHeight:1.18,background:th.paper,color:th.ink,borderRadius:look==='stride'?'36px 36px 36px 3px':5,boxShadow:'0 8px 26px #0d102944'}}>{note}<svg style={{...box(0,71,310,44),width:'100%'}} viewBox="0 0 310 44" preserveAspectRatio="none">{pen('M12 26 Q156 9 296 19',smooth(f,15,27),th.hot,9)}</svg></div>:null}
   {family&&arrow&&aFrame>=0?<LinkPrompt text={s.text} f={aFrame} c={th}/>:null}
   {!family&&arrow&&aFrame>=0?<div aria-label="链接引导" style={{...box(62,886,630,452),opacity:out(aFrame,0,5)}}>
    {look==='stride'?<div style={{...box(132,60,376,108),...flex,gap:13,color:th.ink,background:th.pop,borderRadius:'60px 60px 60px 4px',fontSize:52,fontWeight:900}}><Paw/>{/左下角/.test(s.text)?'左下角链接':'商品链接'}</div>:null}
    {look==='prism'?<div style={{...box(128,67,405,121),...flex,fontSize:53,background:'#0c2434df',fontWeight:900,color:'white'}}><Corners w={405} h={121} t={out(aFrame,2,11)} color={th.pop} len={33}/>点开商品链接</div>:null}
    {look==='ledger'?<div style={{...box(112,48,396,116),...flex,background:th.pop,color:th.ink,fontSize:55,fontWeight:900,transform:'rotate(-4deg)'}}>查看这本书</div>:null}
    <svg width="630" height="452" style={box(0,0,630,452)}>{[th.ink,th.pop].map((c,i)=><g key={c}>{pen(look==='prism'?'M328 226H195L55 375 M63 287L55 375L153 372':'M338 212 Q260 323 61 384 M113 296 L58 383 L174 397',smooth(aFrame,2,14),c,i?18:32)}</g>)}<circle cx="59" cy="381" r={16+53*out(aFrame,11,23)} stroke={th.pop} strokeWidth="8" fill="none" opacity={aFrame<11?0:1-smooth(aFrame,12,24)}/></svg></div>:null}
  </>:null}
  <CueLayer scene={s}/>
  {family?<CutAccent scene={s} prev={prev} f={f} c={th}/>:null}
 </Fill>;
};
export const BookFilm=()=> <Fill style={{overflow:'hidden',background:th.base,fontFamily:cn,color:'white'}}>
 {plan.scenes.map((s,i)=><Sequence key={s.from} name={`${i+1} · ${s.keyword||s.text.slice(0,15)||'实拍'}`} from={s.from} durationInFrames={s.to-s.from}><Shot scene={s} prev={plan.scenes[i-1]}/></Sequence>)}
 {plan.captions.map((c,i)=><Sequence key={`c${i}`} from={c.from} durationInFrames={c.to-c.from} name={`字幕 · ${c.text}`}><Caption c={c} hero={i===0&&c.from<14&&c.to-c.from>19&&c.text.length<=15&&c.text.length>1&&plan.scenes[0].kind==='hook'}/></Sequence>)}
 <Audio src={staticFile(plan.audio)} name="配音、配乐与动作拟音"/>
</Fill>;
const Root=()=> <Composition id="BookAuto" component={BookFilm} durationInFrames={plan.frames} width={plan.width} height={plan.height} fps={plan.fps}/>;
registerRoot(Root);
