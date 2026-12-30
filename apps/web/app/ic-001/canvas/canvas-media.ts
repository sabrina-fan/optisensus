import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import { decodeAudioArrayBuffer } from '../../ic-003/media-lab/browser-media.ts'
import { MAX_WAVEFORM_BYTES, peaksFromChannels } from '../../ic-003/media-lab/waveform.ts'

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
