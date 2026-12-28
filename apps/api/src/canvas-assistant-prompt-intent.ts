import type { DialogExtras } from './canvas-assistant/dialog-tools.js'

// 领域指引只描述创作决策，不向模型声明工具或授予执行权限。
const image =
  '【图片创作】先区分新图和局部修改。交代主体位置、构图、光线和比例。逐一说明参考图约束的是身份、产品外观还是环境，修改时列出必须保留的细节。'
const character =
  '【角色设定】为同一身份固定脸型、身材和服装特征。用一致的尺度与光线安排正面、侧面、背面和面部细节。缺少可用照片时先明确文字设定。'
const storyboard =
  '【分镜画面】按镜头顺序编号，每格标明景别、视角、动作落点和时长。检查前后格视线、人物位置和道具是否衔接，区分拼图与逐镜交付。'
const video =
  '【视频创作】确认时长、画幅和可用的画面与声音参考。描述主体动作、镜头运动和声音发生的时间，标清每项参考在片段中的用途。'
const single = '【单镜头】从起始构图写到最后定格，沿一个连续动作安排机位和节奏，交代对白与环境声的进入时机。'
const sequence =
  '【多镜头】按时间段列出各镜头的画面、动作、声音和切点，检查时长总和，并核对相邻镜头的人物、光线与运动方向。'
const extension =
  '【视频续写】先明确接在片尾还是补拍片头，再核对衔接帧的主体姿态、机位和声场。说明切换视角或保持连续运动的方式。'
const editing =
  '【视频编辑】确定源片和修改区间，分开列出替换对象、风格或动作变化，以及必须保留的背景、镜头和声音。'
const audio =
  '【声音创作】区分音色样本、最终台词和画面内声音。按说话人核对原文，注明语气、停顿、时长与同步位置，避免重复配音。'
const organize =
  '【画布整理】先核对现有分组和连线，按场景、人物或制作阶段提出布局。保留依赖关系，整理建议本身不能授权移动或删除节点。'

const directMedia =
  /[文图]生视频|视频生成|[生改]图|生成(一张|图片|视频|音频|旁白)|配音|朗读|音色|(独立|旁白)音频/u
const project = /从头开始|完整制作|多镜头|短片|剧情|广告|宣传片|故事|剧本|脚本/u
const writing = /旁白|对白|文案|改写|梗概|分镜头|镜头拆解|拆镜头|人物小传|(角色|场景)需求/u
const picture = /海报|肖像|换装|图[片像]|[改生]图|设定[图表]|四视图|关键帧|分镜|拼图|宫格/u
const reference = /(商品|产品|汽车|包装|内饰|材质)参考|产品标准|(场景|产品|角色|参考)图/u
const identity =
  /换装|转面|脏污|湿透|受伤|(年龄|服装)变体|(身份|角色)一致|四视图|设定表|角色参考|(人物|角色)设定/u
const panels = /镜头预演|连续分镜|分镜板|故事板|宫格|拼图|mosaic|storyboard/u
const motion =
  /运镜|动画化|一镜到底|渲染镜头|生成片段|视频(生成|续写)|(生成|重绘|编辑|修改|续写|做|[图文]生)视频/u
const continuation =
  /同机位|一镜到底|前传|下一段|延长|续写|补拍|串行|链式|连续镜头|(后续|连续)片段|(接着|继续)视频/u
const revision =
  /动作改写|重新设计动作|调色|重渲染|换成|[换改]风格|替换(主体|产品)|局部(编辑|修改)|(重绘|重制|编辑|修改)视频/u
const montage =
  /镜头序列|多段?镜头|蒙太奇|音乐视频|MV|能量弧|密度图|分镜(板|拼图)|storyboard|(品牌|广告|宣传)片/u
const speech = /配音|朗读|语音|音色|旁白|声音样本|角色声音|最终对白|(独立|对白)音频/u
const grouping = /画布太乱|收纳|分组|归类|排列|布局|整理/u

type VisibleNode = { type: string; title: string; text?: string | undefined; prompt?: string | undefined }
type Intent = { message: string; text: string; phase: string; types: Set<string>; selectedBoard: boolean }

function needsImage({ text, phase, types }: Intent) {
  if (phase === 'references' || phase === 'storyboard') return true
  return types.has('image') || types.has('panorama') || picture.test(text) || reference.test(text)
}

function visualGuidance(intent: Intent) {
  const { text, phase } = intent
  const sections: string[] = []
  if (needsImage(intent)) {
    sections.push(image)
    const cast = phase === 'references' && /人物|角色|主角|配角|演员/u.test(text)
    if (cast || identity.test(text)) sections.push(character)
  }
  if (phase === 'storyboard' || panels.test(text)) sections.push(storyboard)
  return sections
}

function videoGuidance({ text, message, types, selectedBoard }: Intent) {
  const selected = types.has('video')
  const variations = []
  if (continuation.test(text) || (selected && /往后|前面|继续|接着|下一段|延长/u.test(message)))
    variations.push(extension)
  if (revision.test(text) || (selected && /改|调整|换|编辑|重做|重绘/u.test(message)))
    variations.push(editing)
  if (selectedBoard || montage.test(text)) variations.push(sequence)
  return variations.length ? [video, ...variations] : [video, single]
}

function needsScript({ message, phase, text }: Intent) {
  if (['concept', 'script', 'breakdown'].includes(phase)) return true
  if (phase === 'intake' && (!directMedia.test(message) || project.test(message))) return true
  return writing.test(text) || /剧[情本]|脚本|宣传片|广告|故事/u.test(text)
}

function requestsMotion(text: string) {
  if (motion.test(text)) return true
  // “让”和“动起来”之间须有内容，允许重复出现“让”，但不能跨行。
  return text.split(/[\r\n\u2028\u2029]/u).some((line) => {
    const start = line.indexOf('让')
    return start >= 0 && line.lastIndexOf('动起来') > start + 1
  })
}

function mediaGuidance(intent: Intent) {
  const { phase, types, text } = intent
  const sections = visualGuidance(intent)
  if (phase === 'video' || types.has('video') || requestsMotion(text)) sections.push(...videoGuidance(intent))
  if (phase === 'audio' || types.has('audio') || speech.test(text)) sections.push(audio)
  return sections
}

export function domainGuidance(
  message: string,
  script: string,
  selected: VisibleNode[],
  state: DialogExtras['agentState'],
) {
  // 只对已授权、裁剪过的选中节点做分类。原始资料始终留在用户消息中。
  const notes = selected.flatMap((node) => [node.title, node.prompt, node.text])
  const text = [message, state?.brief, state?.approvedPlan, ...notes].filter(Boolean).join(' ')
  const phase = state?.phase ?? 'intake'
  const types = new Set(selected.map((node) => node.type))
  // 只有选中节点的标题对 storyboard 忽略大小写，且仅影响视频分支。
  const selectedBoard = selected.some((node) => /storyboard/iu.test(node.title))
  const intent = { message, text, phase, types, selectedBoard }
  const sections = needsScript(intent) ? [script] : []
  sections.push(...mediaGuidance(intent))
  if (['references', 'review', 'complete'].includes(phase) || grouping.test(text)) sections.push(organize)
  return sections
}
