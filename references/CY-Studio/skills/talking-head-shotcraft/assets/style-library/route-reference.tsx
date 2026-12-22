import React from 'react';
import {AbsoluteFill, Interactive, OffthreadVideo, Sequence, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import data from './data.json';

const W = 1080;
const H = 1920;
const STEP_X = 1220;
const STEP_Y = 156;
const paper = '#eee9d9';
const ink = '#19362d';
const red = '#92382a';
const track = '#9b9e80';
const sans = 'Microsoft YaHei, PingFang SC, sans-serif';
const serif = 'SimSun, Songti SC, serif';
const mono = 'Consolas, monospace';

const box = (left: number, top: number, width?: number, height?: number): React.CSSProperties => ({position: 'absolute', left, top, width, height});
const blend = (from: number, to: number, fraction: number) => from + (to - from) * fraction;
function ease(time: number, from: number, to: number) {
  const u = Math.min(1, Math.max(0, (time - from) / (to - from)));
  return u * u * u * (10 + u * (-15 + 6 * u));
}

function MapGround({trace}: {trace: number}) {
  const path = 'M-96 758H45Q112 758 112 821V884Q112 916 151 916H205 M820 1154H905Q963 1154 963 1210V1261Q963 1301 1008 1301H1279Q1352 1301 1352 1247V1200Q1352 1160 1392 1160H1458 M2052 1420H2110Q2176 1420 2176 1477V1515Q2176 1577 2234 1577H2500';
  return <svg width="3100" height="2650" viewBox="-300 -250 3100 2650" style={box(-300, -250)} aria-hidden>
    <defs>
      <pattern id="route-grid" width="64" height="64" patternUnits="userSpaceOnUse">
        <path d="M64 0H0V64" fill="none" stroke="#8a896d" strokeOpacity=".24" strokeWidth="1" />
      </pattern>
    </defs>
    <rect x="-300" y="-250" width="3100" height="2650" fill={paper} />
    <rect x="-300" y="-250" width="3100" height="2650" fill="url(#route-grid)" />
    <path d={path} fill="none" stroke={track} strokeWidth="3.5" strokeLinecap="round" strokeDasharray="7 11" />
    <path d="M820 1154H905Q963 1154 963 1210V1261Q963 1301 1008 1301H1279Q1352 1301 1352 1247V1200Q1352 1160 1392 1160H1458" pathLength="1" fill="none" stroke={red} strokeWidth="5" strokeLinecap="round" strokeDasharray="1" strokeDashoffset={1 - trace} opacity={trace > 0 ? 0.86 : 0} />
    <circle cx="1352" cy="1200" r="8" fill={paper} stroke={red} strokeWidth="3" opacity={trace} />
  </svg>;
}

function ContrastHeading({time}: {time: number}) {
  const appear = ease(time, .8, 1.8);
  const compare = ease(time, 1.18, 2.02);
  return <div style={{...box(0, 0, W, H), opacity: appear, translate: `0 ${34 * (1 - appear)}px`}}>
    <div style={{...box(90, 290), color: red, fontSize: 40, fontWeight: 700}}>涨粉误区</div>
    <Interactive.Div name="涨粉与变现" style={{position: 'absolute', left: 85, top: 382, width: 910, fontFamily: 'SimSun, serif', fontWeight: 700, fontSize: 121, lineHeight: 1.15, whiteSpace: 'nowrap'}}>
      涨粉 <span style={{fontFamily: 'Georgia, serif', color: red, opacity: compare}}>≠</span> <span style={{opacity: compare}}>变现</span>
    </Interactive.Div>
    <div style={{...box(90, 583, 900, 2), background: track, scale: `${appear} 1`, transformOrigin: 'left'}} />
  </div>;
}

function DetailHeading({time}: {time: number}) {
  const arrive = ease(time, 4.27, 5.22);
  const first = ease(time, 5.97, 6.64);
  const second = ease(time, 6.97, 7.55);
  const leave = ease(time, 8.94, 9.52);
  return <div style={{...box(STEP_X, STEP_Y, W, H), opacity: arrive * (1 - leave), translate: `0 ${-20 * leave}px`}}>
    <div style={{...box(90, 286), color: red, fontSize: 40, fontWeight: 700}}>带货思路</div>
    <Interactive.Div name="带货思路重点" style={{position: 'absolute', left: 87, top: 358, width: 906, fontFamily: 'SimSun, serif', fontWeight: 700, fontSize: 146, lineHeight: 1.13, whiteSpace: 'nowrap'}}>
      <div style={{opacity: first, translate: `0 ${44 * (1 - first)}px`}}>不涨粉<span style={{color: red}}>、</span></div>
      <div style={{opacity: second, translate: `0 ${40 * (1 - second)}px`}}>不养号</div>
    </Interactive.Div>
    <div style={{...box(92, 714, 889, 8), background: '#a4a78e'}}>
      <div style={{height: '100%', width: `${22 * first + 14 * second}%`, background: red}} />
    </div>
    <div style={{...box(92, 805, 154, 165), color: red, translate: `${-26 * (1 - arrive)}px 0`}}>
      <div style={{fontFamily: mono, fontSize: 72, lineHeight: 1}}>↳</div>
      <div style={{fontSize: 32, lineHeight: 1.22, fontWeight: 700, marginTop: 12}}>做宠物<br />用品带货</div>
    </div>
  </div>;
}

type Layout = {left: number; top: number; width: number; height: number; turn: number; crop: number; edge: number};
const wide: Layout = {left: 0, top: 0, width: W, height: H, turn: 0, crop: 45, edge: 0};
const comparison: Layout = {left: 177, top: 716, width: 735, height: 577, turn: 1.5, crop: 42, edge: 1};
const detail: Layout = {left: STEP_X + 306, top: STEP_Y + 812, width: 655, height: 510, turn: 2, crop: 41, edge: 1};

function morph(a: Layout, b: Layout, fraction: number): Layout {
  return {
    left: blend(a.left, b.left, fraction), top: blend(a.top, b.top, fraction),
    width: blend(a.width, b.width, fraction), height: blend(a.height, b.height, fraction),
    turn: blend(a.turn, b.turn, fraction), crop: blend(a.crop, b.crop, fraction),
    edge: blend(a.edge, b.edge, fraction),
  };
}

function LiveFilm({pose, time}: {pose: Layout; time: number}) {
  const {left, top, width, height, turn, crop, edge} = pose;
  const openingTitle = 1 - ease(time, .52, 1.32);
  const returnTitle = ease(time, 10.1, 11.00);
  const header = openingTitle + returnTitle;
  return <>
    <div style={{...box(left - 38 * edge, top + 15 * edge, width + 28 * edge, height), opacity: edge, rotate: `${turn - 5}deg`, background: '#d3c9a7', border: `2px solid ${track}`}} />
    <div style={{...box(left, top, width, height), rotate: `${turn}deg`, background: ink, boxShadow: `0 ${28 * edge}px ${46 * edge}px rgba(30,51,42,${0.29 * edge})`}}>
      <div style={{position: 'absolute', inset: `${16 * edge}px ${17 * edge}px ${23 * edge}px`, overflow: 'hidden'}}>
        <OffthreadVideo name="连续口播实拍与原声" src={staticFile(data.clips[0].file)} style={{width: '100%', height: '100%', objectFit: 'cover', objectPosition: `50% ${crop}%`, display: 'block'}} />
        <div style={{...box(0, 0, width, 650), opacity: header, background: 'linear-gradient(180deg,#132c24ed 0%,#132c24a8 42%,transparent 100%)'}} />
      </div>
      <div style={{position: 'absolute', left: 18, right: 18, bottom: 9, height: 5, background: 'repeating-linear-gradient(90deg,#eee9d9 0 12px,transparent 12px 25px)', opacity: .75 * edge}} />
      <div style={{...box(90, 226, 900), color: '#fff6d8', fontFamily: serif, fontSize: 116, fontWeight: 700}}>
        <Interactive.Div name="起镜标题" style={{position: 'absolute', left: 0, top: 0, opacity: openingTitle}}>涨粉误区</Interactive.Div>
        <Interactive.Div name="回镜标题" style={{position: 'absolute', left: 0, top: 0, opacity: returnTitle}}>起号方法</Interactive.Div>
      </div>
    </div>
  </>;
}

function RouteIndex({chapter, pull, time}: {chapter: number; pull: number; time: number}) {
  const light = 1 - ease(pull, .05, .49) + ease(time, 10.76, 11.08);
  const dark = ease(pull, .51, .95) * (1 - ease(time, 8.94, 9.63));
  const progress = [1, 2, 3].map((entry) => Math.max(0, 1 - Math.abs(chapter - entry)));
  const names = ['涨粉误区', '带货思路', '起号方法'];
  const heading = (color: string, line: string, opacity: number) => <div style={{...box(90, 116, 900), display: 'flex', justifyContent: 'space-between', alignItems: 'center', height: 76, boxSizing: 'border-box', paddingBottom: 24, borderBottom: `2px solid ${line}`, color, fontSize: 33, fontWeight: 700, opacity}}>
    <span>宠物用品带货</span><span style={{fontFamily: mono, fontSize: 30}}>{`0${Math.round(chapter)} / 03`}</span>
  </div>;
  return <>
    {heading('#fff6d8', '#f1ecd890', light)}
    {heading(ink, '#89947d', dark)}
    <div style={{...box(91, 1446, 898), display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', borderBlock: `2px solid ${track}`, paddingBlock: 20, fontSize: 29, fontWeight: 700, opacity: dark}}>
      {names.map((name, i) => <span key={name} style={{position: 'relative', textAlign: i === 2 ? 'right' : i === 1 ? 'center' : 'left'}}>
        <span style={{fontFamily: mono}}>0{i + 1}</span> {name}
        <span aria-hidden style={{position: 'absolute', inset: 0, color: red, opacity: progress[i]}}><span style={{fontFamily: mono}}>0{i + 1}</span> {name}</span>
      </span>)}
    </div>
  </>;
}

function Captions() {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const caption = data.captions.find(({from, to}) => frame / fps >= from / data.fps && frame / fps < to / data.fps);
  if (!caption) return null;
  return <div style={{position: 'absolute', left: 90, right: 90, bottom: 231, textAlign: 'center'}}>
    <div style={{display: 'inline-block', padding: '17px 30px 19px', color: '#fff9e9', background: '#182c25', fontSize: 49, lineHeight: 1.2, fontWeight: 700, whiteSpace: 'pre-line'}}>{caption.text}</div>
  </div>;
}

function RouteCamera() {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const time = frame / fps;
  const pull = ease(time, .44, 2.32);
  const pan = ease(time, 3.55, 5.97);
  const returnToSpeaker = ease(time, 9.02, 11.05);
  const open = pull * (1 - returnToSpeaker);
  const panArc = 4 * pan * (1 - pan);
  const preReturn = 4 * returnToSpeaker * (1 - returnToSpeaker);
  const cameraX = STEP_X * pan + 60 * preReturn;
  const cameraY = STEP_Y * pan - 83 * panArc + 88 * preReturn;
  const zoom = 1 - .21 * panArc - .13 * preReturn - .07 * 4 * pull * (1 - pull);
  const roll = -2.3 * panArc + 1.45 * preReturn;

  // Both stops and the clip share one camera. Convert the full-screen poses to
  // world coordinates so the same live clip can expand back to the viewport.
  const full = {...wide, left: cameraX, top: cameraY};
  const film = morph(full, morph(comparison, detail, pan), open);
  const chapter = 1 + pan + returnToSpeaker;
  return <>
    <div style={{...box(W / 2, H / 2, 0, 0), scale: String(zoom), rotate: `${roll}deg`, transformOrigin: '0 0'}}>
      <div style={box(-cameraX - W / 2, -cameraY - H / 2, W, H)}>
        <MapGround trace={ease(time, 3.47, 5.95)} />
        <ContrastHeading time={time} />
        <DetailHeading time={time} />
        <LiveFilm pose={film} time={time} />
      </div>
    </div>
    <RouteIndex chapter={chapter} pull={pull} time={time} />
  </>;
}

export function Film() {
  return <AbsoluteFill style={{background: paper, color: ink, fontFamily: sans, overflow: 'hidden'}}>
    <Sequence name="A 版连续运镜" durationInFrames={data.frames}>
      <RouteCamera />
      <Captions />
    </Sequence>
  </AbsoluteFill>;
}
