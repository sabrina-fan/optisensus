// 版式决定标题、版心及信息层级。预览槽位仍决定底色，沿用既有审批协议。
const layouts = {
  成本小票: '.card{margin-inline:54px;border-radius:0;border-block:10px dashed;font-family:monospace} #scene-title{border-bottom:4px dotted;padding-bottom:24px}.topline{justify-content:center;gap:32px}',
  摄影取景器:
    '.card{border:4px solid;border-radius:0;outline:10px double;outline-offset:-24px}.eyebrow{align-self:flex-end}#scene-title{font-size:66px;text-align:right}#paper{margin:26px}',
  手写批注: '.card{background-image:repeating-linear-gradient(transparent 0 64px,#7296bb25 64px 66px);border-radius:8px;padding-left:90px}#scene-title{font-family:cursive;text-decoration:underline;text-underline-offset:14px;text-decoration-thickness:4px}',
  问答气泡: '#scene-title{border:5px solid;border-radius:54px 54px 54px 4px;padding:30px;font-size:66px;margin-right:56px}#scene-body{border:3px solid;border-radius:40px 40px 4px 40px;padding:20px;margin-left:52px}.eyebrow{align-self:flex-end}',
  瑞士网格: '.card{border-radius:0;border-top:22px solid;padding-inline:40px}.eyebrow{letter-spacing:9px}#scene-title{width:86%;padding-left:44px;border-left:18px solid}.caption-box{border-radius:0}',
  漫画分镜: '.card,.caption-box{border:9px solid;border-radius:0;box-shadow:14px 14px}#scene-title{font-style:italic;border-block:6px solid;padding:15px 0}.token{border-radius:50%}',
  电影胶片: '.card{border-radius:2px;border-inline:18px dotted;padding:72px 36px}#scene-title{text-align:center;font-family:serif;letter-spacing:5px}.eyebrow{text-align:center}.caption-box{text-align:center;justify-content:center;border-radius:0}',
  蓝图制图: '.card{border-radius:0;background-image:linear-gradient(#75aacf28 2px,transparent 2px),linear-gradient(90deg,#75aacf28 2px,transparent 2px);background-size:48px 48px;border:3px solid}#scene-title{font-size:68px;padding:18px;border:3px solid;width:90%}#paper{outline:2px dashed;outline-offset:10px}',
  终端指令: '.card{border-radius:12px;font-family:monospace;border:4px solid}.eyebrow{border-bottom:3px solid;padding-bottom:22px}#scene-title{font-size:68px}#scene-title:before{content:"> ";opacity:.7}.token{border-radius:0}',
  拼贴剪报: '.card{border-radius:4px;margin-inline:18px;box-shadow:18px 16px #96969660,-15px -13px #94949444}#scene-title{font-family:serif;rotate:-2deg;padding:24px;border:4px dashed}.eyebrow{align-self:flex-end}',
  档案索引: '.card{border-radius:0 60px 12px 12px;border-left:28px double}.eyebrow{align-self:flex-start;border:3px solid;padding:10px 26px}#scene-title{font-family:serif;font-size:72px;padding-bottom:20px;border-bottom:6px double}',
  动感大字: '#scene-title{font-size:92px;line-height:1.06;font-weight:950;letter-spacing:-3px;transform:skew(-5deg)}.eyebrow{order:1}.card{border-radius:0;border-bottom:30px solid}',
  快讯播报: '.topline{padding:16px 0;border-block:6px solid}.card{border-radius:0;padding:34px}#scene-title{font-size:72px;border-left:28px solid;padding-left:22px}.caption-box{border-radius:0;border-left:24px double}',
  杂志封面: '.card{border-radius:0;text-align:center}.eyebrow{letter-spacing:12px}#scene-title{font-family:serif;border-block:3px solid;padding-block:22px;letter-spacing:6px}#scene-tokens{justify-content:center}',
  缤纷便签: '.card{border-radius:0 0 68px 0;margin:24px;box-shadow:16px 20px #82724939}#scene-title{font-size:72px;padding:24px;background:#ffcf4938;rotate:2deg}.token:nth-child(even){rotate:-4deg}',
  路线导览: '.card{border-left:10px solid;border-radius:0 44px 44px 0;margin-left:42px}.eyebrow:before{content:"◉";margin-left:-77px;margin-right:42px;font-size:40px}#scene-title{padding-left:30px;border-left:6px dotted}',
  极简留白: '.card{background:transparent;box-shadow:none;padding:110px 68px;gap:48px}#scene-title{font-weight:500;font-size:66px;letter-spacing:8px}.eyebrow{font-size:23px}.caption-box{border-radius:6px}',
  双栏对照: '.card{display:grid;grid-template-columns:38% 1fr;grid-template-rows:auto auto 1fr;column-gap:32px}.eyebrow{grid-column:1/-1}#scene-title{grid-row:2/4;grid-column:1;border-right:4px solid;padding-right:14px;font-size:60px}#paper{grid-column:2;grid-row:3;min-height:0}#scene-body{font-size:36px}',
  霓虹灯牌: '.card{border:6px solid;border-radius:72px;box-shadow:0 0 28px #ae65ed88,inset 0 0 35px #55bbff63}#scene-title{align-self:center;text-align:center;padding:22px;border:6px double;border-radius:38px;text-shadow:3px 3px #9a64ed77}',
  黑板粉笔: '.card{border:14px ridge #aa8961;border-radius:3px;font-family:cursive;padding:48px 40px}#scene-title{font-size:72px;border-bottom:6px dashed;padding-bottom:22px}.eyebrow{letter-spacing:8px}',
} as const

export type BookLayoutName = keyof typeof layouts

// 同一版式和配色下的专用构图。只从本地常量取样式。
const detail = new Map<string, string>([
  [
    'STY-16',
    '.card{border-left:18px double;padding-top:92px}.eyebrow{align-self:flex-end}#scene-title{text-align:right}',
  ],
  [
    'STY-18',
    '.card{border-left:none;border-top:12px solid;margin-left:0}#scene-tokens{border-bottom:4px solid;padding-bottom:18px}.eyebrow:before{content:none}',
  ],
  [
    'STY-23',
    '.topline{border-block:none}.card{border-top:20px double}#scene-title{border-left:none;border-bottom:6px solid;padding:0 0 30px;font-family:serif}',
  ],
  [
    'STY-24',
    '.card{background-size:96px 96px}#scene-title{align-self:center;text-align:center;border:6px double;border-radius:32px}#scene-tokens{justify-content:center}',
  ],
  [
    'STY-25',
    '.eyebrow{align-self:flex-end}#scene-title{rotate:-2deg;border-left:9px solid;background:#f99b9136;font-family:serif}',
  ],
  [
    'STY-27',
    '#scene-title{margin:0 0 0 48px;border-radius:54px 54px 4px 54px;text-align:right}#scene-body{margin:0 48px 0 0;border-radius:40px 40px 40px 4px}',
  ],
  [
    'STY-29',
    '.card{border-inline:0;border-block:16px dotted}#scene-title{text-align:left;border-left:7px solid;padding-left:24px}',
  ],
  [
    'BOOK-PRISM',
    '#scene-title{align-self:flex-start;text-align:left;border-top:6px solid;padding-top:20px}.eyebrow{order:1}',
  ],
])

export function creationLayoutCss(scene: unknown): string {
  if (!scene || typeof scene !== 'object' || !('creationLayout' in scene)) return ''
  const name = scene.creationLayout
  if (typeof name !== 'string' || !Object.hasOwn(layouts, name)) return ''
  const id = 'creationStyle' in scene && typeof scene.creationStyle === 'string' ? scene.creationStyle : ''
  return layouts[name as BookLayoutName] + (detail.get(id) ?? '')
}
