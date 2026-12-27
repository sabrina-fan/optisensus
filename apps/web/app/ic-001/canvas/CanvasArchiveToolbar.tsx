import { CanvasManagement } from './CanvasManagement.tsx'
import type { CanvasWorkspaceController } from './use-canvas-workspace.ts'
import type { CanvasWorkspaceOption } from './canvas-archive-model.ts'
import styles from './CanvasArchive.module.css'

export function CanvasArchiveHeader() {
  return (
    <header className={styles.header}>
      <p className={styles.eyebrow}>IC-001 · 无限画布</p>
      <h1>我的画布</h1>
      <p className={styles.lede}>
        新建画布，或从 ZIP 恢复已有创作。
        <a href="/ic-010/assistant-lab" data-testid="canvas-assistant-link">
          {' '}
          打开画布助手
        </a>
      </p>
    </header>
  )
}

export function CanvasToolbar({
  workspaces,
  workspaceId,
  onWorkspaceChange,
  state,
}: {
  workspaces: readonly CanvasWorkspaceOption[]
  workspaceId: string
  onWorkspaceChange: (workspaceId: string) => void
  state: CanvasWorkspaceController
}) {
  const { activeWorkspace, canWrite, busy, handleRefresh } = state
  return (
    <div className={styles.toolbar}>
      <label className={styles.toolbarField} htmlFor="canvas-workspace">
        工作空间
        <select
          id="canvas-workspace"
          className={styles.select}
          data-testid="workspace-select"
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
      <span
        className={canWrite ? styles.badgeWritable : styles.badgeReadonly}
        data-testid="canvas-permission"
        data-can-write={String(canWrite)}
      >
        {activeWorkspace ? `${activeWorkspace.role} · ${canWrite ? '可编辑' : '只读'}` : '—'}
      </span>
      <button
        type="button"
        className={styles.button}
        data-testid="canvas-refresh-button"
        onClick={() => void handleRefresh()}
        disabled={busy !== null}
      >
        刷新列表
      </button>
      <CanvasManagement state={state} />
    </div>
  )
}
