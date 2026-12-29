'use client'
import { CyBundlePicker } from './CyBundlePicker.tsx'
import type { BundleResource } from '../../../lib/bundles.ts'
import css from './styles.module.css'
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

export type ReferenceTarget = {
  quick: boolean
  projectId: string
  busy: boolean
  apply: (item: BundleResource) => Promise<string>
}
type PanelProps = { detail: WorkbenchDetail; target?: ReferenceTarget | undefined }
function StyleTools({
  detail,
  projectId,
  state,
  target,
}: PanelProps & { projectId: string; state: ReturnType<typeof useGalleryCatalog> }) {
  const ws = detail.workspace.id
  const manager = detail.canConfigure ?? true
  const writable = detail.projects.some((p) => p.id === projectId && p.canWrite)
  const href = '/workbench/cy/projects/' + encodeURIComponent(projectId) + '/animation?'
  return (
    <CyBundlePicker
      workspaceId={ws}
      kind="cy-style"
      disabled={state.loading || !!state.busyKey}
      links={(item) =>
        item.payload.kind !== 'engine' && writable ? (
          <a
            href={href + new URLSearchParams({ workspaceId: ws, cyStyle: item.id })}
            target="_blank"
            rel="noopener"
          >
            在代码动画中使用 ↗
          </a>
        ) : null
      }
      actions={(item) => {
        const actions = []
        if (
          writable &&
          target?.projectId === projectId &&
          item.payload.referenceAllowed === true &&
          item.media.some((m) => m.key === 'preview' && m.contentType === 'video/mp4')
        ) {
          actions.push({ label: '用样片作参考', apply: target.apply, disabled: target.busy })
        }
        if (writable && manager && item.payload.kind !== 'engine')
          actions.push({
            label: '另存为图鉴模板',
            apply: async (r: BundleResource) => {
              const t = await saveStyle(ws, r)
              state.acceptTemplate(t)
              return '已另存 ' + t.name
            },
          })
        return actions
      }}
    />
  )
}
function GalleryBody({ detail, projectId, target }: PanelProps & { projectId: string }) {
  const base = galleryBasePath(detail.workspace.id)
  const projectBase = galleryProjectBasePath(base, projectId)
  const state = useGalleryCatalog(base)
  const project = detail.projects.find((entry) => entry.id === projectId)
  const canWrite = project?.canWrite ?? false
  const manageTemplates = canWrite && (detail.canConfigure ?? true)
  return (
    <>
      <StyleTools
        state={state}
        detail={detail}
        projectId={target?.quick ? target.projectId : projectId}
        target={target}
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

export function GalleryPanel({ detail, target }: PanelProps) {
  const [projectId, setProjectId] = useState(target?.projectId ?? detail.projects[0]?.id ?? '')
  useEffect(() => {
    if (!detail.projects.some((project) => project.id === projectId)) {
      setProjectId(detail.projects[0]?.id ?? '')
    }
  }, [detail.projects, projectId])
  return (
    <section className={css.management} data-testid="gallery-panel" data-workbench={detail.workbench}>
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
          <GalleryBody target={target} key={detail.workspace.id} detail={detail} projectId={projectId} />
        </>
      )}
    </section>
  )
}
