import type { WorkbenchKind } from '../../lib/workbench-model.ts'

export const workbenchNames = { ic: '无限画布', cy: 'CY·Studio', jm: '即梦工作台' } as const

export function projectHref(workbench: WorkbenchKind, workspaceId: string, projectId: string) {
  const destination = { ic: 'image-workflows', cy: 'editor', jm: 'narration' }[workbench]
  return `/workbench/${workbench}/projects/${encodeURIComponent(projectId)}/${destination}?workspaceId=${encodeURIComponent(workspaceId)}`
}
