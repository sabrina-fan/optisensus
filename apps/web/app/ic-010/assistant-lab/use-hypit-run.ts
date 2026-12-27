import { useEffect, useRef, useState } from 'react'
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
function useOperation() {
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const [selection, show] = useState<Selection>()
  const [runs, list] = useState<Run[]>()
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  async function execute(work: (signal: AbortSignal) => Promise<void>) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    fail('')
    try {
      await work(controller.signal)
    } catch (e) {
      show(undefined)
      list(undefined)
      fail(e instanceof BuildFailure ? e.message : '回执缺失或校验失败，请查询最近构建并核对原单。')
    } finally {
      active.current = null
      setBusy(false)
    }
  }
  return { error, busy, selection, runs, show, list, execute }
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
export function canStart(d: Draft, version: number) {
  return d.canSubmit && !d.blockedCode && d.canvasVersion === version && Date.parse(d.expiresAt) > Date.now()
}
export function useHypitRun(context: Context) {
  const { workspaceId, canvasId, projectId, version } = context
  const base =
    '/api/workbench/workspaces/' +
    encodeURIComponent(workspaceId) +
    '/workbenches/ic/projects/' +
    encodeURIComponent(projectId) +
    '/hypit/builds'
  const state = useOperation()
  const { execute, show, list } = state
  const path = (id: string) => base + '/' + encodeURIComponent(id)
  function open(data: unknown, id: string) {
    const run = receipt(data, canvasId, id)
    list(undefined)
    show({ draft: run, run })
  }
  const prepare = () =>
    void execute(async (signal) => {
      const result = await request(base + '/prepare', signal, source(context))
      const item = draft(result.draft, canvasId)
      if (item.canvasVersion !== version) throw Error()
      list(undefined)
      show({ draft: item })
    })
  const recent = () =>
    void execute(async (signal) => {
      const { runs } = await request(base + '?canvasId=' + encodeURIComponent(canvasId), signal)
      if (!Array.isArray(runs) || runs.length > 50) throw Error()
      show(undefined)
      list(runs.map((r) => receipt(r, canvasId)))
    })
  const refresh = (id: string) =>
    void execute(async (signal) => open((await request(path(id), signal)).run, id))
  const submit = (item: Draft) =>
    void execute(async (signal) => {
      if (!canStart(item, version)) throw Error()
      const result = await request(base, signal, submission(base, item))
      if (receipt(result.run, canvasId, item.draftId).snapshotSha256 !== item.snapshotSha256) throw Error()
      open(result.run, item.draftId)
    })
  const cancel = (run: Run) =>
    void execute(async (signal) => {
      const result = await request(path(run.draftId) + '/cancel', signal, { revision: run.revision })
      open(result.run, run.draftId)
    })
  const download = (run: Run) => void execute((signal) => transfer(path(run.draftId), run, signal))
  return { ...state, prepare, recent, refresh, submit, cancel, download }
}
