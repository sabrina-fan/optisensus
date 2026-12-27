// 与 renderBookFrame 同步，无计时器、素材脚本或跨镜状态。只在卡片内部绘制，避开字幕。
export const cueLayerSource = `
function paintCue(cue, age, length) {
  const canvas = document.getElementById('cue-layer');
  if (!canvas) return;
  canvas.hidden = true;
  if (!cue) return;
  const short = cue.kind === 'split' || cue.kind === 'wipe';
  const duration = Math.min(length, short ? 13 : 36);
  if (age < 0 || age >= duration) return;
  canvas.hidden = false;
  const pen = canvas.getContext('2d');
  pen.clearRect(0, 0, 900, 1200);
  const t = (age + 1) / (duration + 1);
  const p = 1 - (1 - t) ** 3;
  const v = cue.variant;
  const color = getComputedStyle(canvas).color;
  pen.save();
  pen.strokeStyle = pen.fillStyle = color;
  pen.lineWidth = 6 + 2 * v;
  pen.lineCap = pen.lineJoin = 'round';
  pen.globalAlpha = Math.min(1, (1 - t) * 4);
  function path(...points) {
    pen.beginPath();
    pen.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) pen.lineTo(points[i], points[i + 1]);
    pen.stroke();
  }
  function circle(x,y,r) {
    pen.beginPath();
    pen.arc(x, y, r, 0, Math.PI * 2);
    pen.stroke();
  }
  function wash(x,y,w,h) {
    pen.save();
    pen.globalAlpha *= .17;
    pen.fillRect(x,y,w,h);
    pen.restore();
  }
  switch (cue.kind) {
    case 'split': {
      // 分栏沿文字下方展开，整页图仍可从半透明色块下阅读。
      const box = canvas.getBoundingClientRect();
      const bottom = Math.max(...['scene-title','scene-body','scene-tokens'].map(
        id => document.getElementById(id).getBoundingClientRect().bottom
      ));
      const start = Math.min(960, Math.max(0, (bottom-box.top)*1200/box.height + 36));
      pen.translate(0,start);
      pen.scale(1,(1200-start)/1200);
      const edge = 450 * (1 - t);
      wash(0,0,edge,1200);
      wash(900-edge,0,edge,1200);
      const skew = v === 1 ? 75 : 0;
      for (const x of [edge,900-edge]) path(x-skew,0,x+skew,1200);
      if (v === 2) {
        path(edge+38,543,edge-10,600,edge+38,657);
        path(862-edge,543,910-edge,600,862-edge,657);
      }
      break;
    }
    case 'wipe': {
      const bands = v === 2 ? 6 : 1;
      for (let i=0;i<bands;i++) {
        const y = 1200*(1-t)/bands + i*1200/bands;
        wash(0,y,900,1200*t/bands);
        path(0,y,900,y-(v===1?120:0));
      }
      break;
    }
    case 'frame': {
      const d = 65-45*p;
      const arm = 80 + 70*v;
      for (const x of [-1,1]) for (const y of [-1,1]) {
        const a = 450+x*(450-d), b = 600+y*(600-d);
        path(a-x*arm,b,a,b,a,b-y*arm);
      }
      break;
    }
    case 'scan': {
      const y = 40 + t*1120;
      wash(30,y-42,840,42);
      if (v===1) pen.setLineDash([40,20]);
      path(30,y,870,y);
      if (v===2) path(30,y-16,870,y-16);
      break;
    }
    case 'line': {
      const x = 60+660*p;
      if (v===2) pen.setLineDash([48,14]);
      path(60,298,x,298-v*12);
      if (v===1) path(76,312,x*.9,298);
      break;
    }
    case 'track': {
      const x = 830-210*p;
      circle(830,330,12+v*4);
      path(830,330,830,330+100*p,x,330+100*p);
      if(v===1) circle(x,330+100*p,8);
      break;
    }
    case 'stamp': {
      pen.translate(750,1040);
      pen.rotate((v ? 1 : -1)*.18);
      const scale = 1+.6*Math.max(0,1-4*t);
      pen.scale(scale,scale);
      if(v) pen.strokeRect(-72,-72,144,144);
      else circle(0,0,78);
      path(-38,0,-9,31,43,-35);
      break;
    }
    case 'ring':
    case 'pop': {
      const r = 25 + p*75;
      const x = 750, y = cue.kind==='pop' ? 145 : 1040;
      if (cue.kind==='ring') {
        circle(x,y,r);
        if(v===1) circle(x,y,r*.6);
        if(v===2) { path(x-120,y,x+120,y); path(x,y-120,x,y+120); }
      } else {
        for (let i=0;i<8+4*v;i++) {
          const angle = i*Math.PI/(4+2*v);
          const dx = Math.cos(angle), dy = Math.sin(angle);
          path(x+r*dx,y+r*dy,x+(r+30)*dx,y+(r+30)*dy);
        }
      }
      break;
    }
    case 'type': {
      const n = Math.floor(t*15);
      for(let i=0;i<n;i++) pen.fillRect(60+32*i,1080,22,22+6*v);
      pen.fillRect(60+32*n,1068,5,50+6*v);
      break;
    }
    case 'stack':
    case 'bar': {
      for(let i=0;i<3;i++) {
        const w = Math.max(0,Math.min(1,4*t-i));
        if(!w) continue;
        const y = 1120-i*(30+8*v);
        if(cue.kind==='stack') pen.strokeRect(650+12*i,y,145*w,18+5*v);
        else pen.fillRect(60,y,(180+70*i)*w,14+4*v);
      }
      break;
    }
  }
  pen.restore();
}
`
