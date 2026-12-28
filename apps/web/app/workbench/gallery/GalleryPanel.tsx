'use client'
import { CyBundlePicker } from './CyBundlePicker.tsx'
import { saveStyle } from './cy-assets.ts'

import { useEffect, useState } from 'react'
import { galleryBasePath, galleryProjectBasePath } from '../../../lib/gallery-model.ts'
import { useGalleryCatalog, useGalleryProject } from '../../../lib/gallery-state.ts'
import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { GalleryEntries } from './GalleryEntries.tsx'
import { GalleryHistory } from './GalleryHistory.tsx'
import { GalleryTasks } from './GalleryTasks.tsx'
import { GalleryTemplates } from './GalleryTemplates.tsx'

function GalleryNoticeBar({ state }: { state: Pick<ReturnType<typeof useGalleryCatalog>, 'notice'> }) {
  if (!state.notice) return null
  return (
    <p
      className={`gallery-notice gallery-notice--${state.notice.tone}`}
      data-testid="gallery-notice"
      data-tone={state.notice.tone}
      role={state.notice.tone === 'error' ? 'alert' : 'status'}
    >
      {state.notice.text}
    </p>
  )
}

function GalleryProjectSelect({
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
        <span>图鉴所属项目</span>
        <select
          className="os-input"
          data-testid="gallery-project-select"
          value={projectId}
          onChange={(event) => onProjectChange(event.target.value)}
        >
          {detail.projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}（{project.canWrite ? '可读写' : '只读'})
            </option>
          ))}
        </select>
      </label>
      <p className="gallery-hint">历史成片与风格任务按所选项目隔离；图鉴条目与模板仅属于当前 CY 工作台。</p>
    </div>
  )
}

function GalleryProject({
  projectBase,
  catalog,
  canWrite,
}: {
  projectBase: string
  catalog: ReturnType<typeof useGalleryCatalog>
  canWrite: boolean
}) {
  const state = useGalleryProject(projectBase)
  if (state.loading || catalog.loading) return <p role="status">正在加载项目成片与任务…</p>
  return (
    <>
      <GalleryNoticeBar state={state} />
      <GalleryHistory
        clips={state.clips}
        canWrite={canWrite}
        busyKey={state.busyKey}
        onChange={state.changeClip}
      />
      <GalleryTasks
        entries={catalog.entries}
        clips={state.clips}
        templates={catalog.templates}
        tasks={state.tasks}
        selectedTask={state.selectedTask}
        canWrite={canWrite}
        busyKey={state.busyKey}
        onCreate={state.createTask}
        onOpen={state.openTask}
      />
    </>
  )
}

function GalleryBody({ detail, projectId }: { detail: WorkbenchDetail; projectId: string }) {
  const base = galleryBasePath(detail.workspace.id)
  const projectBase = galleryProjectBasePath(base, projectId)
  const state = useGalleryCatalog(base)
  const project = detail.projects.find((entry) => entry.id === projectId)
  const canWrite = project?.canWrite ?? false
  const manageTemplates = canWrite && (detail.canConfigure ?? true)
  return (
    <>
      <CyBundlePicker
        workspaceId={detail.workspace.id}
        kind="cy-style"
        disabled={!manageTemplates || state.loading || !!state.busyKey}
        actions={(item) =>
          item.payload.kind === 'engine'
            ? []
            : [
                {
                  label: '另存为图鉴模板',
                  apply: async (r) => {
                    const t = await saveStyle(detail.workspace.id, r)
                    state.acceptTemplate(t)
                    return '已另存 ' + t.name
                  },
                },
              ]
        }
      />
      <GalleryNoticeBar state={state} />
      {!canWrite ? (
        <p className="gallery-readonly" data-testid="gallery-readonly-note">
          当前项目为只读：可查看图鉴条目、模板、历史成片与任务回读，不能新建或修改模板、历史成片与任务。
        </p>
      ) : null}
      <div className="gallery-layout">
        <div className="gallery-column">
          <GalleryEntries entries={state.entries} loading={state.loading} />
        </div>
        <div className="gallery-column">
          <GalleryTemplates
            entries={state.entries}
            templates={state.templates}
            canWrite={manageTemplates}
            busyKey={state.busyKey}
            onCreate={state.createTemplate}
            onUpdate={state.updateTemplate}
            onRetire={state.retireTemplate}
          />
          <GalleryProject key={projectBase} projectBase={projectBase} catalog={state} canWrite={canWrite} />
        </div>
      </div>
    </>
  )
}

export function GalleryPanel({ detail }: { detail: WorkbenchDetail }) {
  const [projectId, setProjectId] = useState(detail.projects[0]?.id ?? '')
  useEffect(() => {
    if (!detail.projects.some((project) => project.id === projectId)) {
      setProjectId(detail.projects[0]?.id ?? '')
    }
  }, [detail.projects, projectId])
  return (
    <section
      className="os-card workbench-card gallery-card"
      data-testid="gallery-panel"
      data-workbench={detail.workbench}
    >
      <div className="section-head gallery-panel-head">
        <div>
          <p className="eyebrow">GALLERY · 风格图鉴</p>
          <h2>风格图鉴与授权模板</h2>
          <p className="lede">
            区分示意封面与可引用样片；模板带封面、预览、版本和授权信息；同批逐条绑定图鉴或历史成片并回读。
          </p>
        </div>
        <span className="gallery-auth-badge">授权快照 · 版本冻结</span>
      </div>
      {detail.projects.length === 0 ? (
        <>
          <CyBundlePicker workspaceId={detail.workspace.id} kind="cy-style" />
          <p className="gallery-empty" data-testid="gallery-no-projects">
            该工作台暂无项目，创建项目后即可登记历史成片并创建风格任务。
          </p>
        </>
      ) : (
        <>
          <GalleryProjectSelect detail={detail} projectId={projectId} onProjectChange={setProjectId} />
          <GalleryBody key={detail.workspace.id} detail={detail} projectId={projectId} />
        </>
      )}
    </section>
  )
}
