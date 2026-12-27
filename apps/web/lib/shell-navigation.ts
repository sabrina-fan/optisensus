import type { ShellWorkspaceGroup } from '@optisensus/ui'
import { workbenchNames } from './workbench-names.ts'
import { isManagerRole, permissionLabel, ROLE_LABELS, type WorkspaceEntry } from './workbench-model.ts'

const order = Object.keys(workbenchNames)

export function overviewNavigationKey(): string {
  return 'overview'
}

export function workbenchNavigationKey(workspaceId: string, workbench: string): string {
  return `workbench:${workspaceId}:${workbench}`
}

export function adminNavigationKey(workspaceId: string): string {
  return `admin:${workspaceId}`
}

export function adminNavigationHref(workspaceId: string): string {
  return `/workbench/admin?workspaceId=${encodeURIComponent(workspaceId)}`
}

function workbenchHref(workspaceId: string, workbench: string): string {
  return `/workbench/${workbench}?workspaceId=${encodeURIComponent(workspaceId)}`
}

/**
 * 把服务端已按权限过滤的工作区列表映射为壳层导航配置。
 * 只给系统默认名称补充产品名，保留工作空间自定义名称。
 */
export function buildShellNavigation(workspaces: readonly WorkspaceEntry[]): ShellWorkspaceGroup[] {
  return workspaces.map((workspace) => ({
    id: workspace.id,
    name: workspace.name,
    roleLabel: ROLE_LABELS[workspace.role],
    workbenches: workspace.workbenches
      .toSorted((a, b) => order.indexOf(a.workbench) - order.indexOf(b.workbench))
      .map((entry) => ({
        key: workbenchNavigationKey(workspace.id, entry.workbench),
        ...(entry.label === entry.workbench.toUpperCase() + ' 工作台'
          ? {
              label: entry.label + ' · ' + workbenchNames[entry.workbench],
              compactLabel: workbenchNames[entry.workbench],
            }
          : { label: entry.label }),
        href: workbenchHref(workspace.id, entry.workbench),
        meta: permissionLabel(entry.canWrite),
      })),
  }))
}

/**
 * 管理后台导航复用同一工作区列表，只给所有者/管理员追加后台入口。
 */
export function buildAdminShellNavigation(workspaces: readonly WorkspaceEntry[]): ShellWorkspaceGroup[] {
  return buildShellNavigation(workspaces).map((group, index) => {
    const source = workspaces[index]
    if (!source || !isManagerRole(source.role)) return group
    return {
      ...group,
      workbenches: [
        ...group.workbenches,
        {
          key: adminNavigationKey(group.id),
          label: '管理后台',
          href: adminNavigationHref(group.id),
          meta: '设置',
        },
      ],
    }
  })
}
