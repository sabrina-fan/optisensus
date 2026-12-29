export type AdminSectionId = 'users' | 'settings' | 'models' | 'skills' | 'usage' | 'logs'

export type AdminSectionTab = { id: AdminSectionId; label: string }

const DEFAULT_ADMIN_SECTION: AdminSectionId = 'users'

export const SPACE_TABS: readonly AdminSectionTab[] = [
  { id: 'users', label: '成员与角色' },
  { id: 'settings', label: '工作空间设置' },
]

export const WORKBENCH_TABS: readonly AdminSectionTab[] = [
  { id: 'models', label: '模型授权' },
  { id: 'skills', label: '技能提示词' },
  { id: 'usage', label: '用量账本' },
  { id: 'logs', label: '运行日志' },
]

const SECTION_IDS: readonly AdminSectionId[] = [...SPACE_TABS, ...WORKBENCH_TABS].map((tab) => tab.id)

function isAdminSectionId(value: string | null | undefined): value is AdminSectionId {
  return value !== null && value !== undefined && (SECTION_IDS as readonly string[]).includes(value)
}

export function parseAdminSection(raw: string | null | undefined): {
  id: AdminSectionId
  explicit: boolean
} {
  if (isAdminSectionId(raw)) return { id: raw, explicit: true }
  return { id: DEFAULT_ADMIN_SECTION, explicit: raw !== null && raw !== undefined }
}

export function adminSectionHref(
  workspaceId: string,
  workbench: string | undefined,
  section: AdminSectionId,
): string {
  const params = new URLSearchParams({ workspaceId })
  if (workbench) params.set('workbench', workbench)
  params.set('section', section)
  return `/workbench/admin?${params.toString()}`
}
