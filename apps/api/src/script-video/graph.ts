import { itemKeyOf } from './parser.ts'
import {
  effectiveShootingRequirements,
  VIDEO_PROMPT_NO_STORYBOARD,
  VIDEO_PROMPT_WITH_STORYBOARD,
} from './prompts.ts'
import { videoSizeOf } from './settings.ts'
import type {
  GraphEdge,
  GraphNode,
  ScriptGraph,
  ScriptRow,
  ScriptSettings,
  ScriptWarning,
  TaskNodeState,
} from './types.ts'

export type BuildGraphInput = {
  rows: readonly ScriptRow[]
  settings: ScriptSettings
  storyboards?: Readonly<Record<string, string>>
  videoTasks?: Readonly<Record<string, TaskNodeState>>
}

const RATIO_LABELS = { '9:16': '竖屏', '16:9': '横屏' } as const

function sourceNode(row: ScriptRow, prefix: string): GraphNode {
  return {
    id: `node-${row.itemKey}-source`,
    kind: 'text',
    role: 'source',
    title: `${prefix}原文案 · ${row.title}`,
    content: row.text,
    rowIndex: row.index,
    metadata: { content: row.text, fontSize: 14, status: 'success' },
  }
}

function promptNode(row: ScriptRow, prefix: string, input: BuildGraphInput): GraphNode {
  const storyboard = input.storyboards?.[itemKeyOf(row.index)]
  const content = storyboard ?? effectiveShootingRequirements(input.settings)
  const title = input.settings.aiStoryboard ? 'AI 分镜提示词' : '拍摄提示词'
  const metadata: Record<string, unknown> = {
    content,
    fontSize: 14,
    status: storyboard ? 'success' : 'success',
  }
  if (input.settings.aiStoryboard) {
    metadata.storyboardStatus = storyboard ? 'succeeded' : 'idle'
  }
  return {
    id: `node-${row.itemKey}-prompt`,
    kind: 'text',
    role: 'prompt',
    title: `${prefix}${title}`,
    content,
    rowIndex: row.index,
    metadata,
  }
}

function optionalFields(
  base: Record<string, unknown>,
  fields: Record<string, unknown>,
): Record<string, unknown> {
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) base[key] = value
  }
  return base
}

function succeededVersionOf(state: TaskNodeState | undefined): string | undefined {
  if (state?.status !== 'succeeded') return undefined
  return state.assetVersionId
}

function videoMetadata(row: ScriptRow, input: BuildGraphInput): Record<string, unknown> {
  const state = input.videoTasks?.[itemKeyOf(row.index)]
  const assetVersionId = succeededVersionOf(state)
  const base = {
    status: assetVersionId === undefined ? 'idle' : 'success',
    content: assetVersionId ?? '',
    scriptTemplate: true,
    size: videoSizeOf(input.settings.videoQuality, row.ratio),
    seconds: String(row.seconds),
    vquality: input.settings.videoQuality,
    generateAudio: input.settings.videoGenerateAudio,
    multiShot: 'false',
    workflowRef: input.settings.videoWorkflowRef,
    prompt: input.settings.aiStoryboard ? VIDEO_PROMPT_WITH_STORYBOARD : VIDEO_PROMPT_NO_STORYBOARD,
    generationStatus: state?.status ?? 'idle',
  }
  return optionalFields(base, {
    assetId: state?.assetId,
    assetVersionId,
    errorCode: state?.errorCode,
  })
}

function videoNode(row: ScriptRow, prefix: string, input: BuildGraphInput): GraphNode {
  const metadata = videoMetadata(row, input)
  return {
    id: `node-${row.itemKey}-video`,
    kind: 'video',
    role: 'video',
    title: `${prefix}${RATIO_LABELS[row.ratio]} · ${row.seconds} 秒`,
    content: typeof metadata.content === 'string' ? metadata.content : '',
    rowIndex: row.index,
    metadata,
  }
}

function edgesForRow(row: ScriptRow, aiStoryboard: boolean): GraphEdge[] {
  const source = `node-${row.itemKey}-source`
  const prompt = `node-${row.itemKey}-prompt`
  const video = `node-${row.itemKey}-video`
  if (aiStoryboard) {
    return [
      { id: `edge-${row.itemKey}-source-prompt`, from: source, to: prompt, referenceOrder: 0 },
      { id: `edge-${row.itemKey}-prompt-video`, from: prompt, to: video, referenceOrder: 1 },
    ]
  }
  return [
    { id: `edge-${row.itemKey}-source-video`, from: source, to: video, referenceOrder: 0 },
    { id: `edge-${row.itemKey}-prompt-video`, from: prompt, to: video, referenceOrder: 1 },
  ]
}

function warningsOf(rows: readonly ScriptRow[]): ScriptWarning[] {
  return rows.flatMap((row) =>
    row.warning === null ? [] : [{ itemKey: row.itemKey, rowIndex: row.index, message: row.warning }],
  )
}

export function buildScriptGraph(input: BuildGraphInput): ScriptGraph {
  const nodes: GraphNode[] = []
  const edges: GraphEdge[] = []
  for (const row of input.rows) {
    const prefix = `${itemKeyOf(row.index)}  `
    nodes.push(sourceNode(row, prefix), promptNode(row, prefix, input), videoNode(row, prefix, input))
    edges.push(...edgesForRow(row, input.settings.aiStoryboard))
  }
  const warnings = warningsOf(input.rows)
  return {
    rows: [...input.rows],
    settings: input.settings,
    nodes,
    edges,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    warnings,
    canCreate: input.rows.length > 0 && input.rows.every((row) => row.secondsValid),
  }
}

export function storyboardMapOf(
  tasks: readonly { itemKey: string; status: string; result: { promptText?: string } }[],
): Record<string, string> {
  const map: Record<string, string> = {}
  for (const task of tasks) {
    if (task.status === 'succeeded' && typeof task.result.promptText === 'string') {
      map[task.itemKey] = task.result.promptText
    }
  }
  return map
}

export function videoTaskMapOf(
  tasks: readonly {
    itemKey: string
    status: 'pending' | 'succeeded' | 'failed'
    result: { assetId?: string; assetVersionId?: string }
    errorCode: string | null
  }[],
): Record<string, TaskNodeState> {
  const map: Record<string, TaskNodeState> = {}
  for (const task of tasks) {
    map[task.itemKey] = {
      status: task.status,
      ...(task.result.assetId ? { assetId: task.result.assetId } : {}),
      ...(task.result.assetVersionId ? { assetVersionId: task.result.assetVersionId } : {}),
      ...(task.errorCode ? { errorCode: task.errorCode } : {}),
    }
  }
  return map
}
