import { useEffect, useRef, useState } from 'react'
import { decodeAudioArrayBuffer } from '../../ic-003/media-lab/browser-media.ts'
import { MAX_WAVEFORM_BYTES, peaksFromChannels } from '../../ic-003/media-lab/waveform.ts'

async function readPeaks(src: string, signal: AbortSignal) {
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

// 每个源独立挂载，解码已开始时也不能把旧结果写回。
export function usePeaks(src: string) {
  const [peaks, setPeaks] = useState<number[]>()
  useEffect(() => {
    const controller = new AbortController()
    void readPeaks(src, controller.signal).then(setPeaks, () => {
      if (!controller.signal.aborted) setPeaks([])
    })
    return () => controller.abort()
  }, [src])
  return peaks
}

function usePlaybackClock(element: HTMLMediaElement | null, end: number) {
  const [current, setCurrent] = useState(0)
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    if (!element) return
    let frame = 0
    function update() {
      if (!element) return
      if (!element.paused && end > 0 && element.currentTime >= end) {
        element.pause()
        element.currentTime = end
      }
      setCurrent(element.currentTime)
      setPlaying(!element.paused)
    }
    function tick() {
      update()
      if (!element?.paused) frame = requestAnimationFrame(tick)
    }
    function start() {
      cancelAnimationFrame(frame)
      tick()
    }
    element.addEventListener('play', start)
    const events = ['pause', 'timeupdate', 'seeked']
    for (const name of events) element.addEventListener(name, update)
    update()
    if (!element.paused) start()
    return () => {
      cancelAnimationFrame(frame)
      element.removeEventListener('play', start)
      for (const name of events) element.removeEventListener(name, update)
    }
  }, [element, end])
  return { current, playing }
}

// 部分同源预览只返回完整文件。浏览器此时可播放，但定位会静默跳回零秒。
async function localPreview(src: string, signal: AbortSignal) {
  const response = await fetch(src, { mode: 'same-origin', signal })
  if (!response.ok) throw new Error('媒体加载失败')
  const blob = await response.blob()
  signal.throwIfAborted()
  return URL.createObjectURL(blob)
}

function loadPreview(element: HTMLMediaElement, src: string, ready: (duration: number) => void) {
  const controller = new AbortController()
  let local: string | undefined
  const failed = () => {
    if (!controller.signal.aborted) ready(0)
  }
  function loaded() {
    const { duration, seekable } = element
    if (!Number.isFinite(duration) || duration <= 0) return failed()
    if (seekable.length && seekable.end(seekable.length - 1) > 0) return ready(duration)
    if (local) return failed()
    void localPreview(src, controller.signal).then((url) => {
      if (controller.signal.aborted) {
        URL.revokeObjectURL(url)
        return
      }
      local = url
      element.src = url
    }, failed)
  }
  element.addEventListener('loadedmetadata', loaded)
  element.addEventListener('error', failed)
  element.src = src
  return () => {
    controller.abort()
    element.removeEventListener('loadedmetadata', loaded)
    element.removeEventListener('error', failed)
    element.pause()
    element.removeAttribute('src')
    element.load()
    if (local) URL.revokeObjectURL(local)
  }
}

export function useMediaPreview(src: string, busy: boolean) {
  const [element, attach] = useState<HTMLMediaElement | null>(null)
  const [duration, setDuration] = useState(0)
  const [range, setRange] = useState({ start: 0, end: 0 })
  const [failure, setFailure] = useState('')
  const clock = usePlaybackClock(element, range.end)
  const attempt = useRef(0)
  useEffect(() => {
    if (!element) return
    return loadPreview(element, src, (total) => {
      setDuration(total)
      setRange({ start: 0, end: total })
      setFailure(total ? '' : '无法加载此媒体，请检查文件或访问权限。')
    })
  }, [src, element])
  useEffect(() => {
    if (busy) element?.pause()
  }, [busy, element])
  function seek(time: number) {
    if (!element || busy) return
    attempt.current++
    element.pause()
    element.currentTime = time
  }
  function toggle() {
    if (!element || busy) return
    if (!element.paused) return element.pause()
    if (element.currentTime < range.start || element.currentTime >= range.end) seek(range.start)
    setFailure('')
    const id = ++attempt.current
    void element.play().catch((reason: unknown) => {
      if (reason instanceof DOMException && reason.name === 'AbortError') return
      if (id === attempt.current && element.isConnected && !element.error)
        setFailure('播放失败，请重试或检查浏览器支持。')
    })
  }
  return { ...clock, attach, range, setRange, duration, failure, seek, toggle, pause: () => element?.pause() }
}
