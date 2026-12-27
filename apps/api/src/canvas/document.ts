import { cloneJsonArray, cloneJsonObject } from './json.ts'
import { parseEdges, parseNodes } from './graph.ts'
import type {
  CanvasBackgroundMode,
  CanvasDocument,
  CanvasJsonObject,
  CanvasMediaSummary,
  CanvasPanelState,
  CanvasViewport,
} from './types.ts'
import {
  assertKeys,
  booleanValue,
  failDocument,
  finiteNumber,
  integerAtLeast,
  mimeTypeValue,
  plainRecord,
  positiveFiniteNumber,
  relativePath,
  sha256Value,
  storageKeyValue,
  stringValue,
} from './validate.ts'

const defaultSidePanel: CanvasPanelState = { open: true, width: 280 }
const defaultAgentPanel: CanvasPanelState = { open: false, width: 390 }

function parseViewport(value: unknown): CanvasViewport {
  const record = plainRecord(value, '画布视口', failDocument)
  assertKeys(record, ['x', 'y', 'k'], [], '画布视口', failDocument)
  return {
    x: finiteNumber(record.x, '视口横坐标', failDocument),
    y: finiteNumber(record.y, '视口纵坐标', failDocument),
    k: positiveFiniteNumber(record.k, '视口缩放', failDocument),
  }
}

function parseBackgroundMode(value: unknown): CanvasBackgroundMode {
  if (value === 'dots' || value === 'lines' || value === 'blank') return value
  return failDocument('画布背景模式无效')
}

function parseMediaItem(value: unknown): CanvasMediaSummary {
  const record = plainRecord(value, '媒体条目', failDocument)
  assertKeys(record, ['storageKey', 'path', 'mimeType', 'bytes'], ['sha256'], '媒体条目', failDocument)
  return {
    storageKey: storageKeyValue(record.storageKey, '媒体存储键', failDocument),
    path: relativePath(record.path, '媒体路径', failDocument),
    mimeType: mimeTypeValue(record.mimeType, '媒体类型', failDocument),
    bytes: integerAtLeast(record.bytes, '媒体字节数', failDocument, 0),
    ...(record.sha256 === undefined ? {} : { sha256: sha256Value(record.sha256, '媒体摘要', failDocument) }),
  }
}

function parseMediaList(value: unknown): CanvasMediaSummary[] {
  if (!Array.isArray(value)) return failDocument('媒体列表必须是数组')
  const media: CanvasMediaSummary[] = []
  const keys = new Set<string>()
  for (const item of value) {
    const entry = parseMediaItem(item)
    if (keys.has(entry.storageKey)) failDocument(`媒体存储键重复：${entry.storageKey}`)
    keys.add(entry.storageKey)
    media.push(entry)
  }
  return media
}

function parsePanelState(value: unknown, label: string, fallback: CanvasPanelState): CanvasPanelState {
  if (value === undefined) return { ...fallback }
  const record = plainRecord(value, label, failDocument)
  assertKeys(record, ['open', 'width'], [], label, failDocument)
  return {
    open: booleanValue(record.open, `${label} open`, failDocument),
    width: positiveFiniteNumber(record.width, `${label}宽度`, failDocument),
  }
}

function parseChatSessions(value: unknown): CanvasJsonObject[] {
  if (value === undefined) return []
  return cloneJsonArray(value, '助手会话', failDocument).map((item) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      failDocument('助手会话必须是对象')
    }
    return item as CanvasJsonObject
  })
}

function parseActiveChatId(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null
  return stringValue(value, '当前会话 ID', failDocument, 512)
}

function parseAgentConfig(value: unknown): CanvasJsonObject | null {
  if (value === undefined || value === null) return null
  return cloneJsonObject(value, failDocument)
}

export function parseCanvasDocument(value: unknown): CanvasDocument {
  const record = plainRecord(value, '画布文档', failDocument)
  assertKeys(
    record,
    ['viewport', 'backgroundMode', 'showImageInfo', 'nodes', 'edges', 'media'],
    ['chatSessions', 'activeChatId', 'agentConfig', 'autoTitlePending', 'sidePanel', 'agentPanel'],
    '画布文档',
    failDocument,
  )
  const viewport = parseViewport(record.viewport)
  const backgroundMode = parseBackgroundMode(record.backgroundMode)
  const showImageInfo = booleanValue(record.showImageInfo, 'showImageInfo', failDocument)
  const media = parseMediaList(record.media)
  const nodes = parseNodes(record.nodes, media)
  const edges = parseEdges(record.edges, nodes)
  return {
    viewport,
    backgroundMode,
    showImageInfo,
    nodes,
    edges,
    media,
    chatSessions: parseChatSessions(record.chatSessions),
    activeChatId: parseActiveChatId(record.activeChatId),
    agentConfig: parseAgentConfig(record.agentConfig),
    autoTitlePending:
      record.autoTitlePending === undefined
        ? false
        : booleanValue(record.autoTitlePending, 'autoTitlePending', failDocument),
    sidePanel: parsePanelState(record.sidePanel, '左侧面板', defaultSidePanel),
    agentPanel: parsePanelState(record.agentPanel, '助手面板', defaultAgentPanel),
  }
}

// A whole-document save can retire automatic naming, but only undo restores the original eligibility.
export function documentForSave(previous: CanvasDocument, input: unknown): CanvasDocument {
  const document = parseCanvasDocument(input)
  document.autoTitlePending &&= previous.autoTitlePending
  return document
}

export function exportCanvasDocument(document: CanvasDocument): CanvasDocument {
  return parseCanvasDocument(document)
}

export function createEmptyCanvasDocument(): CanvasDocument {
  return {
    viewport: { x: 0, y: 0, k: 1 },
    backgroundMode: 'lines',
    showImageInfo: false,
    nodes: [],
    edges: [],
    media: [],
    chatSessions: [],
    activeChatId: null,
    agentConfig: null,
    autoTitlePending: true,
    sidePanel: { ...defaultSidePanel },
    agentPanel: { ...defaultAgentPanel },
  }
}
