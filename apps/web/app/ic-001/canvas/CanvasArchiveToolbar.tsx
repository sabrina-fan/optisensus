import type { CanvasWorkspaceOption, BusyState } from './canvas-archive-model.ts'
import styles from './CanvasArchive.module.css'

export function CanvasArchiveHeader() {
  return (
    <header className={styles.header}>
      <p className={styles.eyebrow}>IC-001 · 无限画布</p>
      <h1>画布项目管理 · 归档往返</h1>
      <p className={styles.lede}>
        导入定制版 v3 画布归档后核对节点关系、分组、媒体摘要与画布版本；缺媒体时展示报告且保留原项目继续编辑。
        <a href="/ic-010/assistant-lab" data-testid="canvas-assistant-link">
          {' '}
          打开画布助手
        </a>
      </p>
    </header>
  )
}

type CanvasToolbarState = {
  activeWorkspace: CanvasWorkspaceOption | undefined
  canWrite: boolean
  busy: BusyState
  handleRefresh: () => Promise<void>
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
  state: CanvasToolbarState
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
    </div>
  )
}
