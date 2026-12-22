import React from 'react';
import {AbsoluteFill, Composition, OffthreadVideo, registerRoot, Sequence, staticFile, useCurrentFrame} from 'remotion';
import {Film, type Style} from './Film';
import {CameraStudy} from './CaseCameraStudy';
import {CodexCamera, type Camera} from './CodexCamera';
import {TaskCanvas, type Route} from './TaskCanvas';
import {CursorFlyover, type SegmentEffect} from './Showcase';
import {SpeechEffect} from './SpeechEffect';
import type {RevisionLook} from './RevisionLook';
import data from './data.json';

type Props={style:Style|'task-clean';revision?:RevisionLook & {camera?:Camera;montage?: (SegmentEffect & {camera?:Camera;label:string})[]};
  caseCamera?:boolean;segmentEffect?:SegmentEffect|null;routes?:Route[]};

function CleanPresenter() {
  const frame=useCurrentFrame();
  const cue=data.captions.find(c=>c.from<=frame&&frame<c.to);
  const u=Math.min(data.width,data.height)/1080;
  return <AbsoluteFill style={{background:'#0e1212'}}>
    {data.clips.map(clip=><Sequence key={clip.file} from={clip.from} durationInFrames={clip.length} name={clip.file}>
      <OffthreadVideo src={staticFile(clip.file)} style={{width:'100%',height:'100%',objectFit:'contain'}}/>
    </Sequence>)}
    {cue&&<div style={{position:'absolute',bottom:'9%',left:'5%',right:'5%',textAlign:'center',fontFamily:'Microsoft YaHei,sans-serif'}}>
      <b style={{fontSize:Math.min(43*u,data.width*.8/Math.max(6,cue.text.length)),whiteSpace:'nowrap',background:'#141719',color:'#fff',padding:'.2em .5em'}}>{cue.text}</b>
    </div>}
  </AbsoluteFill>;
}

function Timeline({style,revision,caseCamera,segmentEffect,routes=[]}:Props) {
  const camera=revision?.camera;
  const covers=(part:SegmentEffect)=>routes.some(r=>r.from<=part.from&&r.to>=part.to);
  const cameraActive=camera&&!covers({...camera,id:'canvas'});
  const overlaps=cameraActive&&segmentEffect&&camera.from<segmentEffect.to&&segmentEffect.from<camera.to;
  const look=revision?{...revision,effectColors:undefined}:undefined;
  return <>
    {caseCamera?<CameraStudy revision={revision}/>:<>
      {style==='task-clean' ? <CleanPresenter/> : <Film style={style} revision={look} segmentEffect={segmentEffect&&!overlaps&&!covers(segmentEffect)?segmentEffect:null}/>}
      {cameraActive&&<Sequence name="原工程运镜" from={camera.from} durationInFrames={camera.to-camera.from} style={{zIndex:2}}>
        <CodexCamera camera={camera} revision={look}/>
      </Sequence>}
      {revision?.montage?.filter(part=>!covers(part)).map(part=><Sequence key={part.from} name={part.label} from={part.from}
        durationInFrames={part.to-part.from} style={{zIndex:4}}>
        {part.camera ? <CodexCamera camera={part.camera} revision={revision}/> : part.id==='cursor-flyover' ?
          <CursorFlyover effect={part} revision={revision}/> : <SpeechEffect effect={part} revision={revision}/>}
      </Sequence>)}
    </>}
    {routes.map(route=><Sequence key={route.from} from={route.from} durationInFrames={route.to-route.from} name="连续大画布" style={{zIndex:8}}>
      <TaskCanvas route={route} colors={revision?.effectColors}/>
    </Sequence>)}
  </>;
}

registerRoot(()=> <Composition id="TalkingHead" component={Timeline} width={data.width} height={data.height}
  durationInFrames={data.frames} fps={data.fps} defaultProps={{style:'route'}}/>);
