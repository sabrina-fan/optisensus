'use client'

import { FormMessage } from '@optisensus/ui'
import { editorBasePath } from '../../../../../../lib/editor-client.ts'
import { manuscriptBasePath } from '../../../../../../lib/manuscript-client.ts'
import { previewBasePath } from '../../../../../../lib/preview-client.ts'
import { ManuscriptDetailPanel } from './ManuscriptDetailPanel.tsx'
import { ManuscriptDraftPanel } from './ManuscriptDraftPanel.tsx'
import { ManuscriptHistoryPanel } from './ManuscriptHistoryPanel.tsx'
import { useManuscriptWorkspace } from './use-manuscript-workspace.ts'
import styles from './manuscript.module.css'

function WorkspaceMessages({
  state,
  canWrite,
}: {
  state: ReturnType<typeof useManuscriptWorkspace>
  canWrite: boolean
}) {
  const initialized = state.documents.manuscript?.initialized === true
  return (
    <>
      {state.documents.loadError ? (
        <FormMessage kind="error" testId="manuscript-load-error">
          {state.documents.loadError}
        </FormMessage>
      ) : null}
      {state.documents.viewError ? (
        <FormMessage kind="error" testId="manuscript-view-error">
          {state.documents.viewError}
        </FormMessage>
      ) : null}
      {state.error ? (
        <FormMessage kind="error" testId="manuscript-error">
          {state.error}
        </FormMessage>
      ) : null}
      {state.conflict ? (
        <div className={styles.conflict} data-testid="manuscript-conflict">
          <div>
            <strong>保存冲突：已有更新的修订，本次内容未覆盖。</strong>
            <p>{state.conflict}旧版修订仍完整保留，可重新加载后再次编辑。</p>
          </div>
          <button
            type="button"
            className="os-button os-button--primary"
            disabled={state.busy}
            data-testid="manuscript-reload"
            onClick={() => {
              void state.reload()
            }}
          >
            重新加载最新修订
          </button>
        </div>
      ) : null}
      {state.notice ? (
        <FormMessage kind="success" testId="manuscript-notice">
          {state.notice}
        </FormMessage>
      ) : null}
      {!canWrite ? (
        <p className={styles.readonlyNote} data-testid="manuscript-readonly-note">
          {initialized
            ? '当前账号为只读成员：可查看原稿段落、标点核对、字幕与帧顺序，不能导入、自动匹配或保存修订。'
            : '当前账号为只读成员，暂无已保存的原稿修订。'}
        </p>
      ) : null}
    </>
  )
}

function StatusBar({ state }: { state: ReturnType<typeof useManuscriptWorkspace> }) {
  const manuscript = state.documents.manuscript
  const latest = manuscript?.active?.summary
  return (
    <div
      className={styles.statusBar}
      data-testid="manuscript-current-revision"
      data-revision={manuscript?.currentRevision ?? ''}
    >
      <span>
        当前最新修订 <strong>{manuscript?.currentRevision ?? '—'}</strong>
      </span>
      <span className={styles.statusDescription}>
        {latest ? latest.description : '尚未保存原稿；完成导入、自动匹配与插图编排后可保存初版修订 0。'}
      </span>
    </div>
  )
}

function WorkspaceBody({
  state,
  canWrite,
}: {
  state: ReturnType<typeof useManuscriptWorkspace>
  canWrite: boolean
}) {
  const manuscript = state.documents.manuscript
  if (!manuscript) return null
  const showHistory = manuscript.initialized
  return (
    <>
      <div className={styles.layout}>
        <div className={styles.column}>
          {canWrite ? (
            <ManuscriptDraftPanel state={state} />
          ) : (
            <section className={styles.panel} data-testid="manuscript-readonly-panel">
              <h2>只读查看</h2>
              <p className={styles.note}>当前账号没有编辑权限，仅展示已保存的原稿修订与帧顺序。</p>
            </section>
          )}
        </div>
        <div className={styles.column}>
          {showHistory ? <ManuscriptHistoryPanel state={state} /> : null}
          <ManuscriptDetailPanel state={state} />
        </div>
      </div>
    </>
  )
}

export function ManuscriptWorkspace({
  workspaceId,
  projectId,
  canWrite,
}: {
  workspaceId: string
  projectId: string
  canWrite: boolean
}) {
  const base = manuscriptBasePath(workspaceId, projectId)
  const editorBase = editorBasePath(workspaceId, projectId)
  const assetsBase = previewBasePath(workspaceId, 'cy', projectId)
  const state = useManuscriptWorkspace(base, editorBase, assetsBase)
  return (
    <div className={styles.page} data-testid="manuscript-workspace" data-can-write={String(canWrite)}>
      <WorkspaceMessages state={state} canWrite={canWrite} />
      {state.documents.loading && !state.documents.manuscript ? (
        <p className={styles.note} data-testid="manuscript-loading">
          正在加载原稿修订、工程时间线与图片素材…
        </p>
      ) : null}
      {state.documents.manuscript ? (
        <>
          <StatusBar state={state} />
          <WorkspaceBody state={state} canWrite={canWrite} />
        </>
      ) : null}
    </div>
  )
}
