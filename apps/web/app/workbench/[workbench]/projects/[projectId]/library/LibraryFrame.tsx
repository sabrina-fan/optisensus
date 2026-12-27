'use client'

import { useEffect, useRef, useState } from 'react'
import {
  listStudioAssets,
  studioSourceVideoUrl,
  type StudioAsset,
  type StudioAssetVersion,
} from '../../../../../../lib/frame-studio-api.ts'
import type { LibraryItem } from '../../../../../../lib/library-types.ts'
import { readBoundedStream } from '../../../../../../lib/proxy-body.ts'
import styles from './frame.module.css'

const limit = 512 * 1024

type Source = { base: string; version: StudioAssetVersion; deny: () => void }

function versionKey(path: string, file: string, sha256: string, size: number) {
  return JSON.stringify([path, file, sha256, size])
}

function videoIndex(assets: readonly StudioAsset[], base: string, deny: () => void) {
  const versions = new Map<string, Source | null>()
  for (const { name, status, currentVersion: v } of assets) {
    if (!v) continue
    const key = versionKey(name, v.fileName, v.sha256, v.byteSize)
    const active =
      status === 'active' && ['video/webm', 'video/mp4', 'video/quicktime'].includes(v.contentType)
    versions.set(key, active && !versions.has(key) ? { base, version: v, deny } : null)
  }
  return versions
}

export function useVideoVersions(base: string, items: readonly LibraryItem[]) {
  const [index, setIndex] = useState<{
    items: readonly LibraryItem[]
    versions: ReturnType<typeof videoIndex>
  }>()
  useEffect(() => {
    if (!items.some((item) => item.kind === 'video' && !item.corrupt)) return
    let active = true
    function deny() {
      if (active) setIndex({ items, versions: new Map() })
    }
    void listStudioAssets(base).then((result) => {
      if (!active) return
      if (!result.ok) return deny()
      setIndex({ items, versions: videoIndex(result.data, base, deny) })
    })
    return () => {
      active = false
    }
  }, [base, items])
  return index?.items === items ? index.versions : undefined
}

async function prefix({ base, version: v, deny }: Source, signal: AbortSignal) {
  const length = Math.min(limit, v.byteSize)
  const response = await fetch(studioSourceVideoUrl(base, v.versionId), {
    headers: { Range: 'bytes=0-' + (length - 1) },
    signal,
    cache: 'no-store',
    redirect: 'error',
    mode: 'same-origin',
    referrerPolicy: 'no-referrer',
  })
  if (
    response.status !== 206 ||
    response.headers.get('content-range') !== 'bytes 0-' + (length - 1) + '/' + v.byteSize ||
    response.headers.get('content-type') !== v.contentType
  ) {
    if (response.status === 401 || response.status === 403) deny()
    await response.body?.cancel()
    return
  }
  const result = await readBoundedStream(response.body, length)
  if (!result.ok || result.bytes.length !== length) return
  return new Blob([new Uint8Array(result.bytes)], { type: v.contentType })
}

async function draw(canvas: HTMLCanvasElement, blob: Blob, signal: AbortSignal) {
  signal.throwIfAborted()
  const video = document.createElement('video')
  const url = URL.createObjectURL(blob)
  try {
    await new Promise<void>((resolve, reject) => {
      video.muted = true
      video.playsInline = true
      video.requestVideoFrameCallback(() => resolve())
      video.onerror = () => reject(new Error('decode'))
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      video.src = url
    })
    signal.throwIfAborted()
    const scale = Math.min(256 / video.videoWidth, 144 / video.videoHeight)
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('canvas')
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}

async function preview(source: Source, canvas: HTMLCanvasElement, signal: AbortSignal) {
  const blob = await prefix(source, signal)
  if (!blob) return '预览不可用'
  try {
    await draw(canvas, blob, signal)
    return ''
  } catch {
    if (signal.aborted || source.version.byteSize > limit) return '未取得首帧'
    return '浏览器无法解码，请检查文件或编码'
  }
}

function Frame({ source, name }: { source: Source; name: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [message, setMessage] = useState('等待预览')
  useEffect(() => {
    const canvas = ref.current!
    let request: AbortController | undefined
    function clear() {
      request?.abort()
      request = undefined
      canvas.width = 0
      setMessage('等待预览')
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return clear()
      if (request) return
      request = new AbortController()
      const { signal } = request
      setMessage('读取首帧…')
      void preview(source, canvas, AbortSignal.any([signal, AbortSignal.timeout(10000)]))
        .catch(() => '预览不可用')
        .then((result) => {
          if (!signal.aborted) setMessage(result)
        })
    })
    observer.observe(canvas.parentElement!)
    return () => {
      observer.disconnect()
      clear()
    }
  }, [source])
  return (
    <div className={styles.frame}>
      <canvas hidden={!!message} role="img" aria-label={name + ' 首帧'} ref={ref} />
      {message}
    </div>
  )
}

export function LibraryFrame({
  item,
  assets,
}: {
  item: LibraryItem
  assets: ReturnType<typeof useVideoVersions>
}) {
  if (item.corrupt || item.kind !== 'video') return null
  const source = assets?.get(versionKey(item.relativePath, item.fileName, item.sha256, item.size))
  if (!source) return <span className={styles.frame}>{assets ? '预览不可用' : '核对版本…'}</span>
  return <Frame key={source.version.versionId} name={item.fileName} source={source} />
}
