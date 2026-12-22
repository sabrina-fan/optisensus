import React from 'react';
import {AbsoluteFill,Audio,Img,Sequence,staticFile,useCurrentFrame,useVideoConfig,interpolate,Easing} from 'remotion';
import data from './data.json';

const ease=Easing.bezier(.16,1,.3,1);
const tween=(t:number,a:number,b:number,x:number,y:number)=>interpolate(t,[a,b],[x,y],{easing:ease,extrapolateLeft:'clamp',extrapolateRight:'clamp'});

function Paper({page,label,style={}}:any){
 return <div aria-label={label} style={{position:'absolute',overflow:'hidden',background:'#fff',boxShadow:'0 24px 60px #0002',...style}}><img src={staticFile('page-'+page+'.jpg')} alt={label} style={{width:'100%',height:'100%',objectFit:'contain',display:'block'}}/></div>;
}

function Scene({s,index}:any){
 const frame=useCurrentFrame(),{fps,durationInFrames}=useVideoConfig(),t=frame/fps,dur=(s.to-s.from)/fps;
 const p=data.palette,words=s.tokens,enter=tween(t,0,.65,0,1),end=tween(t,Math.max(.7,dur-.25),dur,1,0);
 const head={position:'absolute',left:76,right:140,top:220,fontSize:76,fontWeight:800,lineHeight:1.32,letterSpacing:-2} as const;
 const headPlacement=data.variant===1?{textAlign:'center',left:100,right:150}:data.variant===2?{left:140,right:170,top:260,borderLeft:`9px solid ${p.accent}`,paddingLeft:30}:{};
 Object.assign(head,headPlacement);
 const alternate=data.variant===1?{scale:.9,translate:'0 125px'}:data.variant===2?{scale:.87,translate:'15px 135px'}:{};
 const tile={position:'absolute',background:p.paper,color:p.ink,padding:30,borderRadius:4,fontSize:39,fontWeight:650,lineHeight:1.4} as const;
 let body:any=null;
 if(s.motion==='type-reveal')body=<>
  <div style={{...head,top:310,clipPath:`inset(0 ${100*(1-enter)}% 0 0)`,fontSize:94}}>{s.title}</div>
  <div style={{position:'absolute',left:80,top:680,width:740,height:9,background:p.accent,scale:`${enter} 1`,transformOrigin:'left'}}/>
  <div style={{...tile,left:80,right:145,top:790,translate:`0 ${tween(t,.4,1.1,100,0)}px`,opacity:tween(t,.4,1.1,0,1)}}>{words.slice(1,3).join(' / ')||'从一个具体问题开始'}</div>
  <Paper page={s.page} label={'开场书页 · '+s.page} style={{left:350,top:1090,width:400,height:460,rotate:`${tween(t,.4,1.2,-8,-3)}deg`,opacity:enter}}/>
 </>;
 else if(s.motion==='branch-map')body=<>
  <div style={head}>{s.title}</div>
  <svg viewBox="0 0 920 850" style={{position:'absolute',left:40,top:610,width:900,height:850}}>{words.slice(0,4).map((_:any,i:number)=><path key={i} d={`M460 160 Q460 ${300+i*75} ${i%2?730:170} ${390+Math.floor(i/2)*270}`} fill="none" stroke={p.accent} strokeWidth="6" strokeDasharray="1000" strokeDashoffset={1000*(1-tween(t,.2+i*.15,1.1+i*.15,0,1))}/>)}</svg>
  <div style={{...tile,left:350,top:650,width:320,textAlign:'center',background:p.accent,color:p.bg,scale:enter}}>一个切入口</div>
  {words.map((w:string,i:number)=><div key={i} style={{...tile,left:i%2?550:70,top:970+Math.floor(i/2)*280,width:380,opacity:tween(t,.45+i*.18,1+i*.18,0,1),translate:`0 ${tween(t,.45+i*.18,1+i*.18,70,0)}px`}}>{w}</div>)}
 </>;
 else if(s.motion==='step-route')body=<><div style={head}>{s.title}</div><div style={{position:'absolute',left:136,top:580,width:5,height:900,background:p.accent,scale:`1 ${tween(t,.2,2,0,1)}`,transformOrigin:'top'}}/>{words.map((w:string,i:number)=><div key={i} style={{...tile,left:80,top:590+i*235,width:810,opacity:tween(t,.25+i*.35,.9+i*.35,0,1),translate:`${tween(t,.25+i*.35,.9+i*.35,130,0)}px 0`}}><span style={{fontSize:64,color:p.accent,marginRight:30}}>{String(i+1).padStart(2,'0')}</span>{w}</div>)}</>;
 else if(s.motion==='split-compare')body=<><div style={head}>{s.title}</div>{words.slice(0,2).map((w:string,i:number)=><div key={i} style={{...tile,left:i?545:70,top:650,width:410,height:650,paddingTop:70,translate:`${tween(t,.2+i*.2,1+i*.2,i?480:-480,0)}px 0`,borderTop:`10px solid ${p.accent}`}}><span style={{display:'block',fontSize:100,marginBottom:110,color:p.accent}}>0{i+1}</span>{w}</div>)}<div style={{position:'absolute',left:75,right:150,top:1390,height:4,background:p.accent,scale:`${enter} 1`}}/></>;
 else if(s.motion==='page-focus')body=<><div style={head}>{s.title}</div><Paper page={s.page} label={'内页实拍替换位 · PDF第'+s.page+'页'} style={{left:120,top:570,width:760,height:990,scale:tween(t,0,Math.max(2,dur),.95,1.09),rotate:'-2deg'}}/><div style={{position:'absolute',left:160,top:910,width:680,height:110,border:`5px solid ${p.accent}`,scale:`${tween(t,.6,1.4,0,1)} 1`,transformOrigin:'left',background:p.accent+'14'}}/></>;
 else if(s.motion==='keyword-stack')body=<><div style={head}>{s.title}</div>{words.map((w:string,i:number)=><div key={i} style={{...tile,left:80+i*22,top:610+i*215,width:800-i*22,background:i===1?p.accent:p.paper,color:i===1?p.bg:p.ink,rotate:`${tween(t,.2+i*.2,1+i*.2,i%2?8:-8,i%2?1:-1)}deg`,translate:`0 ${tween(t,.2+i*.2,1+i*.2,900,0)}px`}}>{w}</div>)}</>;
 else if(s.motion==='orbit-detail')body=<><div style={head}>{s.title}</div><svg width="900" height="900" style={{position:'absolute',left:40,top:530,rotate:`${tween(t,0,dur,-15,20)}deg`}}><circle cx="450" cy="450" r="340" fill="none" stroke={p.accent} strokeWidth="3" strokeDasharray="10 16"/></svg><Paper page={s.page} label={'关联内容书页 · '+s.page} style={{left:350,top:790,width:300,height:440,scale:enter}}/>{words.map((w:string,i:number)=><div key={i} style={{...tile,left:i%2?540:60,top:650+Math.floor(i/2)*580,width:360,fontSize:34,opacity:tween(t,.2+i*.2,.8+i*.2,0,1)}}>{w}</div>)}</>;
 else if(s.motion==='timeline-path')body=<><div style={head}>{s.title}</div><div style={{position:'absolute',left:80,top:650,width:800,height:700,overflow:'hidden'}}><div style={{display:'flex',gap:60,translate:`${tween(t,0,Math.max(2,dur-1),0,-Math.max(0,words.length-2)*340)}px 0`}}>{words.map((w:string,i:number)=><div key={i} style={{width:560,flex:'none',borderLeft:`6px solid ${p.accent}`,padding:36,background:p.paper,height:620,fontSize:48,lineHeight:1.6}}><div style={{fontSize:140,color:p.accent,marginBottom:50}}>{i+1}</div>{w}</div>)}</div></div><div style={{position:'absolute',left:80,top:1430,width:800,height:6,background:p.accent,scale:`${tween(t,0,dur,0,1)} 1`,transformOrigin:'left'}}/></>;
 else if(s.motion==='page-turn')body=<><div style={head}>{s.title}</div><Paper page={data.coverPage} label="书封替换位" style={{left:140,top:570,width:700,height:950,rotate:'3deg'}}/><Paper page={s.page} label={'章节翻页实拍替换位 · '+s.page} style={{left:140,top:570,width:700,height:950,transformOrigin:'left center',transform:`perspective(1800px) rotateY(${tween(t,.3,1.5,-85,0)}deg)`}}/></>;
 else if(s.motion==='mask-uncover')body=<><Paper page={s.page} label={'揭示书页 · '+s.page} style={{left:0,top:330,width:1080,height:1290,clipPath:`circle(${tween(t,.1,1.8,0,95)}% at 50% 50%)`}}/><div style={{...head,top:110,background:p.bg,paddingBottom:35}}>{s.title}</div><div style={{...tile,left:80,right:155,top:1390,background:p.accent,color:p.bg,opacity:tween(t,1.1,1.8,0,1)}}>{words[1]||s.title}</div></>;
 else if(s.motion==='grid-explode')body=<><div style={head}>{s.title}</div>{words.map((w:string,i:number)=><div key={i} style={{...tile,left:80+(i%2)*435,top:620+Math.floor(i/2)*380,width:400,height:330,fontSize:42,translate:`${tween(t,.1,1.3,(i%2?1:-1)*230,0)}px ${tween(t,.1,1.3,(i<2?-1:1)*200,0)}px`,scale:tween(t,.1,1.3,.6,1),opacity:enter}}>{w}</div>)}</>;
 else body=<><div style={{...head,top:180,fontSize:64}}>把方法连成一条路</div><Paper page={data.coverPage} label="结尾书封实拍替换位" style={{left:250,top:500,width:540,height:760,transform:`perspective(1800px) rotateY(${tween(t,0,1.4,-28,-9)}deg)`,translate:`0 ${tween(t,0,1,100,0)}px`}}/><div style={{position:'absolute',left:80,right:150,top:1370,fontSize:50,fontWeight:750,lineHeight:1.5,opacity:tween(t,.6,1.3,0,1)}}>{data.title}</div><div style={{position:'absolute',left:80,top:1570,fontSize:38,color:p.accent}}>点开商品详情 · 先看目录</div></>;
 const isPageOnly=data.category==='pages'||data.category==='live';
 return <AbsoluteFill style={{background:p.bg,color:p.ink,fontFamily:'Microsoft YaHei, sans-serif',opacity:end}}>
  <div style={{position:'absolute',left:76,right:140,top:100,display:'flex',justifyContent:'space-between',fontSize:25,letterSpacing:3,color:p.accent}}><span>书中方法</span><span>{String(index+1).padStart(2,'0')}</span></div>
  {isPageOnly?<><Paper page={s.page} label={'实拍替换位 '+(index+1)+' · 第'+s.page+'页'} style={{left:80,top:410,width:800,height:1130,scale:tween(t,0,dur,.99,1.035)}}/><div style={{...head,top:210,fontSize:64}}>{s.title}</div></>:<div style={{position:'absolute',inset:0,transformOrigin:'50% 30%',...alternate}}>{body}</div>}
  <div style={{position:'absolute',left:76,right:140,bottom:212,height:2,background:p.ink,opacity:.15}}/>
 </AbsoluteFill>;
}

function Captions(){
 const frame=useCurrentFrame();const cue=data.captions.find((c:any)=>frame>=c.from&&frame<c.to);
 return cue?<div aria-label="配音字幕" style={{position:'absolute',left:74,right:145,bottom:260,textAlign:'center',fontFamily:'Microsoft YaHei,sans-serif',fontSize:45,lineHeight:1.45,fontWeight:700,color:'#fff',textShadow:'0 2px 10px #000',background:'#13241de8',padding:'18px 24px',borderRadius:4}}>{cue.text}</div>:null;
}

export const BookFilm=()=> <AbsoluteFill>
 <Audio src={staticFile(data.audio)}/>
 {data.scenes.map((s:any,i:number)=><Sequence key={s.id} name={s.title} from={s.from} durationInFrames={s.to-s.from}><Scene s={s} index={i}/></Sequence>)}
 <Captions/>
</AbsoluteFill>;
