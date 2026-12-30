import type { CanvasMediaSummary, CanvasProject } from '../../canvas-archive-types.ts'
import { sha256Hex } from '../../canvas-archive-wire.ts'
import { readBoundedStream } from '../../proxy-body.ts'
import { decodeAudioArrayBuffer } from '../media/browser-media.ts'
import { MAX_WAVEFORM_BYTES, peaksFromChannels } from '../media/waveform.ts'

export async function downloadEntry(url: string, limit: number) {
  const response = await fetch(url, {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  })
  const type = response.headers.get('content-type')?.split(';')[0]?.toLowerCase()
  if (!response.ok || !type || !/^(image|video|audio)\/[a-z0-9.+-]+$/u.test(type))
    throw Error('素材不可读，请检查权限')
  const ext = type.split('/')[1]!.replace(/^x-/u, '')
  const result = await readBoundedStream(response.body, limit)
  if (!result.ok || !result.bytes.length) throw Error('素材读取失败或整组超过 64 MiB')
  return { ext: ext === 'jpeg' ? 'jpg' : ext, data: new Uint8Array(result.bytes) }
}

export async function archivedImage(url: string, file: CanvasMediaSummary, signal: AbortSignal) {
  const response = await fetch(url, {
    mode: 'same-origin',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal,
  })
  const type = response.headers.get('content-type')
  if (response.status !== 200 || !type?.startsWith('image/') || type !== file.mimeType.toLowerCase()) {
    await response.body?.cancel()
    throw Error('全景图来源已变化')
  }
  // 同源代理转为分块传输时没有长度头，核对实际字节数和归档摘要。
  const result = await readBoundedStream(response.body, file.bytes)
  if (!result.ok || result.bytes.length !== file.bytes || (await sha256Hex(result.bytes)) !== file.sha256)
    throw Error('全景图内容与存档不一致')
  return new Blob([new Uint8Array(result.bytes)], { type })
}

export async function readPeaks(src: string, signal: AbortSignal) {
  const response = await fetch(src, { mode: 'same-origin', signal })
  if (!response.ok || Number(response.headers.get('content-length')) > MAX_WAVEFORM_BYTES) {
    await response.body?.cancel()
    throw new Error('无法读取波形')
  }
  const data = await response.arrayBuffer()
  if (data.byteLength > MAX_WAVEFORM_BYTES) throw new Error('音频过大')
  const decoded = await decodeAudioArrayBuffer(data)
  signal.throwIfAborted()
  return peaksFromChannels(
    Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i)),
    160,
  )
}

export function previewBase(workspace: string, canvas: CanvasProject) {
  if (!workspace || !canvas.id || !Number.isSafeInteger(canvas.version) || canvas.version < 1) return
  return (
    '/api/ic/canvas/' +
    encodeURIComponent(workspace) +
    '/canvases/' +
    encodeURIComponent(canvas.id) +
    '/media/preview?version=' +
    canvas.version +
    '&nodeId='
  )
}
// 部分同源预览只返回完整文件。浏览器此时可播放，但定位会静默跳回零秒。
export async function localPreview(src: string, signal: AbortSignal) {
  const response = await fetch(src, { mode: 'same-origin', signal })
  if (!response.ok) throw new Error('媒体加载失败')
  const blob = await response.blob()
  signal.throwIfAborted()
  return URL.createObjectURL(blob)
}
