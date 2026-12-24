'use client'

import { useEffect, useState } from 'react'
import { decodeAudioArrayBuffer } from './browser-media.ts'
import {
  MAX_WAVEFORM_BYTES,
  activeWaveform,
  emptyWaveform,
  peaksFromChannels,
  waveformSourceKey,
  type WaveformState,
} from './waveform.ts'

type CachedWaveform = { peaks: number[]; duration: number }

const waveformCache = new Map<string, CachedWaveform>()
const pendingWaveforms = new Map<string, Promise<WaveformState>>()

function cacheWaveform(key: string, value: CachedWaveform): void {
  if (waveformCache.size >= 100) {
    const oldest = waveformCache.keys().next().value
    if (oldest !== undefined) waveformCache.delete(oldest)
  }
  waveformCache.set(key, value)
}

async function decodeWaveform(key: string, src: string, expectedBytes?: number): Promise<WaveformState> {
  if (expectedBytes !== undefined && expectedBytes > MAX_WAVEFORM_BYTES) {
    return { key, status: 'empty', peaks: null, duration: null }
  }
  try {
    const response = await fetch(src)
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const buffer = await response.arrayBuffer()
    if (buffer.byteLength > MAX_WAVEFORM_BYTES) {
      return { key, status: 'empty', peaks: null, duration: null }
    }
    const decoded = await decodeAudioArrayBuffer(buffer)
    const channels = Array.from({ length: decoded.numberOfChannels }, (_, index) =>
      decoded.getChannelData(index),
    )
    const peaks = peaksFromChannels(channels)
    const duration = decoded.duration
    cacheWaveform(key, { peaks, duration })
    return { key, status: 'ready', peaks, duration }
  } catch {
    return { key, status: 'error', peaks: null, duration: null }
  }
}

function loadWaveform(key: string, src: string, expectedBytes?: number): Promise<WaveformState> {
  const existing = pendingWaveforms.get(key)
  if (existing) return existing
  const task = decodeWaveform(key, src, expectedBytes).finally(() => {
    pendingWaveforms.delete(key)
  })
  pendingWaveforms.set(key, task)
  return task
}

export function useWaveform(src: string, storageKey: string, expectedBytes?: number): WaveformState {
  const key = waveformSourceKey(src, storageKey)
  const [state, setState] = useState<WaveformState>(() => {
    if (key.length === 0) return emptyWaveform('')
    if (expectedBytes !== undefined && expectedBytes > MAX_WAVEFORM_BYTES) {
      return { key, status: 'empty', peaks: null, duration: null }
    }
    const cached = waveformCache.get(key)
    return cached
      ? { key, status: 'ready', peaks: cached.peaks, duration: cached.duration }
      : emptyWaveform(key)
  })

  useEffect(() => {
    if (key.length === 0 || src.length === 0 || !src.startsWith('/')) {
      setState(emptyWaveform(key))
      return
    }
    if (expectedBytes !== undefined && expectedBytes > MAX_WAVEFORM_BYTES) {
      setState({ key, status: 'empty', peaks: null, duration: null })
      return
    }
    const cached = waveformCache.get(key)
    if (cached) {
      setState({ key, status: 'ready', peaks: cached.peaks, duration: cached.duration })
      return
    }
    let cancelled = false
    setState(emptyWaveform(key))
    void loadWaveform(key, src, expectedBytes).then((result) => {
      if (!cancelled) setState(result)
    })
    return () => {
      cancelled = true
    }
  }, [key, src, expectedBytes])

  return activeWaveform(state, key)
}
