import {
  cloneJsonValue,
  type CanvasLabBackgroundMode,
  type CanvasLabDocument,
  type CanvasLabEdge,
  type CanvasLabJsonObject,
  type CanvasLabJsonValue,
  type CanvasLabMedia,
  type CanvasLabNode,
  type CanvasLabNodeType,
  type CanvasLabPanel,
  type CanvasLabPort,
  type CanvasLabPortMediaType,
  type CanvasLabViewport,
  type Point,
} from './model.ts'

export const CANVAS_LAB_STORAGE_KEY = 'optisensus.ic-002.canvas-lab.v1'
const CANVAS_LAB_STORAGE_VERSION = 1

const NODE_TYPES: readonly CanvasLabNodeType[] = ['text', 'image', 'audio', 'video', 'config', 'group']
const PORT_DIRECTIONS: readonly string[] = ['input', 'output']
const PORT_MEDIA_TYPES: readonly CanvasLabPortMediaType[] = ['any', 'text', 'image', 'audio', 'video']
const BACKGROUND_MODES: readonly CanvasLabBackgroundMode[] = ['dots', 'lines', 'blank']

type UnknownRecord = Record<string, unknown>

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isPositiveNumber(value: unknown): value is number {
  return isFiniteNumber(value) && value > 0
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isJsonValue(value: unknown): value is CanvasLabJsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return true
  }
  if (typeof value === 'number') {
    return Number.isFinite(value)
  }
  if (Array.isArray(value)) {
    return value.every((item) => isJsonValue(item))
  }
  if (isRecord(value)) {
    return Object.values(value).every((item) => isJsonValue(item))
  }
  return false
}

function parseJsonObject(value: unknown): CanvasLabJsonObject | null {
  if (!isRecord(value)) {
    return null
  }
  const result: CanvasLabJsonObject = {}
  for (const [key, item] of Object.entries(value)) {
    if (!isJsonValue(item)) {
      return null
    }
    result[key] = cloneJsonValue(item)
  }
  return result
}

function parseList<T>(value: unknown, parseItem: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(value)) {
    return null
  }
  const result: T[] = []
  for (const item of value) {
    const parsed = parseItem(item)
    if (parsed === null) {
      return null
    }
    result.push(parsed)
  }
  return result
}

function hasUniqueValues(values: readonly string[]): boolean {
  return new Set(values).size === values.length
}

function parsePoint(value: unknown): Point | null {
  if (!isRecord(value) || !isFiniteNumber(value.x) || !isFiniteNumber(value.y)) {
    return null
  }
  return { x: value.x, y: value.y }
}

function parseViewport(value: unknown): CanvasLabViewport | null {
  if (
    !isRecord(value) ||
    !isFiniteNumber(value.x) ||
    !isFiniteNumber(value.y) ||
    !isPositiveNumber(value.k)
  ) {
    return null
  }
  return { x: value.x, y: value.y, k: value.k }
}

function parsePanel(value: unknown): CanvasLabPanel | null {
  if (!isRecord(value) || typeof value.open !== 'boolean' || !isPositiveNumber(value.width)) {
    return null
  }
  return { open: value.open, width: value.width }
}

function parsePort(value: unknown): CanvasLabPort | null {
  if (!isRecord(value)) {
    return null
  }
  if (!isNonEmptyString(value.id)) {
    return null
  }
  if (typeof value.direction !== 'string' || !PORT_DIRECTIONS.includes(value.direction)) {
    return null
  }
  if (
    typeof value.mediaType !== 'string' ||
    !PORT_MEDIA_TYPES.includes(value.mediaType as CanvasLabPortMediaType)
  ) {
    return null
  }
  return {
    id: value.id,
    direction: value.direction as CanvasLabPort['direction'],
    mediaType: value.mediaType as CanvasLabPortMediaType,
  }
}

function parsePorts(value: unknown): CanvasLabPort[] | null {
  const ports = parseList(value, parsePort)
  if (ports === null || !hasUniqueValues(ports.map((port) => port.id))) {
    return null
  }
  return ports
}

function parseNodeType(value: unknown): CanvasLabNodeType | null {
  if (typeof value !== 'string' || !NODE_TYPES.includes(value as CanvasLabNodeType)) {
    return null
  }
  return value as CanvasLabNodeType
}

type NodeBasics = { id: string; title: string; width: number; height: number }

function parseNodeBasics(value: UnknownRecord): NodeBasics | null {
  if (!isNonEmptyString(value.id) || typeof value.title !== 'string') {
    return null
  }
  if (!isPositiveNumber(value.width) || !isPositiveNumber(value.height)) {
    return null
  }
  return { id: value.id, title: value.title, width: value.width, height: value.height }
}

function parseNode(value: unknown): CanvasLabNode | null {
  if (!isRecord(value)) {
    return null
  }
  const basics = parseNodeBasics(value)
  const type = parseNodeType(value.type)
  const position = parsePoint(value.position)
  const ports = parsePorts(value.ports)
  const metadata = parseJsonObject(value.metadata)
  if (basics === null || type === null || position === null || ports === null || metadata === null) {
    return null
  }
  return { ...basics, type, position, ports, metadata }
}

function parseEdge(value: unknown): CanvasLabEdge | null {
  if (!isRecord(value)) {
    return null
  }
  if (
    !isNonEmptyString(value.id) ||
    !isNonEmptyString(value.fromNodeId) ||
    !isNonEmptyString(value.fromPortId) ||
    !isNonEmptyString(value.toNodeId) ||
    !isNonEmptyString(value.toPortId)
  ) {
    return null
  }
  const base: CanvasLabEdge = {
    id: value.id,
    fromNodeId: value.fromNodeId,
    fromPortId: value.fromPortId,
    toNodeId: value.toNodeId,
    toPortId: value.toPortId,
  }
  if (value.referenceOrder === undefined) {
    return base
  }
  if (!isFiniteNumber(value.referenceOrder) || value.referenceOrder < 0) {
    return null
  }
  return { ...base, referenceOrder: value.referenceOrder }
}

function parseMedia(value: unknown): CanvasLabMedia | null {
  if (!isRecord(value)) {
    return null
  }
  if (
    !isNonEmptyString(value.storageKey) ||
    typeof value.path !== 'string' ||
    typeof value.mimeType !== 'string'
  ) {
    return null
  }
  if (!isFiniteNumber(value.bytes) || value.bytes < 0) {
    return null
  }
  const base: CanvasLabMedia = {
    storageKey: value.storageKey,
    path: value.path,
    mimeType: value.mimeType,
    bytes: value.bytes,
  }
  if (value.sha256 === undefined) {
    return base
  }
  if (typeof value.sha256 !== 'string') {
    return null
  }
  return { ...base, sha256: value.sha256 }
}

function edgesReferenceNodes(edges: readonly CanvasLabEdge[], nodes: readonly CanvasLabNode[]): boolean {
  const nodeIds = new Set(nodes.map((node) => node.id))
  return edges.every((edge) => nodeIds.has(edge.fromNodeId) && nodeIds.has(edge.toNodeId))
}

function validGroupReferences(nodes: readonly CanvasLabNode[]): boolean {
  const groupIds = new Set(nodes.filter((node) => node.type === 'group').map((node) => node.id))
  for (const node of nodes) {
    const groupId = node.metadata.groupId
    if (groupId === undefined) {
      continue
    }
    if (node.type === 'group' || !isNonEmptyString(groupId) || !groupIds.has(groupId)) {
      return false
    }
  }
  return true
}

function isBackgroundMode(value: unknown): value is CanvasLabBackgroundMode {
  return typeof value === 'string' && BACKGROUND_MODES.includes(value as CanvasLabBackgroundMode)
}

type DocumentCore = {
  viewport: CanvasLabViewport
  backgroundMode: CanvasLabBackgroundMode
  showImageInfo: boolean
}

function parseDocumentCore(value: UnknownRecord): DocumentCore | null {
  if (!isBackgroundMode(value.backgroundMode)) {
    return null
  }
  if (typeof value.showImageInfo !== 'boolean') {
    return null
  }
  const viewport = parseViewport(value.viewport)
  if (viewport === null) {
    return null
  }
  return { viewport, backgroundMode: value.backgroundMode, showImageInfo: value.showImageInfo }
}

function parseNodes(value: unknown): CanvasLabNode[] | null {
  const nodes = parseList(value, parseNode)
  if (nodes === null || !hasUniqueValues(nodes.map((node) => node.id))) {
    return null
  }
  if (!validGroupReferences(nodes)) {
    return null
  }
  return nodes
}

function parseEdges(value: unknown, nodes: readonly CanvasLabNode[]): CanvasLabEdge[] | null {
  const edges = parseList(value, parseEdge)
  if (edges === null || !hasUniqueValues(edges.map((edge) => edge.id))) {
    return null
  }
  if (!edgesReferenceNodes(edges, nodes)) {
    return null
  }
  return edges
}

type DocumentGraph = { nodes: CanvasLabNode[]; edges: CanvasLabEdge[] }

function parseDocumentGraph(value: UnknownRecord): DocumentGraph | null {
  const nodes = parseNodes(value.nodes)
  if (nodes === null) {
    return null
  }
  const edges = parseEdges(value.edges, nodes)
  if (edges === null) {
    return null
  }
  return { nodes, edges }
}

function parseMediaList(value: unknown): CanvasLabMedia[] | null {
  const media = parseList(value, parseMedia)
  if (media === null || !hasUniqueValues(media.map((item) => item.storageKey))) {
    return null
  }
  return media
}

type DocumentAgentFields = {
  chatSessions: CanvasLabJsonObject[]
  activeChatId: string | null
  agentConfig: CanvasLabJsonObject | null
  autoTitlePending: boolean
}

function parseDocumentAgent(value: UnknownRecord): DocumentAgentFields | null {
  const chatSessions = parseList(value.chatSessions, parseJsonObject)
  if (chatSessions === null) {
    return null
  }
  if (value.activeChatId !== null && typeof value.activeChatId !== 'string') {
    return null
  }
  const agentConfig = value.agentConfig === null ? null : parseJsonObject(value.agentConfig)
  if (agentConfig === null && value.agentConfig !== null) {
    return null
  }
  if (typeof value.autoTitlePending !== 'boolean') {
    return null
  }
  return {
    chatSessions,
    activeChatId: value.activeChatId,
    agentConfig,
    autoTitlePending: value.autoTitlePending,
  }
}

type DocumentPanels = { sidePanel: CanvasLabPanel; agentPanel: CanvasLabPanel }

function parseDocumentPanels(value: UnknownRecord): DocumentPanels | null {
  const sidePanel = parsePanel(value.sidePanel)
  const agentPanel = parsePanel(value.agentPanel)
  if (sidePanel === null || agentPanel === null) {
    return null
  }
  return { sidePanel, agentPanel }
}

function parseDocument(value: unknown): CanvasLabDocument | null {
  if (!isRecord(value)) {
    return null
  }
  const core = parseDocumentCore(value)
  const graph = parseDocumentGraph(value)
  const media = parseMediaList(value.media)
  const agent = parseDocumentAgent(value)
  const panels = parseDocumentPanels(value)
  if (core === null || graph === null || media === null || agent === null || panels === null) {
    return null
  }
  return { ...core, ...graph, media, ...agent, ...panels }
}

export function serializeCanvasLabDocument(document: CanvasLabDocument): string {
  return JSON.stringify({ version: CANVAS_LAB_STORAGE_VERSION, document })
}

export function parsePersistedCanvasLabDocument(raw: string | null): CanvasLabDocument | null {
  if (raw === null) {
    return null
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(parsed) || parsed.version !== CANVAS_LAB_STORAGE_VERSION) {
    return null
  }
  return parseDocument(parsed.document)
}
