import { readBoundedStream } from '../../../lib/proxy-body.ts'
import { base64Of, requestJson, sha256Hex } from '../../../lib/canvas-archive-wire.ts'
import type { PersonalAssetEntryView } from '../../../lib/personal-assets-model.ts'
import type { DirectorAsset, LabDocument } from './model.ts'
import { MAX_STAGE_FILE_BYTES } from './model.ts'
import { loadModelFiles } from './model-loader.ts'
import type { PanoramaSourceContext } from './panorama-source.ts'

const type = 'model/vnd.optisensus.bundle'

export async function saveModelBundle(
  base: string,
  title: string,
  bytes: Uint8Array,
  metadata: { files: (string | number)[][]; digest: string | undefined; thumbnail: string },
) {
  if (JSON.stringify(metadata).length > 4096) throw new Error('文件名清单或缩略图过大，请精简配套文件名')
  const result = await requestJson(base + '/entries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kind: 'model',
      title,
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
