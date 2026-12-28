import { isDeepStrictEqual } from 'node:util'
import { CanvasError, type CanvasDocument, type CanvasNode, type CanvasProject } from './canvas/index.ts'
import type { PersonalAssetKind } from './personal-assets/types.ts'

export type CanvasPersonalImport = { nodeId: string; entryId: string; requestId: string }

const importTypes = new Set<PersonalAssetKind>(['text', 'image', 'video', 'audio', 'model'])
const MAX_IMPORTS = 64

function invalidImport(message = '个人素材插入请求不合法'): never {
  throw new CanvasError('INVALID_CANVAS_INPUT', message)
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 512
}

function parseDeclaration(entry: unknown): CanvasPersonalImport {
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) invalidImport()
  const { nodeId, entryId, requestId } = entry as Record<string, unknown>
  if (!validId(nodeId) || !validId(entryId) || !validId(requestId)) invalidImport()
  return { nodeId, entryId, requestId }
}

export function validateImportDeclarations(value: unknown): void {
  if (!Array.isArray(value) || value.length > MAX_IMPORTS) invalidImport()
  const nodeIds = new Set<string>()
  const requestIds = new Set<string>()
  for (const entry of value) {
    const { nodeId, requestId } = parseDeclaration(entry)
    if (nodeIds.has(nodeId) || requestIds.has(requestId)) invalidImport()
    nodeIds.add(nodeId)
    requestIds.add(requestId)
  }
}

function validateOtherNodes(current: CanvasProject, document: CanvasDocument, knownIds: Set<string>): void {
  const existingPersonalMediaKeys = new Set(
    current.document.nodes.flatMap((node) => {
      const storageKey = node.metadata.storageKey
      return typeof storageKey === 'string' && storageKey.startsWith('canvas-personal:') ? [storageKey] : []
    }),
  )
  for (const node of document.nodes) {
    if (knownIds.has(node.id)) continue
    const marker = node.metadata.importRequestId
    const storageKey = node.metadata.storageKey
    if (
      marker !== undefined ||
      (typeof storageKey === 'string' &&
        storageKey.startsWith('canvas-personal:') &&
        !existingPersonalMediaKeys.has(storageKey))
    ) {
      invalidImport('未声明的节点不得伪造个人素材导入信息')
    }
  }
}

function validateImportNodes(
  current: CanvasProject,
  document: CanvasDocument,
  imports: readonly CanvasPersonalImport[],
  requireNewImports: boolean,
): void {
  const knownIds = new Set(current.document.nodes.map((node) => node.id))
  for (const item of imports) {
    const node = document.nodes.find((candidate) => candidate.id === item.nodeId)
    if (
      !node ||
      (requireNewImports && knownIds.has(item.nodeId)) ||
      !importTypes.has(node.type as PersonalAssetKind)
    ) {
      invalidImport()
    }
    if (Object.keys(node.metadata).length !== 0) invalidImport('导入节点元数据必须由服务端生成')
    const storageKey = `canvas-personal:${item.requestId}`
    if (document.media.some((media) => media.storageKey === storageKey)) invalidImport()
    knownIds.add(item.nodeId)
  }
  validateOtherNodes(current, document, knownIds)
}

function hasAssetReference(node: CanvasNode): boolean {
  const reference = node.metadata.assetReference
  return (
    !!reference &&
    typeof reference === 'object' &&
    !Array.isArray(reference) &&
    typeof reference.assetId === 'string' &&
    typeof reference.referenceId === 'string' &&
    typeof reference.versionLinkId === 'string' &&
    typeof reference.versionId === 'string'
  )
}

function matchesImport(stored: CanvasNode, incoming: CanvasNode, requestId: string): boolean {
  if (stored.metadata.importRequestId !== requestId) return false
  // 输入节点的空元数据已校验，重放只忽略服务端生成的字段。
  if (!isDeepStrictEqual({ ...stored, metadata: {} }, incoming)) return false
  if (stored.type === 'text') return typeof stored.metadata.content === 'string'
  return stored.metadata.storageKey === `canvas-personal:${requestId}` && hasAssetReference(stored)
}

function currentSupportsReplay(
  current: CanvasProject,
  document: CanvasDocument,
  imports: readonly CanvasPersonalImport[],
): boolean {
  const { nodes, media, ...rest } = current.document
  const { nodes: incoming, media: incomingMedia, ...incomingRest } = document
  if (current.version < 1 || nodes.length !== incoming.length) return false
  const requests = new Map(imports.map((item) => [item.nodeId, item.requestId]))
  const keys = new Set<string>()
  for (const [index, node] of incoming.entries()) {
    const stored = nodes[index]
    if (!stored) return false
    const requestId = requests.get(node.id)
    if (requestId === undefined) {
      if (!isDeepStrictEqual(stored, node)) return false
    } else {
      if (!matchesImport(stored, node, requestId)) return false
      if (node.type !== 'text') keys.add(`canvas-personal:${requestId}`)
    }
  }
  if (!isDeepStrictEqual(rest, incomingRest)) return false
  return matchesMedia(media, incomingMedia, keys)
}

function matchesMedia(
  media: CanvasDocument['media'],
  incomingMedia: CanvasDocument['media'],
  keys: Set<string>,
): boolean {
  return (
    keys.size === media.length - incomingMedia.length &&
    isDeepStrictEqual(
      media.filter((item) => !keys.has(item.storageKey)),
      incomingMedia,
    )
  )
}

export function versionConflict(): never {
  throw new CanvasError('CANVAS_VERSION_CONFLICT', '画布项目版本已变化')
}

export function validateSave(
  current: CanvasProject,
  document: CanvasDocument,
  imports: readonly CanvasPersonalImport[],
  expectedVersion: number,
): 'save' | 'replay' {
  const replay = imports.length > 0 && current.version === expectedVersion + 1
  if (imports.length > 0 && !replay && current.version !== expectedVersion) versionConflict()
  validateImportNodes(current, document, imports, !replay)
  if (replay) {
    if (!currentSupportsReplay(current, document, imports)) versionConflict()
    return 'replay'
  }
  if (current.version !== expectedVersion) versionConflict()
  return 'save'
}
