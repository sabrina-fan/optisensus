import type { ShellWorkspaceGroup } from '@optisensus/ui'
import { permissionLabel, ROLE_LABELS, type WorkspaceEntry } from './workbench-model.ts'

export function overviewNavigationKey(): string {
  return 'overview'
}

export function workbenchNavigationKey(workspaceId: string, workbench: string): string {
  return `workbench:${workspaceId}:${workbench}`
}

function workbenchHref(workspaceId: string, workbench: string): string {
  return `/workbench/${workbench}?workspaceId=${encodeURIComponent(workspaceId)}`
}

/**
 * 把服务端已按权限过滤的工作区列表映射为壳层导航配置。
 * 不在客户端补造入口，也不按工作台产品名分支。
 */
export function buildShellNavigation(workspaces: readonly WorkspaceEntry[]): ShellWorkspaceGroup[] {
  return workspaces.map((workspace) => ({
    id: workspace.id,
    name: workspace.name,
    roleLabel: ROLE_LABELS[workspace.role],
    workbenches: workspace.workbenches.map((entry) => ({
      key: workbenchNavigationKey(workspace.id, entry.workbench),
      label: entry.label,
      href: workbenchHref(workspace.id, entry.workbench),
      meta: permissionLabel(entry.canWrite),
    })),
  }))
}
