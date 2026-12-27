'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import {
  deriveCanvasMedia,
  isCanvasDeriveInput,
  type CanvasDeriveInput,
  type CanvasProject,
} from '../../../lib/canvas-archive-client.ts'
import type { CanvasWorkspaceController } from './use-canvas-workspace.ts'

export type DeriveSource = { id: string; kind: 'audio' | 'video'; title: string; src: string }
type Choice = Pick<CanvasDeriveInput, 'operation' | 'startMs' | 'endMs'>
type Options = { controller: CanvasWorkspaceController; dirty: boolean }

function hasDraft({ controller, dirty }: Options, canvas: CanvasProject) {
  const { editor } = controller
  return (
    dirty ||
    editor.nameDraft !== canvas.name ||
    editor.backgroundDraft !== canvas.document.backgroundMode ||
    editor.viewportKDraft !== String(canvas.document.viewport.k)
  )
}

function blocked(options: Options) {
  const { canWrite, collection } = options.controller
  if (!canWrite) return '画布只读'
  const { canvas, selectedId, detailLoading, listLoading } = collection
  if (
    !canvas ||
    selectedId !== canvas.id ||
    detailLoading ||
    listLoading ||
    canvas.status !== 'active' ||
    canvas.deletedAt !== null
  )
    return '请等待画布打开'
  return hasDraft(options, canvas) ? '请先保存画布修改' : ''
}

function request(canvas: CanvasProject, source: DeriveSource, value: Choice): CanvasDeriveInput {
  const { operation, startMs, endMs } = value
  const base = {
    operation,
    sourceNodeId: source.id,
    expectedVersion: canvas.version,
    requestId: crypto.randomUUID(),
  }
  if (operation === 'audio-extract') return base
  if (startMs === undefined || endMs === undefined) throw new Error('invalid range')
  return { ...base, startMs, endMs }
}

const storageError = '无法核对上次媒体操作，请检查浏览器会话存储。'
function readPending(key: string) {
  const raw = sessionStorage.getItem(key)
  if (raw === null) return
  const input: unknown = JSON.parse(raw)
  if (!isCanvasDeriveInput(input)) throw new Error('invalid request')
  return input
}

function useDeriveSession(canvas: CanvasProject | null, workspace: string, reason: string) {
  const key = JSON.stringify(['ic-media-derive', workspace, canvas?.id])
  const [pending, setPending] = useState<CanvasDeriveInput>()
  const [source, setSource] = useState<DeriveSource>()
  const [error, setError] = useState('')
  const lifetime = useRef({ active: false })
  useLayoutEffect(() => {
    const current = { active: true }
    lifetime.current = current
    setSource(undefined)
    setError('')
    try {
      setPending(canvas && !reason ? readPending(key) : undefined)
    } catch {
      setPending(undefined)
      setError(storageError)
    }
    return () => {
      current.active = false
    }
  }, [key, canvas, reason])
  return { key, pending, setPending, source, setSource, error, setError, lifetime }
}

type Session = ReturnType<typeof useDeriveSession>
type Result = Awaited<ReturnType<typeof deriveCanvasMedia>>

function finish(
  controller: CanvasWorkspaceController,
  session: Session,
  result: Result,
  canvas: CanvasProject,
) {
  const { collection } = controller
  if (!result.ok) {
    session.setError(result.error.message)
    collection.setActionState({ state: 'error', message: result.error.message })
    return
  }
  session.setSource(undefined)
  if (result.value.status === 'pending') {
    collection.setActionState({ state: 'idle', message: '媒体正在处理，请使用原请求恢复。' })
    return
  }
  const next = result.value.canvas
  if (next.version > canvas.version) {
    collection.applyCanvas(next)
    collection.mergeSummary(next)
  }
  collection.setActionState({ state: 'success', message: '已生成媒体节点和来源连线，原片已保留。' })
}

function unresolved(result: Result, resuming: boolean) {
  if (result.ok) return result.value.status === 'pending'
  const { status } = result.error
  if (resuming && (status === 401 || status === 403)) return true
  return status < 400 || status >= 500 || status === 408 || status === 429
}

function saveRequest(key: string, input: CanvasDeriveInput) {
  const saved = readPending(key)
  const body = JSON.stringify(input)
  if (saved && JSON.stringify(saved) !== body) throw new Error('request changed')
  sessionStorage.setItem(key, body)
}

function useSubmission(controller: CanvasWorkspaceController, session: Session, disabled: boolean) {
  const { canvas, workspaceId } = controller.collection
  const { key, lifetime } = session
  const sending = useRef(false)
  async function send(input: CanvasDeriveInput) {
    if (!canvas || disabled || sending.current) return
    const token = lifetime.current
    sending.current = true
    controller.setDeriving(true)
    session.setError('')
    try {
      saveRequest(key, input)
      const result = await deriveCanvasMedia(workspaceId, canvas.id, input)
      if (!token.active) return
      const keep = unresolved(result, Boolean(session.pending))
      if (!keep) sessionStorage.removeItem(key)
      session.setPending(keep ? input : undefined)
      if (keep) session.setSource(undefined)
      finish(controller, session, result, canvas)
    } catch {
      if (token.active) session.setError(storageError)
    } finally {
      sending.current = false
      controller.setDeriving(false)
    }
  }

  return { sending, send }
}

export function useCanvasDerive(options: Options) {
  const { controller } = options
  const { canvas, workspaceId } = controller.collection
  const reason = blocked(options)
  const session = useDeriveSession(canvas, workspaceId, reason)
  const { source, pending } = session
  const disabled = Boolean(reason) || controller.busy !== null || session.error === storageError

  const { sending, send } = useSubmission(controller, session, disabled)
  function apply(value: Choice) {
    if (!canvas || !source || disabled || pending) return
    if ((source.kind === 'audio') !== (value.operation === 'audio-trim')) return
    try {
      const input = request(canvas, source, value)
      if (!isCanvasDeriveInput(input)) throw new Error('invalid input')
      void send(input)
    } catch {
      session.setError('请检查剪辑区间或浏览器是否支持安全请求。')
    }
  }
  function open(target: DeriveSource) {
    if (disabled || pending) return
    document
      .querySelectorAll<HTMLMediaElement>('[data-testid="board"] video,[data-testid="board"] audio')
      .forEach((m) => m.pause())
    session.setError('')
    session.setSource(target)
  }
  return {
    open,
    apply,
    source,
    reason,
    disabled,
    error: session.error,
    pending,
    resume: () => {
      if (pending) void send(pending)
    },
    close: () => {
      if (!sending.current) session.setSource(undefined)
    },
  }
}
