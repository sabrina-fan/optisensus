'use client'

import { useEffect, useState } from 'react'
import { createPixelBuffer, type PixelBuffer } from './panorama-render.ts'

export type SourceLoadState =
  | { path: string; status: 'loading' }
  | { path: string; status: 'ready'; buffer: PixelBuffer }
  | { path: string; status: 'error'; reason: string }

export function usePanoramaSource(path: string): SourceLoadState {
  const [state, setState] = useState<SourceLoadState>(() => ({ path, status: 'loading' }))

  useEffect(() => {
    let cancelled = false
    const image = new Image()
    image.onload = () => {
      if (cancelled) return
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      const context = canvas.getContext('2d')
      if (context === null) {
        setState({ path, status: 'error', reason: '无法创建本机图像画布' })
        return
      }
      context.drawImage(image, 0, 0)
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
      const buffer = createPixelBuffer(canvas.width, canvas.height)
      buffer.data.set(pixels.data)
      setState({ path, status: 'ready', buffer })
    }
    image.onerror = () => {
      if (!cancelled) setState({ path, status: 'error', reason: '无法加载本机合成图源' })
    }
    image.src = path
    return () => {
      cancelled = true
    }
  }, [path])

  return state.path === path ? state : { path, status: 'loading' }
}
