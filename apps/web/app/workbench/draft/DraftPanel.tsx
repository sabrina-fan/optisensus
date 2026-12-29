'use client'

import { ArchiveProjectSelect, useArchiveProject } from '../DeliveryArchiveProject.tsx'
import styles from './Draft.module.css'
import parts from '../CatalogParts.module.css'
import { createDraftActions } from '../../../lib/draft-actions.ts'
import { draftAssetsPath, draftBasePath } from '../../../lib/draft-model.ts'
import { useDraftLoad, useDraftStore } from '../../../lib/draft-store.ts'
import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { DraftCreateForm } from './DraftCreateForm.tsx'
import { DraftDetail } from './DraftDetail.tsx'
import { DraftList } from './DraftList.tsx'

function DraftNoticeBar({ notice }: { notice: ReturnType<typeof useDraftStore>['notice'] }) {
  if (!notice) return null
  return (
    <p
      className={parts.notice}
      data-testid="draft-notice"
      data-tone={notice.tone}
      role={notice.tone === 'error' ? 'alert' : 'status'}
    >
      {notice.text}
    </p>
  )
}

function DraftWorkspaceColumns({
  store,
  actions,
  canWrite,
}: {
  store: ReturnType<typeof useDraftStore>
  actions: ReturnType<typeof createDraftActions>
  canWrite: boolean
}) {
  const selected = store.selected
  return (
    <div className={styles.columns}>
      <div className={styles.column}>
        <DraftCreateForm
          assets={store.assets}
          canWrite={canWrite}
          busyKey={store.busyKey}
          onCreate={async (input) => {
            if (!store.loading) return actions.create(input)
            store.setNotice({ tone: 'info', text: '本次未保存，草稿与素材尚未读完。请在加载完成后重试。' })
            return false
          }}
        />
        {store.loading && store.drafts.length === 0 ? (
          <p className={styles.empty} data-testid="draft-loading" role="status">
            正在读取草稿与项目素材…
          </p>
        ) : (
          <DraftList
            drafts={store.drafts}
            selectedId={selected?.draftId}
            busyKey={store.busyKey}
            onOpen={(draftId) => actions.open(draftId)}
          />
        )}
      </div>
      <div className={styles.column}>
        {selected ? (
          <DraftDetail
            key={selected.draftId}
            draft={selected}
            assets={store.assets}
            canWrite={canWrite}
            busyKey={store.busyKey}
            grant={store.grant}
            actions={actions}
          />
        ) : store.drafts.length ? (
          <p data-testid="draft-detail-empty">选择草稿查看版本。</p>
        ) : null}
      </div>
    </div>
  )
}

function DraftWorkspace({ detail, projectId }: { detail: WorkbenchDetail; projectId: string }) {
  const base = draftBasePath(detail.workspace.id, detail.workbench, projectId)
  const assetsPath = draftAssetsPath(detail.workspace.id, detail.workbench, projectId)
  const store = useDraftStore()
  useDraftLoad(store, base, assetsPath)
  const actions = createDraftActions(store, base, assetsPath)
  const project = detail.projects.find((entry) => entry.id === projectId)
  const canWrite = project?.canWrite ?? false
  return (
    <>
      <div className={styles.refresh}>
        <button
          type="button"
          className="os-button os-button--small os-button--ghost"
          data-testid="draft-refresh"
          disabled={store.busyKey !== undefined}
          onClick={() => void actions.refresh()}
        >
          {store.busyKey === 'refresh' ? '正在刷新…' : '刷新草稿'}
        </button>
      </div>
      {!canWrite ? (
        <p className={parts.readonly} data-testid="draft-readonly-note">
          当前项目为只读，可查看草稿、版本和引用。
        </p>
      ) : null}
      <DraftNoticeBar notice={store.notice} />
      <DraftWorkspaceColumns store={store} actions={actions} canWrite={canWrite} />
    </>
  )
}

export function DraftPanel({ detail }: { detail: WorkbenchDetail }) {
  const { projectId, onProjectChange } = useArchiveProject(detail)
  return (
    <section
      className={styles.panel}
      data-testid="draft-panel"
      data-workbench={detail.workbench}
      aria-label="离线草稿"
    >
      {detail.projects.length === 0 ? (
        <p className={styles.empty} data-testid="draft-no-projects">
          该工作台暂无项目，创建项目后即可保存离线草稿。
        </p>
      ) : (
        <>
          <ArchiveProjectSelect
            area="draft"
            detail={detail}
            projectId={projectId}
            onProjectChange={onProjectChange}
          />
          <DraftWorkspace
            key={JSON.stringify([
              detail.workspace.id,
              detail.workbench,
              detail.entitlementId,
              detail.role,
              projectId,
            ])}
            detail={detail}
            projectId={projectId}
          />
        </>
      )}
    </section>
  )
}
