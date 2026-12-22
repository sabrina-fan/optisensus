import React from 'react';
import {AbsoluteFill, Img, OffthreadVideo, Sequence, staticFile, useCurrentFrame} from 'remotion';
import type {RevisionLook} from './RevisionLook';

const fit: React.CSSProperties = {width:'100%',height:'100%',objectFit:'contain'};

export function Illustration({id, revision, children}:{id:string;revision?:RevisionLook;children:React.ReactNode}) {
  const frame = useCurrentFrame();
  if (revision?.hiddenIllustrations?.includes(id)) return null;
  const item = revision?.illustrations?.[id];
  if (!item || frame < item.from || frame >= item.to) return <>{children}</>;
  return <Sequence from={item.from} durationInFrames={item.to-item.from} name={item.name}>
    {item.kind === 'image' ? <Img src={staticFile(item.file)} style={fit}/> :
      <OffthreadVideo src={staticFile(item.file)} muted style={fit}/>}
  </Sequence>;
}

export function ReplacementTrack({revision}:{revision?:RevisionLook}) {
  // The original picture stays underneath; its audio and timing are unchanged.
  return <>{revision?.replacements?.map(item=><Sequence key={item.from} name={'替换画面 · '+item.name}
    from={item.from} durationInFrames={item.to-item.from}>
    <AbsoluteFill style={{backgroundColor:'#171819'}}>
      {item.kind === 'image' ? <Img src={staticFile(item.file)} style={fit}/> :
        <OffthreadVideo src={staticFile(item.file)} muted trimBefore={item.offset} style={fit}/>}
    </AbsoluteFill>
  </Sequence>)}</>;
}
