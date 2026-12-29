import { confirmVideo, parseVideoQuote } from '../../../lib/video-price.ts'
import { turnPayload, type Reasoning } from './reasoning.ts'
import { checkedSource, type Checked } from './hypit-check.ts'
import { useCallback, useEffect, useState, useRef } from 'react'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import { asRecord } from '../../../lib/identity-client.ts'
import { mediaCommand, runAssistant } from './assistant-api.ts'
import { useClientActionLifecycle } from '../../../lib/client-action-lifecycle.ts'

import type { AssistantToolResult } from './assistant-types.ts'

export type Data = Record<string, unknown>
export type MediaTurn = {
  analysis?: { key: string; projectId: string }
  question: string
  reply: string
  tool?: AssistantToolResult
  canvasVersion: number
}
type History = { turnKey: string; turns: MediaTurn[] }
type Decision = { action: 'confirm' | 'reject'; body: Data }
type Props = {
  workspaceId: string
  canvasId: string
  grantId: string
  profile: ModelCapability
  onMutated: () => void
  refresh: () => void
}
type Cursor = {
  key: string
  checked?: Checked | undefined
  decision?: Decision | undefined
  previousTurnKey?: string | undefined
  submitting?: boolean
}

function isDecision(action: unknown) {
  return action === 'confirm' || action === 'reject'
}
function cursorOf(name: string): Cursor | undefined {
  try {
    const data = asRecord(JSON.parse(sessionStorage.getItem(name) ?? 'null'))
    if (typeof data?.key !== 'string') return
    if (data.decision !== undefined) {
      const decision = asRecord(data.decision)
      if (!decision || !isDecision(decision.action)) return
      if (asRecord(decision.body)?.turnKey !== data.key) return
    }
    return data as Cursor
  } catch {
    return
  }
}

function historyOf(record: Data): History | undefined {
  if (typeof record.turnKey !== 'string' || !Array.isArray(record.turns)) return
  const turns: MediaTurn[] = []
  for (const value of record.turns) {
    const item = asRecord(value)
    if (
      !item ||
      typeof item.question !== 'string' ||
      typeof item.reply !== 'string' ||
      typeof item.canvasVersion !== 'number'
    )
      return
    turns.push(item as MediaTurn)
  }
  if (turns.length) return { turnKey: record.turnKey, turns }
  return undefined
}

function awaiting(data: History) {
  return asRecord(data.turns.at(-1)?.tool?.result)?.status === 'awaiting_confirmation'
}
function useReceipt(input: Props) {
  const { workspaceId, canvasId, grantId, profile } = input
  const { profileKey, configVersion } = profile
  const storage = 'ica-media:' + JSON.stringify([workspaceId, canvasId, grantId, profileKey, configVersion])
  const [history, setHistory] = useState<History>()
  const [cursor, setCursor] = useState<Cursor>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const live = useRef(true)
  const remember = useCallback(
    (value: Cursor) => {
      sessionStorage.setItem(storage, JSON.stringify(value))
      setCursor(value)
    },
    [storage],
  )
  const restore = useCallback(
    async (pointer: Cursor, signal?: AbortSignal) => {
      const response = await mediaCommand(
        workspaceId,
        canvasId,
        'history',
        {
          turnKey: pointer.key,
          grantId,
          profileKey,
        },
        signal,
      )
      if (!live.current || signal?.aborted) return
      if (!response.ok && response.error.code === 'ASSISTANT_CHANGE_STALE') {
        setCursor(undefined)
        setHistory(undefined)
        setError('画布版本已变化。旧记录已隔离，请重新提问。')
        return
      }
      const data = response.ok ? historyOf(response.value) : undefined
      if (!data) {
        setError(
          pointer.submitting
            ? '本轮回执暂不可用。可重新输入原问题，按原请求键重试。'
            : '无法读取本轮记录，请检查授权或刷新页面。',
        )
        return
      }
      const pending = awaiting(data)
      const checked = checkedSource(pointer.key, pointer.decision?.body ?? pointer.checked, data.turns.at(-1))
      remember(pending ? { key: pointer.key, decision: pointer.decision } : { key: pointer.key, checked })
      setHistory(data)
      setError('')
    },
    [workspaceId, canvasId, grantId, profileKey, remember],
  )
  useEffect(() => {
    live.current = true
    const controller = new AbortController()
    const stored = cursorOf(storage)
    setCursor(stored)
    if (stored)
      void restore(stored, controller.signal).finally(() => {
        if (live.current) setBusy(false)
      })
    else setBusy(false)
    return () => {
      live.current = false
      controller.abort()
    }
  }, [storage, restore])
  return { history, cursor, error, busy, setBusy, setError, remember, restore, live }
}

export function useMediaChat(input: Props) {
  const state = useReceipt(input)
  const { workspaceId, canvasId, grantId, profile } = input
  const [reasoning, setReasoning] = useState<Reasoning>('profile')
  const [message, setMessage] = useState('')
  const [selectedNodeIds, setSelected] = useState<string[]>([])
  const { cursor, history, remember, restore, setError } = state
  const last = history?.turns.at(-1)
  const pending = asRecord(last?.tool?.result)?.status === 'awaiting_confirmation'
  const scope = JSON.stringify([workspaceId, canvasId, grantId, profile.profileKey, profile.configVersion])
  const task = useTask(scope, state.busy, setError)
  async function ask(signal: AbortSignal) {
    if (pending || !message.trim()) return
    const pointer = cursor?.submitting
      ? cursor
      : { key: crypto.randomUUID(), previousTurnKey: history?.turnKey, submitting: true }
    const payload = turnPayload(profile, grantId, message.trim(), selectedNodeIds, {
      previousTurnKey: pointer.previousTurnKey,
      reasoning,
    })
    if (payload instanceof Error) return setError(payload.message)
    remember(pointer)
    const reply = await runAssistant(
      workspaceId,
      canvasId,
      { ...payload, idempotencyKey: pointer.key },
      signal,
    )
    if (signal.aborted) return
    if (!reply.ok) {
      setError(reply.error.message + '。可用相同内容重试原轮。')
      return
    }
    setSelected([])
    setMessage('')
    await restore(pointer, signal)
    if (signal.aborted) return
    input.onMutated()
  }
  const decide = mediaDecision(input, state, pending)
  return {
    reasoning,
    setReasoning,
    message,
    setMessage,
    selectedNodeIds,
    history,
    last,
    cursor,
    pending,
    unavailable: !!cursor && !cursor.submitting && !history,
    error: state.error,
    running: state.busy || task.busy,
    toggle: (id: string) =>
      setSelected((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id])),
    run: () => void task.perform(ask),
    decide: (decision: Decision) => void task.perform((signal) => decide(decision, signal)),
  }
}
function useTask(scope: string, blocked: boolean, setError: (message: string) => void) {
  const action = useClientActionLifecycle<string, 'media', string>(scope)
  async function perform(task: (signal: AbortSignal) => Promise<void>) {
    if (blocked) return
    await action.run({
      activity: 'media',
      execute: task,
      onStart: () => setError(''),
      failureOf: () => '无法保存或读取本轮状态，请检查浏览器存储和连接。',
      onFailure: setError,
    })
  }
  return { busy: action.busy, perform }
}
function recoveryDecision(decision: Decision): Decision {
  const { confirmation, ...body } = decision.body
  if (!confirmation) return decision
  return { ...decision, body: { ...body, generationMode: 'recover' } }
}
async function videoDecision(
  { workspaceId, canvasId }: Props,
  decision: Decision,
  setError: (message: string) => void,
  signal: AbortSignal,
) {
  const preview = await mediaCommand(workspaceId, canvasId, 'confirm', decision.body, signal)
  if (signal.aborted) return
  if (!preview.ok) return setError(preview.error.message)
  try {
    const confirmation = await confirmVideo(
      parseVideoQuote(preview.value.quote),
      String(decision.body.profileKey),
    )
    if (signal.aborted) return
    return { ...decision, body: { ...decision.body, generationMode: 'execute', confirmation } }
  } catch (error) {
    return setError(error instanceof Error ? error.message : '无法确认费用')
  }
}

function resetDecision(error: { status: number; code?: string | undefined }, cursor: Cursor) {
  if (error.code === 'PRICE_CHANGED') return true
  return (
    !cursor.decision &&
    ([400, 403, 404, 412].includes(error.status) || error.code === 'ASSISTANT_CHANGE_STALE')
  )
}
function mediaDecision(input: Props, state: ReturnType<typeof useReceipt>, pending: boolean) {
  const { workspaceId, canvasId } = input
  const { cursor, remember, restore, setError } = state
  return async function decide(decision: Decision, signal: AbortSignal) {
    if (!pending || !cursor) return
    if (decision.body.generationMode === 'quote') {
      const confirmed = await videoDecision(input, decision, setError, signal)
      if (!confirmed || signal.aborted) return
      decision = confirmed
    }
    const pointer = { ...cursor, decision: recoveryDecision(decision) }
    remember(pointer)
    const response = await mediaCommand(workspaceId, canvasId, decision.action, decision.body, signal)
    if (signal.aborted) return
    if (!response.ok) {
      setError(
        response.error.status === 503
          ? '当前执行、许可或核价服务不可用，请稍后核对原单。'
          : response.error.message,
      )
      if (resetDecision(response.error, cursor)) remember({ key: cursor.key })
      return
    }
    if (response.value.status === 'pending') {
      setError(pendingMessage(response.value.result))
      return
    }
    await restore(pointer, signal)
    if (state.live.current && !signal.aborted) {
      input.onMutated()
      input.refresh()
    }
  }
}

function pendingMessage(value: unknown) {
  const result = asRecord(value)
  if (result?.action === 'tiles' || result?.action === 'cut')
    return '原单处理中，已完成 ' + String(result.completedJobs) + ' / ' + String(result.maxJobs) + ' 笔作业。'
  if (!Array.isArray(result?.orders)) return '操作已受理，等待处理完成。'
  const index = result.orders.length
  return '成功 ' + (index - 1) + ' 张，第 ' + index + ' 笔待核对。未确认成功前不会继续提交。'
}
