import type {
  CanvasExportPackage,
  CanvasPackageImport,
  CanvasPackageSelection,
  CanvasProject,
  CanvasResult,
} from '../../canvas-archive-types.ts'
import {
  canvasArchiveBase,
  invalidResponse,
  parseImportedCanvases,
  requestJson,
  withCanvasImport,
} from '../../canvas-archive-wire.ts'
import {
  exportSelection,
  importRequest,
  matchesImport,
  rejected,
  sameSelection,
  validPackage,
} from './canvas-package-format.ts'

export { exportCanvasSelectionArchive } from './canvas-package-zip.ts'

export async function exportCanvasPackage(
  workspaceId: string,
  selection: CanvasPackageSelection = {},
): Promise<CanvasResult<CanvasExportPackage>> {
  const request = exportSelection(selection)
  if (!request) return rejected('INVALID_CANVAS_INPUT', '请检查画布编号和导出时间')
  const result = await requestJson(`${canvasArchiveBase(workspaceId)}/canvases/export`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    redirect: 'error',
    body: JSON.stringify(request),
  })
  if (!result.ok) return result
  const value = result.payload.package
  if (result.status !== 200 || result.payload.status !== 'ok' || !validPackage(value))
    return invalidResponse(result.status)
  if (!sameSelection(value, request)) return invalidResponse(result.status)
  return { ok: true, value }
}

async function writePackage(
  workspaceId: string,
  { sources, body }: NonNullable<ReturnType<typeof importRequest>>,
): Promise<CanvasResult<CanvasProject[]>> {
  const result = await requestJson(`${canvasArchiveBase(workspaceId)}/canvases/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    redirect: 'error',
    body,
  })
  if (!result.ok) return result
  const { status, canvases } = result.payload
  if (result.status !== 201 || status !== 'ok' || !Array.isArray(canvases))
    return invalidResponse(result.status)
  const parsed = parseImportedCanvases(canvases, result.status)
  if (!parsed.ok || !matchesImport(parsed.value, sources)) return invalidResponse(result.status)
  return parsed
}

export async function importCanvasPackage(
  workspaceId: string,
  input: CanvasPackageImport,
): Promise<CanvasResult<CanvasProject[]>> {
  const request = importRequest(input)
  if (!request) return rejected('INVALID_CANVAS_PACKAGE', '请检查画布清单的格式与版本')
  return withCanvasImport(workspaceId, request.body, () => writePackage(workspaceId, request))
}
