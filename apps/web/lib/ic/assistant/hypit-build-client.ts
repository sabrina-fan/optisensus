import { draft, receipt, request, type Draft, type Run } from './hypit-run.ts'
import type { Checked } from './hypit-check.ts'

export type Context = {
  workspaceId: string
  projectId: string
  canvasId: string
  version: number
  checked: Checked | undefined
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

export function hypitBase({ workspaceId, projectId }: Context): string {
  return (
    '/api/workbench/workspaces/' +
    encodeURIComponent(workspaceId) +
    '/workbenches/ic/projects/' +
    encodeURIComponent(projectId) +
    '/hypit/builds'
  )
}

export function hypitPath(base: string, id: string): string {
  return base + '/' + encodeURIComponent(id)
}

export function canStart(d: Draft, version: number) {
  return d.canSubmit && !d.blockedCode && d.canvasVersion === version && Date.parse(d.expiresAt) > Date.now()
}

export async function prepare(base: string, context: Context, signal: AbortSignal) {
  const { canvasId, version } = context
  const result = await request(base + '/prepare', signal, source(context))
  const item = draft(result.draft, canvasId)
  if (item.canvasVersion !== version) throw Error()
  return item
}

export async function recent(base: string, context: Context, signal: AbortSignal) {
  const result = await request(base + '?canvasId=' + encodeURIComponent(context.canvasId), signal)
  if (!Array.isArray(result.runs) || result.runs.length > 50) throw Error()
  return result.runs.map((run) => receipt(run, context.canvasId))
}

export async function refresh(base: string, context: Context, id: string, signal: AbortSignal) {
  return receipt((await request(hypitPath(base, id), signal)).run, context.canvasId, id)
}

export async function submit(base: string, context: Context, item: Draft, signal: AbortSignal) {
  if (!canStart(item, context.version)) throw Error()
  const result = await request(base, signal, submission(base, item))
  const selected = receipt(result.run, context.canvasId, item.draftId)
  if (selected.snapshotSha256 !== item.snapshotSha256) throw Error()
  return selected
}

export async function cancel(base: string, context: Context, run: Run, signal: AbortSignal) {
  const result = await request(hypitPath(base, run.draftId) + '/cancel', signal, {
    revision: run.revision,
  })
  return receipt(result.run, context.canvasId, run.draftId)
}
