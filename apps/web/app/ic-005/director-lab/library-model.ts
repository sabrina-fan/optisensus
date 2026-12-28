import { readBoundedStream } from '../../../lib/proxy-body.ts'
import { base64Of, requestJson, sha256Hex } from '../../../lib/canvas-archive-wire.ts'
import type { PersonalAssetEntryView } from '../../../lib/personal-assets-model.ts'
import { drawModels } from './draw-models.ts'
import { cameraBasis } from './math.ts'
import type { Mesh } from './geometry.ts'
import type { DirectorAsset, LabDocument } from './model.ts'
import { MAX_STAGE_FILE_BYTES } from './model.ts'
import type { ModelFile } from './model-scene.ts'
import { loadModelFiles } from './model-loader.ts'
import { addLocalModel, defaultProject } from './project.ts'
import { applyDirectorProject, projectOf } from './document.ts'
import type { PanoramaSourceContext } from './panorama-source.ts'

const type = 'model/vnd.optisensus.bundle'
export const modelInputs = new WeakMap<Mesh, ModelFile[]>()

// Only the validated local mesh is rendered. The current shot may contain private actors and backgrounds.
function thumbnail(mesh: Mesh, asset: DirectorAsset) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 72
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#233249'
  ctx.fillRect(0, 0, 72, 72)
  const project = defaultProject()
  project.objects[0]!.assetId = asset.id
  project.assets = [asset]
  const camera = project.cameras[0]!
  camera.transform.position = [0, 0.88, 2.5]
  drawModels(ctx, {
    width: 72,
    height: 72,
    project,
    basis: cameraBasis(camera),
    meshes: new Map([[asset.id, mesh]]),
    guides: false,
    overview: false,
  })
  return canvas.toDataURL('image/jpeg', 0.6)
}

export async function saveModel(base: string, asset: DirectorAsset, mesh: Mesh) {
  const inputs = modelInputs.get(mesh)
  if (!inputs || asset.kind !== 'model' || asset.source !== 'local' || asset.sourceRef)
    throw new Error('只能保存本人导入的模型')
  const main = inputs.find((f) => /\.(obj|fbx)$/iu.test(f.name))!
  const parts = [main, ...inputs.filter((f) => f !== main)]
  const bytes = new Uint8Array(asset.bytes!)
  let offset = 0
  const files = parts.map((f) => {
    bytes.set(f.bytes, offset)
    offset += f.bytes.length
    return [f.name, f.bytes.length]
  })
  const metadata = { files, digest: asset.sha256, thumbnail: thumbnail(mesh, asset) }
  if (JSON.stringify(metadata).length > 4096) throw new Error('文件名清单或缩略图过大，请精简配套文件名')
  const result = await requestJson(base + '/entries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kind: 'model',
      title: asset.name,
      fileName: 'model.ic3d',
      contentType: type,
      contentBase64: base64Of(bytes),
      metadata,
    }),
  })
  if (!result.ok) throw new Error(result.error.message)
}

async function unpack(data: Uint8Array, files: unknown, digest: unknown, sha: unknown) {
  if (!data.length || data.length > MAX_STAGE_FILE_BYTES || (await sha256Hex(data)) !== sha)
    throw new Error('模型包大小或摘要异常')
  if (!Array.isArray(files) || files.length > 32 || typeof digest !== 'string')
    throw new Error('模型配套清单缺失')
  let offset = 0
  const parts = files.map((row: unknown) => {
    if (
      !Array.isArray(row) ||
      typeof row[0] !== 'string' ||
      typeof row[1] !== 'number' ||
      !Number.isSafeInteger(row[1]) ||
      row[1] <= 0
    )
      throw new Error('模型配套清单异常')
    const bytes = data.subarray(offset, offset + row[1])
    offset += row[1]
    return { name: row[0] as string, bytes }
  })
  if (offset !== data.length) throw new Error('模型配套文件不完整')
  return loadModelFiles(parts, 'model', { sha256: digest })
}

export async function readModel(base: string, entry: PersonalAssetEntryView) {
  const result = await requestJson(base + '/entries/' + encodeURIComponent(entry.id) + '/model')
  if (!result.ok) throw new Error(result.error.message)
  const encoded = result.payload.contentBase64
  if (result.payload.entryId !== entry.id || typeof encoded !== 'string' || encoded.length > 699052)
    throw new Error('模型内容异常')
  return unpack(
    Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)),
    entry.metadata?.files,
    entry.metadata?.digest,
    entry.file?.sha256,
  )
}

export async function loadProjectModel(
  asset: DirectorAsset,
  doc: LabDocument,
  context: PanoramaSourceContext,
) {
  const nodeId = asset.sourceRef!.slice('project-model:'.length)
  const node = doc.nodes.find((n) => n.id === nodeId && n.type === 'model')
  const director = doc.nodes.find((n) => n.id === doc.directorId)
  if (!node || !director || node.metadata.mimeType !== type)
    throw new Error('模型副本缺失，请重新从我的素材添加')
  const query = new URLSearchParams({ version: String(context.canvasVersion), nodeId: node.id })
  const url =
    '/api/ic/canvas/' +
    encodeURIComponent(context.workspaceId) +
    '/canvases/' +
    encodeURIComponent(context.canvasId) +
    '/media/preview?' +
    query
  const response = await fetch(url, {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  if (
    !response.ok ||
    response.headers.get('content-type') !== type ||
    !asset.bytes ||
    asset.bytes > MAX_STAGE_FILE_BYTES
  )
    throw new Error('读取项目模型失败，请重试或检查权限')
  const result = await readBoundedStream(response.body, asset.bytes)
  if (!result.ok || result.bytes.length !== asset.bytes) throw new Error('项目模型文件大小异常')
  return unpack(result.bytes, director.metadata['files:' + node.id], asset.sha256, node.metadata.sha256)
}

export function attachModel(doc: LabDocument, entry: PersonalAssetEntryView) {
  const project = projectOf(doc)
  const files = entry.metadata?.files
  const sha256 = entry.metadata?.digest
  if (!Array.isArray(files) || !entry.file || typeof sha256 !== 'string') throw new Error('模型文件信息缺失')
  if (project.assets.some((a) => a.sha256 === sha256 && a.sourceRef?.startsWith('project-model:')))
    throw new Error('该模型已在工程中，可复制已有实例')
  const nodeId = 'model-' + crypto.randomUUID()
  const main: unknown = files[0]
  if (!Array.isArray(main) || typeof main[0] !== 'string') throw new Error('模型文件名异常')
  const added = addLocalModel(project, { fileName: main[0], bytes: entry.file.byteSize, sha256 })
  added.asset.sourceRef = 'project-model:' + nodeId
  added.object.name = entry.title
  const next = applyDirectorProject(doc, added.project)
  const director = next.nodes.find((n) => n.id === doc.directorId)!
  director.metadata['files:' + nodeId] = files
  next.nodes.push({
    id: nodeId,
    type: 'model',
    title: entry.title,
    position: { x: director.position.x - 320, y: director.position.y + project.assets.length * 170 },
    width: 260,
    height: 150,
    ports: [],
    metadata: {},
  })
  return { next, declaration: { nodeId, entryId: entry.id, requestId: crypto.randomUUID() } }
}
