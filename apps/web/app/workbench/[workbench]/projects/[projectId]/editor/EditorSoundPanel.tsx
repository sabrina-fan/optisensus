'use client'
import { SoundModePanel, SoundShotList } from './EditorSoundControls.tsx'
import { BundleSound } from './BundleSound.tsx'

import { FormMessage } from '@optisensus/ui'
import { useMemo } from 'react'
import type { PreviewAssetSummary } from '../../../../../../lib/preview-model.ts'
import { soundBasePath } from '../../../../../../lib/sound-client.ts'
import { soundAudioOptions } from '../../../../../../lib/sound-model.ts'
import { EditorSoundCompare } from './EditorSoundCompare.tsx'
import { EditorSoundExports } from './EditorSoundExports.tsx'
import { EditorSoundExternal } from './EditorSoundExternal.tsx'
import { EditorSoundPlan } from './EditorSoundPlan.tsx'
import { useEditorSound, type EditorSoundState } from './use-editor-sound.ts'
import styles from './editor.module.css'

function SoundPanelHead({ state }: { state: EditorSoundState }) {
  return (
    <div className={styles.panelHead}>
      <div>
        <a href="#cut" className={styles.eyebrow}>
          ↑ 返回剪辑台
        </a>
        <h2>音效与配乐</h2>
        <p className={styles.note}>关闭动作音效仍保留口播和配乐。</p>
      </div>
      <div className={styles.headActions}>
        <button
          type="button"
          className="os-button os-button--ghost"
          disabled={state.busy !== null}
          data-testid="editor-sound-reload"
          onClick={() => void state.reload()}
        >
          刷新
        </button>
      </div>
    </div>
  )
}

function SoundPanelMessages({ state, canWrite }: { state: EditorSoundState; canWrite: boolean }) {
  return (
    <>
      {state.loadError ? (
        <FormMessage kind="error" testId="editor-sound-load-error">
          {state.loadError}
        </FormMessage>
      ) : null}
      {state.error ? (
        <FormMessage kind="error" testId="editor-sound-error">
          {state.error}
        </FormMessage>
      ) : null}
      {state.notice ? (
        <FormMessage kind="success" testId="editor-sound-notice">
          {state.notice}
        </FormMessage>
      ) : null}
      {!canWrite ? (
        <p className={styles.readonlyNote} data-testid="editor-sound-readonly">
          当前账号为只读成员：可查看音效方案、导出记录并复核/对比，不能保存修订或导出混音。
        </p>
      ) : null}
    </>
  )
}

function SoundPanelActions({ state, canWrite }: { state: EditorSoundState; canWrite: boolean }) {
  if (!canWrite) return null
  const busy = state.busy !== null
  const latest = state.sound?.currentRevision ?? null
  return (
    <div className={styles.actions}>
      <button
        type="button"
        className="os-button os-button--primary"
        disabled={busy || state.loading}
        data-testid="editor-sound-save"
        onClick={() => void state.save()}
      >
        {state.busy === 'save' ? '保存中…' : '保存音效修订'}
      </button>
      <button
        type="button"
        className="os-button os-button--primary"
        disabled={busy || latest === null}
        data-testid="editor-sound-export"
        onClick={() => void state.exportLatest()}
      >
        {state.busy === 'export' ? '导出中…' : '导出当前音效修订'}
      </button>
      <span className={styles.hint} data-testid="editor-sound-action-hint">
        <span data-testid="editor-sound-exporter">服务端 FFmpeg</span> · 导出修订 {latest ?? '—'}
        ，请先保存修改。
      </span>
    </div>
  )
}

function SoundPanelBody({
  state,
  audioOptions,
  canWrite,
  workspaceId,
  projectId,
}: {
  state: EditorSoundState
  audioOptions: ReturnType<typeof soundAudioOptions>
  canWrite: boolean
  workspaceId: string
  projectId: string
}) {
  const plan = state.plan
  if (!plan)
    return (
      <>
        <SoundPanelMessages state={state} canWrite={canWrite} />
        {state.loading && (
          <p className={styles.note} data-testid="editor-sound-loading">
            正在加载动作音效、配乐与导出记录…
          </p>
        )}
        {state.sound && (
          <p className={styles.note} data-testid="editor-sound-no-plan">
            工程时间线尚未初始化，暂无可编排的动作音效与配乐。
          </p>
        )}
      </>
    )
  return (
    <>
      <SoundModePanel state={state} plan={plan} />
      <BundleSound {...{ workspaceId, projectId, state, canWrite }} />
      <SoundShotList state={state} plan={plan} canWrite={canWrite} />
      <SoundPanelActions state={state} canWrite={canWrite} />
      <SoundPanelMessages state={state} canWrite={canWrite} />
      <EditorSoundPlan state={state} plan={plan} />
      <EditorSoundExternal state={state} plan={plan} audioOptions={audioOptions} canWrite={canWrite} />

      <EditorSoundExports state={state} />
      <EditorSoundCompare state={state} />
    </>
  )
}
export function EditorSoundPanel({
  workspaceId,
  projectId,
  canWrite,
  editorRevision,
  assets,
}: {
  workspaceId: string
  projectId: string
  canWrite: boolean
  editorRevision: number
  assets: readonly PreviewAssetSummary[]
}) {
  const base = soundBasePath(workspaceId, projectId)
  const audioOptions = useMemo(() => soundAudioOptions(assets), [assets])
  const state = useEditorSound(base, editorRevision)
  const plan = state.plan
  return (
    <section
      className={styles.panel}
      id="project-sound"
      tabIndex={-1}
      data-testid="editor-sound-panel"
      data-profile={state.draft.profile}
      data-current-revision={state.sound?.currentRevision ?? ''}
      data-editor-revision={editorRevision}
      data-active-revision={state.sound?.active?.revision ?? ''}
      data-plan-digest={plan?.planDigest ?? ''}
      data-export-count={state.exports.length}
    >
      <SoundPanelHead state={state} />
      <SoundPanelBody
        state={state}
        audioOptions={audioOptions}
        canWrite={canWrite}
        workspaceId={workspaceId}
        projectId={projectId}
      />
    </section>
  )
}
