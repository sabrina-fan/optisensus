'use client'

import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { FormMessage } from '@optisensus/ui'
import { projectHistoryBasePath } from '../../../../../../lib/project-history-client.ts'
import type { ProjectHistoryList } from '../../../../../../lib/project-history-types.ts'
import { WorkspaceLayout } from '../../../../layouts/WorkspaceLayout.tsx'
import { cyProjectLink } from '../../../../cy-start/cy-links.ts'
import { RecentTasks } from './RecentTasks.tsx'
import { HistoryDeleteDialog } from './HistoryDeleteDialog.tsx'
import { HistoryDetailPanel } from './HistoryDetailPanel.tsx'
import { HistoryEntryCard, type HistoryEntryHandlers } from './HistoryEntryCard.tsx'
import { HistorySearchBar } from './HistorySearchBar.tsx'
import { useHistoryWorkspace, type HistoryWorkspaceState } from './use-history-workspace.ts'
import styles from './history.module.css'

function WorkspaceMessages({ state, canWrite }: { state: HistoryWorkspaceState; canWrite: boolean }) {
  return (
    <>
      {state.error && !state.deleteTarget ? (
        <FormMessage kind="error" testId="history-error">
          {state.error}
        </FormMessage>
      ) : null}
      {state.notice ? (
        <FormMessage kind="success" testId="history-notice">
          {state.notice}
        </FormMessage>
      ) : null}
      {state.restoreSummary ? (
        <FormMessage kind="success" testId="history-restore-summary">
          {state.restoreSummary.text}
        </FormMessage>
      ) : null}
      {!canWrite ? (
        <p className={styles.readonlyNote} data-testid="history-readonly-note">
          只读模式，可查看历史版本、预览和下载链接。
        </p>
      ) : null}
    </>
  )
}

function Pagination({
  list,
  loading,
  onPrev,
  onNext,
}: {
  list: ProjectHistoryList | null
  loading: boolean
  onPrev: () => void
  onNext: () => void
}) {
  if (!list || (list.offset === 0 && list.nextOffset === null)) return null
  return (
    <div className={styles.actions} data-testid="history-pagination">
      <button
        type="button"
        className="os-button os-button--ghost"
        data-testid="history-prev-page"
        disabled={loading || list.offset === 0}
        onClick={onPrev}
      >
        上一页
      </button>
      <span className={styles.hint}>
        当前显示第 {list.offset + 1}–{list.offset + list.entries.length} 条，共 {list.total} 条
      </span>
      <button
        type="button"
        className="os-button os-button--ghost"
        data-testid="history-next-page"
        disabled={loading || list.nextOffset === null}
        onClick={onNext}
      >
        下一页
      </button>
    </div>
  )
}

function HistoryListBody({
  state,
  now,
  canWrite,
  handlers,
}: {
  state: HistoryWorkspaceState
  now: Date
  canWrite: boolean
  handlers: HistoryEntryHandlers
}) {
  if (state.loadingList) {
    return (
      <p className={styles.note} data-testid="history-loading">
        正在加载历史成片版本…
      </p>
    )
  }
  if (!state.list && state.error) {
    return (
      <button type="button" className="os-button os-button--secondary" onClick={state.retryList}>
        重新加载版本
      </button>
    )
  }
  if (!state.list || state.list.entries.length === 0) {
    return (
      <p className={styles.note} data-testid="history-empty">
        {state.query.deleted
          ? '回收区暂无已删除的历史成片。'
          : '暂无匹配的历史成片。剪辑审批确认成片后会按版本归档。'}
      </p>
    )
  }
  return (
    <div className={styles.list}>
      {state.list.entries.map((entry) => (
        <HistoryEntryCard
          key={entry.historyId}
          entry={entry}
          now={now}
          access={state.accessByHistory[entry.historyId]}
          busy={state.busy}
          canWrite={canWrite}
          selected={state.selectedId === entry.historyId}
          handlers={handlers}
        />
      ))}
      <Pagination
        list={state.list}
        loading={state.loadingList}
        onPrev={state.goPrevPage}
        onNext={state.goNextPage}
      />
    </div>
  )
}

function HistoryListPanel({
  state,
  now,
  canWrite,
  handlers,
}: {
  state: HistoryWorkspaceState
  now: Date
  canWrite: boolean
  handlers: HistoryEntryHandlers
}) {
  return (
    <section className={styles.panel} data-testid="history-list-panel">
      <div className={styles.panelHead}>
        <div>
          <h2>{state.query.deleted ? '回收区' : '有效版本'}</h2>
        </div>
        <span className={styles.badge} data-testid="history-total">
          {state.loadingList ? '正在加载' : state.list ? state.list.total + ' 个版本' : '未加载'}
        </span>
      </div>
      <HistoryListBody state={state} now={now} canWrite={canWrite} handlers={handlers} />
    </section>
  )
}

function buildHandlers(
  state: HistoryWorkspaceState,
  onSelect: HistoryEntryHandlers['onSelect'],
): HistoryEntryHandlers {
  return {
    onSelect,
    onCreateAccess: (historyId, purpose) => void state.createAccess(historyId, purpose),
    onAddReference: (historyId) => void state.addReference(historyId),
    onRequestDelete: state.requestDelete,
    onRestore: (historyId) => void state.restore(historyId),
  }
}

type HistoryProject = { workspaceId: string; projectId: string; canWrite: boolean }

function ProjectLinks({ workspaceId, projectId, canWrite }: HistoryProject) {
  return (
    <div className={styles.actions}>
      <p className={styles.note}>本项目的审批成片按版本归档。</p>
      {canWrite ? (
        <a className="os-button os-button--primary" href={cyProjectLink(workspaceId, projectId, 'editor')}>
          继续编辑本项目
        </a>
      ) : null}
      <a
        className="os-button os-button--secondary"
        href={cyProjectLink(workspaceId, projectId, 'books') + '#films'}
      >
        查看图书出片历史
      </a>
    </div>
  )
}

function useHistoryInspector(state: HistoryWorkspaceState) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const selectedTitle = useRef<HTMLButtonElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const previous = useRef(state.busy)
  useEffect(() => {
    const finished = previous.current
    previous.current = state.busy
    if (!finished || state.busy || state.deleteTarget || document.activeElement !== document.body) return
    if (/^(delete|restore):/u.test(finished)) results.current?.focus()
  }, [state.busy, state.deleteTarget])

  // 标题回调只传版本 ID。记录激活按钮，兼容点击时不主动聚焦按钮的浏览器。
  function rememberTitle({ target }: MouseEvent<HTMLDivElement>) {
    if (target instanceof HTMLButtonElement && target.dataset.selected !== undefined)
      selectedTitle.current = target
  }
  function select(id: string) {
    void state.select(id)
    const trigger = triggerRef.current
    if (!trigger?.getClientRects().length) return
    setOpen(true)
    trigger.focus({ preventScroll: true })
    trigger.scrollIntoView({ block: 'center' })
  }
  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next || !state.selectedId) return
    const title = selectedTitle.current
    if (title?.isConnected) title.focus()
    else results.current?.focus()
  }
  return { results, rememberTitle, select, open, onOpenChange, triggerRef }
}

// 折叠详情后页尾变短，仅补滚刚出现在可视区下沿的预览。
function revealPreview({ target }: React.SyntheticEvent<HTMLDivElement>) {
  if (!(target instanceof HTMLVideoElement)) return
  const { top, bottom } = target.getBoundingClientRect()
  if (top >= 0 && top < window.innerHeight && bottom > window.innerHeight)
    target.scrollIntoView({ block: 'nearest' })
}

function HistoryToolbar({ state, project }: { state: HistoryWorkspaceState; project: HistoryProject }) {
  return (
    <>
      <WorkspaceMessages state={state} canWrite={project.canWrite} />
      <ProjectLinks {...project} />
      <HistorySearchBar
        canWrite={project.canWrite}
        list={state.list}
        applied={{ query: state.query.query, version: state.query.version, deleted: state.query.deleted }}
        busy={state.busy !== null}
        onSearch={state.search}
        onDeleted={state.setDeleted}
      />
    </>
  )
}

export function HistoryWorkspace(project: HistoryProject) {
  const { workspaceId, projectId, canWrite } = project
  const state = useHistoryWorkspace(projectHistoryBasePath(workspaceId, projectId))
  const now = new Date()
  const { results, rememberTitle, select, open, onOpenChange, triggerRef } = useHistoryInspector(state)
  const handlers = buildHandlers(state, select)
  const inspector = {
    label: '版本详情与引用',
    open,
    onOpenChange,
    triggerRef,
    children: (
      <HistoryDetailPanel
        textBase={state.error ? null : projectHistoryBasePath(workspaceId, projectId)}
        detail={state.detail}
        open={open}
        loading={state.loadingDetail}
        now={now}
        busy={state.busy}
        canWrite={canWrite}
        onRelease={(referenceId) => {
          if (state.detail) void state.releaseReference(state.detail.historyId, referenceId)
        }}
      />
    ),
  }
  return (
    <div className={styles.page} data-testid="history-workspace" data-can-write={String(canWrite)}>
      <WorkspaceLayout
        variant="browser"
        label="成片版本"
        toolbar={<HistoryToolbar state={state} project={project} />}
        inspector={inspector}
      >
        <div
          ref={results}
          onClickCapture={rememberTitle}
          onLoadedMetadataCapture={revealPreview}
          role="tabpanel"
          id="history-results"
          tabIndex={0}
          aria-busy={state.loadingList}
          aria-labelledby={state.query.deleted ? 'history-filter-deleted' : 'history-filter-active'}
        >
          <RecentTasks key={workspaceId + projectId} {...project} />
          <HistoryListPanel state={state} now={now} canWrite={canWrite} handlers={handlers} />
        </div>
      </WorkspaceLayout>
      {state.deleteTarget ? (
        <HistoryDeleteDialog
          error={state.error}
          target={state.deleteTarget}
          busy={state.busy}
          onCancel={state.cancelDelete}
          onConfirm={() => void state.confirmDelete()}
        />
      ) : null}
    </div>
  )
}
