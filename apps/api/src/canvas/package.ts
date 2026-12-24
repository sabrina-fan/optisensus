import { CanvasError } from './errors.ts'
import { cloneJsonObject } from './json.ts'
import { parseCanvasDocument } from './document.ts'
import type {
  CanvasDocument,
  CanvasEdge,
  CanvasExportPackage,
  CanvasExportPackageInput,
  CanvasExportPackageItem,
  CanvasJsonObject,
  CanvasMediaSummary,
  CanvasPackageConnection,
  CanvasProject,
  ImportedCanvasProject,
  ParseCanvasPackageOptions,
} from './types.ts'
import {
  assertKeys,
  failInput,
  failPackage,
  identifierValue,
  integerAtLeast,
  mimeTypeValue,
  nameValue,
  plainRecord,
  relativePath,
  sha256Value,
  storageKeyValue,
  timestampValue,
} from './validate.ts'

type Digests = Readonly<Record<string, string>> | undefined
type PackageProjectMeta = {
  sourceId: string
  name: string
  createdAt: string
  updatedAt: string
}

function normalizeDigests(options: ParseCanvasPackageOptions): Digests {
  const digests = options.mediaDigests
  if (digests === undefined) return undefined
  const record = plainRecord(digests, '媒体摘要表', failPackage)
  for (const [key, value] of Object.entries(record)) {
    sha256Value(value, `媒体摘要 ${key}`, failPackage)
  }
  return digests
}

function resolvePackageDigest(storageKey: string, explicit: unknown, digests: Digests): unknown {
  if (explicit !== undefined) return explicit
  return digests?.[storageKey]
}

function parsePackageFile(value: unknown, digests: Digests): CanvasMediaSummary {
  const record = plainRecord(value, '导出媒体文件', failPackage)
  assertKeys(record, ['storageKey', 'path', 'mimeType', 'bytes'], ['sha256'], '导出媒体文件', failPackage)
  const storageKey = storageKeyValue(record.storageKey, '媒体存储键', failPackage)
  const digest = resolvePackageDigest(storageKey, record.sha256, digests)
  return {
    storageKey,
    path: relativePath(record.path, '媒体路径', failPackage),
    mimeType: mimeTypeValue(record.mimeType, '媒体类型', failPackage),
    bytes: integerAtLeast(record.bytes, '媒体字节数', failPackage, 0),
    ...(digest === undefined ? {} : { sha256: sha256Value(digest, '媒体摘要', failPackage) }),
  }
}

function parsePackageFiles(value: unknown, digests: Digests): CanvasMediaSummary[] {
  if (!Array.isArray(value)) return failPackage('导出媒体文件列表必须是数组')
  return value.map((item) => parsePackageFile(item, digests))
}

function parsePackageProjectMeta(record: Record<string, unknown>): PackageProjectMeta {
  return {
    sourceId: identifierValue(record.id, '画布来源 ID', failPackage),
    name: nameValue(record.title, '画布名称', failPackage),
    createdAt: timestampValue(record.createdAt, '画布创建时间', failPackage),
    updatedAt: timestampValue(record.updatedAt, '画布更新时间', failPackage),
  }
}

function rethrowPackage(error: unknown): never {
  if (error instanceof CanvasError && error.code === 'INVALID_CANVAS_DOCUMENT') {
    failPackage(error.message)
  }
  throw error
}

function parsePackageChatSessions(value: unknown): CanvasJsonObject[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) failPackage('助手会话列表必须是数组')
  return value.map((item) => {
    const session = plainRecord(item, '助手会话', failPackage)
    return cloneJsonObject(
      Object.fromEntries(
        Object.entries(session).filter(([key]) => key !== 'codexThreadId' && key !== 'codexServiceId'),
      ),
      failPackage,
    )
  })
}

function parseImportDocument(project: Record<string, unknown>, files: CanvasMediaSummary[]): CanvasDocument {
  const document = {
    viewport: project.viewport ?? { x: 0, y: 0, k: 1 },
    backgroundMode: project.backgroundMode ?? 'lines',
    showImageInfo: project.showImageInfo ?? false,
    nodes: project.nodes,
    edges: project.connections,
    media: files,
    chatSessions: parsePackageChatSessions(project.chatSessions),
    activeChatId: project.activeChatId ?? null,
    agentConfig: project.agentConfig ?? null,
    autoTitlePending: false,
    sidePanel: project.sidePanel ?? { open: true, width: 280 },
    agentPanel: project.agentPanel ?? { open: false, width: 390 },
  }
  try {
    return parseCanvasDocument(document)
  } catch (error) {
    return rethrowPackage(error)
  }
}

function parsePackageItem(value: unknown, digests: Digests): ImportedCanvasProject {
  const item = plainRecord(value, '导出项目', failPackage)
  const project = plainRecord(item.project, '导出画布', failPackage)
  const meta = parsePackageProjectMeta(project)
  const files = parsePackageFiles(item.files, digests)
  const document = parseImportDocument(project, files)
  return { ...meta, document }
}

export function parseCanvasPackage(
  value: unknown,
  options: ParseCanvasPackageOptions = {},
): ImportedCanvasProject[] {
  const digests = normalizeDigests(options)
  const record = plainRecord(value, '画布导出包', failPackage)
  assertKeys(record, ['app', 'version', 'exportedAt', 'projects'], [], '画布导出包', failPackage)
  if (record.app !== 'infinite-canvas') failPackage('画布导出包来源不受支持')
  if (record.version !== 3) failPackage('画布导出包版本不受支持')
  timestampValue(record.exportedAt, '导出时间', failPackage)
  if (!Array.isArray(record.projects)) failPackage('画布导出项目列表必须是数组')
  return record.projects.map((item) => parsePackageItem(item, digests))
}

function exportConnection(edge: CanvasEdge): CanvasPackageConnection {
  return {
    id: edge.id,
    fromNodeId: edge.fromNodeId,
    fromPortId: edge.fromPortId,
    toNodeId: edge.toNodeId,
    toPortId: edge.toPortId,
    ...(edge.referenceOrder === undefined ? {} : { referenceOrder: edge.referenceOrder }),
  }
}

function exportProjectItem(project: CanvasProject): CanvasExportPackageItem {
  const document = parseCanvasDocument(project.document)
  return {
    project: {
      id: project.id,
      title: project.name,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      nodes: document.nodes,
      connections: document.edges.map(exportConnection),
      chatSessions: document.chatSessions,
      activeChatId: document.activeChatId,
      agentConfig: document.agentConfig,
      autoTitlePending: document.autoTitlePending,
      backgroundMode: document.backgroundMode,
      showImageInfo: document.showImageInfo,
      viewport: document.viewport,
      sidePanel: document.sidePanel,
      agentPanel: document.agentPanel,
    },
    files: document.media.map((entry) => ({ ...entry })),
  }
}

export function createCanvasExportPackage(input: CanvasExportPackageInput): CanvasExportPackage {
  if (typeof input !== 'object' || input === null) failInput('导出包输入必须是对象')
  const exportedAt = timestampValue(input.exportedAt, '导出时间', failInput)
  if (!Array.isArray(input.projects)) failInput('导出项目列表必须是数组')
  return {
    app: 'infinite-canvas',
    version: 3,
    exportedAt,
    projects: input.projects.map(exportProjectItem),
  }
}
