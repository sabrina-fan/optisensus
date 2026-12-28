'use client'

import { useEffect, useState } from 'react'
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
      className={`gallery-notice gallery-notice--${notice.tone}`}
      data-testid="draft-notice"
      data-tone={notice.tone}
      role={notice.tone === 'error' ? 'alert' : 'status'}
    >
      {notice.text}
    </p>
  )
}

function DraftProjectSelect({
  detail,
  projectId,
  onProjectChange,
}: {
  detail: WorkbenchDetail
  projectId: string
  onProjectChange: (projectId: string) => void
}) {
  return (
    <div className="gallery-project-bar">
      <label className="os-field gallery-project-field">
        <span>草稿所属项目</span>
        <select
          className="os-input"
          data-testid="draft-project-select"
          value={projectId}
          onChange={(event) => onProjectChange(event.target.value)}
        >
          {detail.projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}（{project.canWrite ? '可读写' : '只读'}）
            </option>
          ))}
        </select>
      </label>
      <p className="gallery-hint">草稿、版本、引用与发布记录按当前项目隔离；中台中断时仍可从业务库回读。</p>
    </div>
  )
}

function DraftEmptyDetail() {
  return (
    <section className="gallery-section">
      <div className="gallery-section-head">
        <div>
          <h3>草稿详情</h3>
          <p className="gallery-hint">选择左侧草稿后查看当前版本、引用状态与历史。</p>
        </div>
      </div>
      <p className="gallery-empty" data-testid="draft-detail-empty">
        尚未选择草稿。
      </p>
    </section>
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
    <div className="gallery-layout">
      <div className="gallery-column">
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
          <p className="gallery-empty" data-testid="draft-loading" role="status">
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
      <div className="gallery-column">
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
        ) : (
          <DraftEmptyDetail />
        )}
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
      <DraftNoticeBar notice={store.notice} />
      {!canWrite ? (
        <p className="gallery-readonly" data-testid="draft-readonly-note">
          当前项目为只读：可查看草稿历史、版本与引用状态，不能新建、编辑、补登、重新授权或发布。
        </p>
      ) : null}
      <div className="draft-toolbar">
        <button
          type="button"
          className="os-button os-button--small os-button--ghost"
          data-testid="draft-refresh"
          disabled={store.busyKey !== undefined}
          onClick={() => void actions.refresh()}
        >
          {store.busyKey === 'refresh' ? '正在刷新…' : '刷新业务库状态'}
        </button>
        <span className="gallery-hint">刷新会回读草稿列表、授权过期状态与当前版本引用。</span>
      </div>
      <DraftWorkspaceColumns store={store} actions={actions} canWrite={canWrite} />
    </>
  )
}

export function DraftPanel({ detail }: { detail: WorkbenchDetail }) {
  const [projectId, setProjectId] = useState(detail.projects[0]?.id ?? '')
  useEffect(() => {
    if (!detail.projects.some((project) => project.id === projectId)) {
      setProjectId(detail.projects[0]?.id ?? '')
    }
  }, [detail.projects, projectId])
  return (
    <section
      className="os-card workbench-card gallery-card draft-card"
      data-testid="draft-panel"
      data-workbench={detail.workbench}
    >
      <div className="section-head gallery-panel-head">
        <div>
          <p className="eyebrow">DRAFT · 离线草稿</p>
          <h2>中台中断时保存草稿</h2>
          <p className="lede">
            断开中台后可保存文字与已持有引用，新增引用标记待确认；恢复后经 Outbox
            幂等补登并重新授权，未确认引用不发布渲染。
          </p>
        </div>
        <div className="draft-head-actions">
          <span className="gallery-auth-badge">短时授权 · 过期暂停</span>
        </div>
      </div>
      {detail.projects.length === 0 ? (
        <p className="gallery-empty" data-testid="draft-no-projects">
          该工作台暂无项目，创建项目后即可保存离线草稿。
        </p>
      ) : (
        <>
          <DraftProjectSelect detail={detail} projectId={projectId} onProjectChange={setProjectId} />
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
