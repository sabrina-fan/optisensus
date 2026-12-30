'use client'

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  changeHistory,
  downloadHistory,
  HistoryFailure,
  loadHistory,
  type HistoryPage,
  type HistoryAction,
  type HistoryItem,
  type HistoryOutput,
  type HistoryScope,
  type HistoryView,
} from './generation-history-client.ts'

type LocalTask = { status: string; invocationId?: string; invocation?: { invocationId: string } | null }
type Result = { key: string; page?: HistoryPage; denied?: boolean; feedback?: string }
type Location = { view: HistoryView; cursor: string | null }
const initial: Location = { view: 'normal', cursor: null }

// 完整回执优先，旧稿可只有顶层单号。两者冲突时不展示，也不把本地任务 ID 当作原单。
function original(task: LocalTask) {
  return task.invocation?.invocationId || task.invocationId
}

function owned(task: LocalTask, page: HistoryPage) {
  const id = original(task)
  if (!id) return true
  if (task.invocationId && task.invocationId !== id) return false
  return !page.foreign.has(id)
}

function denied(error: unknown) {
  return error instanceof HistoryFailure && [401, 403].includes(error.status)
}

function useWake(refresh: () => void, channelName: string) {
  const channel = useRef<BroadcastChannel | null>(null)
  useLayoutEffect(() => {
    if (!channelName) return
    const events = new AbortController()
    const options = { signal: events.signal }
    window.addEventListener('focus', refresh, options)
    window.addEventListener(
      'pageshow',
      (e) => {
        if (e.persisted) refresh()
      },
      options,
    )
    document.addEventListener(
      'visibilitychange',
      () => {
        if (!document.hidden) refresh()
      },
      options,
    )
    if (typeof BroadcastChannel !== 'undefined') {
      channel.current = new BroadcastChannel(channelName)
      channel.current.onmessage = refresh
    }
    return () => {
      events.abort()
      channel.current?.close()
      channel.current = null
    }
  }, [channelName, refresh])
  return channel
}

function usePage(scope: HistoryScope, signature: string) {
  const [location, move] = useState(initial)
  const [result, set] = useState<Result>()
  const active = useRef<AbortController | null>(null)
  const key = JSON.stringify([scope, signature, location])
  const current = result?.key === key ? result : undefined
  const load = useCallback(
    (feedback = '') => {
      active.current?.abort()
      const controller = new AbortController()
      active.current = controller
      const { signal } = controller
      set((last) => (last?.denied && last.key === key ? last : { key, feedback }))
      if (!scope.projectId) return
      const pairs = JSON.parse(signature) as [string | null, string][]
      const ids = pairs.flatMap(([id]) => (id ? [id] : []))
      void loadHistory(scope, location.view, location.cursor, ids, signal)
        .then((page) => {
          if (!signal.aborted) set({ key, page, feedback })
        })
        .catch((error: unknown) => {
          if (!signal.aborted)
            set({ key, denied: denied(error), feedback: '暂时无法核对生成历史，请刷新重试。' })
        })
    },
    [scope, key, signature, location],
  )
  const refresh = useCallback(() => load(), [load])
  const channel = useWake(
    refresh,
    scope.projectId
      ? JSON.stringify(['generation-history', scope.workspaceId, scope.projectId, scope.kind])
      : '',
  )
  useLayoutEffect(() => {
    refresh()
    return () => active.current?.abort()
  }, [refresh])
  useLayoutEffect(() => {
    move(initial)
  }, [scope])
  return { current, location, move, refresh, load, channel, active, set, key }
}

function conflictMessage(error: unknown) {
  return error instanceof HistoryFailure && error.status === 409
    ? '记录已变化，请核对后重新选择。'
    : '未能确认操作结果，请核对最新记录。'
}

function useCommands(scope: HistoryScope, state: ReturnType<typeof usePage>) {
  const { current, location, move, refresh, load, channel, active, set, key } = state
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  function failure(error: unknown, download: boolean) {
    if (denied(error)) set({ key, denied: true })
    else if (error instanceof HistoryFailure && error.status === 409) load(conflictMessage(error))
    else if (download) set({ ...current, key, feedback: '下载失败，请核对文件与授权后重试。' })
    else load(conflictMessage(error))
  }
  async function run(
    command: { action: HistoryAction; rows: HistoryItem[] } | { row: HistoryItem; file: HistoryOutput },
  ) {
    const signal = active.current?.signal
    if (!current || !signal || signal.aborted || lock.current) return
    lock.current = true
    setBusy(true)
    try {
      if ('action' in command) {
        await changeHistory(scope, command.action, command.rows, signal)
        signal.throwIfAborted()
        channel.current?.postMessage('refresh')
        load('记录已更新。')
      } else {
        await downloadHistory(scope, command.row, command.file, signal)
        signal.throwIfAborted()
        set({ ...current, feedback: '已开始下载。' })
      }
    } catch (error) {
      if (!signal.aborted) failure(error, 'file' in command)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return { current, busy, location, move, refresh, run }
}

export function useGenerationHistory<T extends LocalTask>(input: HistoryScope, tasks: T[], enabled = true) {
  const { accountId, workspaceId, kind } = input
  const projectId = enabled ? input.projectId : ''
  const scope = useMemo(
    () => ({ accountId, workspaceId, projectId, kind }),
    [accountId, workspaceId, projectId, kind],
  )
  const signature = JSON.stringify(tasks.map((task) => [original(task), task.status]))
  const state = usePage(scope, signature)
  const history = useCommands(scope, state)
  const page = history.current?.page
  const local = page ? tasks.filter((task) => owned(task, page)) : []
  const excluded = (task: LocalTask) => page?.excluded.has(original(task) ?? '')
  return {
    ...history,
    tasks: enabled ? local.filter((task) => !excluded(task)) : tasks,
    excludedTasks: local.filter(excluded),
  }
}

export type GenerationHistoryState = ReturnType<typeof useGenerationHistory>
