import { useState, type Dispatch, type SetStateAction } from 'react'
import {
  useClientActionLifecycle,
  type ClientActionController,
} from '../../../lib/client-action-lifecycle.ts'
import { BuildFailure, type Draft, type Run } from './hypit-run.ts'
import { transfer } from './hypit-transfer.ts'
import {
  hypitBase,
  hypitPath,
  prepare,
  recent,
  refresh,
  submit,
  cancel,
  type Context,
} from './hypit-build-client.ts'
export { canStart, type Context } from './hypit-build-client.ts'

type Selection = { draft: Draft; run?: Run; downloaded?: boolean }
type HypitActivity = 'prepare' | 'recent' | 'refresh' | 'submit' | 'cancel' | 'download'
type Failure = { message: string; retryDownload: boolean }
type HypitLifecycle = ClientActionController<HypitActivity, Failure>
type HypitRuntime = {
  readonly context: Context
  readonly base: string
  readonly lifecycle: HypitLifecycle
  readonly setSelection: Dispatch<SetStateAction<Selection | undefined>>
  readonly setRuns: Dispatch<SetStateAction<Run[] | undefined>>
}
const retryDownload = '下载授权或文件校验失败，请再次点击下载以重新申请授权。'
const fallbackError = '回执缺失或校验失败，请查询最近构建并核对原单。'

function scopeKey(context: Context): string {
  const { workspaceId, projectId, canvasId, version, checked } = context
  return JSON.stringify([
    workspaceId,
    projectId,
    canvasId,
    version,
    checked?.turnKey ?? null,
    checked?.projectId ?? null,
    checked?.expectedVersion ?? null,
    checked ? Object.entries(checked.images).sort(([left], [right]) => left.localeCompare(right)) : null,
  ])
}

function hypitFailure(error: unknown): string {
  return error instanceof BuildFailure ? error.message : fallbackError
}

function runHypit<Value>(
  runtime: HypitRuntime,
  activity: HypitActivity,
  work: (signal: AbortSignal) => Promise<Value>,
  commit?: (value: Value) => void,
): void {
  void runtime.lifecycle.run({
    activity,
    execute: work,
    onSuccess: commit,
    failureOf: (error) => {
      const retry = activity === 'download' && !(error instanceof BuildFailure)
      return { message: retry ? retryDownload : hypitFailure(error), retryDownload: retry }
    },
    onFailure: (failure) => {
      if (failure.retryDownload) return
      runtime.setSelection(undefined)
      runtime.setRuns(undefined)
    },
  })
}

function selectHypitRun(runtime: HypitRuntime, run: Run): void {
  runtime.setRuns(undefined)
  runtime.setSelection({ draft: run, run })
}

function prepareHypit(runtime: HypitRuntime): void {
  const { context, base } = runtime
  runHypit(
    runtime,
    'prepare',
    (signal) => prepare(base, context, signal),
    (item) => {
      runtime.setRuns(undefined)
      runtime.setSelection({ draft: item })
    },
  )
}

function recentHypit(runtime: HypitRuntime): void {
  const { base, context } = runtime
  runHypit(
    runtime,
    'recent',
    (signal) => recent(base, context, signal),
    (items) => {
      runtime.setSelection(undefined)
      runtime.setRuns(items)
    },
  )
}

function refreshHypit(runtime: HypitRuntime, id: string): void {
  const { base, context } = runtime
  runHypit(
    runtime,
    'refresh',
    (signal) => refresh(base, context, id, signal),
    (run) => selectHypitRun(runtime, run),
  )
}

function submitHypit(runtime: HypitRuntime, item: Draft): void {
  const { base, context } = runtime
  runHypit(
    runtime,
    'submit',
    (signal) => submit(base, context, item, signal),
    (run) => selectHypitRun(runtime, run),
  )
}

function cancelHypit(runtime: HypitRuntime, run: Run): void {
  const { base, context } = runtime
  runHypit(
    runtime,
    'cancel',
    (signal) => cancel(base, context, run, signal),
    (selected) => selectHypitRun(runtime, selected),
  )
}

function downloadHypit(runtime: HypitRuntime, run: Run): void {
  runtime.setSelection({ draft: run, run })
  runHypit(
    runtime,
    'download',
    (signal) => transfer(hypitPath(runtime.base, run.draftId), run, signal),
    () => runtime.setSelection({ draft: run, run, downloaded: true }),
  )
}

export function useHypitRun(context: Context) {
  const currentScope = scopeKey(context)
  const lifecycle = useClientActionLifecycle<string, HypitActivity, Failure>(currentScope)
  const [selection, setSelection] = useState<Selection>()
  const [runs, setRuns] = useState<Run[]>()
  const [activeScope, setActiveScope] = useState(currentScope)
  if (activeScope !== currentScope) {
    setActiveScope(currentScope)
    setSelection(undefined)
    setRuns(undefined)
  }
  const runtime: HypitRuntime = {
    context,
    base: hypitBase(context),
    lifecycle,
    setSelection,
    setRuns,
  }
  return {
    error: lifecycle.error?.message ?? '',
    busy: lifecycle.busy,
    downloading: lifecycle.activity === 'download',
    cancelDownload: lifecycle.cancel,
    selection,
    runs,
    prepare: () => prepareHypit(runtime),
    recent: () => recentHypit(runtime),
    refresh: (id: string) => refreshHypit(runtime, id),
    submit: (item: Draft) => submitHypit(runtime, item),
    cancel: (run: Run) => cancelHypit(runtime, run),
    download: (run: Run) => downloadHypit(runtime, run),
  }
}
