export const modules = [
  ['editor', '工程剪辑', '镜头、字幕与成片导出'],
  ['animation', '代码动画', '口播配对、排版与样片'],
  ['books', '图书剪辑', '书架、配音与批量出片'],
] as const

export type CyTool =
  | (typeof modules)[number][0]
  | 'library'
  | 'frame-jobs'
  | 'history'
  | 'script-pairing'
  | 'reference-proposals'
  | 'edit-approvals'
  | 'revisions'
  | 'manuscript'

export function cyProjectLink(workspaceId: string, projectId: string, tool: CyTool) {
  const query = new URLSearchParams({ workspaceId })
  if (tool === 'frame-jobs') query.set('studio', '1')
  return `/workbench/cy/projects/${encodeURIComponent(projectId)}/${tool}?${query}`
}
