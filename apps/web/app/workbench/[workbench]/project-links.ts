import type { WorkbenchKind } from '../../../lib/workbench-model.ts'

const routes = {
  cy: [
    ['editor', '工程剪辑'],
    ['history', '历史与回收'],
    ['reference-proposals', '参考片研究'],
    ['script-pairing', '原片配稿'],
    ['manuscript', '原稿校对'],
    ['animation', '代码动画'],
  ],
  ic: [
    ['hypit', 'Hypit 视频复刻'],
    ['script-video', '脚本视频'],
    ['popost', 'Popost 场景'],
  ],
  jm: [],
} as const

// 目标页支持只读浏览，写操作仍由项目权限控制。
export function creationLinks(workbench: WorkbenchKind, workspaceId: string, projectId: string) {
  if (!workspaceId || !projectId) return []
  const prefix = `/workbench/${workbench}/projects/${encodeURIComponent(projectId)}`
  return routes[workbench].map(([path, label]) => ({
    label,
    href: `${prefix}/${path}?workspaceId=${encodeURIComponent(workspaceId)}`,
  }))
}

export function workspaceTools(workbench: WorkbenchKind, workspaceId: string) {
  if (workbench !== 'ic' || !workspaceId) return []
  const query = '?workspaceId=' + encodeURIComponent(workspaceId)
  return [
    { label: '画布项目', href: '/ic-001/canvas' + query, primary: true },
    { label: 'AI 图片创作', href: '/ic-007/image' + query },
    { label: '视频翻拍', href: '/ic-015/remake' + query },
  ]
}
