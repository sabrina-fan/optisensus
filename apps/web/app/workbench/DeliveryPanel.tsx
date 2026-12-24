'use client'

import { useEffect, useState } from 'react'
import {
  deliveryBasePath,
  deliveryConfigFor,
  type DeliveryWorkbenchConfig,
} from '../../lib/delivery-model.ts'
import { useDeliveryArchives, type DeliveryPanelState } from '../../lib/delivery-archives-state.ts'
import type { WorkbenchDetail } from '../../lib/workbench-model.ts'
import { DeliveryArchiveDetail } from './DeliveryArchiveDetail.tsx'
import { DeliveryArchiveList } from './DeliveryArchiveList.tsx'
import { DeliveryUploadForm } from './DeliveryUploadForm.tsx'

function DeliveryPanelHeader({ config }: { config: DeliveryWorkbenchConfig }) {
  return (
    <div className="section-head delivery-panel-head">
      <div>
        <p className="eyebrow">{config.eyebrow}</p>
        <h2>{config.title}</h2>
        <p className="lede">{config.description}</p>
      </div>
      <span className="delivery-cloud-badge">云端归档 · 浏览器显式下载</span>
    </div>
  )
}

function DeliveryProjectSelect({
  detail,
  projectId,
  onProjectChange,
}: {
  detail: WorkbenchDetail
  projectId: string
  onProjectChange: (projectId: string) => void
}) {
  return (
    <div className="delivery-project-bar">
      <label className="os-field delivery-project-field">
        <span>交付所属项目</span>
        <select
          className="os-input"
          data-testid="delivery-project-select"
          value={projectId}
          onChange={(event) => onProjectChange(event.target.value)}
        >
          {detail.projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}（{project.canWrite ? '可归档' : '只读可下载'}）
            </option>
          ))}
        </select>
      </label>
      <p className="delivery-hint">仅访问当前工作台命名空间内所选项目的归档；工作台之间不共享交付数据。</p>
    </div>
  )
}

function DeliveryNoticeBar({ state }: { state: DeliveryPanelState }) {
  if (!state.notice) return null
  return (
    <p
      className={`delivery-notice delivery-notice--${state.notice.tone}`}
      data-testid="delivery-notice"
      data-tone={state.notice.tone}
      role={state.notice.tone === 'error' ? 'alert' : 'status'}
    >
      {state.notice.text}
    </p>
  )
}

function DeliveryCreateColumn({
  basePath,
  workbench,
  config,
  canWrite,
  state,
}: {
  basePath: string
  workbench: WorkbenchDetail['workbench']
  config: DeliveryWorkbenchConfig
  canWrite: boolean
  state: DeliveryPanelState
}) {
  return (
    <div className="delivery-create-column">
      <div className="delivery-column-head">
        <h3>创建交付归档</h3>
        <span className="delivery-kinds-hint">
          支持：{config.kinds.map((entry) => entry.label).join(' / ')}
        </span>
      </div>
      {!canWrite ? (
        <p className="delivery-readonly" data-testid="delivery-readonly-note">
          当前角色为只读：可查看归档、清单与授权下载，不能创建归档或补传失败项。
        </p>
      ) : null}
      <DeliveryUploadForm
        basePath={basePath}
        workbench={workbench}
        config={config}
        disabled={!canWrite || state.busyKey !== undefined}
        onCreated={state.onCreated}
      />
    </div>
  )
}

function DeliveryHistoryColumn({ state, canWrite }: { state: DeliveryPanelState; canWrite: boolean }) {
  return (
    <div className="delivery-history-column">
      <div className="delivery-column-head">
        <h3>按日期归档记录</h3>
        <span className="count-badge" data-testid="delivery-archive-count">
          {state.archives.length} 份归档
        </span>
      </div>
      {state.loading ? (
        <p className="delivery-empty" data-testid="delivery-loading">
          正在读取交付归档…
        </p>
      ) : (
        <DeliveryArchiveList
          archives={state.archives}
          selectedId={state.selectedId}
          onSelect={(archiveId) => void state.openArchive(archiveId)}
        />
      )}
      {state.detailView ? (
        <DeliveryArchiveDetail
          archive={state.detailView}
          canWrite={canWrite}
          busyKey={state.busyKey}
          grants={state.grants}
          onRetry={() => void state.retryArchive()}
          onDownloadItem={(archive, item) => void state.downloadItem(archive, item)}
          onDownloadManifest={(archive) => void state.downloadManifest(archive)}
        />
      ) : (
        <p className="delivery-detail-placeholder" data-testid="delivery-detail-placeholder">
          选择一份日期归档，查看清单摘要、校验信息与授权下载。
        </p>
      )}
    </div>
  )
}

function DeliveryPanelBody({
  detail,
  config,
  projectId,
  onProjectChange,
}: {
  detail: WorkbenchDetail
  config: DeliveryWorkbenchConfig
  projectId: string
  onProjectChange: (projectId: string) => void
}) {
  const basePath = projectId ? deliveryBasePath(detail.workspace.id, detail.workbench, projectId) : undefined
  const state = useDeliveryArchives(projectId, basePath)
  const project = detail.projects.find((entry) => entry.id === projectId)
  const canWrite = project?.canWrite ?? false
  if (!basePath) return null
  return (
    <>
      <DeliveryProjectSelect detail={detail} projectId={projectId} onProjectChange={onProjectChange} />
      <DeliveryNoticeBar state={state} />
      <div className="delivery-layout">
        <DeliveryCreateColumn
          basePath={basePath}
          workbench={detail.workbench}
          config={config}
          canWrite={canWrite}
          state={state}
        />
        <DeliveryHistoryColumn state={state} canWrite={canWrite} />
      </div>
    </>
  )
}

export function DeliveryPanel({ detail }: { detail: WorkbenchDetail }) {
  const config = deliveryConfigFor(detail)
  const [projectId, setProjectId] = useState(detail.projects[0]?.id ?? '')
  useEffect(() => {
    if (!detail.projects.some((project) => project.id === projectId)) {
      setProjectId(detail.projects[0]?.id ?? '')
    }
  }, [detail.projects, projectId])
  return (
    <section
      className="os-card workbench-card delivery-card"
      data-testid="delivery-panel"
      data-workbench={detail.workbench}
    >
      <DeliveryPanelHeader config={config} />
      {detail.projects.length === 0 ? (
        <p className="delivery-empty" data-testid="delivery-no-projects">
          该工作台暂无项目，创建项目后即可按日期归档作品并生成交付清单。
        </p>
      ) : (
        <DeliveryPanelBody
          detail={detail}
          config={config}
          projectId={projectId}
          onProjectChange={setProjectId}
        />
      )}
    </section>
  )
}
