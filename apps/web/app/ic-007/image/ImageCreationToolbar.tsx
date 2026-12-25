'use client'

import type {
  ImageCreationProjectOption,
  ImageCreationWorkspaceOption,
} from '../../../lib/image-creation-types.ts'
import type { ImageCreationController } from './use-image-creation-workspace.ts'
import styles from './ImageCreation.module.css'

function WorkspaceSelect({
  workspaces,
  workspaceId,
  busy,
  onChange,
}: {
  workspaces: readonly ImageCreationWorkspaceOption[]
  workspaceId: string
  busy: boolean
  onChange: (id: string) => void
}) {
  return (
    <label className={styles.toolbarField} htmlFor="image-workspace">
      工作空间
      <select
        id="image-workspace"
        className={styles.select}
        data-testid="image-workspace-select"
        value={workspaceId}
        onChange={(event) => onChange(event.target.value)}
        disabled={busy}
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
  loading,
  busy,
  onChange,
}: {
  projects: readonly ImageCreationProjectOption[]
  projectId: string
  loading: boolean
  busy: boolean
  onChange: (id: string) => void
}) {
  return (
    <label className={styles.toolbarField} htmlFor="image-project">
      项目
      <select
        id="image-project"
        className={styles.select}
        data-testid="image-project-select"
        value={projectId}
        onChange={(event) => onChange(event.target.value)}
        disabled={loading || projects.length === 0 || busy}
      >
        {projectId === '' ? (
          <option value="" disabled>
            {loading ? '正在加载项目…' : projects.length === 0 ? '暂无项目' : '请选择项目'}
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

function ToolbarStatus({ controller }: { controller: ImageCreationController }) {
  const { canWrite, activeWorkspace } = controller
  return (
    <>
      <span
        className={canWrite ? styles.badgeWritable : styles.badgeReadonly}
        data-testid="image-permission"
        data-can-write={String(canWrite)}
      >
        {activeWorkspace ? `${activeWorkspace.role} · ${canWrite ? '可生成与归档' : '只读'}` : '—'}
      </span>
      <button
        type="button"
        className={styles.button}
        data-testid="image-refresh-button"
        onClick={() => void controller.refresh()}
        disabled={controller.busy || controller.projectId === ''}
      >
        刷新项目与模型
      </button>
      <a className={styles.button} href="/workbench">
        返回工作空间总览
      </a>
    </>
  )
}

export function ImageCreationToolbar({
  controller,
  onWorkspaceChange,
}: {
  controller: ImageCreationController
  onWorkspaceChange: (id: string) => void
}) {
  return (
    <div className={styles.toolbar}>
      <WorkspaceSelect
        workspaces={controller.workspaces}
        workspaceId={controller.workspaceId}
        busy={controller.busy}
        onChange={onWorkspaceChange}
      />
      <ProjectSelect
        projects={controller.projects}
        projectId={controller.projectId}
        loading={controller.projectsLoading}
        busy={controller.busy}
        onChange={controller.selectProject}
      />
      <ToolbarStatus controller={controller} />
    </div>
  )
}
