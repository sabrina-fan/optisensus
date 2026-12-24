import { encodePcm16Wav } from './wav.ts'

type AudioContextCtor = new (contextOptions?: AudioContextOptions) => AudioContext

function audioContextCtor(): AudioContextCtor {
  const holder = window as unknown as {
    AudioContext?: AudioContextCtor
    webkitAudioContext?: AudioContextCtor
  }
  const ctor = holder.AudioContext ?? holder.webkitAudioContext
  if (!ctor) throw new Error('当前浏览器不支持音频解码')
  return ctor
}

export async function decodeAudioArrayBuffer(data: ArrayBuffer): Promise<AudioBuffer> {
  const context = new (audioContextCtor())()
  try {
    return await context.decodeAudioData(data.slice(0))
  } finally {
    void context.close().catch(() => undefined)
  }
}

export async function decodeAudioUrl(url: string): Promise<AudioBuffer> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`音频加载失败：HTTP ${response.status}`)
  return decodeAudioArrayBuffer(await response.arrayBuffer())
}

export function audioBufferToMonoWav(buffer: AudioBuffer): ArrayBuffer {
  const frames = buffer.length
  const mixed = new Float32Array(frames)
  const channelCount = Math.max(1, buffer.numberOfChannels)
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel)
    for (let index = 0; index < frames; index += 1) {
      mixed[index] = (mixed[index] ?? 0) + (data[index] ?? 0) / channelCount
    }
  }
  return encodePcm16Wav(mixed, buffer.sampleRate)
}

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('当前环境不支持 SHA-256 摘要')
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function waitForMediaEvent(element: HTMLMediaElement, event: string, timeoutMs = 5000): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = (): void => {
      clearTimeout(timer)
      element.removeEventListener(event, onEvent)
      element.removeEventListener('error', onError)
    }
    const onEvent = (): void => {
      cleanup()
      resolve()
    }
    const onError = (): void => {
      cleanup()
      reject(new Error('媒体定位失败'))
    }
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error('媒体定位超时'))
    }, timeoutMs)
    element.addEventListener(event, onEvent, { once: true })
    element.addEventListener('error', onError, { once: true })
  })
}

export async function seekVideoTo(video: HTMLVideoElement, time: number): Promise<void> {
  const target = Math.max(0, time)
  if (Math.abs(video.currentTime - target) < 0.0005 && video.readyState >= 2) return
  const wait = waitForMediaEvent(video, 'seeked')
  video.currentTime = target
  await wait
}
