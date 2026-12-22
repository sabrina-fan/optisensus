import React from 'react';
import {AbsoluteFill, Easing, Img, OffthreadVideo, Sequence, interpolate, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import data from './data.json';

type Scene = (typeof data.scenes)[number];
const ink = '#19212e';
const red = '#d6382c';
const paper = '#e9edef';
const font = 'Microsoft YaHei, PingFang SC, Segoe UI, sans-serif';
const ease = Easing.bezier(0.22, 1, 0.36, 1);

function ramp(frame: number, from: number, to: number) {
  return interpolate(frame, [from, to], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: ease});
}

function shotProgress(frame: number, scene: Scene) {
  const duration = scene.to - scene.from;
  const span = Math.max(1, Math.min(13, duration / 3));
  return Math.min(ramp(frame, scene.from, scene.from + span), 1 - ramp(frame, scene.to - span, scene.to));
}

function Presenter({scene}: {scene?: Scene}) {
  const frame = useCurrentFrame();
  const {width, height} = useVideoConfig();
  const portrait = height > width;
  const inset = scene?.mode === 'diagram' ? shotProgress(frame, scene) : 0;
  const targetWidth = width * (portrait ? 0.40 : 0.27);
  const targetHeight = portrait ? height * 0.24 : targetWidth * 0.65;
  return <div style={{position: 'absolute', zIndex: 2, overflow: 'hidden', boxSizing: 'border-box',
    left: width * .058 * inset, top: (height * (portrait ? .68 : .77) - targetHeight * .52) * inset,
    width: width + (targetWidth - width) * inset, height: height + (targetHeight - height) * inset,
    border: `${5 * inset}px solid white`, borderRadius: 24 * inset, boxShadow: `0 18px 38px rgba(26,34,46,${.24 * inset})`,
    backgroundColor: ink}}>
    {data.clips.map((clip) => <Sequence key={clip.file} name={clip.file} from={clip.from} durationInFrames={clip.length}>
      <OffthreadVideo src={staticFile(clip.file)} style={{width: '100%', height: '100%', objectFit: 'cover', objectPosition: `${scene?.focus ?? 50}% center`}} />
    </Sequence>)}
  </div>;
}

function Diagram({scene}: {scene: Scene}) {
  const frame = useCurrentFrame();
  const {width, height} = useVideoConfig();
  const portrait = height > width;
  const unit = portrait ? width / 1080 : width / 1920;
  const progress = shotProgress(frame, scene);
  const localFrame = frame - scene.from;
  const left = portrait ? width * .068 : width * .385;
  const right = width * .072;
  return <div style={{position: 'absolute', inset: 0, opacity: progress, backgroundColor: paper,
    backgroundImage: 'radial-gradient(circle, #c8d0d4 1.4px, transparent 1.7px)', backgroundSize: `${30 * unit}px ${30 * unit}px`}}>
    <div style={{position: 'absolute', top: height * .061, left: width * .058, right, display: 'flex', alignItems: 'center',
      gap: 13 * unit, fontSize: 22 * unit, fontWeight: 700}}>
      <span style={{width: 13 * unit, height: 13 * unit, background: red}}/>
      <span style={{maxWidth: '60%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}>{scene.label || data.title}</span>
      <span style={{height: 1, background: '#bcc5ca', flex: 1}} />
    </div>
    <div style={{position: 'absolute', left, right, top: height * .15, opacity: progress, translate: `0 ${(1-progress) * 40}px`}}>
      <div style={{fontSize: 64 * unit, fontWeight: 900, lineHeight: 1.17, overflowWrap: 'anywhere'}}>{scene.title}</div>
      {scene.asset ? <Img src={staticFile(`extra-${scene.asset}`)} style={{display: 'block', marginTop: 26 * unit, maxWidth: '100%',
        width: scene.items.length ? '78%' : '100%', height: height * (scene.items.length ? .20 : .43), objectFit: 'contain', objectPosition: 'left center',
        scale: .97 + .03 * ramp(localFrame, 0, 35), transformOrigin: 'left center'}}/> : null}
      <div style={{display: 'grid', gap: 13 * unit, marginTop: (scene.asset ? 12 : 34) * unit}}>
        {scene.items.map((item, index) => {
          const show = ramp(localFrame, item.at - 6, item.at + 8);
          return <div key={index} style={{position: 'relative', opacity: show, translate: `${(1-show) * 54}px 0`, display: 'flex', alignItems: 'center', gap: 22 * unit}}>
            {index > 0 ? <span style={{position: 'absolute', width: 2, height: 22 * unit, top: -20 * unit, left: 29 * unit, background: red}}/> : null}
            <div style={{flexShrink: 0, width: 60 * unit, height: 60 * unit, display: 'grid', placeItems: 'center', background: index === 0 ? red : ink,
              color: 'white', border: '2px solid white', borderRadius: 12 * unit, fontSize: 24 * unit, fontWeight: 800, boxShadow: '0 5px 10px #16243524'}}>{String(index+1).padStart(2, '0')}</div>
            <div style={{minWidth: 0, flex: 1, background: 'white', borderRadius: 11 * unit, padding: `${8 * unit}px ${17 * unit}px`, boxShadow: '0 6px 14px #16243512', overflowWrap: 'anywhere'}}>
              <strong style={{fontSize: 28 * unit}}>{item.title}</strong>
              {item.body ? <span style={{fontSize: 22 * unit, color: '#46505c', marginLeft: 16 * unit}}>{item.body}</span> : null}
            </div>
          </div>;
        })}
      </div>
    </div>
  </div>;
}

function Sticker({scene}: {scene: Scene}) {
  const frame = useCurrentFrame();
  const {width, height} = useVideoConfig();
  const progress = shotProgress(frame, scene);
  const unit = width / (height > width ? 1080 : 1920);
  const side = scene.side === 'right' ? {right: '6%'} : {left: '6%'};
  return <div style={{position: 'absolute', ...side, zIndex: 3, top: height > width ? '9%' : '15%', maxWidth: width * .38,
    opacity: progress, translate: `0 ${(1-progress) * 35}px`, rotate: `${-3 - (1-progress) * 7}deg`, display: 'grid', gap: 8 * unit, justifyItems: 'start'}}>
    {scene.label ? <span style={{background: 'white', color: ink, fontSize: 25 * unit, fontWeight: 800, borderRadius: 6, padding: `.22em .55em`}}>{scene.label}</span> : null}
    <div style={{background: red, color: 'white', fontSize: 52 * unit, lineHeight: 1.16, fontWeight: 900, padding: '.24em .43em',
      border: `${5 * unit}px solid white`, borderRadius: 12, boxShadow: '0 12px 24px #11182744', overflowWrap: 'anywhere'}}>{scene.title}</div>
  </div>;
}

export function Film() {
  const frame = useCurrentFrame();
  const {width, height} = useVideoConfig();
  const portrait = height > width;
  const scene = data.scenes.find((entry) => frame >= entry.from && frame < entry.to);
  const caption = data.captions.find((entry) => frame >= entry.from && frame < entry.to);
  return <AbsoluteFill style={{background: paper, fontFamily: font, color: ink, overflow: 'hidden'}}>
    {scene?.mode === 'diagram' ? <Diagram scene={scene}/> : null}
    <Presenter scene={scene}/>
    {scene?.mode === 'presenter' ? <Sticker scene={scene}/> : null}
    {caption ? <div style={{position: 'absolute', zIndex: 5, left: '11%', right: '11%', bottom: portrait ? '15%' : '6.4%', textAlign: 'center', color: 'white',
      fontSize: Math.min(52, width * (portrait ? .043 : .025)), lineHeight: 1.34, fontWeight: 750, overflowWrap: 'anywhere',
      textShadow: '0 2px 3px #181a20', WebkitTextStroke: '0.10em #20232b', paintOrder: 'stroke fill'}}>{caption.text}</div> : null}
  </AbsoluteFill>;
}
