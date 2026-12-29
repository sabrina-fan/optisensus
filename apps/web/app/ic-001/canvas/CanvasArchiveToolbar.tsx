import { CanvasManagement } from './CanvasManagement.tsx'
import { useCanvasActionButton } from './CanvasArchiveControl.tsx'
import type { CanvasWorkspaceController } from './use-canvas-workspace.ts'
import type { CanvasWorkspaceOption } from './canvas-archive-model.ts'
import styles from './CanvasArchive.module.css'

export function CanvasArchiveHeader() {
  return (
    <header className={styles.header}>
      <h1>我的画布</h1>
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
  const disabled = busy !== null || state.collection.listLoading || state.collection.detailLoading
  const refreshAction = useCanvasActionButton(handleRefresh, disabled)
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
        ref={refreshAction.buttonRef}
        type="button"
        className={styles.button}
        data-testid="canvas-refresh-button"
        onClick={refreshAction.onClick}
        disabled={disabled}
      >
        刷新列表
      </button>
      {state.collection.canvas && <CanvasManagement state={state} />}
    </div>
  )
}
