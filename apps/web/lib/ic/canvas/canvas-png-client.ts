import {
  openCanvas,
  saveCanvasDocument,
  type CanvasDocument,
  type CanvasNode,
  type CanvasPersonalImport,
  type CanvasProject,
} from '../../canvas-archive-client.ts'
import { asRecord, parseCanvas, requestJson, sha256Hex } from '../../canvas-archive-wire.ts'
import { archive } from './board-zip.ts'
import { previewBase } from './canvas-media.ts'

type Piece = { node: Pick<CanvasNode, 'id' | 'position'>; png: Blob }

type Item = { nodeId: string; sha256: string; x: number; y: number }
type Input = {
  workspace: string
  canvas: CanvasProject
  board: { dirty: boolean; pendingImports: readonly CanvasPersonalImport[]; snapshot: CanvasDocument }
  source: CanvasNode
  verify: () => Promise<void>
  signal: AbortSignal
}
const max = 64 * 1024 * 1024
const id = /^[A-Za-z0-9._:-]{1,128}$/u
async function packet(pieces: Piece[]) {
  if (!pieces.length || pieces.length > 64 || pieces.reduce((n, p) => n + p.png.size, 0) > max)
    throw Error('最多 64 张、64 MiB，原图已保留')
  const items: Item[] = []
  const files = new Map<string, Uint8Array<ArrayBuffer>>()
  for (const { node, png } of pieces) {
    const { x, y } = node.position
    if (!id.test(node.id) || ![x, y].every(Number.isFinite)) throw Error('节点或坐标无效')
    const bytes = new Uint8Array(await png.arrayBuffer())
    if (pieces.length > 1) files.set(items.length + '.png', bytes)
    items.push({
      nodeId: node.id,
      x: Number(x.toFixed(6)),
      y: Number(y.toFixed(6)),
      sha256: await sha256Hex(bytes),
    })
  }
  if (items.length === 1) return { items, body: pieces[0]!.png }
  const manifest = new TextEncoder().encode(JSON.stringify({ items }))
  return { items, body: archive(new Map([['manifest.json', manifest], ...files])) }
}
function valid(canvas: CanvasProject, base: CanvasProject, items: Item[], source: string) {
  const { nodes, edges } = canvas.document
  if (
    canvas.id !== base.id ||
    canvas.version !== base.version + 1 ||
    canvas.status !== 'active' ||
    nodes.length !== base.document.nodes.length + items.length ||
    edges.length !== base.document.edges.length + items.length
  )
    return false
  return items.every((i) => {
    const node = nodes.find((n) => n.id === i.nodeId)
    return (
      node?.type === 'image' &&
      node.metadata.sha256 === i.sha256 &&
      !!node.metadata.storageKey &&
      !!asset(node) &&
      edges.some((e) => e.fromNodeId === source && e.toNodeId === i.nodeId)
    )
  })
}
async function upload(input: Input, base: CanvasProject, data: Awaited<ReturnType<typeof packet>>) {
  const { workspace, source, signal } = input
  const { items, body } = data
  const query = new URLSearchParams({ expectedVersion: String(base.version), sourceNodeId: source.id })
  if (items.length === 1) for (const [key, value] of Object.entries(items[0]!)) query.set(key, String(value))
  const path =
    '/api/ic/canvas/' +
    encodeURIComponent(workspace) +
    '/canvases/' +
    encodeURIComponent(base.id) +
    '/media/png?' +
    query
  const response = await requestJson(path, {
    method: 'POST',
    body,
    headers: { 'Content-Type': body.type },
    signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
  })
  if (response.ok && response.payload.status === 'ok') return parseCanvas(response.payload.canvas)
  if (!response.ok && response.error.status >= 400 && response.error.status < 500)
    throw Error(response.error.message)
  await input.verify()
  const read = await openCanvas(workspace, base.id)
  return read.ok ? read.value : undefined
}
export async function appendPng(input: Input, pieces: Piece[], saved: (base: CanvasProject) => void) {
  const { source, canvas, board, workspace, verify } = input
  if (source.type !== 'image' || !id.test(source.id)) throw Error('来源不支持追加图片')
  if (board.pendingImports.length) throw Error('请先保存个人素材并重新打开图片工具')
  const data = await packet(pieces)
  await verify()
  let base = canvas
  if (board.dirty) {
    const result = await saveCanvasDocument(workspace, canvas.id, canvas.version, board.snapshot)
    if (!result.ok) throw Error(result.error.message)
    base = result.value
    if (base.id !== canvas.id || base.version !== canvas.version + 1) throw Error('画布版本已变化')
    await verify()
    saved(base)
  }
  const next = await upload(input, base, data)
  if (!next || !valid(next, base, data.items, source.id)) throw Error('未确认保存结果，请重新打开画布核对')
  await verify()
  return next
}
export function asset(node: CanvasNode) {
  const ref = asRecord(node.metadata.assetReference)
  if (
    typeof ref?.assetId === 'string' &&
    typeof ref.versionId === 'string' &&
    id.test(ref.assetId) &&
    id.test(ref.versionId)
  )
    return { assetId: ref.assetId, versionId: ref.versionId }
  return undefined
}
function pathId(value: string) {
  return typeof value === 'string' && id.test(value) && value !== '.' && value !== '..'
}

const reservedCanvasIds = new Set(['archive', 'import', 'export'])
const referenceFields = ['assetId', 'versionId', 'referenceId', 'versionLinkId'] as const

function savedNode(canvas: CanvasProject, node: CanvasNode) {
  if (canvas.status !== 'active' || !pathId(canvas.id) || !id.test(node.id) || node.type !== 'image') return
  const matches = canvas.document.nodes.filter((n) => n.id === node.id)
  return matches.length === 1 && matches[0]!.type === node.type ? matches[0] : undefined
}

function sameStorageKey(saved: CanvasNode, node: CanvasNode) {
  const key = saved.metadata.storageKey
  return typeof key === 'string' && !!key && key === node.metadata.storageKey
}

function sameReference(saved: CanvasNode, node: CanvasNode) {
  const original = asRecord(saved.metadata.assetReference)
  const selected = asRecord(node.metadata.assetReference)
  if (!original || !selected) return false
  return referenceFields.every((field) => original[field] === selected[field])
}

function savedAsset(canvas: CanvasProject, node: CanvasNode) {
  const saved = savedNode(canvas, node)
  if (!saved || !sameStorageKey(saved, node) || !sameReference(saved, node)) return
  return asset(saved)
}

function decodedSegment(raw: string) {
  try {
    return decodeURIComponent(raw)
  } catch {
    return undefined
  }
}

function previewScope(raw: string, workspace?: string) {
  const scope = decodedSegment(raw)
  if (!scope || !pathId(scope)) return
  if (workspace !== undefined && scope !== workspace) return
  return scope
}

function previewCanvas(raw: string, canvas: CanvasProject) {
  return decodedSegment(raw) === canvas.id && !reservedCanvasIds.has(canvas.id)
}

function matchesPreviewQuery(query: string, canvas: CanvasProject, node: CanvasNode) {
  const params = new URLSearchParams(query)
  return (
    query.split('&').length === 2 &&
    params.size === 2 &&
    params.get('version') === String(canvas.version) &&
    params.get('nodeId') === node.id
  )
}

function originalUrl(canvas: CanvasProject, node: CanvasNode, src: string, workspace?: string) {
  // 在 URL 解析器折叠点段或反斜杠之前校验原始路径。
  const match = /^\/api\/ic\/canvas\/([^/?#]+)\/canvases\/([^/?#]+)\/media\/preview\?([^?#]+)$/u.exec(src)
  if (!match) return
  const scope = previewScope(match[1]!, workspace)
  if (!scope || !previewCanvas(match[2]!, canvas) || !matchesPreviewQuery(match[3]!, canvas, node)) return
  const base = previewBase(scope, canvas)
  return base && base + encodeURIComponent(node.id)
}
export async function verifyOriginal(
  canvas: CanvasProject,
  node: CanvasNode,
  src: string,
  signal: AbortSignal,
  workspace?: string,
) {
  const url = originalUrl(canvas, node, src, workspace)
  if (!url || !savedAsset(canvas, node)) throw Error('请先保存同版原件并确认画布权限')
  const reply = await fetch(url, {
    headers: { Range: 'bytes=0-11' },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  })
  if (
    reply.status !== 206 ||
    !reply.headers.get('content-type')?.startsWith('image/') ||
    (await reply.arrayBuffer()).byteLength !== 12
  )
    throw Error('当前画布无权读取这份原件，请重新打开画布')
}
function sourceOf(canvas: CanvasProject, node: CanvasNode) {
  if (!Number.isSafeInteger(canvas.version) || canvas.version < 1) throw Error('请先保存画布再授权')
  return { canvasId: canvas.id, version: canvas.version, nodeId: node.id }
}

type AssetRef = NonNullable<ReturnType<typeof asset>>

function validGrantTarget(
  version: ReturnType<typeof asset>,
  workspace: string,
  project: string,
): version is AssetRef {
  return !!version && pathId(workspace) && pathId(project) && pathId(version.assetId)
}

function sameGrant(ref: Record<string, unknown> | undefined, project: string, version: AssetRef) {
  return (
    ref?.state === 'active' &&
    ref.projectId === project &&
    ref.assetId === version.assetId &&
    ref.versionId === version.versionId
  )
}

export async function grant(
  workspace: string,
  canvas: CanvasProject,
  node: CanvasNode,
  project: string,
  signal: AbortSignal,
) {
  const sourceCanvas = sourceOf(canvas, node)
  const version = savedAsset(canvas, node)
  if (!validGrantTarget(version, workspace, project)) throw Error('请核对图片版本和目标项目')
  const path =
    '/api/workbench/workspaces/' +
    encodeURIComponent(workspace) +
    '/workbenches/ic/projects/' +
    encodeURIComponent(project) +
    '/assets/' +
    encodeURIComponent(version.assetId) +
    '/references'
  const response = await requestJson(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ versionId: version.versionId, sourceCanvas }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
  })
  if (!response.ok) throw Error(response.error.message)
  const ref = asRecord(response.payload.reference)
  if (response.payload.status !== 'ok' || !sameGrant(ref, project, version))
    throw Error('项目没有有效的同版授权')
}
