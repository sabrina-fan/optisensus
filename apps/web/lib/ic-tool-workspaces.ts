export type ToolPageProps = { searchParams: Promise<{ workspaceId?: string | string[] }> }

// 仅从服务端已授权的 IC 空间中选择。无参数的旧入口保留空间切换。
export function selectToolWorkspaces<T extends { id: string }>(
  items: T[],
  workspaceId: string | string[] | undefined,
): T[] {
  if (workspaceId === undefined) return items
  if (typeof workspaceId !== 'string' || !workspaceId) return []
  return items.filter((item) => item.id === workspaceId)
}
