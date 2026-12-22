import React from 'react';
import {AbsoluteFill, useCurrentFrame, interpolate, Easing} from 'remotion';

// Frames are local to the parent shot. Match the taps and key strikes in book_soundtrack.
import {th} from './book-auto-look';
import {family,face,styleVersion,grid,perforation,mono} from './book-auto-family';
import {card,corners,tech,rotation,Diagram} from './book-auto-effects';
const ink=th.ink, paper=th.paper, sun=th.pop, mint=family?th.pop:'#88edce', blue=th.line;
const box=(left:number,top:number,width:number,height:number,more:React.CSSProperties={}):React.CSSProperties=>({position:'absolute',left,top,width,height,boxSizing:'border-box',...more});
const center:React.CSSProperties={display:'flex',alignItems:'center',justifyContent:'center'};
const p=(f:number,a:number,b:number)=>interpolate(f,[a,b],[0,1],{extrapolateLeft:'clamp',extrapolateRight:'clamp'});
const pop=(f:number,a=0,d=10)=>interpolate(f,[a,a+d],[0,1],{extrapolateLeft:'clamp',extrapolateRight:'clamp',easing:Easing.bezier(.15,.95,.34,1.14)});
const shadow='0 18px 55px #09071955';
const Pulse=({x,y,f,color=sun}:{x:number,y:number,f:number,color?:string})=>f<0||f>=16?null:<svg viewBox="-120 -120 240 240" style={box(x-120,y-120,240,240,{overflow:'visible',opacity:1-p(f,0,16)})}>
 <circle r={22+86*pop(f,0,16)} fill="none" stroke={color} strokeWidth={9-6*p(f,0,16)}/>
 <circle r={25+31*p(f,0,14)} fill={color} opacity={.5}/>
</svg>;
const Ask=({s,f}:{s:any,f:number})=>{
 const t=s.text||'', comments=/评论|留言|需求/.test(t), opening=/文案|开场|第一句|脚本|写好/.test(t), ideas=/拍法|镜头|玩法/.test(t), typing=s.effect==='type';
 const query=comments?'帮我把相似的问题分到一起':opening?'开头怎么说才自然？':ideas?'换个角度，还能怎么拍？':/商品资料|商品|产品/.test(t)?'帮我想几种拍法，配上开场白':'帮我把重点拆成具体步骤';
 const cue=comments?'评论截图':opening?'视频开头':ideas?'镜头设计':/商品资料|商品|产品/.test(t)?'商品资料':'操作步骤';
 const beat=s.effect==='tap'?8:typing?Math.max(20,Math.min(31,s.to-s.from-7)):15;
 const n=typing?Math.ceil(query.length*p(f,5,Math.min(27,beat-3))):query.length;
 const rise=pop(f,0,10), send=pop(f,beat,11), lag=1-p(f,beat-3,beat+4);
 if(ideas&&!typing){
   const items=/拍法|镜头/.test(t)?['先交代场景','靠近拍细节','展示使用过程']:['找选题','写开场','拆分镜'];
   if(family)return <Diagram spec={['镜头设计',items,'list',1]} f={f}/>;
   return <>{items.map((label,i)=>{const a=pop(f,2+i*7,11);return <div key={label} style={box(110+(i===1?98:0),440+i*205,741,140,{display:'flex',alignItems:'center',gap:28,paddingLeft:25,background:i===1?sun:paper,borderRadius:24,fontSize:60,boxShadow:shadow,opacity:Math.min(1,a),transform:`translateX(${(1-a)*-455}px) rotate(${i===1?3:-3}deg)`})}>
    <svg width="108" height="94" viewBox="0 0 108 94" fill="none" stroke={ink} strokeWidth="8" strokeLinecap="round" strokeLinejoin="round"><path d="M7 31V9H32 M76 9H101V31 M7 63V85H32 M76 85H101V63"/><path d="M44 29L71 47L44 65Z" fill={ink}/></svg>{label}
    </div>})}</>;
 }
 if(tech||family==='film'){
  const film=family==='film',term=family==='terminal';
  return <div style={box(70,563,934,445,{...card,background:family==='blueprint'?`${grid(th.pop+'22')},${th.base}f5`:th.base+'f5',color:paper,opacity:p(f,0,5),transform:`translateX(${(styleVersion===1?-1:1)*94*(1-rise)}px) scale(${.94+.06*rise})`})}>
    {film?[18,401].map(y=><div key={y} style={box(26,y,882,20,{background:perforation(sun)})}/>):null}
    <div style={box(47,film?56:38,840,85,{display:'flex',justifyContent:'space-between',alignItems:'center',fontSize:49,fontFamily:term?mono:face,color:sun,borderBottom:`3px solid ${paper}55`})}><span>{term?'> ':''}问 AI</span><span>{cue}</span></div>
    <div style={box(44,161,849,92,{...center,justifyContent:term?'flex-start':'center',fontSize:Math.min(59,Math.floor(793/query.length))})}>{query.slice(0,n)}{typing&&f<beat?<span style={{width:15,height:65,background:sun,opacity:f%12<9?1:0}}/>:null}</div>
    <div style={box(49,331,643,7,{background:paper+'40'})}><div style={{height:7,width:`${(typing?n/query.length:rise)*100}%`,background:sun}}/></div>
    <div style={box(749,283,122,97,{...center,background:sun,borderRadius:corners})}><svg width='66' height='66'><path d={f<beat?'M11 33H55M35 13L55 33L35 53':'M8 34L27 51L55 14'} fill='none' stroke={ink} strokeWidth='9' strokeLinecap='round' strokeLinejoin='round'/></svg></div>
    <Pulse x={810} y={330} f={f-beat} color={sun}/>
  </div>;
 }
 return <div style={box(69,605,930,420,{transform:`translate(${s.effect==='swipe'?(rise-1)*450:0}px,${150*(1-rise)-25*send}px) rotate(${family?rotation:-3+send*2}deg) scale(${.86+.14*rise})`,opacity:p(f,0,5),background:paper,boxShadow:shadow,borderRadius:46,...(family?card:{})})}>
   <div style={box(44,36,825,90,{display:'flex',alignItems:'center',gap:16,fontSize:51})}>
    <svg width="76" height="76" viewBox="0 0 80 80" style={{transform:`rotate(${send*90}deg)`}}><path d="M40 0 Q44 36 80 40 Q44 44 40 80 Q36 44 0 40 Q36 36 40 0Z" fill={blue}/></svg>问 AI
    <div style={{marginLeft:'auto',background:family?sun:'#dce9ff',color:family?ink:'#21428d',fontSize:41,borderRadius:family?corners:21,padding:'10px 25px'}}>{cue}</div>
   </div>
   <div style={box(47,147,832,111,{fontSize:Math.min(61,Math.floor(802/query.length)),display:'flex',alignItems:'center',transform:`translateY(${-12*send}px)`})}>{query.slice(0,n)}{typing&&f<beat?<span style={{color:blue,opacity:f%12<9?1:0}}>|</span>:null}</div>
   <div style={box(48,287,810,2,{background:'#d5d8db'})}/>
   <div style={box(49,306,410,82,{display:'flex',alignItems:'center',gap:12,opacity:1-lag})}>{[0,1,2].map(i=><span key={i} style={{width:19,height:19,borderRadius:'50%',background:blue,transform:`translateY(${-9*Math.sin(f/4-i)}px)`}}/>)}</div>
   <div style={box(740,297,143,95,{...center,background:blue,borderRadius:family?corners:55,transform:`scale(${1-.18*Math.max(0,1-Math.abs(f-beat)/4)})`})}><svg width="62" height="62" viewBox="0 0 62 62"><path d={f<beat?'M31 52V8 M12 27L31 8L50 27':'M8 32L25 48L54 15'} fill="none" stroke={paper} strokeWidth="8" strokeLinecap="round" strokeLinejoin="round"/></svg></div>
   <Pulse x={811} y={343} f={f-beat} color={blue}/>
 </div>;
};
const Phone=({s,f}:{s:any,f:number})=>{
 const t=s.text||'', a=pop(f), pulse=pop(f,8,9), locating=/左下角|点击下方|点下方|下方链接/.test(t);
 if(locating)return <><svg viewBox="0 0 450 355" style={box(65,905,450,355,{overflow:'visible',transform:`translateY(${6*Math.sin(f/4)}px)`})}>{[ink,sun].map((c,i)=><path key={c} d="M388 26 Q352 214 54 288 M140 172 L48 291 L192 310" fill="none" stroke={c} strokeWidth={i?23:37} strokeLinecap="round" strokeLinejoin="round" pathLength="1" strokeDasharray="1" strokeDashoffset={1-p(f,0,10)}/>)}</svg><Pulse f={f-8} x={117} y={1194}/></>;
 const idx=/发布|发视频/.test(t)?2:/小黄车|挂车|挂商品|上架/.test(t)?1:0;
 const labels=[/橱窗/.test(t)?'商品橱窗':'选择商品','挂上商品','发布视频'];
 if(family&&['route','compare','collage','sketch','swiss','archive','news','sticky'].includes(family))return <><Diagram spec={['发布流程',labels,'list',idx]} f={f}/><Pulse f={f-8} x={872} y={704+154*idx} color={ink}/></>;
 return <div style={box(154,355,765,856,{borderRadius:85,boxShadow:shadow,...(family?card:{}),border:`16px solid ${ink}`,background:paper,transform:`translate(${s.effect==='swipe'?(1-a)*550:0}px,${190*(1-a)}px) rotate(${family?rotation+3*(1-a):3-5*a}deg)`,opacity:p(f,0,5)})}>
   <div style={box(277,23,171,35,{background:ink,borderRadius:50})}/>
   <div style={box(56,91,580,98,{fontSize:62})}>发布流程</div>
   {labels.map((line,i)=>{const on=i===idx,k=on?pulse:0;return <div key={line} style={box(40,217+i*190,653,152,{background:on?sun:'#efefe9',borderRadius:family?corners:33,display:'flex',alignItems:'center',paddingLeft:33,gap:31,fontSize:55,color:on?ink:'#626569',transform:`scale(${1+.04*k}) translateX(${(1-pop(f,i*2,9))*68}px)`})}>
    <svg width="87" height="87" viewBox="0 0 90 90" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round"><path d={['M13 38V78H77V38 M6 34L16 12H74L84 34 Q74 54 58 36 Q45 54 32 36 Q16 54 6 34 M35 78V58H55V78','M16 29H74L80 79H10Z M29 33V23A16 16 0 0 1 61 23V33','M15 52V78H75V52 M45 57V10 M25 30L45 10L65 30'][i]}/></svg>
    {line}<svg width="52" height="52" viewBox="0 0 52 52" style={{marginLeft:'auto',marginRight:33}}><path d="M16 7L35 26L16 45" fill="none" stroke="currentColor" strokeWidth="7" strokeLinecap="round"/></svg>
   </div>})}
   <Pulse f={f-8} x={626} y={293+idx*190} color={ink}/>
 </div>;
};
const Review=({s,f}:{s:any,f:number})=>{
 const a=pop(f,0,9),t=s.text||'', comment=/评论/.test(t),focus=/卖不出去|商品|下单/.test(t)?2:/原因|复盘/.test(t)?1:0;
 const labels=comment?['收集留言','合并问题','提炼选题']:['开头','场景','商品'];
 const x=focus*284+156, seek=pop(f,4,13);
 if(family&&['archive','comic','collage','route','sketch','kinetic','sticky'].includes(family))return <Diagram spec={[comment?'从评论找选题':'回看这条视频',labels,'list',focus]} f={f}/>;
 return <div style={box(79,680,916,468,{background:family?th.base+'f2':'#121722f2',borderRadius:48,boxShadow:shadow,...(family?card:{}),transform:`translate(${s.effect==='swipe'?350*(1-a):0}px,${140*(1-a)}px) rotate(${family?rotation:-2}deg)`,opacity:p(f,0,5),color:paper})}>
 <div style={box(48,32,800,85,{fontSize:56,display:'flex',alignItems:'center',gap:24})}><svg width="68" height="68" viewBox="0 0 70 70" stroke={mint} strokeWidth="7" fill="none" strokeLinecap="round"><circle cx="29" cy="29" r="22"/><path d="M45 45L64 64"/></svg>{comment?'从评论找选题':'回看这条视频'}</div>
 {labels.map((l,i)=><div key={l} style={box(38+284*i,153,270,138,{...center,fontSize:comment?48:56,background:i===focus?sun:family?th.line:'#323847',color:i===focus?ink:paper,borderRadius:family?corners:18,transform:`scale(${i===focus?.96+.04*pop(f,8,10):.95})`})}>{l}</div>)}
 <div style={box(43,323,828,89,{display:'flex',alignItems:'center',gap:6,overflow:'hidden'})}>{Array.from({length:55},(_,i)=><span key={i} style={{width:9,height:14+48*Math.sin(i*13.9+19.2)**2,borderRadius:6,background:i*15<x*seek?mint:'#636b7e'}}/>)}</div>
 <div style={box(42+x*seek,300,6,122,{background:paper})}/><Pulse f={f-8} x={x+20} y={222}/>
 </div>;
};
export const ActionLayer:React.FC<{scene:any}>=({scene})=>{
 const f=useCurrentFrame();
 if(!['ai','review','phone'].includes(scene.kind))return null;
 return <AbsoluteFill style={{color:ink,fontFamily:family?face:'"Noto Sans SC", "Microsoft YaHei", sans-serif',fontWeight:900,whiteSpace:'nowrap',background:`rgba(10,12,24,${p(f,0,8)*.18})`}}>
  {scene.kind==='ai'?<Ask s={scene} f={f}/>:scene.kind==='phone'?<Phone s={scene} f={f}/>:<Review s={scene} f={f}/>}
 </AbsoluteFill>;
};
