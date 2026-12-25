import type { CreationMode, CreationStyle } from './creation-types.ts'

export const MAX_CREATION_STYLES = 30

export const CREATION_MODES: readonly {
  id: CreationMode
  label: string
  description: string
}[] = [
  { id: 'smart', label: '智能匹配', description: '依据书稿内容、历史使用与本次种子匹配风格' },
  { id: 'random', label: '全库随机', description: '按本次种子从全库 30 款风格中可复现随机' },
  { id: 'pick', label: '指定风格', description: '从所选 1～30 款风格中匹配，批量按顺序轮换' },
  { id: 'follow', label: '爆款延续', description: '延续同一本书历史成片的版式与切镜节奏' },
  { id: 'free', label: '自由创作', description: '确认模型与计费条件后生成白名单 TSX 并在沙箱渲染' },
]

export const LAYOUT_NAMES = ['纸感编辑排版', '深色知识排版', '清爽图解排版'] as const

const STYLE_NAMES = [
  '纸感编辑长文',
  '深色知识拆解',
  '清爽图解清单',
  '书页摘录笔记',
  '深色访谈实录',
  '清爽步骤演示',
  '纸感观点卡片',
  '深色数据洞察',
  '清爽对比图鉴',
  '纸感人物故事',
  '深色章节导读',
  '清爽问答速览',
  '纸感金句海报',
  '深色城市观察',
  '清爽思维地图',
  '纸感阅读手帐',
  '深色方法手册',
  '清爽时间线',
  '纸感书评专栏',
  '深色案例复盘',
  '清爽图解百科',
  '纸感生活随笔',
  '深色商业笔记',
  '清爽方法卡片',
  '纸感成长日记',
  '深色历史钩沉',
  '清爽知识问答',
  '纸感实验记录',
  '深色人物侧写',
  '清爽全景概览',
] as const

const TAG_GROUPS = [
  ['长文', '知识', '观点', '书摘'],
  ['方法', '步骤', '拆解', '清单'],
  ['对比', '图解', '数据', '时间线'],
  ['人物', '故事', '案例', '复盘'],
  ['问答', '百科', '导读', '速览'],
] as const

function layoutOf(index: number): 0 | 1 | 2 {
  return (index % 3) as 0 | 1 | 2
}

export function listCreationStyles(): CreationStyle[] {
  return STYLE_NAMES.map((name, index) => {
    const layout = layoutOf(index)
    const tags = [...TAG_GROUPS[index % TAG_GROUPS.length]!]
    return {
      id: `STY-${String(index + 1).padStart(2, '0')}`,
      name,
      layout,
      layoutName: LAYOUT_NAMES[layout],
      tags,
      summary: `${LAYOUT_NAMES[layout]}的${tags.join('、')}图书短视频风格`,
    }
  })
}
