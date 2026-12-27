import type { BookLayoutName } from './creation-layouts.ts'
import type { CreationMode, CreationStyle } from './creation-types.ts'

export const MAX_CREATION_STYLES = 30

export const CREATION_MODES: readonly {
  id: CreationMode
  label: string
  description: string
}[] = [
  { id: 'smart', label: '智能匹配', description: '依据书稿内容、历史使用与本次种子匹配风格' },
  { id: 'random', label: '全库随机', description: '按本次种子从可用风格中随机，优先本批少用的版式' },
  { id: 'pick', label: '指定风格', description: '从所选 1～30 款风格中匹配，批量按顺序轮换' },
  { id: 'follow', label: '爆款延续', description: '延续同一本书历史成片的版式与切镜节奏' },
  { id: 'free', label: '自由创作', description: '确认模型与计费条件后生成白名单 TSX 并在沙箱渲染' },
]

export const LAYOUT_NAMES = ['纸感编辑排版', '深色知识排版', '清爽图解排版'] as const

const STYLE_NAMES: readonly [string, BookLayoutName][] = [
  ['纸感编辑长文', '手写批注'],
  ['深色知识拆解', '终端指令'],
  ['清爽图解清单', '瑞士网格'],
  ['书页摘录笔记', '档案索引'],
  ['深色访谈实录', '电影胶片'],
  ['清爽步骤演示', '路线导览'],
  ['纸感观点卡片', '缤纷便签'],
  ['深色数据洞察', '快讯播报'],
  ['清爽对比图鉴', '双栏对照'],
  ['纸感人物故事', '漫画分镜'],
  ['深色章节导读', '摄影取景器'],
  ['清爽问答速览', '问答气泡'],
  ['纸感金句海报', '动感大字'],
  ['深色城市观察', '霓虹灯牌'],
  ['清爽思维地图', '蓝图制图'],
  ['纸感阅读手帐', '手写批注'],
  ['深色方法手册', '黑板粉笔'],
  ['清爽时间线', '路线导览'],
  ['纸感书评专栏', '杂志封面'],
  ['深色案例复盘', '成本小票'],
  ['清爽图解百科', '拼贴剪报'],
  ['纸感生活随笔', '极简留白'],
  ['深色商业笔记', '快讯播报'],
  ['清爽方法卡片', '蓝图制图'],
  ['纸感成长日记', '缤纷便签'],
  ['深色历史钩沉', '档案索引'],
  ['清爽知识问答', '问答气泡'],
  ['纸感实验记录', '瑞士网格'],
  ['深色人物侧写', '电影胶片'],
  ['清爽全景概览', '摄影取景器'],
]

function layoutOf(index: number): 0 | 1 | 2 {
  return (index % 3) as 0 | 1 | 2
}

export function listCreationStyles(): CreationStyle[] {
  const native: CreationStyle[] = [
    {
      id: 'BOOK-LEDGER',
      library: '图书原生',
      name: '成本小票',
      layout: 0,
      layoutName: '成本小票',
      tags: ['成本', '运费', '利润', '结算'],
      summary: '窄幅账单，分隔线区分项目和摘要',
    },
    {
      id: 'BOOK-PRISM',
      library: '图书原生',
      name: '摄影取景器',
      layout: 2,
      layoutName: '摄影取景器',
      tags: ['相机', '特写', '画面', '摄影'],
      summary: '双层取景框与右对齐标题',
    },
    {
      id: 'BOOK-PAPER',
      library: '图书原生',
      name: '手写批注',
      layout: 2,
      layoutName: '手写批注',
      tags: ['手写', '批注', '页码', '划线'],
      summary: '横线底纸和手写标题',
    },
    {
      id: 'BOOK-STRIDE',
      library: '图书原生',
      name: '问答气泡',
      layout: 0,
      layoutName: '问答气泡',
      tags: ['为什么', '问答', '怎么选', '怎么办'],
      summary: '左右错位的问答对话框',
    },
  ]
  const builtins = STYLE_NAMES.map(([name, layoutName], index) => {
    const layout = layoutOf(index)
    const tags = [...new Set([...(name.slice(2).match(/.{2}/gu) ?? []), layoutName])]
    return {
      id: `STY-${String(index + 1).padStart(2, '0')}`,
      name,
      layout,
      layoutName,
      tags,
      summary: `${LAYOUT_NAMES[layout]} · ${layoutName} · ${tags.join('、')}图书短视频风格`,
    }
  })
  return [...builtins, ...native]
}
