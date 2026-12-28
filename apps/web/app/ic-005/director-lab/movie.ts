import { makeMp4 } from './mp4.ts'
import { type DirectorProject, type LabDocument } from './model.ts'
import { defaultTimeline, sampleMotion } from './motion.ts'
import { runtimeMeshes } from './capture.ts'
import { loadPanoramaPixels } from './panorama-source.ts'
import { cameraBasis } from './math.ts'
import { renderScene } from './renderer.ts'
import type { CaptureOptions } from './use-shot-tray.ts'

export type Format = { height: number; width: number; fps: number }
export type Movie = Format & { blob: Blob; count: number; id: string; project: DirectorProject }
type RenderOptions = Pick<CaptureOptions, 'runtime' | 'sourceContext'> & {
  project: DirectorProject
  doc: LabDocument
  format: Format
  signal: AbortSignal
  progress: (n: number) => void
}

export function movieSize(x: number, y: number, short: number, fps: number) {
  if (
    ![24, 30].includes(fps) ||
    ![720, 1080].includes(short) ||
    ![x, y].every((n) => Number.isFinite(n) && n > 0)
  )
    return
  const even = (n: number) => Math.round((n * short) / Math.min(x, y) / 2) * 2
  const width = even(x),
    height = even(y)
  if (width > 3072 || height > 3072 || width * height > 3300000) return
  return { width, height, fps }
}

type Bytes = Uint8Array<ArrayBuffer>
const time = (i: number, fps: number) => Math.round((i * 1000000) / fps)
function avcTrack(format: Format) {
  const samples: Bytes[] = []
  const sync: number[] = []
  let config: Bytes | undefined
  let failure: Error | undefined
  let bytes = 0
  const encoder = new VideoEncoder({
    error: (e) => {
      failure = e
    },
    output: (chunk, metadata) => {
      if (failure) return
      if (chunk.timestamp !== time(samples.length, format.fps)) {
        failure = new Error('编码帧顺序异常，请更换浏览器后重试')
        return
      }
      const desc = metadata?.decoderConfig?.description
      if (desc)
        config = ArrayBuffer.isView(desc)
          ? new Uint8Array(new Uint8Array(desc.buffer, desc.byteOffset, desc.byteLength))
          : new Uint8Array(new Uint8Array(desc))
      bytes += chunk.byteLength
      if (bytes > 128 * 1024 * 1024) {
        failure = new Error('本地视频过大，请缩短时长')
        return
      }
      const data = new Uint8Array(chunk.byteLength)
      chunk.copyTo(data)
      samples.push(data)
      if (chunk.type === 'key') sync.push(samples.length)
    },
  })
  return {
    encoder,
    check() {
      if (failure) throw failure
    },
    finish(count: number) {
      if (!config || samples.length !== count) throw new Error('编码未完成，请重试')
      return makeMp4({ ...format, samples, sync, config })
    },
  }
}

async function encoderConfig({ width, height, fps }: Format) {
  const unavailable = '当前浏览器不支持此规格的本地 MP4 编码，工程已保留'
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') throw new Error(unavailable)
  const config: VideoEncoderConfig = {
    codec: 'avc1.420032',
    avc: { format: 'avc' },
    width,
    height,
    framerate: fps,
    bitrate: Math.round(width * height * 3),
    latencyMode: 'realtime',
  }
  if (!(await VideoEncoder.isConfigSupported(config)).supported) throw new Error(unavailable)
  return config
}

async function drawFrames(input: RenderOptions, track: ReturnType<typeof avcTrack>, count: number) {
  const { doc, project, format, signal } = input
  const { width, height, fps } = format
  const pano = project.scene.panorama
  const panorama = pano ? await loadPanoramaPixels(doc, pano, input.sourceContext) : undefined
  const meshes = runtimeMeshes(project, input.runtime)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建分镜渲染画布')
  try {
    for (let i = 0; i < count; i++) {
      signal.throwIfAborted()
      track.check()
      const scene = sampleMotion(project, (i * 30) / fps)
      const camera = scene.cameras.find((c) => c.id === scene.activeCameraId)
      if (!camera) throw new Error('导出机位不存在')
      renderScene(ctx, {
        width,
        height,
        project: scene,
        basis: cameraBasis(camera),
        meshes,
        guides: false,
        overview: false,
        archive: doc.directorId !== undefined,
        ...(panorama ? { panorama } : {}),
      })
      const frame = new VideoFrame(canvas, {
        timestamp: time(i, fps),
        duration: time(i + 1, fps) - time(i, fps),
      })
      try {
        track.encoder.encode(frame, { keyFrame: i % fps === 0 })
      } finally {
        frame.close()
      }
      if (track.encoder.encodeQueueSize > 5) await track.encoder.flush()
      if (i % 3 === 0) {
        input.progress(Math.floor((i * 100) / count))
        await new Promise((resolve) => window.setTimeout(resolve, 0))
      }
    }
  } finally {
    canvas.width = canvas.height = 0
  }
}
export async function renderMovie(input: RenderOptions): Promise<Movie> {
  const { project, format, signal } = input
  const count = Math.ceil(((project.timeline ?? defaultTimeline).frames * format.fps) / 30)
  const config = await encoderConfig(format)
  signal.throwIfAborted()
  const track = avcTrack(format)
  try {
    track.encoder.configure(config)
    await drawFrames(input, track, count)
    await track.encoder.flush()
    signal.throwIfAborted()
    track.check()
    const blob = track.finish(count)
    return { ...format, project, count, blob, id: 'movie-' + crypto.randomUUID() }
  } finally {
    if (track.encoder.state !== 'closed') track.encoder.close()
  }
}
