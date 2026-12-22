import React from 'react';
import {family,face,styleVersion} from './book-auto-family';
import {wall as pageWall,card,corners,rotation,tech,PageFlag} from './book-auto-effects';
import {cn,serif,look,th,box,flex,Codes,Corners,Paw,smooth,out,tear,pen} from './book-auto-look';
import {AbsoluteFill as Fill,Img,staticFile,useCurrentFrame,interpolate} from 'remotion';
const rect=(left:number,top:number,width:number,height:number):React.CSSProperties=>({position:'absolute',left,top,width,height});
const u=(f:number,a:number,b:number)=>interpolate(f,[a,b],[0,1],{extrapolateLeft:'clamp',extrapolateRight:'clamp'});
const ease=(f:number,a:number,b:number)=>1-(1-u(f,a,b))**3;
const paperShadow='0 25px 55px #02163650';
const yellow=th.pop,mint='#9be5c5';
const label:React.CSSProperties={position:'absolute',fontFamily:family?face:'"Microsoft YaHei",sans-serif',fontWeight:1000,fontSize:54,whiteSpace:'nowrap',lineHeight:1.25,padding:'11px 33px 15px',borderRadius:9,boxShadow:'0 8px 0 #101729',background:yellow,color:th.ink,...(family?card:{})};
const max=(v:number,lo:number,hi:number)=>Math.min(hi,Math.max(lo,v));
const full:React.CSSProperties={width:'100%',height:'100%',objectFit:'contain'};
// Anchor the magnifier in source-page coordinates. The pixels are always from the imported PDF.
const Crop=({s,area,w,h,zoom=1}:{s:any;area:number[];w:number;h:number;zoom?:number})=>{
 const [x,y,bw,bh]=area,aspect=s.pageAspect||210/285;
 const pageW=Math.min(w/bw,h*aspect/bh)*zoom,pageH=pageW/aspect;
 return <div aria-label="书页局部放大" style={{...rect(0,0,w,h),overflow:'hidden',background:'white'}}>
  <Img src={staticFile(s.page)} style={rect(max(w/2-pageW*(x+bw/2),Math.min(w-pageW,0),Math.max(w-pageW,0)),max(h/2-pageH*(y+bh/2),Math.min(h-pageH,0),Math.max(h-pageH,0)),pageW,pageH)}/>
 </div>;
};
const Table=({s,f,prev}:{s:any;f:number;prev:any})=>{
 const [x,,bw]=s.box,last=prev?.page===s.page&&prev?.box?prev.box:s.box;
 const mov=smooth(f,0,15),p=out(f,1,12),k=smooth(f,9,23);
 const l=((last[0]+(x-last[0])*mov)-.28)*1990,w=(last[2]+(bw-last[2])*mov)*1990;
 const tag=bw>.21?'从问题找到商品':x<.45?'用户问题':x<.61?'具体场景':'对应商品';
 const area=[x-.004,.178,bw+.008,.19];
 const ratio=s.pageAspect||210/285,top=277,ht=.19*1990/ratio;
 // Magnify a matching row while leaving the whole original comparison table in view.
 const row=bw>.21?[.28,.178,.495,.047]:[area[0],.288,area[2],.041],rowH=Math.min(350,910*row[3]/row[2]/ratio);
 return <><div aria-label="整表定位" style={{...rect(47,top,986,ht),background:'white',boxShadow:paperShadow,overflow:'hidden',borderRadius:14}}>
  <Crop s={s} area={[.28,.178,.495,.19]} w={986} h={ht}/>
  <div style={{...rect(l,0,w,ht),boxSizing:'border-box',border:`${6+3*(1-mov)}px solid ${family?th.line:'#ffb400'}`,background:family?th.pop+'47':'#ffc60020',boxShadow:'0 0 0 1500px #03183250'}}/>
 </div>
 <div aria-label="对应栏放大" style={{...rect(67,938,946,rowH+38),background:family?th.paper:'#fffbef',borderRadius:23,boxShadow:paperShadow,...(family?card:{}),transform:`translate(${(styleVersion===1?-1:1)*160*(1-p)}px,${31*(1-p)}px) rotate(${(1-p)*4+(family?rotation:-1)}deg) scale(${.9+.1*p})`,opacity:p}}>
  <div style={{...rect(18,19,910,rowH),overflow:'hidden'}}>{bw>.21?<Crop s={s} area={row} w={910} h={rowH}/>:<div style={{...rect(0,0,910,rowH),...flex,fontSize:x<.45?93:110,fontWeight:900,letterSpacing:2,whiteSpace:'nowrap',lineHeight:1.1,color:th.ink,background:'white',fontFamily:family?face:cn}}>{x<.45?'白天家里没人喂猫':x<.61?'宠物独自在家':'自动喂食器'}</div>}</div>
  <div style={{...label,left:8,top:-78,background:family?th.pop:x>.45&&x<.61?mint:yellow,transform:`rotate(${family?rotation:-2}deg)`}}>{tag}</div>
  <svg viewBox="0 0 946 132" style={{...rect(0,rowH-44,946,132),overflow:'visible'}}><path d={s.effect==='circle'?'M797 31 Q513 -49 143 15 Q40 73 294 88 Q796 116 829 44 L755 52':'M112 59 Q459 14 857 54 L727 68'} pathLength={1} strokeDasharray={1} strokeDashoffset={1-k} stroke={family?th.line:"#ff532e"} fill="none" strokeWidth="12" strokeLinecap="round"/></svg>
 </div></>;
};
// The viewing rectangle and document transform interpolate in page coordinates.
// A new keyword on a page starts at the exact scale and origin of the last cue.
function areaFor(s:any){
 const aspect=s.pageAspect||210/285;
 const [x,y,w,h]=s.box||[.061,.05,.878,.878];
 const method=s.bookMethod&&/评论|截图|往前翻|前一页|整理出|发给|详细步骤/.test(s.text);
 const small=h<.115;
 const area=method?[.119,.148,.767,.346]:small?[.5,y+h/2,Math.min(.98,Math.max(.836,w+.07)),Math.min(.37,Math.max(.205,h+.16))]:[x,y,w,h];
 if(small&&!method){area[0]=Math.min(1-area[2],Math.max(0,area[0]-area[2]/2));area[1]=Math.min(1-area[3],Math.max(0,area[1]-area[3]/2))}
 const W=941,H=Math.min(916,Math.max(308,W*area[3]/(area[2]*aspect)));
 const width=Math.min(W/area[2],H*aspect/area[3]);
 const left=max(W/2-(area[0]+area[2]/2)*width,Math.min(W-width,0),Math.max(W-width,0));
 const top=max(H/2-(area[1]+area[3]/2)*width/aspect,Math.min(H-width/aspect,0),Math.max(H-width/aspect,0));
 return {W,H,left,top,width,aspect,method,small,x,y,w,h};
}
function Excerpt({s,number,t,f}:{s:any;number:string;t:number;f:number}){
 const h=Math.min(715,924/s.ratio),w=Math.min(924,h*s.ratio),left=(1080-w)/2,top=802-h/2;
 const [x,y,bw,bh]=s.hilite||[0,0,0,0],tips=(s.tips||[]).slice(0,3);
 const tipSize=Math.min(55,747/Math.max(1,tips.join('').length));
 return <Fill style={{background:pageWall,overflow:'hidden',fontFamily:face,fontWeight:900}}>
  {number?<PageFlag number={number} t={t} table={false}/>:null}
  {s.detailLabel?<div style={{...box(73,302,934,112),...flex,fontSize:Math.min(74,870/s.detailLabel.length),whiteSpace:'nowrap',color:th.paper,opacity:t}}>{s.detailLabel}</div>:null}
  <div style={{...box(left,top,w,h),...card,opacity:t,transform:`translateY(${52*(1-t)}px) rotate(${rotation*(1-t)}deg)`,background:'white',overflow:'hidden'}}>
   <Img src={staticFile(s.page)} style={full}/>
   {s.hilite?<div style={{...box(x*w,y*h,bw*w*smooth(f,5,21),bh*h),background:th.pop+'ad',mixBlendMode:'multiply'}}/>:null}
  </div>
  <div style={{...box(55,Math.max(1028,top+h+48),970,128),...flex,gap:15}}>{tips.map((item:string,i:number)=>{const a=out(f,2+4*i,14+4*i);return <div key={i} style={{...flex,...card,fontSize:tipSize,whiteSpace:'nowrap',opacity:a,transform:`translateY(${(1-a)*26}px)`,padding:'14px 24px 19px',background:i===s.active?th.pop:th.ink,color:i===s.active?th.ink:th.paper}}>{item}</div>})}</div>
 </Fill>;
}
export function ReadPage({scene:s,prev}:{scene:any;prev?:any}){
 const f=useCurrentFrame(),clock=f+(s.pageClock||0),ratio=s.pageAspect||210/285;
 const same=prev?.page===s.page&&!prev?.video,enter=same?1:out(f,-2,14),foc=same?smooth(f,0,17):smooth(f,4,19),mark=smooth(f,same?10:16,same?23:29);
 const table=s.bookTable&&s.box&&Math.abs(s.box[1]-.178)<.003;
 const panel=areaFor(s),last=same?areaFor(prev):panel;
 const mix=(a:number,b:number)=>a+(b-a)*foc;
 const {W,x,y,w,h}=panel,H=mix(last.H,panel.H),pw=mix(last.width,panel.width),left=mix(last.left,panel.left),top=mix(last.top,panel.top);
 const pageW=896,pageH=pageW/ratio;
 const paper=look==='paper',photo=look==='prism',receipt=look==='ledger';
 const wall=family?pageWall:paper?'repeating-linear-gradient(#0000 0 57px,#315f5521 57px 59px),linear-gradient(140deg,#fcf4de,#f0e3c1)':photo?'radial-gradient(ellipse at 40% 38%,#284761,#0e1c2e 67%)':receipt?'repeating-linear-gradient(90deg,#0f382c 0 65px,#153f32 65px 67px)':'linear-gradient(150deg,#ded2fd,#ab98ed 75%,#735cb3)';
 const note=s.detailLabel||'';
 const amount=s.box||panel.method||table?same?1:out(f,3,15):0;
 const number=s.printedPage?'第 '+s.printedPage+' 页':'';
 if(s.keyName&&s.ratio>0&&!s.pageAspect)return <Excerpt s={s} number={number} t={enter} f={f}/>;
 return <Fill style={{background:wall,overflow:'hidden',fontFamily:cn,fontWeight:900}}>
 {paper?<div style={{...box(89,0,4,1920),background:'#d654484f'}}/>:null}
 {!table?<><div aria-label="定位书页" style={{...box((1080-pageW)/2,843-pageH/2,pageW,pageH),boxShadow:'7px 8px #ddd5c3,14px 16px #bfb8a4,0 25px 55px #06132252',transform:`translateY(${47*(1-enter)}px) rotate(${(family?rotation:photo?0:receipt?2:paper?-3:3)+.42*Math.sin(clock/59)}deg) scale(${1+.018*Math.sin(clock/53)})`}}><Img style={full} src={staticFile(s.page)}/></div>
 <Fill style={{background:family?th.base:photo?'#071329':receipt?'#0b362e':paper?'#f6e9c9':'#312055',opacity:amount*(paper?.69:.64)}}/>
 {amount>0?<div aria-label="书页原文局部" style={{...box(69.5,803-H/2,W,H),opacity:amount,transform:`translate(${family&&styleVersion!==0?(styleVersion===1?-1:1)*74*(1-amount):0}px,${40*(1-amount)}px) scale(${.949+.051*amount})`,boxShadow:'0 24px 54px #11132855',background:'white',...(family?card:{})}}>
 <div style={{...box(0,0,W,H),overflow:'hidden',borderRadius:family?Math.min(13,corners):photo?0:paper?6:22}}>
 <Img src={staticFile(s.page)} style={box(left,top,pw,pw/ratio)}/>
 {panel.method?[.19,.43,.74].map((v,i)=><div key={i} style={{...box(45,H*v,(437+141*i)*smooth(f,(same?6:16)+i*11,(same?16:26)+i*11),24),background:family?th.pop+'a8':'#ffdc4d8c',mixBlendMode:'multiply'}}/>):panel.small?<div style={{...box(left+x*pw-5,top+y*pw/ratio,(w*pw+12)*mark,Math.max(16,h*pw/ratio)),background:family?th.pop+'bd':photo?'#65e8eb95':'#ffdb497f',mixBlendMode:'multiply'}}/>:null}
 </div>
 {photo||tech?<Corners w={W} h={H} t={mark} color={th.pop} len={93}/>:!panel.small&&!panel.method?<svg width={W} height={H} style={{...box(0,0,W,H),overflow:'visible'}}>{pen(`M11 27 Q${W/2} -10 ${W-5} 7 L${W-2} ${H-6} Q${W/2} ${H+8} 6 ${H-3} L2 11`,mark,family?th.line:receipt?th.pop:th.hot,paper?9:6)}</svg>:null}
 </div>:null}</>:<Table s={s} prev={prev} f={f}/>}
 {number&&family?<PageFlag number={number} t={enter} table={!!table}/>:number?<div aria-label="印刷页码" style={{...box(70,table?137:153,940,116),display:'flex',alignItems:'center',justifyContent:'space-between',opacity:enter,transform:`translateX(${(enter-1)*60}px)`}}>
 <div style={{...flex,fontSize:paper?53:46,fontFamily:paper?serif:cn,padding:'13px 34px 19px',color:photo?th.pop:th.ink,background:paper?'#ffdd6b':photo?'#0e2136':th.paper,border:photo?'3px solid #60dbd7':'none',borderRadius:paper?0:receipt?3:photo?12:'42px 42px 42px 4px',gap:22,boxShadow:paper?'1px 9px 0 #d7c99f':'none',transform:paper?'rotate(-3deg)':'none'}}>{look==='stride'?<Paw/>:null}{number}{receipt?<Codes w={104}/>:null}</div>
 {photo?<div style={{height:25,width:233,background:'repeating-linear-gradient(90deg,#82fff1 0 3px,transparent 3px 21px)'}}/>:null}</div>:null}
 {note&&!table?<div aria-label="内页讲解" style={{...box(66,1289,945,77),...flex,opacity:out(f,1,13),fontSize:Math.min(45,858/note.length),fontFamily:family?face:cn,color:family?th.paper:paper?th.ink:'white',background:family?th.ink+'eb':undefined,borderRadius:corners,textShadow:paper?'none':'0 4px 13px #12131eab',letterSpacing:2}}>{note}</div>:null}
 {s.effect==='flip'&&!same&&prev?.page&&f<14?<div aria-label="翻页边缘" style={{...box(0,0,128,1920),background:'linear-gradient(90deg,transparent,#fffdf376,#fffcee40,transparent)',transform:`translateX(${1084-1250*smooth(f,0,14)}px) skewX(-5deg)`,opacity:Math.sin(Math.PI*f/14)}}/>:null}
 </Fill>;
}
