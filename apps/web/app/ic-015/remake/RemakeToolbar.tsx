'use client'

import type { RemakeProjectOption, RemakeWorkspaceOption } from '../../../lib/remake-types.ts'
import type { BusyKind } from './remake-workspace-model.ts'
import styles from './Remake.module.css'

export function RemakeHeader() {
  return (
    <header className={styles.header}>
      <p className={styles.eyebrow}>IC-015 · 视频复刻</p>
      <h1>参考片导入与按时间点取帧</h1>
      <p className={styles.lede}>
        仅开通无限画布即可导入本地参考片：通过通用素材接口上传并由 MP-003
        探测锁定源版本；按指定时间点取帧后核对实际显示帧与输出依据，异常源或无法确定时拒绝生成依据。
      </p>
    </header>
  )
}

function WorkspaceSelect({
  workspaces,
  workspaceId,
  busy,
  onWorkspaceChange,
}: {
  workspaces: readonly RemakeWorkspaceOption[]
  workspaceId: string
  busy: BusyKind
  onWorkspaceChange: (workspaceId: string) => void
}) {
  return (
    <label className={styles.toolbarField} htmlFor="remake-workspace">
      工作空间
      <select
        id="remake-workspace"
        className={styles.select}
        data-testid="remake-workspace-select"
        value={workspaceId}
        onChange={(event) => onWorkspaceChange(event.target.value)}
        disabled={busy !== null}
      >
        {workspaces.map((workspace) => (
          <option key={workspace.id} value={workspace.id}>
            {workspace.name}
          </option>
        ))}
      </select>
    </label>
  )
}

function ProjectSelect({
  projects,
  projectId,
  projectsLoading,
  busy,
  onProjectChange,
}: {
  projects: readonly RemakeProjectOption[]
  projectId: string
  projectsLoading: boolean
  busy: BusyKind
  onProjectChange: (projectId: string) => void
}) {
  return (
    <label className={styles.toolbarField} htmlFor="remake-project">
      项目
      <select
        id="remake-project"
        className={styles.select}
        data-testid="remake-project-select"
        value={projectId}
        onChange={(event) => onProjectChange(event.target.value)}
        disabled={projectsLoading || projects.length === 0 || busy !== null}
      >
        {projectId === '' ? (
          <option value="" disabled>
            {projectsLoading ? '正在加载项目…' : projects.length === 0 ? '暂无项目' : '请选择项目'}
          </option>
        ) : null}
        {projects.map((project) => (
          <option key={project.id} value={project.id}>
            {project.name}
          </option>
        ))}
      </select>
    </label>
  )
}

export function RemakeToolbar({
  workspaces,
  workspaceId,
  onWorkspaceChange,
  projects,
  projectId,
  onProjectChange,
  projectsLoading,
  canWrite,
  activeWorkspace,
  busy,
  onRefresh,
}: {
  workspaces: readonly RemakeWorkspaceOption[]
  workspaceId: string
  onWorkspaceChange: (workspaceId: string) => void
  projects: readonly RemakeProjectOption[]
  projectId: string
  onProjectChange: (projectId: string) => void
  projectsLoading: boolean
  canWrite: boolean
  activeWorkspace: RemakeWorkspaceOption | undefined
  busy: BusyKind
  onRefresh: () => void
}) {
  return (
    <div className={styles.toolbar}>
      <WorkspaceSelect
        workspaces={workspaces}
        workspaceId={workspaceId}
        busy={busy}
        onWorkspaceChange={onWorkspaceChange}
      />
      <ProjectSelect
        projects={projects}
        projectId={projectId}
        projectsLoading={projectsLoading}
        busy={busy}
        onProjectChange={onProjectChange}
      />
      <span
        className={canWrite ? styles.badgeWritable : styles.badgeReadonly}
        data-testid="remake-permission"
        data-can-write={String(canWrite)}
      >
        {activeWorkspace ? `${activeWorkspace.role} · ${canWrite ? '可导入与取帧' : '只读'}` : '—'}
      </span>
      <button
        type="button"
        className={styles.button}
        data-testid="remake-refresh-button"
        onClick={onRefresh}
        disabled={busy !== null || projectId === ''}
      >
        刷新参考片
      </button>
    </div>
  )
}
