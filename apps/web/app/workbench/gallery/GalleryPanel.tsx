'use client'
import { referencePreview } from './style-access.ts'
import { CyBundlePicker } from './CyBundlePicker.tsx'
import type { BundleResource } from '../../../lib/bundles.ts'
import css from './styles.module.css'
import parts from '../CatalogParts.module.css'
import { saveStyle } from './cy-assets.ts'

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import {
  type GalleryTemplateView,
  galleryBasePath,
  galleryProjectBasePath,
} from '../../../lib/gallery-model.ts'
import { useGalleryCatalog, useGalleryProject } from '../../../lib/gallery-state.ts'
import type { WorkbenchDetail } from '../../../lib/workbench-model.ts'
import { GalleryEntries } from './GalleryEntries.tsx'
import { GalleryHistory } from './GalleryHistory.tsx'
import { GalleryTasks } from './GalleryTasks.tsx'
import { GalleryTemplates, TemplateCard } from './GalleryTemplates.tsx'

function GalleryNoticeBar({ state }: { state: Pick<ReturnType<typeof useGalleryCatalog>, 'notice'> }) {
  if (!state.notice) return null
  return (
    <p
      className={parts.notice}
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
    <div className={`gallery-project-bar ${css.projectBar}`}>
      <label className={`os-field ${css.projectField}`}>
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
  disabled,
  onSaved,
  target,
}: PanelProps & { projectId: string; disabled: boolean; onSaved: (template: GalleryTemplateView) => void }) {
  const ws = detail.workspace.id
  const manager = detail.canConfigure ?? true
  const writable = detail.projects.some((p) => p.id === projectId && p.canWrite)
  const href = '/workbench/cy/projects/' + encodeURIComponent(projectId) + '/animation?'
  return (
    <CyBundlePicker
      workspaceId={ws}
      kind="cy-style"
      disabled={disabled}
      links={(item) =>
        item.payload.kind !== 'engine' && writable ? (
          <a
            className={css.animationLink}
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
        if (writable && target?.projectId === projectId && referencePreview(item)) {
          actions.push({ label: '用样片作参考', apply: target.apply, disabled: target.busy })
        }
        if (writable && manager && item.payload.kind !== 'engine')
          actions.push({
            label: '另存为图鉴模板',
            secondary: actions.length > 0,
            apply: async (r: BundleResource) => {
              const t = await saveStyle(ws, r)
              onSaved(t)
              return '已另存 ' + t.name
            },
          })
        return actions
      }}
    />
  )
}
type BodyProps = PanelProps & { projectId: string }
type Accept = (template: GalleryTemplateView) => void

function useManagementOpened(panel: RefObject<HTMLElement | null>) {
  const [opened, setOpened] = useState(false)
  useEffect(() => {
    const section = panel.current?.closest('details')
    const dialog = panel.current?.closest('dialog')
    function check() {
      if ((!section || section.open) && !dialog?.matches(':modal')) setOpened(true)
    }
    check()
    section?.addEventListener('toggle', check)
    return () => section?.removeEventListener('toggle', check)
  }, [panel])
  return opened
}

function GalleryBody({ detail, projectId, target }: BodyProps) {
  const panel = useRef<HTMLDivElement>(null)
  const opened = useManagementOpened(panel)
  const [disabled, setDisabled] = useState(false)
  const [receipt, setReceipt] = useState<GalleryTemplateView>()
  const accept = useRef<Accept | null>(null)
  return (
    <div ref={panel}>
      <StyleTools
        detail={detail}
        projectId={target?.quick ? target.projectId : projectId}
        target={target}
        disabled={disabled}
        onSaved={(template) => (accept.current ?? setReceipt)(template)}
      />
      {opened ? (
        <Management detail={detail} projectId={projectId} accept={accept} setDisabled={setDisabled} />
      ) : (
        target?.quick &&
        receipt && (
          <ul aria-label="最近另存的图鉴模板" className={parts.cardList}>
            <TemplateCard template={receipt} />
          </ul>
        )
      )}
    </div>
  )
}

function Management({
  detail,
  projectId,
  accept,
  setDisabled,
}: BodyProps & {
  accept: RefObject<Accept | null>
  setDisabled: (value: boolean) => void
}) {
  const base = galleryBasePath(detail.workspace.id)
  const projectBase = galleryProjectBasePath(base, projectId)
  const state = useGalleryCatalog(base)
  const project = detail.projects.find((entry) => entry.id === projectId)
  const canWrite = project?.canWrite ?? false
  const manageTemplates = canWrite && (detail.canConfigure ?? true)
  useLayoutEffect(() => {
    accept.current = state.acceptTemplate
    setDisabled(state.loading || !!state.busyKey)
    return () => {
      accept.current = null
    }
  }, [accept, setDisabled, state.acceptTemplate, state.loading, state.busyKey])
  return (
    <>
      <GalleryNoticeBar state={state} />
      {!canWrite ? (
        <p className={`gallery-readonly ${parts.readonly}`} data-testid="gallery-readonly-note">
          当前项目为只读：可查看图鉴条目、模板、历史成片与任务回读，不能新建或修改模板、历史成片与任务。
        </p>
      ) : null}
      <div className={`gallery-layout ${css.layout}`}>
        <div className={css.column}>
          <GalleryEntries entries={state.entries} loading={state.loading} />
        </div>
        <div className={css.column}>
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
          <p className={parts.empty} data-testid="gallery-no-projects">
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
