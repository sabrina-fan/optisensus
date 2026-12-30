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

export type HistoryDownload = { row: HistoryItem; file: HistoryOutput }
type BatchDownload = { files: HistoryDownload[]; onSent: (item: HistoryDownload) => void }
type Command = { action: HistoryAction; rows: HistoryItem[] } | HistoryDownload | BatchDownload

function batchCounts(files: HistoryDownload[], sent: number) {
  return '已发起下载 ' + sent + ' 项，未完成 ' + (files.length - sent) + ' 项。'
}

function batchMessage(command: HistoryDownload | BatchDownload, sent: number) {
  if ('row' in command) return '已开始下载。'
  const { files } = command
  const remaining = files.length - sent
  const counts = batchCounts(files, sent)
  return remaining ? counts + '下载已停止，未完成项仍处于选中状态。' : counts + '请在浏览器下载列表中确认。'
}

// Chromium 快速连续下载 12 件时实收仅 10 件。逐件留出间隔，在下一次鉴权之前等待。
function nextDownload(signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    }, 150)
    function cancel() {
      window.clearTimeout(timer)
      reject(signal.reason)
    }
    signal.addEventListener('abort', cancel, { once: true })
  })
}

async function transfer(
  scope: HistoryScope,
  command: HistoryDownload | BatchDownload,
  signal: AbortSignal,
  progress: (sent: number) => void,
) {
  if ('row' in command) {
    await downloadHistory(scope, command.row, command.file, signal)
    return
  }
  let sent = 0
  for (const entry of command.files) {
    if (sent) await nextDownload(signal)
    signal.throwIfAborted()
    await downloadHistory(scope, entry.row, entry.file, signal)
    signal.throwIfAborted()
    command.onSent(entry)
    progress(++sent)
  }
}

function useCommands(scope: HistoryScope, state: ReturnType<typeof usePage>) {
  const { current, location, move, refresh, load, channel, active, set, key } = state
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  function failure(error: unknown, command: Command, sent: number) {
    if (denied(error)) return set({ key, denied: true })
    const batch = 'files' in command
    if (error instanceof HistoryFailure && error.status === 409) {
      const counts = batch ? batchCounts(command.files, sent) : ''
      return load(counts + conflictMessage(error))
    }
    if ('action' in command) return load(conflictMessage(error))
    const feedback = batch ? batchMessage(command, sent) : '下载失败，请核对文件与授权后重试。'
    set({ ...current, key, feedback })
  }
  async function run(command: Command) {
    let sent = 0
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
        const progress = (count: number) => {
          sent = count
          set({ ...current, feedback: '已发起下载 ' + count + ' 项，继续核对下一项…' })
        }
        await transfer(scope, command, signal, progress)
        signal.throwIfAborted()
        const feedback = batchMessage(command, sent)
        set({ ...current, feedback })
      }
    } catch (error) {
      if (!signal.aborted) failure(error, command, sent)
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
