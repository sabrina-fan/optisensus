'use client'

import { FormMessage } from '@optisensus/ui'
import type { ScriptVideoWorkspaceController } from './use-script-video-workspace.ts'
import styles from './script-video.module.css'

function statusText(status: ScriptVideoWorkspaceController['state']['actionStatus']): string {
  if (status.state === 'running') return `正在处理：${status.label}…`
  if (status.state === 'succeeded') return `操作完成：${status.label}`
  if (status.state === 'failed') return `操作失败：${status.label}${status.code ? `（${status.code}）` : ''}`
  return '等待操作'
}

function LoadErrorSection({ controller }: { controller: ScriptVideoWorkspaceController }) {
  const state = controller.state
  if (!state.loadError) return null
  return (
    <>
      <FormMessage kind="error" testId="script-video-load-error">
        {state.loadError}
      </FormMessage>
      {!state.loading ? (
        <div className={styles.buttonRow}>
          <button
            type="button"
            className={styles.button}
            data-testid="script-video-reload-all"
            onClick={() => void controller.load()}
          >
            重新加载
          </button>
        </div>
      ) : null}
    </>
  )
}

function ConflictSection({ controller }: { controller: ScriptVideoWorkspaceController }) {
  const state = controller.state
  if (state.errorCode !== 'SCRIPT_VIDEO_VERSION_CONFLICT') return null
  return (
    <div className={styles.conflict} data-testid="script-video-conflict">
      <p>副本已被其他会话更新，当前草稿不会覆盖新版本，请刷新副本后再修改。</p>
      <button
        type="button"
        className={styles.buttonSecondary}
        data-testid="script-video-conflict-reload"
        disabled={state.busy !== null}
        onClick={() => void controller.refreshCopy()}
      >
        刷新副本
      </button>
    </div>
  )
}

export function ScriptVideoMessages({
  controller,
  canWrite,
}: {
  controller: ScriptVideoWorkspaceController
  canWrite: boolean
}) {
  const state = controller.state
  return (
    <div className={styles.messages}>
      <LoadErrorSection controller={controller} />
      {state.error ? (
        <FormMessage kind="error" testId="script-video-error">
          {state.error}
        </FormMessage>
      ) : null}
      <ConflictSection controller={controller} />
      {state.notice ? (
        <FormMessage kind="success" testId="script-video-notice">
          {state.notice}
        </FormMessage>
      ) : null}
      {!canWrite ? (
        <p className={styles.readonlyNote} data-testid="script-video-readonly-note">
          当前账号在该工作台为只读权限：可以查看只读示例、个人副本与预览，不能另存、保存、重试、渲染或归档。
        </p>
      ) : null}
      <div
        className={styles.actionStatus}
        data-testid="script-video-action-status"
        data-state={state.actionStatus.state}
        data-code={state.actionStatus.code}
        data-label={state.actionStatus.label}
        aria-live="polite"
      >
        {statusText(state.actionStatus)}
      </div>
    </div>
  )
}
