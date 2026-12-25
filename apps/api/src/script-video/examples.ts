import { digestOf } from './canonical.ts'
import { buildScriptGraph } from './graph.ts'
import { parseScriptText, scriptsTextOfRows } from './parser.ts'
import { defaultScriptSettings } from './settings.ts'
import type { ScriptGraph, ScriptRow } from './types.ts'

type ExampleSeed = {
  exampleId: string
  title: string
  description: string
  scriptsText: string
}

export type ScriptVideoExampleDefinition = ExampleSeed & { digest: string }

export type ScriptVideoExampleSummary = {
  exampleId: string
  title: string
  description: string
  digest: string
  scriptCount: number
  nodeCount: number
  edgeCount: number
}

export type ScriptVideoExampleDetail = {
  exampleId: string
  title: string
  description: string
  digest: string
  rows: ScriptRow[]
  scriptsText: string
  preview: ScriptGraph
}

const SEEDS: readonly ExampleSeed[] = [
  {
    exampleId: 'pet-four-scripts',
    title: '宠物带货四则 · 新稿',
    description: '只读随包示例：四条合成宠物日常文案，覆盖竖屏与横屏，副本需另存后修改。',
    scriptsText: [
      '场景：晨间喂食\n竖屏 8 秒\n清晨，橘猫蹲在窗边等早餐。\n旁白：挑食的小家伙，今天试试新粮。',
      '场景：出门遛狗\n横屏 12 秒\n傍晚，小狗叼着牵引绳在门口转圈。\n主人：走，我们去散步。',
      '场景：梳毛日常\n竖屏 10 秒\n午后，长毛猫趴在垫子上打呼噜。\n旁白：梳顺浮毛，它舒服得眯起眼睛。',
      '场景：收纳清单\n横屏 15 秒\n周末，把零食分装进透明收纳盒。\n旁白：一格一餐，出门随手带一盒。',
    ].join('\n\n---\n\n'),
  },
]

export const SCRIPT_VIDEO_EXAMPLES: readonly ScriptVideoExampleDefinition[] = SEEDS.map((seed) => ({
  ...seed,
  digest: digestOf({ exampleId: seed.exampleId, title: seed.title, scriptsText: seed.scriptsText }),
}))

export function findScriptVideoExample(exampleId: string): ScriptVideoExampleDefinition | undefined {
  return SCRIPT_VIDEO_EXAMPLES.find((example) => example.exampleId === exampleId)
}

function exampleDetailOf(example: ScriptVideoExampleDefinition): ScriptVideoExampleDetail {
  const rows = parseScriptText(example.scriptsText)
  const settings = defaultScriptSettings()
  return {
    exampleId: example.exampleId,
    title: example.title,
    description: example.description,
    digest: example.digest,
    rows,
    scriptsText: scriptsTextOfRows(rows),
    preview: buildScriptGraph({ rows, settings }),
  }
}

export function exampleDetailView(exampleId: string): ScriptVideoExampleDetail | undefined {
  const example = findScriptVideoExample(exampleId)
  return example ? exampleDetailOf(example) : undefined
}

export function exampleListView(): ScriptVideoExampleSummary[] {
  return SCRIPT_VIDEO_EXAMPLES.map((example) => {
    const detail = exampleDetailOf(example)
    return {
      exampleId: example.exampleId,
      title: example.title,
      description: example.description,
      digest: example.digest,
      scriptCount: detail.rows.length,
      nodeCount: detail.preview.nodeCount,
      edgeCount: detail.preview.edgeCount,
    }
  })
}
