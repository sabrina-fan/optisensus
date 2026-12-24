'use client'

import { useEffect, useState } from 'react'
import { captureCanvasFrame } from '../../../lib/canvas-archive-client.ts'
import type {
  CanvasFrameCapture,
  CanvasFrameCaptureInput,
  CanvasFramePosition,
  CanvasProject,
} from '../../../lib/canvas-archive-types.ts'
import type { ActionState, BusyState } from './canvas-archive-model.ts'

type FrameCaptureStatus = {
  state: 'idle' | 'loading' | 'success' | 'error'
  message: string
  code?: string
  result?: CanvasFrameCapture
}

const FRAME_LABEL: Readonly<Record<CanvasFramePosition, string>> = {
  first: '首帧',
  last: '尾帧',
  current: '当前帧',
}

type FrameOptions = {
  workspaceId: string
  canvas: CanvasProject | null
  canWrite: boolean
  busy: BusyState
  setBusy: (value: BusyState) => void
  applyCanvas: (project: CanvasProject) => void
  mergeSummary: (project: CanvasProject) => void
  setActionState: (state: ActionState) => void
}

function parseCurrentTime(draft: string): number | undefined {
  const trimmed = draft.trim()
  if (trimmed.length === 0) return undefined
  const value = Number(trimmed)
  return Number.isFinite(value) && value >= 0 ? value : undefined
}

function successMessage(frame: CanvasFrameCapture): string {
  return `已生成${FRAME_LABEL[frame.position]} PNG 节点 ${frame.nodeId}（帧 ${frame.frameIndex} · ${frame.timeSeconds} 秒 · ${frame.width}×${frame.height}）`
}

type PreparedFrame =
  | { ok: true; input: CanvasFrameCaptureInput }
  | { ok: false; message: string; code: string }

function prepareFrameInput(
  canvas: CanvasProject,
  sourceNodeId: string,
  position: CanvasFramePosition,
  timeDraft: string,
): PreparedFrame {
  if (sourceNodeId.length === 0) {
    return { ok: false, message: '请选择来源视频节点', code: 'CANVAS_FRAME_SOURCE_MISSING' }
  }
  if (position !== 'current') {
    return {
      ok: true,
      input: { expectedVersion: canvas.version, sourceNodeId, frame: position },
    }
  }
  const currentTime = parseCurrentTime(timeDraft)
  if (currentTime === undefined) {
    return { ok: false, message: '播放时间必须是有限非负数字', code: 'CANVAS_FRAME_TIME_INVALID' }
  }
  return {
    ok: true,
    input: { expectedVersion: canvas.version, sourceNodeId, frame: position, currentTime },
  }
}

function useFrameForm(canvas: CanvasProject | null) {
  const [sourceNodeId, setSourceNodeId] = useState('')
  const [position, setPosition] = useState<CanvasFramePosition>('current')
  const [timeDraft, setTimeDraft] = useState('0.750')
  const [status, setStatus] = useState<FrameCaptureStatus>({ state: 'idle', message: '' })

  useEffect(() => {
    const videos = canvas?.document.nodes.filter((node) => node.type === 'video') ?? []
    setSourceNodeId((current) => {
      if (videos.some((node) => node.id === current)) return current
      return videos[0]?.id ?? ''
    })
  }, [canvas?.id, canvas?.document.nodes])

  return {
    sourceNodeId,
    setSourceNodeId,
    position,
    setPosition,
    timeDraft,
    setTimeDraft,
    status,
    setStatus,
  }
}

export function useCanvasFrame(options: FrameOptions) {
  const { workspaceId, canvas, canWrite, busy, setBusy, applyCanvas, mergeSummary, setActionState } = options
  const form = useFrameForm(canvas)

  function reject(message: string, code: string): void {
    form.setStatus({ state: 'error', message, code })
    setActionState({ state: 'error', message })
  }

  async function handleCapture(): Promise<void> {
    if (!canvas || !canWrite || busy !== null) return
    const prepared = prepareFrameInput(canvas, form.sourceNodeId, form.position, form.timeDraft)
    if (!prepared.ok) {
      reject(prepared.message, prepared.code)
      return
    }
    setBusy('frame')
    form.setStatus({ state: 'loading', message: `正在生成${FRAME_LABEL[form.position]} PNG 节点…` })
    try {
      const result = await captureCanvasFrame(workspaceId, canvas.id, prepared.input)
      if (!result.ok) {
        reject(result.error.message, result.error.code)
        return
      }
      const { canvas: nextCanvas, frame } = result.value
      applyCanvas(nextCanvas)
      mergeSummary(nextCanvas)
      const message = successMessage(frame)
      form.setStatus({ state: 'success', message, result: frame })
      setActionState({ state: 'success', message })
    } finally {
      setBusy(null)
    }
  }

  return {
    sourceNodeId: form.sourceNodeId,
    setSourceNodeId: form.setSourceNodeId,
    position: form.position,
    setPosition: form.setPosition,
    timeDraft: form.timeDraft,
    setTimeDraft: form.setTimeDraft,
    status: form.status,
    handleCapture,
  }
}

export type CanvasFrame = ReturnType<typeof useCanvasFrame>
