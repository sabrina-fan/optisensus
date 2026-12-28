import type { LayoutKey, LayoutOption, ProposalContent } from './types.ts'

export const LAYOUT_KEYS: readonly LayoutKey[] = ['atlas-route', 'index-board', 'stage-dark']

export const LAYOUT_OPTIONS: readonly LayoutOption[] = [
  {
    key: 'atlas-route',
    name: '路线图谱',
    family: 'timeline-map',
    description: '以横向路线串联章节与关键节点，适合带进度感的讲解片。',
    palette: ['#20304a', '#f6f0e4', '#d9825b'],
    typography: '无衬线标题配等宽编号，节点层级清晰',
    motionNotes: ['沿路线连续推进', '重点节点用暖色强调'],
  },
  {
    key: 'index-board',
    name: '索引看板',
    family: 'modular-grid',
    description: '用卡片网格分区呈现信息索引，适合步骤与清单类内容。',
    palette: ['#1f3a5f', '#eef3f7', '#e0a458'],
    typography: '紧凑无衬线正文配粗体分区标题',
    motionNotes: ['卡片依次入场', '分区切换保持网格位置稳定'],
  },
  {
    key: 'stage-dark',
    name: '暗场演示',
    family: 'spotlight-stage',
    description: '低照度舞台突出主体与字幕，适合强调情绪与聚焦演示。',
    palette: ['#121417', '#f2efe9', '#7fb7be'],
    typography: '大字号标题配高对比副标题',
    motionNotes: ['主体缓慢推近', '字幕淡入并保持安全边距'],
  },
]

const layoutSchemaItems = {
  palette: { type: 'array', items: { type: 'string', minLength: 4, maxLength: 9 }, minItems: 2, maxItems: 4 },
  motionNotes: {
    type: 'array',
    items: { type: 'string', minLength: 1, maxLength: 120 },
    minItems: 1,
    maxItems: 5,
  },
  citations: {
    type: 'array',
    minItems: 1,
    maxItems: 8,
    items: {
      type: 'object',
      additionalProperties: false,
      properties: {
        frameIndex: { type: 'integer', minimum: 0, maximum: 4 },
        note: { type: 'string', minLength: 1, maxLength: 120 },
      },
      required: ['frameIndex', 'note'],
    },
  },
}

export const STYLE_PROPOSAL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    frame: { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
    title: { type: 'string', minLength: 1, maxLength: 80 },
    summary: { type: 'string', minLength: 1, maxLength: 400 },
    layoutKey: { type: 'string', enum: [...LAYOUT_KEYS] },
    palette: layoutSchemaItems.palette,
    typography: { type: 'string', minLength: 1, maxLength: 80 },
    motionNotes: layoutSchemaItems.motionNotes,
    citations: layoutSchemaItems.citations,
  },
  required: ['title', 'summary', 'layoutKey', 'palette', 'typography', 'motionNotes', 'citations'],
} as const

export function layoutOptionOf(key: string): LayoutOption | undefined {
  return LAYOUT_OPTIONS.find((option) => option.key === key)
}

export function defaultLayoutContent(option: LayoutOption): ProposalContent {
  return {
    title: `${option.name}风格提案`,
    summary: option.description,
    layoutKey: option.key,
    palette: [...option.palette],
    typography: option.typography,
    motionNotes: [...option.motionNotes],
    citations: [],
  }
}

export function layoutOptionsView(): Record<string, unknown>[] {
  return LAYOUT_OPTIONS.map((option) => ({
    ...option,
    palette: [...option.palette],
    motionNotes: [...option.motionNotes],
  }))
}
