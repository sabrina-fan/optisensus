'use client'

import { useCallback, useState } from 'react'
import { detectBeepOffsetMs } from './audio-analysis.ts'
import { decodeAudioUrl } from './browser-media.ts'
import { FIXTURES } from './document.ts'

export type OffsetMeasureState = {
  state: 'idle' | 'loading' | 'ok' | 'error'
  text: string
  offsetMs: number | null
  offsetsMs: number[]
}

const INITIAL_MEASURE: OffsetMeasureState = {
  state: 'idle',
  text: '点击按钮，本地解码合成视频音轨并测量三处提示音峰值偏移',
  offsetMs: null,
  offsetsMs: [],
}

export function useTimingMeasure() {
  const [measure, setMeasure] = useState<OffsetMeasureState>(INITIAL_MEASURE)
  const run = useCallback(async () => {
    setMeasure({
      state: 'loading',
      text: '正在本地解码合成视频音轨并检测峰值…',
      offsetMs: null,
      offsetsMs: [],
    })
    try {
      const buffer = await decodeAudioUrl(FIXTURES.video)
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, index) =>
        buffer.getChannelData(index),
      )
      const result = detectBeepOffsetMs(channels, buffer.sampleRate, [0.25, 0.75, 1.25])
      const sign = result.offsetMs > 0 ? '+' : ''
      setMeasure({
        state: 'ok',
        text: `测得音画偏移：${sign}${result.offsetMs.toFixed(2)} ms（基准峰 0.25/0.75/1.25 s 中位数；各峰 ${result.offsetsMs
          .map((value) => `${value.toFixed(2)} ms`)
          .join(' / ')}）`,
        offsetMs: result.offsetMs,
        offsetsMs: result.offsetsMs,
      })
    } catch (error) {
      setMeasure({
        state: 'error',
        text: `测量失败：${error instanceof Error ? error.message : String(error)}`,
        offsetMs: null,
        offsetsMs: [],
      })
    }
  }, [])
  return { measure, run }
}
