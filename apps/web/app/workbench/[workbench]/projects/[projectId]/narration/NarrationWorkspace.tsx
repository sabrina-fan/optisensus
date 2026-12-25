'use client'

import { useState } from 'react'
import type { ModelCapability } from '../../../../../../lib/model-settings-model.ts'
import type { NarrationNotice } from '../../../../../../lib/narration-types.ts'
import { NarrationEditor } from './NarrationEditor.tsx'
import { NarrationModelsPanel } from './NarrationModelsPanel.tsx'
import { NarrationTaskList } from './NarrationTaskList.tsx'
import styles from './narration.module.css'
import { useNarrationData } from './use-narration-data.ts'
import { useNarrationEditor } from './use-narration-editor.ts'

type NarrationDataState = ReturnType<typeof useNarrationData>
type EditorState = ReturnType<typeof useNarrationEditor>

function NoticeBar({ notice }: { notice: NarrationNotice | null }) {
  if (!notice) return null
  return (
    <p
      className={notice.tone === 'ok' ? styles.noticeOk : styles.noticeError}
      data-testid="narration-notice"
      data-tone={notice.tone}
    >
      {notice.text}
    </p>
  )
}

function WorkspaceStatus({ loading, error }: { loading: boolean; error: string | null }) {
  if (loading) {
    return (
      <p className={styles.metaText} data-testid="narration-loading">
        正在加载授权模型、预算、素材库与口播任务…
      </p>
    )
  }
  if (!error) return null
  return (
    <p className={styles.noticeError} data-testid="narration-load-error">
      {error}
    </p>
  )
}

function editorPromptProps(editor: EditorState) {
  return {
    prompts: editor.prompts,
    shootingMode: editor.shootingMode,
    wardrobe: editor.wardrobe,
    promptDrafts: editor.promptDrafts,
    tailFramePreviewUrl: editor.previewUrl,
    onShootingModeChange: editor.setShootingMode,
    onWardrobeChange: editor.setWardrobe,
    onPromptDraftChange: editor.setPromptDraft,
    onResetSegmentPrompt: editor.resetSegmentPrompt,
    onSavePrompts: editor.savePrompts,
    onUploadFirstSegment: editor.uploadFirstSegment,
    onExtractTailFrame: editor.extractTailFrame,
  }
}

function editorBudgetProps(editor: EditorState) {
  return {
    budget: editor.budget,
    budgetCapDraft: editor.budgetCapDraft,
    budgetLoading: editor.budgetLoading,
    onBudgetCapDraftChange: editor.setBudgetCapDraft,
    onRefreshBudget: editor.refreshBudget,
    onSaveBudgetCap: editor.saveBudgetCap,
    onReserveSegmentBudget: editor.reserveSegment,
    onReleaseBudgetRequest: editor.releaseBudgetRequest,
  }
}

function NarrationEditorPanel({
  workspaceId,
  projectId,
  models,
  libraries,
  canWrite,
  editor,
}: {
  workspaceId: string
  projectId: string
  models: readonly ModelCapability[]
  libraries: NarrationDataState['libraries']
  canWrite: boolean
  editor: EditorState
}) {
  return (
    <NarrationEditor
      workspaceId={workspaceId}
      projectId={projectId}
      models={models}
      libraries={libraries}
      form={editor.form}
      currentTask={editor.currentTask}
      segmentDrafts={editor.segmentDrafts}
      busy={editor.busy}
      formError={editor.formError}
      canWrite={canWrite}
      onFieldChange={editor.setField}
      onModelChange={editor.setModel}
      onParameterChange={editor.setParameter}
      onSegmentFieldChange={editor.setSegmentField}
      onSave={editor.save}
      onApplyLibrary={editor.applyLibrary}
      onGenerate={editor.generate}
      onTranscriptionSucceeded={editor.syncTaskAfterTranscription}
      onSegmentTaskChanged={editor.syncTaskAfterSegment}
      onPlan={editor.plan}
      onCalibrate={editor.calibrate}
      onSaveSegments={editor.saveSegments}
      tour={editor.tour}
      onTourFieldChange={editor.setTourField}
      {...editorPromptProps(editor)}
      {...editorBudgetProps(editor)}
      references={editor.references}
      onOpenTask={editor.openTask}
    />
  )
}

export function NarrationWorkspace({
  workspaceId,
  projectId,
  canWrite,
}: {
  workspaceId: string
  projectId: string
  canWrite: boolean
}) {
  const data = useNarrationData(workspaceId, projectId)
  const [notice, setNotice] = useState<NarrationNotice | null>(null)
  const models = data.models?.models ?? []
  const editor = useNarrationEditor({
    workspaceId,
    projectId,
    models,
    canWrite,
    setNotice,
    reloadTasks: data.reloadTasks,
    reloadModels: data.reloadModels,
  })
  return (
    <div className={styles.page} data-testid="narration-workspace">
      <NoticeBar notice={notice} />
      <WorkspaceStatus loading={data.loading} error={data.error} />
      <NarrationModelsPanel models={data.models} onRefresh={data.reloadModels} setNotice={setNotice} />
      <div className={styles.layout}>
        <NarrationTaskList
          tasks={data.tasks}
          activeTaskId={editor.currentTask?.id ?? null}
          canWrite={canWrite}
          busy={editor.busy}
          onNew={editor.startNew}
          onOpen={editor.openTask}
        />
        <NarrationEditorPanel
          workspaceId={workspaceId}
          projectId={projectId}
          models={models}
          libraries={data.libraries}
          canWrite={canWrite}
          editor={editor}
        />
      </div>
    </div>
  )
}
