import React,{useContext,useLayoutEffect,useRef} from 'react';
import {useCurrentFrame,Img,Video,Freeze,Loop,staticFile,Internals,Sequence} from 'cy-real-remotion';
export const CYContext=React.createContext<any[]>([]);
function useEdit(id:string,ref:any,direct=false){
 const edits=useContext(CYContext),local=useCurrentFrame(),sequence=useContext(Internals.SequenceContext),f=local+(sequence?.cumulatedFrom??0)+(sequence?.relativeFrom??0),[instance,setInstance]=React.useState(0);
 useLayoutEffect(()=>{const parent=direct?ref.current:ref.current?.parentElement;if(!parent)return;const matches=Array.from(document.querySelectorAll('[data-cy-id]')).filter((n:any)=>n.getAttribute('data-cy-id')===id);const i=matches.indexOf(parent);if(i>=0)setInstance(i);},[id,direct]);
 return edits.find(e=>e.node===id&&(e.instance??0)===instance&&f>=e.from&&f<e.to);
}
function SourceVideo({edit,videoRef,...props}:any){
 const local=useCurrentFrame();
 if(edit.sourceIn===undefined)return <Video {...props} ref={videoRef} muted loop/>;
 const count=edit.sourceFrames-edit.sourceIn;
 const video=<Video {...props} ref={videoRef} muted trimBefore={edit.sourceIn}/>;
 if(count>=edit.to-edit.from)return video;
 return edit.endMode==='hold'?<Freeze frame={count-1} active={local>=count}>{video}</Freeze>:<Loop durationInFrames={count} layout="none">{video}</Loop>;
}
function Media({edit,svg=false,box=null}:any){
  const style:any={position:'absolute',inset:0,width:'100%',height:'100%',objectFit:'cover',objectPosition:`${edit.x}% ${edit.y}%`};
  const url=edit.static?staticFile(edit.url):edit.url;
  const sequence=useContext(Internals.SequenceContext),offset=(sequence?.cumulatedFrom??0)+(sequence?.relativeFrom??0);
  const item=edit.kind==='video'?<Sequence from={edit.from-offset} layout="none"><SourceVideo edit={edit} src={url} style={style}/></Sequence>:<Img src={url} style={style}/>;
  return svg?<foreignObject x={box?.x||0} y={box?.y||0} width={box?.width||100} height={box?.height||100}><div xmlns="http://www.w3.org/1999/xhtml" style={{position:'relative',width:'100%',height:'100%'}}>{item}</div></foreignObject>:item;
}
export function CYBookShot({id,children}:any){
  const ref=useRef<any>(null),edit=useEdit(id,ref);
  if(!edit)return children;
  return edit.hidden?null:<Media edit={edit}/>;
}
export function CYEditable({id,tag,children}:any){
  const ref=useRef<any>(null),edit=useEdit(id,ref),[box,setBox]=React.useState<any>(null);
  useLayoutEffect(()=>{if(!edit||tag!=='svg')return;const svg=ref.current?.parentElement,v=svg?.viewBox?.baseVal;if(svg)setBox({x:v?.x||0,y:v?.y||0,width:v?.width||svg.width.baseVal.value,height:v?.height||svg.height.baseVal.value});},[edit,tag]);
  if(!edit)return <>{tag==='svg'?<g ref={ref}/>:<span ref={ref} style={{display:'none'}}/>}{children}</>;
  if(tag==='svg')return <><g ref={ref} visibility="hidden">{children}</g>{!edit.hidden&&<Media edit={edit} svg box={box}/>}</>;
  return <><span ref={ref} style={{display:'contents',visibility:'hidden'}}>{children}</span>{!edit.hidden&&<Media edit={edit}/>}</>;
}
export function CYImage({cyTag='img',children,...props}:any){
 const ref=useRef<any>(null),edit=useEdit(props['data-cy-id'],ref,true),sequence=useContext(Internals.SequenceContext);
 const Original=cyTag as any;
 if(!edit||edit.hidden)return <Original ref={ref} {...props} style={{...props.style,...(edit?.hidden?{visibility:'hidden'}:{})}}>{children}</Original>;
 const style={...props.style,objectFit:'cover',objectPosition:`${edit.x}% ${edit.y}%`},url=edit.static?staticFile(edit.url):edit.url;
 const {src,srcSet,poster,autoPlay,controls,...layout}=props;
 return edit.kind==='video'?<Sequence from={edit.from-(sequence?.cumulatedFrom??0)-(sequence?.relativeFrom??0)} layout="none"><SourceVideo {...layout} edit={edit} videoRef={ref} src={url} style={style}/></Sequence>:<Img ref={ref} {...layout} src={url} style={style}/>;
}
export function CYVector({children,...props}:any){
 const ref=useRef<any>(null),edit=useEdit(props['data-cy-id'],ref,true);
 if(!edit)return <svg ref={ref} {...props}>{children}</svg>;
 const {style={},width=300,height=150,...attributes}=props;
 const layout:any={display:'inline-block',position:'relative',width,height,...style};
 if(layout.position==='static')layout.position='relative';
 return <span ref={ref} data-cy-id={props['data-cy-id']} data-cy-tag={'svg'} data-cy-replacement={'true'} style={layout}>
  <svg {...attributes} data-cy-id={undefined} width={'100%'} height={'100%'} style={{display:'block',visibility:'hidden'}}>{children}</svg>
  {!edit.hidden&&<Media edit={edit}/>}
 </span>;
}
