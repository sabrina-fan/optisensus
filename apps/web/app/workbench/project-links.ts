import type { WorkbenchKind } from '../../lib/workbench-model.ts'

export { workbenchNames } from '../../lib/workbench-names.ts'

export function projectHref(workbench: WorkbenchKind, workspaceId: string, projectId: string) {
  const destination = { ic: 'image-workflows', cy: 'editor', jm: 'narration' }[workbench]
  return `/workbench/${workbench}/projects/${encodeURIComponent(projectId)}/${destination}?workspaceId=${encodeURIComponent(workspaceId)}`
}
