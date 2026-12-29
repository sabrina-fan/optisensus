'use client'
import { WorkspaceLayout } from '../../../../layouts/WorkspaceLayout.tsx'
import { VideoOrderHistory } from '../../../../../../lib/VideoOrderHistory.tsx'

import { useEffect, useRef } from 'react'
import { AnalysisPanel } from './AnalysisPanel.tsx'
import { GenerationActions } from './GenerationActions.tsx'
import { GenerationPanel } from './GenerationPanel.tsx'
import { HypitPreview } from './HypitPreview.tsx'
import { PlanPanel } from './PlanPanel.tsx'
import { SourcePanel } from './SourcePanel.tsx'
import styles from './studio.module.css'
import { useStudio, type StudioController } from './use-studio.ts'
import type { Project } from '../../../../../../lib/hypit.ts'

function usePastedVideo(enabled: boolean, requestSource: StudioController['requestSource']): void {
  const requestRef = useRef(requestSource)
  requestRef.current = requestSource
  useEffect(() => {
    if (!enabled) return
    function pasted(event: ClipboardEvent) {
      const item = Array.from(event.clipboardData?.items ?? []).find(
        (entry) => entry.kind === 'file' && entry.type.startsWith('video/'),
      )
      const file = item?.getAsFile()
      if (!file) return
      event.preventDefault()
      void requestRef.current({ kind: 'file', file })
    }
    document.addEventListener('paste', pasted)
    return () => document.removeEventListener('paste', pasted)
  }, [enabled])
}

function ReplacementConfirm({ state }: { state: StudioController }) {
  const cancel = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (state.pendingReplace) cancel.current?.focus()
  }, [state.pendingReplace])
  if (!state.pendingReplace) return null
  return (
    <section
      className={styles.confirm}
      role="alertdialog"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          state.cancelReplace()
        }
      }}
      aria-labelledby="hypit-replace-title"
    >
      <strong id="hypit-replace-title">更换参考片？</strong>
      <p>这会清除本页的当前复刻方案和成片预览。已保存的画布不受影响。</p>
      <div className={styles.confirmActions}>
        <button type="button" onClick={() => void state.confirmReplace()}>
          更换
        </button>
        <button type="button" ref={cancel} onClick={state.cancelReplace}>
          取消
        </button>
      </div>
    </section>
  )
}

function AnalysisProgress({ state }: { state: StudioController }) {
  if (!state.analyzing) return null
  return (
    <section className={styles.controlRow} aria-label="分析进度">
      <span>正在分析原片…</span>
      <span className={styles.progressBar} aria-hidden="true" />
      <button type="button" onClick={state.stopAnalyze}>
        停止分析
      </button>
    </section>
  )
}

export function Studio(project: Project) {
  const state = useStudio(project)
  usePastedVideo(project.canWrite, state.requestSource)
  const locked = state.busy || state.taskPending || Boolean(state.pendingReplace) || !project.canWrite
  const tools = {
    label: '参考片与素材',
    children: (
      <div className={styles.source}>
        <HypitPreview state={state} project={project} disabled={locked} />
        <SourcePanel state={state} disabled={locked} canWrite={project.canWrite} />
      </div>
    ),
  }
  return (
    <div className={styles.studio}>
      <p role="status" className={styles.status}>
        {project.canWrite ? state.notice : '只读项目'}
      </p>
      <ReplacementConfirm state={state} />
      <AnalysisProgress state={state} />
      <fieldset className={styles.studioFields} disabled={locked}>
        <WorkspaceLayout variant="editor" label="复刻分析与生成" tools={tools}>
          <AnalysisPanel state={state} />
          {state.draft.plan ? (
            <>
              <PlanPanel state={state} />
              <GenerationPanel state={state} />
            </>
          ) : null}
        </WorkspaceLayout>
      </fieldset>
      {state.draft.plan ? <GenerationActions state={state} canWrite={project.canWrite} /> : null}
      {project.canWrite && (
        <VideoOrderHistory
          workspaceId={project.workspaceId}
          projectId={project.projectId}
          onReceipt={(key, result) => state.videoReceipt(key, result)}
        />
      )}
    </div>
  )
}
