import { presentationClock } from './depth-presentation.ts'
import { fetchVideoAssets, fetchVideoReadGrant } from '../../lib/video-generation-client.ts'
import { ensurePreviewProxy, previewBasePath, releasePreviewLease } from '../../lib/preview-client.ts'
import { fetchModelCapabilities, modelSettingsBase } from '../../lib/model-settings-client.ts'
import { sha256OfBlob } from '../../lib/upload-stream.ts'
import { pictureClock, usableProfile } from './depth-calibration.ts'

export type DepthSource = { workspaceId: string; projectId: string; assetId: string; versionId: string }

export async function profiles(workspaceId: string) {
  const choices = await fetchModelCapabilities(modelSettingsBase(workspaceId, 'ic'), 'vision.depth')
  return choices.filter(usableProfile)
}

export async function currentVersion(s: DepthSource) {
  const assets = await fetchVideoAssets(s.workspaceId, s.projectId)
  const asset = assets.find((a) => a.id === s.assetId && a.versionId === s.versionId && a.status === 'active')
  if (!asset || !asset.contentType.startsWith('video/') || !asset.byteSize)
    throw Error('项目中未找到当前授权视频版本，请重新选择素材')
  if (asset.byteSize > 64 * 1024 * 1024) throw Error('当前深度任务支持的原片上限为 64 MiB')
  if (
    !['video/mp4', 'video/quicktime', 'video/x-m4v', 'video/3gpp', 'video/3gpp2', 'video/mj2'].includes(
      asset.contentType,
    )
  )
    throw Error('工作片格式不支持，请使用 MP4 或 MOV 视频')
  return asset
}

async function probe(s: DepthSource, blob: Blob) {
  const base = previewBasePath(s.workspaceId, 'ic', s.projectId)
  const { preview } = await ensurePreviewProxy(base, s.assetId, s.versionId)
  if (
    preview.assetId !== s.assetId ||
    preview.sourceVersionId !== s.versionId ||
    preview.source?.assetVersionId !== s.versionId
  )
    throw Error('预览源版本不一致，请刷新素材')
  if (preview.lease?.id)
    void releasePreviewLease(base, s.assetId, s.versionId, preview.lease.id).catch(() => undefined)
  // 服务端 setpts=PTS-STARTPTS。工作帧从零开始，浏览器定位时加回原始起点。
  const clock = pictureClock(preview.source)
  return { clock, timing: await presentationClock(blob, preview.source) }
}

async function previewAddress(s: DepthSource) {
  const grant = await fetchVideoReadGrant(s.workspaceId, s.projectId, s.assetId, s.versionId, 'preview')
  if (!URL.canParse(grant.url, location.origin)) throw Error('读取授权地址无效')
  const url = new URL(grant.url, location.origin)
  if (
    grant.method !== 'GET' ||
    grant.versionId !== s.versionId ||
    grant.purpose !== 'preview' ||
    !(Date.parse(grant.expiresAt) > Date.now())
  )
    throw Error('读取授权已失效')
  if (
    url.origin !== location.origin ||
    url.username ||
    url.password ||
    !['https:', 'http:'].includes(url.protocol)
  )
    throw Error('无法同源读取，请选择本机同一文件核验')
  return url
}

async function readOriginal(s: DepthSource, size: number, signal: AbortSignal) {
  const url = await previewAddress(s)
  const result = await fetch(url, {
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
  })
  if (!result.ok || !result.body) throw Error('读取原片失败，请重试或选择本机同一文件')
  const reader = result.body.getReader()
  const data = new Uint8Array(size)
  let offset = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (offset + value.length > size) {
      await reader.cancel()
      throw Error('原片长度异常')
    }
    data.set(value, offset)
    offset += value.length
  }
  if (offset !== size) throw Error('原片不完整')
  return data
}

export async function loadOriginal(s: DepthSource, signal: AbortSignal, file?: File) {
  const asset = await currentVersion(s)
  signal.throwIfAborted()
  const blob = file ?? new Blob([await readOriginal(s, asset.byteSize, signal)], { type: asset.contentType })
  if (blob.size !== asset.byteSize || (await sha256OfBlob(blob)) !== asset.sha256)
    throw Error('文件与锁定版本的长度或摘要不符')
  signal.throwIfAborted()
  const { clock, timing } = await probe(s, blob)
  signal.throwIfAborted()
  return { blob, clock, timing, digest: asset.sha256 }
}
export type Original = Awaited<ReturnType<typeof loadOriginal>>
