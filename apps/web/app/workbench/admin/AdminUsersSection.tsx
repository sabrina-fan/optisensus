'use client'

import { fetchAdminUsers } from '../../../lib/admin-console-client.ts'
import type { AdminUserRow } from '../../../lib/admin-console-model.ts'
import { ROLE_LABELS } from '../../../lib/workbench-model.ts'
import styles from '../settings/models/SettingsPrimitives.module.css'
import local from './admin-sections.module.css'
import { AdminSectionHeader } from './AdminShared.tsx'
import { useAdminData } from './use-admin-data.ts'

function UserRow({ user }: { user: AdminUserRow }) {
  return (
    <tr data-testid="admin-user-row" data-user-id={user.userId} data-role={user.role}>
      <td>
        <strong>{user.name}</strong>
        <div>{user.email}</div>
      </td>
      <td>
        <span className={styles.badge}>{ROLE_LABELS[user.role]}</span>
      </td>
      <td>
        <span className={user.mustChangePassword ? styles.warnBadge : styles.okBadge}>
          {user.mustChangePassword ? '需修改初始密码' : '正常'}
        </span>
      </td>
      <td>
        <code className={styles.code}>{user.userId}</code>
      </td>
    </tr>
  )
}

function UsersTable({ users }: { users: readonly AdminUserRow[] }) {
  if (users.length === 0) {
    return (
      <p className={styles.metaText} data-testid="admin-users-empty">
        当前工作空间暂无成员。
      </p>
    )
  }
  return (
    <div
      className={`${styles.tableWrap} ${local.records}`}
      role="region"
      aria-label="用户与角色表格"
      tabIndex={0}
    >
      <table className={styles.table} data-testid="admin-users-table">
        <thead>
          <tr>
            <th>姓名与邮箱</th>
            <th>角色</th>
            <th>改密状态</th>
            <th>用户 ID</th>
          </tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <UserRow key={user.userId} user={user} />
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function AdminUsersSection({
  workspaceId,
  refreshToken,
}: {
  workspaceId: string
  refreshToken: number
}) {
  const state = useAdminData(() => fetchAdminUsers(workspaceId), [workspaceId, refreshToken])
  const count = state.data?.users.length ?? 0
  return (
    <section className={styles.section} data-testid="admin-users-section">
      <AdminSectionHeader
        title="成员与角色"
        description="只读列表。请用邮箱和 ID 核对同名成员。"
        badge={
          <span className={styles.countBadge} data-testid="admin-users-count">
            {state.data ? `${count} 位成员` : '—'}
          </span>
        }
      />
      {state.loading && !state.data ? (
        <p className={styles.metaText} data-testid="admin-users-loading">
          正在加载用户…
        </p>
      ) : null}
      {state.error ? (
        <p className={styles.noticeError} data-testid="admin-users-error" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.data ? <UsersTable users={state.data.users} /> : null}
    </section>
  )
}
