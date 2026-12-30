import { invalidResponse, requestJson } from '../../canvas-archive-wire.ts'
import type { CanvasResult } from '../../canvas-archive-types.ts'

type Source = { canvasId: string; nodeId: string; expectedVersion: number; requestId: string }
type SavedNode = { entryId: string; version: string | null }

function valid(id: unknown): id is string {
  return typeof id === 'string' && /^[A-Za-z0-9_:-][A-Za-z0-9_.:-]{0,127}$/u.test(id)
}
function matches(data: Record<string, unknown>, source: Source) {
  return (
    data.status === 'ok' &&
    data.requestId === source.requestId &&
    data.canvasId === source.canvasId &&
    data.nodeId === source.nodeId &&
    data.canvasVersion === source.expectedVersion
  )
}
function validVersion(value: unknown): value is string | null {
  return value === null || valid(value)
}
export async function saveNode(
  scope: { workspaceId: string; workbench: 'ic' },
  source: Source,
  signal: AbortSignal,
): Promise<CanvasResult<SavedNode>> {
  const { canvasId, nodeId, expectedVersion, requestId } = source
  if (
    scope.workbench !== 'ic' ||
    ![scope.workspaceId, canvasId, nodeId, requestId].every(valid) ||
    !Number.isSafeInteger(expectedVersion) ||
    expectedVersion < 1
  )
    return {
      ok: false,
      error: { status: 400, code: 'INVALID_CANVAS_INPUT', message: '请核对画布和节点版本' },
    }
  const base =
    '/api/workbench/workspaces/' + encodeURIComponent(scope.workspaceId) + '/workbenches/ic/canvas-library/'
  const result = await requestJson(
    base + encodeURIComponent(canvasId) + '/nodes/' + encodeURIComponent(nodeId),
    {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedVersion, requestId }),
    },
  )
  if (!result.ok) return result
  const { entryId, version } = result.payload
  if (result.status !== 201 || !matches(result.payload, source) || !valid(entryId) || !validVersion(version))
    return invalidResponse(result.status)
  return { ok: true, value: { entryId, version } }
}
