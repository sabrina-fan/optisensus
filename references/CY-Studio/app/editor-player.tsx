import React,{useEffect,useRef,useState,useContext} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {Internals} from 'cy-real-remotion';
import {Player} from '@remotion/player';
import {CYRoot} from './editor-remotion';
const send=(data:any)=>parent.postMessage({cyEditor:true,...data},'*');
const RegisteredRoot=React.memo(()=> <CYRoot/>);
function Registry(){const {compositions}=useContext(Internals.CompositionManager);useEffect(()=>{(window as any).__comps=compositions;window.dispatchEvent(new Event('cycomps'));},[compositions]);return <RegisteredRoot/>;}
function App(){
 const [config,setConfig]=useState<any>(null),[comp,setComp]=useState<any>(null),player=useRef<any>(null),root=useRef<HTMLDivElement>(null),picked=useRef<Element|null>(null),serial=useRef(0),pending=useRef(0),elementSignature=useRef(''),scanning=useRef(false);
 useEffect(()=>{if(!config)return;let disposed=false;const handler=async(e:any)=>{
  if(e.source!==parent||!e.data?.cyEditor||!e.data.resolveRange||scanning.current)return;
  const {node,instance=0,atFrame,request}=e.data.resolveRange,p=player.current,container=root.current;if(!p||!container)return;
  scanning.current=true;p.pause();container.style.opacity='0';send({rangeScanning:true});
  const present=(f:number)=>{flushSync(()=>p.seekTo(f));const n=Array.from(container.querySelectorAll('[data-cy-id]')).filter(n=>n.getAttribute('data-cy-id')===node)[instance];if(!n)return false;for(let a:Element|null=n;a&&a!==container;a=a.parentElement){const s=getComputedStyle(a);if(s.display==='none'||s.visibility==='hidden'||Number(s.opacity)<.001)return false;}const r=n.getBoundingClientRect();return r.width>.01&&r.height>.01;};
  try{let from=atFrame,to=atFrame+1;if(!present(atFrame))throw Error('当前元素已变化，请重新拖入。');
   for(let f=atFrame-1;f>=0;f--){if(disposed)return;if(!present(f))break;from=f;if(f%30===0)await new Promise(r=>setTimeout(r,0));}
   for(let f=atFrame+1;f<config.frames;f++){if(disposed)return;if(!present(f))break;to=f+1;if(f%30===0)await new Promise(r=>setTimeout(r,0));}
   send({elementRange:{request,node,instance,from,to}});
  }catch(error){send({elementRange:{request,error:String(error)}});}finally{if(!disposed)flushSync(()=>p.seekTo(atFrame));container.style.opacity='';scanning.current=false;send({rangeScanning:false});}
 };window.addEventListener('message',handler);return()=>{disposed=true;window.removeEventListener('message',handler);};},[config,comp]);
 useEffect(()=>{const handler=async(e:any)=>{if(e.source!==parent)return;const d=e.data;if(!d?.cyEditor)return;
   if(d.config){(window as any).remotion_staticBase=new URL(d.config.base,location.href).pathname;setConfig(d.config);}
   if(!scanning.current&&d.seek!==undefined){pending.current=d.seek;serial.current=d.serial??serial.current;player.current?.pause();player.current?.seekTo(d.seek);}if(!scanning.current&&d.play!==undefined)d.play?player.current?.play():player.current?.pause();
 };window.addEventListener('message',handler);send({ready:true});return()=>window.removeEventListener('message',handler);},[]);
 useEffect(()=>{if(!config)return;const update=()=>{const c=(window as any).__comps?.find((x:any)=>x.id===config.composition);if(c)setComp(c);};update();window.addEventListener('cycomps',update);return()=>window.removeEventListener('cycomps',update);},[config]);
 useEffect(()=>{const p=player.current;if(!p)return;const fn=(e:any)=>send({frame:e.detail.frame,serial:serial.current}),play=()=>send({playing:true}),pause=()=>send({playing:false});p.addEventListener('frameupdate',fn);p.addEventListener('play',play);p.addEventListener('pause',pause);send({rendered:true});p.seekTo(pending.current);return()=>{p.removeEventListener('frameupdate',fn);p.removeEventListener('play',play);p.removeEventListener('pause',pause);};},[comp]);
 useEffect(()=>{if(!config?.picking){picked.current?.removeAttribute('data-cy-selected');picked.current=null;}},[config?.picking]);
 useEffect(()=>{if(!config||!player.current)return;player.current.seekTo(config.frame||0);},[config]);
 useEffect(()=>{
  if(!comp||!config)return;
  let timer:any;
  const publish=()=>{
   const container=root.current;if(!container||scanning.current)return;const bounds=container.getBoundingClientRect(),counts=new Map<string,number>(),items:any[]=[];
   for(const node of Array.from(container.querySelectorAll('[data-cy-id]'))){
    const id=node.getAttribute('data-cy-id')!,instance=counts.get(id)||0;counts.set(id,instance+1);
    const tag=node.getAttribute('data-cy-tag')||node.tagName.toLowerCase(),r=node.getBoundingClientRect();let visible=r.width>=8&&r.height>=8&&r.right>bounds.left&&r.left<bounds.right&&r.bottom>bounds.top&&r.top<bounds.bottom;
    for(let p:Element|null=node;p&&p!==container;p=p.parentElement){const s=getComputedStyle(p);if(s.display==='none'||s.visibility==='hidden'||Number(s.opacity)<.03){visible=false;break;}}
    if(!visible)continue;
    if(tag==='div'&&(node.querySelector('svg,img,video')||r.width*r.height>bounds.width*bounds.height*.65||!(node.textContent||'').trim()))continue;
    const description=node.getAttribute('aria-label')||node.getAttribute('alt')||(node.parentElement?.textContent||node.textContent||'').trim().slice(0,36);
    const info=config.nodes?.find((n:any)=>n.id===id);
    const label=description||info?.label||({svg:'插画',img:'图片',video:'视频'})[tag]||'画面元素';
    let thumbnail='';
    if(tag==='svg'){const clone=node.cloneNode(true) as SVGElement;clone.setAttribute('xmlns','http://www.w3.org/2000/svg');clone.setAttribute('width','64');clone.setAttribute('height','48');clone.style.transform='none';clone.style.opacity='1';clone.style.color=getComputedStyle(node).color;clone.removeAttribute('data-cy-selected');const markup=new XMLSerializer().serializeToString(clone);if(markup.length<30000)thumbnail='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(markup);}
    if(node.hasAttribute('data-cy-replacement'))thumbnail='';
    if(tag==='img')thumbnail=(node as HTMLImageElement).currentSrc;
    items.push({node:id,instance,tag,label:label.slice(0,48),thumbnail,width:r.width,height:r.height});
   }
   const elements=items.slice(0,80),atFrame=player.current?.getCurrentFrame()??0;
   const signature=JSON.stringify([atFrame,elements.map(({node,instance,tag,label})=>[node,instance,tag,label])]);
   if(signature===elementSignature.current)return;elementSignature.current=signature;
   send({elements,atFrame});
  };
  timer=setInterval(publish,250);publish();return()=>clearInterval(timer);
 },[comp,config]);
 useEffect(()=>{const handler=(e:any)=>{if(e.source!==parent||!e.data?.cyEditor||!e.data.highlight)return;const target=e.data.highlight,nodes=Array.from(root.current?.querySelectorAll('[data-cy-id]')||[]).filter(n=>n.getAttribute('data-cy-id')===target.node),node=nodes[target.instance||0];picked.current?.removeAttribute('data-cy-selected');if(node){node.setAttribute('data-cy-selected','true');picked.current=node;}};window.addEventListener('message',handler);return()=>window.removeEventListener('message',handler);},[]);
 function select(e:any){if(!config?.picking)return;const node=e.target.closest('[data-cy-id]');if(!node||!root.current?.contains(node))return;e.preventDefault();e.stopPropagation();picked.current?.removeAttribute('data-cy-selected');node.setAttribute('data-cy-selected','true');picked.current=node;const id=node.getAttribute('data-cy-id'),matches=Array.from(root.current.querySelectorAll('[data-cy-id]')).filter(n=>n.getAttribute('data-cy-id')===id),r=node.getBoundingClientRect(),outer=root.current.getBoundingClientRect();send({selected:{node:id,instance:matches.indexOf(node),tag:node.tagName.toLowerCase(),width:r.width,height:r.height,x:r.x-outer.x,y:r.y-outer.y}});}
 return <><style>{'[data-cy-selected]{outline:3px solid #25ad79!important;outline-offset:-3px}'}</style><div style={{display:'none'}}><Internals.RemotionRootContexts numberOfAudioTags={0} logLevel="error" videoEnabled audioEnabled={false}><Internals.CompositionManagerProvider initialCompositions={[]} initialCanvasContent={null}><Registry/></Internals.CompositionManagerProvider></Internals.RemotionRootContexts></div>
 <div ref={root} onClickCapture={select} style={{position:'absolute',inset:0,display:'flex',alignItems:'center',justifyContent:'center'}}>
 {comp&&config&&<Player ref={player} component={comp.component} inputProps={{...comp.defaultProps,...config.props,__cyEdits:config.edits,__cySoundUrl:config.soundUrl || null}} compositionWidth={config.width} compositionHeight={config.height} fps={config.fps} durationInFrames={config.frames} style={{width:'100%',height:'100%'}} controls={!config.picking} clickToPlay={!config.picking} acknowledgeRemotionLicense onError={(e:any)=>send({error:String(e)})}/>}
 </div></>;
}
window.addEventListener('error',e=>send({error:e.message}));
createRoot(document.getElementById('root')!).render(<App/>);
