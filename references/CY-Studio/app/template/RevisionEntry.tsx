import React from 'react';
import {Composition, registerRoot, Sequence} from 'remotion';
import {Film, type Style} from './Film';
import {CameraStudy} from './CaseCameraStudy';
import type {RevisionLook} from './RevisionLook';
import type {SegmentEffect} from './Showcase';
import {CodexCamera,type Camera} from './CodexCamera';
import {CursorFlyover} from './Showcase';
import {SpeechEffect} from './SpeechEffect';
import data from './data.json';

type Props = {style:Style; revision?:RevisionLook & {camera?:Camera;montage?: (SegmentEffect & {camera?:Camera;label:string})[]}; caseCamera?:boolean; segmentEffect?:SegmentEffect|null};

function RevisedFilm({style,revision,caseCamera,segmentEffect}:Props) {
  const camera=revision?.camera;
  const base=revision ? {...revision,effectColors:undefined} : undefined;
  const overlap=camera && segmentEffect && camera.from<segmentEffect.to && segmentEffect.from<camera.to;
  return caseCamera ? <CameraStudy revision={revision}/> : <>
    <Film style={style} revision={base} segmentEffect={overlap?null:segmentEffect}/>
    {camera && <Sequence name="Codex 连续运镜" from={camera.from} durationInFrames={camera.to-camera.from} style={{zIndex:2}}>
      <CodexCamera camera={camera} revision={base}/>
    </Sequence>}
    {revision?.montage?.map(part=><Sequence key={part.from} name={part.label} from={part.from}
      durationInFrames={part.to-part.from} style={{zIndex:4}}>
      {part.camera ? <CodexCamera camera={part.camera} revision={revision}/> : part.id==='cursor-flyover' ?
        <CursorFlyover effect={part} revision={revision}/> : <SpeechEffect effect={part} revision={revision}/>}
    </Sequence>)}
  </>;
}

registerRoot(() => <Composition id="TalkingHead" component={RevisedFilm} fps={data.fps} width={data.width}
  height={data.height} durationInFrames={data.frames} defaultProps={{style:'route',caseCamera:false}}/>);
