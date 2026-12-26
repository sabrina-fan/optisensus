import type {
  ScriptExampleDetail,
  ScriptExampleSummary,
  ScriptGraph,
  ScriptGraphEdge,
  ScriptGraphNode,
  ScriptPreview,
  ScriptRow,
  ScriptSettings,
  ScriptVideoQuality,
  ScriptWarning,
} from './script-video-types.ts'

export type Rec = Record<string, unknown>

export function isRec(value: unknown): value is Rec {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function str(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

export function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

export function bool(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined
}

export function nullableStr(value: unknown): string | null | undefined {
  if (value === null) return null
  return typeof value === 'string' ? value : undefined
}

export function intAtLeast(value: unknown, min: number): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min ? value : undefined
}

export function parseArray<T>(value: unknown, parse: (item: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return undefined
  const parsed = value.map((entry) => parse(entry))
  if (parsed.some((entry) => entry === undefined)) return undefined
  return parsed as T[]
}

function ratioOf(value: unknown): '9:16' | '16:9' | undefined {
  return value === '9:16' || value === '16:9' ? value : undefined
}

function qualityOf(value: unknown): ScriptVideoQuality | undefined {
  return value === '480p' || value === '720p' || value === '1080p' ? value : undefined
}

export function allDefined<T extends Record<string, unknown>>(
  value: T,
): value is { [K in keyof T]: Exclude<T[K], undefined> } {
  return Object.values(value).every((entry) => entry !== undefined)
}

export function parseRow(value: unknown): ScriptRow | undefined {
  if (!isRec(value)) return undefined
  const row = {
    index: intAtLeast(value.index, 0),
    itemKey: str(value.itemKey),
    text: str(value.text),
    title: str(value.title),
    ratio: ratioOf(value.ratio),
    seconds: num(value.seconds),
    spoken: intAtLeast(value.spoken, 0),
    secondsValid: bool(value.secondsValid),
    warning: nullableStr(value.warning),
  }
  if (!allDefined(row)) return undefined
  return row
}

export function parseWorkflow(value: unknown) {
  if (!isRec(value) || typeof value.key !== 'string' || typeof value.version !== 'string') return undefined
  return { key: value.key, version: value.version }
}

function workflowRef(value: unknown) {
  return isRec(value) ? parseWorkflow(value) : nullableStr(value)
}

export function parseSettings(value: unknown): ScriptSettings | undefined {
  if (!isRec(value)) return undefined
  const shootingRequirements = str(value.shootingRequirements)
  const aiStoryboard = bool(value.aiStoryboard)
  const autoGenerate = bool(value.autoGenerate)
  const storyboardProfileKey = nullableStr(value.storyboardProfileKey)
  const videoProfileKey = nullableStr(value.videoProfileKey)
  const videoQuality = qualityOf(value.videoQuality)
  const videoGenerateAudio = bool(value.videoGenerateAudio)
  const videoWorkflowRef = workflowRef(value.videoWorkflowRef)
  if (
    shootingRequirements === undefined ||
    aiStoryboard === undefined ||
    autoGenerate === undefined ||
    storyboardProfileKey === undefined ||
    videoProfileKey === undefined ||
    videoQuality === undefined ||
    videoGenerateAudio === undefined ||
    videoWorkflowRef === undefined
  ) {
    return undefined
  }
  return {
    shootingRequirements,
    aiStoryboard,
    autoGenerate,
    storyboardProfileKey,
    videoProfileKey,
    videoQuality,
    videoGenerateAudio,
    videoWorkflowRef,
  }
}

function nodeKind(value: unknown): ScriptGraphNode['kind'] | undefined {
  return value === 'text' || value === 'video' ? value : undefined
}

function parseNode(value: unknown): ScriptGraphNode | undefined {
  if (!isRec(value)) return undefined
  const metadata = isRec(value.metadata) ? value.metadata : undefined
  const node = {
    id: str(value.id),
    kind: nodeKind(value.kind),
    role: str(value.role),
    title: str(value.title),
    content: str(value.content),
    rowIndex: intAtLeast(value.rowIndex, 0),
    metadata,
  }
  if (!allDefined(node)) return undefined
  return node
}

function parseEdge(value: unknown): ScriptGraphEdge | undefined {
  if (!isRec(value)) return undefined
  const id = str(value.id)
  const from = str(value.from)
  const to = str(value.to)
  const referenceOrder = intAtLeast(value.referenceOrder, 0)
  if (id === undefined || from === undefined || to === undefined || referenceOrder === undefined) {
    return undefined
  }
  return { id, from, to, referenceOrder }
}

function parseWarning(value: unknown): ScriptWarning | undefined {
  if (!isRec(value)) return undefined
  const itemKey = str(value.itemKey)
  const rowIndex = intAtLeast(value.rowIndex, 0)
  const message = str(value.message)
  if (itemKey === undefined || rowIndex === undefined || message === undefined) return undefined
  return { itemKey, rowIndex, message }
}

export function parseGraph(value: unknown): ScriptGraph | undefined {
  if (!isRec(value)) return undefined
  const rows = parseArray(value.rows, parseRow)
  const settings = parseSettings(value.settings)
  const nodes = parseArray(value.nodes, parseNode)
  const edges = parseArray(value.edges, parseEdge)
  const nodeCount = intAtLeast(value.nodeCount, 0)
  const edgeCount = intAtLeast(value.edgeCount, 0)
  const warnings = parseArray(value.warnings, parseWarning)
  const canCreate = bool(value.canCreate)
  if (
    rows === undefined ||
    settings === undefined ||
    nodes === undefined ||
    edges === undefined ||
    nodeCount === undefined ||
    edgeCount === undefined ||
    warnings === undefined ||
    canCreate === undefined
  ) {
    return undefined
  }
  return { rows, settings, nodes, edges, nodeCount, edgeCount, warnings, canCreate }
}

function exampleCommonOf(value: unknown) {
  if (!isRec(value)) return undefined
  const common = {
    exampleId: str(value.exampleId),
    title: str(value.title),
    description: str(value.description),
    digest: str(value.digest),
  }
  return allDefined(common) ? common : undefined
}

function parseExampleSummary(value: unknown): ScriptExampleSummary | undefined {
  const common = exampleCommonOf(value)
  if (!common || !isRec(value)) return undefined
  const counts = {
    scriptCount: intAtLeast(value.scriptCount, 0),
    nodeCount: intAtLeast(value.nodeCount, 0),
    edgeCount: intAtLeast(value.edgeCount, 0),
  }
  if (!allDefined(counts)) return undefined
  return { ...common, ...counts }
}

function parseExampleDetail(value: unknown): ScriptExampleDetail | undefined {
  const common = exampleCommonOf(value)
  if (!common || !isRec(value)) return undefined
  const extra = {
    rows: parseArray(value.rows, parseRow),
    scriptsText: str(value.scriptsText),
    preview: parseGraph(value.preview),
  }
  if (!allDefined(extra)) return undefined
  return { ...common, ...extra }
}

export function parseExamplesEnvelope(payload: unknown): ScriptExampleSummary[] | undefined {
  if (!isRec(payload) || payload.status !== 'ok') return undefined
  return parseArray(payload.examples, parseExampleSummary)
}

export function parseExampleEnvelope(payload: unknown): ScriptExampleDetail | undefined {
  if (!isRec(payload) || payload.status !== 'ok') return undefined
  return parseExampleDetail(payload.example)
}

export function parsePreviewEnvelope(payload: unknown): ScriptPreview | undefined {
  if (!isRec(payload) || payload.status !== 'ok') return undefined
  const preview = parseGraph(payload.preview)
  const rows = parseArray(payload.rows, parseRow)
  const scriptsText = str(payload.scriptsText)
  if (preview === undefined || rows === undefined || scriptsText === undefined) return undefined
  return { preview, rows, scriptsText }
}
