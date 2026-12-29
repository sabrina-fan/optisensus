import type { ReactNode } from 'react'
import styles from './WorkspaceBlocks.module.css'

export type ProjectToolbarProps = {
  title: string
  context?: ReactNode
  actions: ReactNode
}

export function ProjectToolbar({ title, context, actions }: ProjectToolbarProps) {
  return (
    <header className={styles.toolbar}>
      <h1>{title}</h1>
      {context}
      <div className={styles.actions}>{actions}</div>
    </header>
  )
}

export type ProjectContextProps = {
  prefix: string
  workspace: string
  project: string
  role?: { value: string; label: string }
  permission: { canWrite: boolean; label: string }
}

export function ProjectContext({ prefix, workspace, project, role, permission }: ProjectContextProps) {
  return (
    <dl className={styles.context}>
      <div>
        <dt>工作空间</dt>
        <dd data-testid={prefix + '-workspace-name'}>{workspace}</dd>
      </div>
      <div>
        <dt>项目</dt>
        <dd data-testid={prefix + '-project-name'}>{project}</dd>
      </div>
      {role && (
        <div>
          <dt>成员角色</dt>
          <dd data-testid={prefix + '-role'} data-role={role.value}>
            {role.label}
          </dd>
        </div>
      )}
      <div>
        <dt>操作权限</dt>
        <dd data-testid={prefix + '-permission'} data-can-write={String(permission.canWrite)}>
          {permission.label}
        </dd>
      </div>
    </dl>
  )
}
