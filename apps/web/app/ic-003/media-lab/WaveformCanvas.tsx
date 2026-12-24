'use client'

import { useEffect, useRef } from 'react'

type WaveformCanvasProps = {
  peaks: readonly number[] | null | undefined
  progressPct: number
  rangePct?: readonly [number, number]
  className?: string | undefined
  testId?: string | undefined
}

const canvasWidth = 640
const canvasHeight = 144

function roundedBar(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const radius = width / 2
  context.beginPath()
  if (typeof context.roundRect === 'function') {
    context.roundRect(x, y, width, height, radius)
  } else {
    context.rect(x, y, width, height)
  }
  context.fill()
}

function drawPeaks(
  context: CanvasRenderingContext2D,
  peaks: readonly number[],
  progressPct: number,
  rangePct: readonly [number, number] | undefined,
): void {
  const step = canvasWidth / peaks.length
  const barWidth = Math.max(2, Math.min(5, step * 0.56))
  const maxHeight = canvasHeight - 12
  for (let index = 0; index < peaks.length; index += 1) {
    const pct = ((index + 0.5) / peaks.length) * 100
    const inRange = rangePct === undefined || (pct >= rangePct[0] && pct <= rangePct[1])
    context.fillStyle = !inRange ? '#cbd5e1' : pct <= progressPct ? '#1f62c7' : '#8aa4be'
    const height = Math.max(4, (peaks[index] ?? 0) * maxHeight)
    const x = index * step + (step - barWidth) / 2
    roundedBar(context, x, (canvasHeight - height) / 2, barWidth, height)
  }
}

export function WaveformCanvas({ peaks, progressPct, rangePct, className, testId }: WaveformCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return
    context.clearRect(0, 0, canvas.width, canvas.height)
    if (Array.isArray(peaks)) {
      drawPeaks(context, peaks, progressPct, rangePct)
      return
    }
    context.fillStyle = '#cbd5e1'
    roundedBar(context, 0, canvasHeight / 2 - 3, canvasWidth, 6)
  }, [peaks, progressPct, rangePct])

  return (
    <canvas
      ref={canvasRef}
      width={canvasWidth}
      height={canvasHeight}
      className={className}
      data-testid={testId}
    />
  )
}
