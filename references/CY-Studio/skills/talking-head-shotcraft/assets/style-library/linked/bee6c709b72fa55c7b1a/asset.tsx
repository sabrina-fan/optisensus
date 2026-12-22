import React from 'react';
import {AbsoluteFill, Easing, interpolate, OffthreadVideo, Sequence, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import data from './data.json';

type Copy = {topic: string; count: string; hours: string; firstTitle: string; questionTitle: string; hoursTitle: string};
type Point = {x: number; y: number; z: number};
const W = 1080;
const H = 1920;
const ink = '#10231D';
const deep = '#122B25';
const paper = '#E9F2E5';
const lime = '#C6F774';
const teal = '#80D6BA';
const gold = '#FFD685';
const font = '"Microsoft YaHei UI", "Microsoft YaHei", sans-serif';
const mono = 'Consolas, monospace';
const home = {x: 0, y: 0, z: 1};
const posts = {x: 1150, y: -120, z: 0.92};
const question = {x: 2350, y: -35, z: 0.98};
const hours = {x: 1250, y: 1550, z: 0.94};
const beat = (t: number, a: number, b: number) => interpolate(t, [a, b], [0, 1], {
  easing: Easing.bezier(0.4, 0, 0.27, 1), extrapolateLeft: 'clamp', extrapolateRight: 'clamp',
});
const mix = (a: number, b: number, p: number) => a + (b - a) * p;

// The same camera travels across all three beats and returns to the source video.
const cameraAt = (t: number): Point => {
  const legs = [
    {a: .29, b: 1.47, from: home, to: posts, arc: -54, pull: .10},
    {a: 1.94, b: 3.04, from: posts, to: question, arc: -95, pull: .13},
    {a: 4.95, b: 6.73, from: question, to: hours, arc: 94, pull: .26},
    {a: 7.76, b: 8.98, from: hours, to: home, arc: -60, pull: .15},
  ];
  let p = home;
  for (const {a, b, from, to, arc, pull} of legs) {
    if (t < a) break;
    const u = beat(t, a, b);
    const bow = Math.sin(Math.PI * u) ** 2;
    p = {x: mix(from.x, to.x, u), y: mix(from.y, to.y, u) + bow * arc, z: mix(from.z, to.z, u) - bow * pull};
  }
  return p;
};

const path = 'M 440 380 C 650 400 760 505 1150 505 S 2010 516 2350 505 C 2770 510 2900 720 2700 930 S 2040 1415 1700 2085 S 660 2110 565 1750 S 445 1140 390 655';
const WorldGrid = React.memo(() => (
  <div style={{position: 'absolute', left: -2400, top: -2250, width: 7600, height: 6500,
    backgroundColor: deep,
    backgroundImage: 'radial-gradient(ellipse at 62% 63%, #21483A 0%, transparent 44%), radial-gradient(circle, #A9E5B636 1.8px, transparent 2.2px)',
    backgroundSize: '100% 100%, 42px 42px'}} />
));
const Route: React.FC<{t: number}> = ({t}) => (
  <svg width="3500" height="2850" viewBox="0 0 3500 2850" style={{position: 'absolute', left: 0, top: 0, overflow: 'visible'}}>
    <path d={path} fill="none" stroke="#6FAD97" strokeWidth="2" opacity=".47" />
    <path d={path} fill="none" stroke={lime} strokeWidth="4" pathLength="100" strokeDasharray="7 100" strokeDashoffset={-15 - t * 9} strokeLinecap="round" opacity=".91" />
    {[{x: posts.x, y: 505}, {x: question.x, y: 505}, {x: 1700, y: 2085}].map(({x, y}) => (
      <g key={x}><circle cx={x} cy={y} r="18" fill={deep} stroke={teal} strokeWidth="2"/><circle cx={x} cy={y} r="6" fill={lime}/></g>
    ))}
  </svg>
);

const Paw = ({size = 62, color = ink}: {size?: number; color?: string}) => (
  <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" fill={color}>
    <ellipse cx="11" cy="26" rx="7" ry="10" transform="rotate(-25 11 26)"/><ellipse cx="24" cy="15" rx="7" ry="10" transform="rotate(-8 24 15)"/>
    <ellipse cx="40" cy="15" rx="7" ry="10" transform="rotate(8 40 15)"/><ellipse cx="53" cy="26" rx="7" ry="10" transform="rotate(25 53 26)"/>
    <path d="M16 50c0-7 9-18 16-18s16 11 16 18c0 6-6 9-11 6-4-2-6-2-10 0-5 3-11 0-11-6Z"/>
  </svg>
);
const Tag: React.FC<{index: string; children: React.ReactNode; color?: string}> = ({index, children, color = lime}) => (
  <div style={{display: 'flex', alignItems: 'center', gap: 22, fontWeight: 700, fontSize: 31, color: paper}}>
    <span style={{fontFamily: mono, color, borderBottom: '2px solid currentColor', paddingBottom: 4}}>{index}</span>{children}
  </div>
);
const Panel: React.FC<{at: Point; top: number; children: React.ReactNode}> = ({at, top, children}) => (
  <div style={{position: 'absolute', width: 900, left: at.x - 450, top: at.y + top}}>{children}</div>
);

const ClipCard: React.FC<{t: number; start: number; index: string; color: string; icon: 'paw' | 'play' | 'reel'}> = ({t, start, index, color, icon}) => {
  const inP = beat(t, start, start + .46);
  return <div style={{position: 'relative', width: 254, height: 430, background: paper, borderRadius: 21, padding: 12, boxSizing: 'border-box',
    opacity: inP, translate: '0px ' + mix(114, 0, inP) + 'px', scale: mix(.88, 1, inP), rotate: mix(9, 0, inP) + 'deg', overflow: 'hidden'}}>
    <div style={{height: 326, background: color, borderRadius: 13, position: 'relative', display: 'grid', placeItems: 'center', overflow: 'hidden'}}>
      <div style={{position: 'absolute', inset: 25, border: '1.5px solid #10231D42', borderRadius: '49% 49% 0 0'}} />
      <div style={{position: 'absolute', left: 15, top: 15, font: 'bold 21px Consolas, monospace', color: ink}}>9:16</div>
      <div style={{translate: '0px 9px'}}>
        {icon === 'paw' && <Paw size={115}/>}
        {icon === 'play' && <svg width="118" height="118" viewBox="0 0 118 118"><circle cx="59" cy="59" r="53" stroke={ink} strokeWidth="4" fill="none"/><path d="M49 34 84 59 49 84Z" fill={ink}/></svg>}
        {icon === 'reel' && <svg width="126" height="126" viewBox="0 0 126 126"><rect x="18" y="22" width="90" height="82" rx="8" fill="none" stroke={ink} strokeWidth="4"/><path d="M18 47h90m-80-25 15 25m14-25 15 25m14-25 15 25m-50 12 24 14-24 14Z" fill="none" stroke={ink} strokeWidth="4" strokeLinejoin="round"/></svg>}
      </div>
      <div style={{position: 'absolute', bottom: 18, left: 18, right: 18, height: 4, borderRadius: 2, background: '#10231D37'}}>
        <div style={{width: mix(0, 100, beat(t, start + .2, start + 1.03)) + '%', height: '100%', background: ink, borderRadius: 2}}/>
      </div>
    </div>
    <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 11px 0', color: ink}}>
      <span style={{fontWeight: 700, fontSize: 30}}>视频</span><span style={{font: 'bold 43px Consolas, monospace'}}>{index}</span>
    </div>
  </div>;
};

const PostBeat: React.FC<{t: number; title: string; count: string}> = ({t, title, count}) => (
  <Panel at={posts} top={-550}>
    <Tag index="01">发布节奏</Tag>
    <div style={{display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 26, marginBottom: 42}}>
      <div style={{fontSize: 111, lineHeight: 1, fontWeight: 800}}>{title}</div>
      <div style={{fontFamily: mono, fontSize: 103, fontWeight: 700, lineHeight: 1, color: lime}}>{count}<small style={{fontFamily: font, fontSize: 38, marginLeft: 14}}>条</small></div>
    </div>
    <div style={{display: 'flex', justifyContent: 'space-between', padding: '0 22px', borderBottom: '2px solid #9DD9BA70', paddingBottom: 29}}>
      <ClipCard t={t} start={.65} index="01" color={lime} icon="paw"/>
      <ClipCard t={t} start={.82} index="02" color={teal} icon="play"/>
      <ClipCard t={t} start={.99} index="03" color={gold} icon="reel"/>
    </div>
    <div style={{marginTop: 22, fontSize: 32, color: '#B4D3C7'}}>宠物带货视频</div>
  </Panel>
);

const QuestionBeat: React.FC<{t: number; title: string}> = ({t, title}) => {
  const reveal = beat(t, 2.46, 3.08);
  const ask = beat(t, 3.48, 4.07);
  return <Panel at={question} top={-552}>
    <Tag index="02" color={gold}>收入提问</Tag>
    <div style={{fontSize: 102, fontWeight: 800, margin: '35px 0 32px', lineHeight: 1.1}}>{title}</div>
    <div style={{height: 526, position: 'relative', overflow: 'hidden', borderRadius: 23, background: gold, color: ink, padding: 43, boxSizing: 'border-box'}}>
      <svg width="900" height="526" viewBox="0 0 900 526" style={{position: 'absolute', inset: 0}}>
        <path d="M 534 526 C 551 418 661 362 736 298 S 846 107 900 64 M 607 526 C 625 440 718 400 792 330 S 873 200 900 174 M 685 526 C 711 454 779 426 851 364 L 900 315" fill="none" stroke="#28453138" strokeWidth="2"/>
      </svg>
      <div style={{fontSize: 32, fontWeight: 700, position: 'relative'}}>每月到手</div>
      <div style={{position: 'absolute', left: 51, top: 108, width: 650, height: 294, borderBottom: '2px solid #10231D66', overflow: 'hidden'}}>
        <div style={{font: 'bold 260px/1.04 Consolas, monospace', translate: '0px ' + mix(260, 0, reveal) + 'px'}}>¥ <span style={{color: '#355B39'}}>?</span></div>
      </div>
      <div style={{position: 'absolute', bottom: 42, left: 52, fontSize: 37, fontWeight: 700, opacity: ask, translate: '0px ' + (1 - ask) * 19 + 'px'}}>这样的工作，你心动吗？</div>
    </div>
  </Panel>;
};

const TimeBeat: React.FC<{t: number; title: string; value: string}> = ({t, title, value}) => {
  const fill = beat(t, 6.30, 7.25);
  const ticks = Array.from({length: 12}, (_, i) => i * 30);
  return <Panel at={hours} top={-525}>
    <Tag index="03" color={teal}>过去的日常</Tag>
    <div style={{fontSize: 86, fontWeight: 800, margin: '32px 0 36px', lineHeight: 1.05}}>{title}</div>
    <div style={{position: 'relative', height: 522, padding: 43, borderRadius: 23, border: '2px solid #9EDCB7A0', background: '#183B32', boxSizing: 'border-box'}}>
      <div style={{position: 'absolute', left: 45, top: 87, zIndex: 1}}>
        <div style={{fontSize: 38, color: paper, fontWeight: 700}}>每天</div>
        <div style={{font: 'bold 184px/.98 Consolas, monospace', color: lime}}>{value}</div>
        <div style={{fontSize: 44, color: paper, fontWeight: 700, marginTop: 5}}>小时</div>
      </div>
      <svg width="438" height="438" viewBox="0 0 438 438" style={{position: 'absolute', right: 35, top: 35}}>
        <circle cx="219" cy="219" r="183" fill="#102C26" stroke="#A3D8C14D" strokeWidth="2"/>
        {ticks.map((d, i) => <line key={d} x1="219" x2="219" y1="61" y2={i % 3 === 0 ? 88 : 76} transform={'rotate(' + d + ' 219 219)'} stroke={i % 3 === 0 ? paper : '#AED3C08C'} strokeWidth="3" strokeLinecap="round"/>)}
        <circle cx="219" cy="219" r="183" fill="none" stroke={teal} strokeWidth="10" pathLength="12" strokeDasharray={(fill * 8) + ' 12'} transform="rotate(-90 219 219)" strokeLinecap="round"/>
        <path d="M219 219V104" fill="none" stroke={lime} strokeWidth="9" strokeLinecap="round" transform={'rotate(' + (fill * 240) + ' 219 219)'}/>
        <circle cx="219" cy="219" r="12" fill={lime}/>
      </svg>
    </div>
  </Panel>;
};

const emphasis: Record<number, string> = {0: '三条', 1: '多少', 2: '心动', 3: '八个小时', 4: '真没多少'};
const Caption = ({frame}: {frame: number}) => {
  const idx = data.captions.findIndex(({from, to}) => frame >= from && frame < to);
  if (idx < 0) return null;
  const {from, to, text} = data.captions[idx];
  const accent = emphasis[idx];
  const [before, after] = text.includes(accent) ? text.split(accent) : [text];
  const a = Math.min((frame - from + 1) / 3, (to - frame) / 3, 1);
  return <div style={{position: 'absolute', bottom: 235, left: 65, right: 90, display: 'flex', justifyContent: 'center', pointerEvents: 'none'}}>
    <div style={{background: '#0B1C16F0', padding: '19px 29px 21px', border: '1.5px solid #C7F3C04D', borderRadius: 14, fontSize: 52,
      fontWeight: 800, color: 'white', lineHeight: 1.12, textAlign: 'center', opacity: a, translate: '0px ' + (1 - a) * 8 + 'px'}}>
      {before}{after !== undefined && <><span style={{color: lime}}>{accent}</span>{after}</>}
    </div>
  </div>;
};

const Tracker: React.FC<Copy> = ({topic, count, hours: value, firstTitle, questionTitle, hoursTitle}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const t = f / fps;
  const cam = cameraAt(t);
  const canvas = beat(t, .5, 1.12) * (1 - beat(t, 8.05, 8.64));
  const clipped = beat(t, .40, 1.03) * (1 - beat(t, 8.24, 8.98));
  return <AbsoluteFill style={{fontFamily: font, background: deep, color: paper, overflow: 'hidden'}}>
    <div style={{position: 'absolute', left: W / 2, top: H / 2, width: 0, height: 0, transformOrigin: '0 0', transform: 'scale(' + cam.z + ') translate(' + (-cam.x) + 'px,' + (-cam.y) + 'px)'}}>
      <WorldGrid/>
      <Route t={t}/>
      <PostBeat t={t} title={firstTitle} count={count}/>
      <QuestionBeat t={t} title={questionTitle}/>
      <TimeBeat t={t} title={hoursTitle} value={value}/>
      <div style={{position: 'absolute', left: -W / 2, top: -H / 2, width: W, height: H, borderRadius: clipped * 52, overflow: 'hidden',
        boxShadow: clipped ? '0 0 0 ' + clipped * 3 + 'px #C1F1C880, 0 16px 80px #061D16BB' : undefined}}>
        <OffthreadVideo src={staticFile(data.clips[0].file)} style={{width: '100%', height: '100%', objectFit: 'cover'}}/>
      </div>
    </div>
    <div style={{position: 'absolute', top: 115, left: 88, right: 104, opacity: canvas, display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: '#D6EBDF'}}>
      <div style={{display: 'flex', fontSize: 32, alignItems: 'center', gap: 16, fontWeight: 700}}><Paw size={36} color={lime}/>{topic}</div>
      <div style={{display: 'flex', gap: 11}}>{[1.2, 2.7, 6.1].map((start, i) => <span key={start} style={{width: 36, height: 4, background: t >= start ? (i === 1 ? gold : lime) : '#98C3AB53'}}/>)}</div>
    </div>
    <Caption frame={f}/>
  </AbsoluteFill>;
};

export const TrackingDemo: React.FC<Copy> = (props) => (
  <Sequence name="原声口播与连续运镜" durationInFrames={data.frames}>
    <Tracker {...props}/>
  </Sequence>
);
