import { useState, type Dispatch, type SetStateAction } from 'react'
import {
  useClientActionLifecycle,
  type ClientActionController,
} from '../../../lib/client-action-lifecycle.ts'
import { BuildFailure, draft, receipt, request, type Draft, type Run } from './hypit-run.ts'
import { transfer } from './hypit-transfer.ts'
import type { Checked } from './hypit-check.ts'

export type Context = {
  workspaceId: string
  projectId: string
  canvasId: string
  version: number
  checked: Checked | undefined
}
type Selection = { draft: Draft; run?: Run }
type HypitActivity = 'prepare' | 'recent' | 'refresh' | 'submit' | 'cancel' | 'download'
type HypitLifecycle = ClientActionController<HypitActivity, string>
type HypitRuntime = {
  readonly context: Context
  readonly base: string
  readonly lifecycle: HypitLifecycle
  readonly setSelection: Dispatch<SetStateAction<Selection | undefined>>
  readonly setRuns: Dispatch<SetStateAction<Run[] | undefined>>
}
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

function submission(path: string, d: Draft) {
  const { draftId, snapshotSha256 } = d
  const name = 'hypit:' + JSON.stringify([path, draftId, snapshotSha256])
  const requestKey = sessionStorage.getItem(name) ?? crypto.randomUUID()
  sessionStorage.setItem(name, requestKey)
  return { draftId, snapshotSha256, requestKey }
}
function source({ checked, canvasId, projectId, version }: Context) {
  if (!checked || checked.projectId !== projectId || version !== checked.expectedVersion) throw Error()
  const images = Object.entries(checked.images).map(([name, nodeId]) => ({ name, nodeId }))
  return { canvasId, expectedVersion: version, proposalTurnKey: checked.turnKey, images }
}

function hypitBase({ workspaceId, projectId }: Context): string {
  return (
    '/api/workbench/workspaces/' +
    encodeURIComponent(workspaceId) +
    '/workbenches/ic/projects/' +
    encodeURIComponent(projectId) +
    '/hypit/builds'
  )
}

function hypitPath(base: string, id: string): string {
  return base + '/' + encodeURIComponent(id)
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
    failureOf: hypitFailure,
    onFailure: () => {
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
  const { canvasId, version } = context
  runHypit(
    runtime,
    'prepare',
    async (signal) => {
      const result = await request(base + '/prepare', signal, source(context))
      const item = draft(result.draft, canvasId)
      if (item.canvasVersion !== version) throw Error()
      return item
    },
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
    async (signal) => {
      const result = await request(base + '?canvasId=' + encodeURIComponent(context.canvasId), signal)
      if (!Array.isArray(result.runs) || result.runs.length > 50) throw Error()
      return result.runs.map((run) => receipt(run, context.canvasId))
    },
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
    async (signal) => receipt((await request(hypitPath(base, id), signal)).run, context.canvasId, id),
    (run) => selectHypitRun(runtime, run),
  )
}

function submitHypit(runtime: HypitRuntime, item: Draft): void {
  const { base, context } = runtime
  runHypit(
    runtime,
    'submit',
    async (signal) => {
      if (!canStart(item, context.version)) throw Error()
      const result = await request(base, signal, submission(base, item))
      const selected = receipt(result.run, context.canvasId, item.draftId)
      if (selected.snapshotSha256 !== item.snapshotSha256) throw Error()
      return selected
    },
    (run) => selectHypitRun(runtime, run),
  )
}

function cancelHypit(runtime: HypitRuntime, run: Run): void {
  const { base, context } = runtime
  runHypit(
    runtime,
    'cancel',
    async (signal) => {
      const result = await request(hypitPath(base, run.draftId) + '/cancel', signal, {
        revision: run.revision,
      })
      return receipt(result.run, context.canvasId, run.draftId)
    },
    (selected) => selectHypitRun(runtime, selected),
  )
}

function downloadHypit(runtime: HypitRuntime, run: Run): void {
  runHypit(runtime, 'download', (signal) => transfer(hypitPath(runtime.base, run.draftId), run, signal))
}

export function canStart(d: Draft, version: number) {
  return d.canSubmit && !d.blockedCode && d.canvasVersion === version && Date.parse(d.expiresAt) > Date.now()
}
export function useHypitRun(context: Context) {
  const currentScope = scopeKey(context)
  const lifecycle = useClientActionLifecycle<string, HypitActivity, string>(currentScope)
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
    error: lifecycle.error ?? '',
    busy: lifecycle.busy,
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
