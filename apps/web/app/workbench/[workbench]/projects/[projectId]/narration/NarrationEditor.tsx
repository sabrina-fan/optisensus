'use client'
import { yuan } from '../../../../../../lib/jm-cny.ts'
import { useJmCny } from './JmMoney.tsx'

import { useRef } from 'react'
import type { ModelCapability } from '../../../../../../lib/model-settings-model.ts'
import {
  type BudgetFields,
  selectedModelOf,
  type NarrationForm,
} from '../../../../../../lib/narration-form.ts'
import { LibraryFields } from './NarrationLibraryFields.tsx'
import type { BudgetView } from '../../../../../../lib/narration-spending.ts'
import type { TourSettingsField } from '../../../../../../lib/narration-tour-types.ts'
import type {
  JmLibrary,
  JmShootingMode,
  JmTask,
  JmTaskPrompts,
  NarrationNotice,
} from '../../../../../../lib/narration-types.ts'
import { JmPresetLibrary } from './JmPresetLibrary.tsx'
import { GenerationPricing, CostSummary } from './GenerationPricing.tsx'
import { StudioIcon } from './StudioIcon.tsx'
import { StudioTools, StudioTool, ToolButton } from './StudioTool.tsx'
import { ModeFields, ScriptFields, TaskSettings, SpeedField } from './NarrationBasicsFields.tsx'
import { NarrationBudgetPanel } from './NarrationBudgetPanel.tsx'
import { NarrationAuxiliaryPanels, NarrationPromptsSection } from './NarrationEditorSections.tsx'
import { NarrationModelFields } from './NarrationModelFields.tsx'
import { NarrationSegmentsEditor } from './NarrationSegmentsEditor.tsx'
import { NarrationTimingPanel } from './NarrationTimingPanel.tsx'
import { NarrationDraftStatus } from './NarrationDraftStatus.tsx'
import { ReferencePanel } from './ReferencePanel.tsx'
import { TaskRoundPanel } from './TaskRoundPanel.tsx'
import { TourPlanPanel } from './TourPlanPanel.tsx'
import { TourSettingsFields } from './TourSettingsFields.tsx'
import type { NarrationDraftController } from './use-narration-draft.ts'
import type { ReferenceEditorState } from './use-reference-state.ts'
import type { TourEditorState } from './use-tour-state.ts'
import type { SegmentDraft } from './use-narration-segmentation.ts'
import studio from './studio.module.css'
import { StoryboardPreview } from './StoryboardPreview.tsx'
import styles from './narration.module.css'

type FieldChange = (field: keyof NarrationForm, value: string) => void

function EditorHeader({ props, disabled }: { props: NarrationEditorProps; disabled: boolean }) {
  const { currentTask, form, formError } = props
  const title = useRef<HTMLInputElement>(null)
  return (
    <header className={studio.work}>
      <div className={studio.between}>
        <input
          aria-label="任务名称"
          ref={title}
          className={studio.name}
          data-testid="narration-task-name"
          value={form.name}
          placeholder={form.kind === 'tour' ? '新建场景带看' : '新建口播任务'}
          disabled={disabled}
          onChange={(event) => props.onFieldChange('name', event.target.value)}
        />
        <div className={studio.row}>
          <span className={styles.badge} data-testid="narration-task-version">
            {currentTask ? 'v' + currentTask.version : '未保存'}
          </span>
          <button
            type="button"
            className={studio.save}
            data-testid="narration-task-save"
            disabled={disabled}
            onClick={props.onSave}
          >
            {currentTask ? '保存全部修改' : '保存草稿'}
          </button>
        </div>
      </div>
      <div className={studio.between}>
        <div className={studio.tools} role="group" aria-label="任务操作">
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              title.current?.focus()
              title.current?.select()
            }}
          >
            <StudioIcon name="rename" />
            任务改名
          </button>
          <ToolButton tool="settings" />
          <ToolButton tool="presets" />
          <ToolButton tool="round" />
          <ToolButton tool="generation">中断恢复</ToolButton>
        </div>
        <NarrationDraftStatus draft={props.draft} />
      </div>
      {formError ? (
        <p className={styles.noticeError} role="alert" data-testid="narration-form-error">
          {formError}
        </p>
      ) : null}
    </header>
  )
}

function budgetLabel({ currentTask, form }: NarrationEditorProps, cny: boolean) {
  if (cny)
    return 'API 预算 ' + (currentTask ? yuan(currentTask.budget_cny) : (form.budgetCny ?? '100') + ' 元')
  const points = currentTask ? currentTask.credit_budget : form.creditBudget
  const prefix = points ? points + ' 积分 · ' : ''
  return prefix + '预算 ' + (currentTask?.budget ?? form.budget) + ' 微元'
}

function RunPanel({ props, disabled }: { props: NarrationEditorProps; disabled: boolean }) {
  const task = props.currentTask
  return (
    <section className={studio.card}>
      <small className={studio.overline}>Run</small>
      <div className={studio.row}>
        <h2>生成与复核</h2>
        <span className={styles.badge}>{task ? '已保存 v' + task.version : '草稿'}</span>
      </div>
      <div className={studio.row}>
        <ToolButton tool={task ? 'budget' : 'settings'}>{budgetLabel(props, useJmCny())}</ToolButton>
        <ToolButton tool="model">
          {selectedModelOf(props.models, props.form.modelProfileKey)?.displayName ?? '选择模型'}
        </ToolButton>
      </div>
      <CostSummary task={task} />
      <button
        type="button"
        className={studio.check}
        disabled={disabled || !task}
        data-testid="narration-task-generate"
        onClick={props.onGenerate}
      >
        检查素材与授权
      </button>
      <small>{task ? '仅检查已保存版本，分段生成前需确认费用。' : '保存草稿后可检查授权和报价。'}</small>
      <div className={studio.row}>
        <ToolButton tool="generation">分段生成</ToolButton>
        <ToolButton tool="review" />
        <ToolButton tool="output" />
      </div>
    </section>
  )
}

type NarrationEditorProps = {
  workspaceId: string
  projectId: string
  models: readonly ModelCapability[]
  libraries: readonly JmLibrary[]
  form: NarrationForm
  currentTask: JmTask | null
  segmentDrafts: SegmentDraft[]
  busy: boolean
  formError: string | null
  canWrite: boolean
  onFieldChange: FieldChange
  onModelChange: (profileKey: string) => void
  onParameterChange: (name: string, value: string | boolean) => void
  onSegmentFieldChange: (index: number, field: keyof SegmentDraft, value: string) => void
  onSave: () => void
  onApplyLibrary: (measure?: boolean) => void
  onGenerate: () => void
  onTranscriptionSucceeded: () => Promise<void> | void
  onPlan: () => void
  onCalibrate: () => void
  onSaveSegments: () => void
  onSegmentTaskChanged: () => Promise<void> | void
  onGenerationTaskChanged: (background?: boolean) => Promise<void> | void
  tour: TourEditorState
  onTourFieldChange: (field: TourSettingsField, value: string | boolean) => void
  promptLoadError: string | null
  refreshPrompts: () => void
  prompts: JmTaskPrompts | null
  shootingMode: JmShootingMode
  wardrobe: string
  promptDrafts: Record<number, string>
  tailFramePreviewUrl: string | null
  onShootingModeChange: (mode: JmShootingMode) => void
  onWardrobeChange: (value: string) => void
  onPromptDraftChange: (index: number, value: string) => void
  onResetSegmentPrompt: (index: number) => void
  onSavePrompts: () => void
  onUploadFirstSegment: (file: File) => void
  onExtractTailFrame: () => void
  budget: BudgetView | null
  budgetCapDraft: BudgetFields
  budgetLoading: boolean
  budgetConflict: (() => void) | null
  onBudgetCapDraftChange: (value: BudgetFields) => void
  onRefreshBudget: () => void
  onSaveBudgetCap: () => void
  onReserveSegmentBudget: (segmentIndex: number, quoteSignature: string) => void
  onReleaseBudgetRequest: (requestId: string) => void
  references: ReferenceEditorState
  onOpenTask: (taskId: string) => void
  draft: NarrationDraftController
  onRestartTask: (task: JmTask) => Promise<void>
  onSyncTaskTemplate: (task: JmTask) => Promise<void>
  setNotice: (notice: NarrationNotice | null) => void
}

type EditorFieldsProps = Omit<
  NarrationEditorProps,
  'formError' | 'onSave' | 'onGenerate' | 'draft' | 'onRestartTask' | 'onSyncTaskTemplate' | 'setNotice'
> & {
  disabled: boolean
}

function EditorPromptsAndBudget({ props }: { props: EditorFieldsProps }) {
  return (
    <>
      <StudioTool tool="prompts">
        <NarrationPromptsSection {...props} styleLocked={props.references.locked} />
      </StudioTool>
      <StudioTool tool="budget">
        <NarrationBudgetPanel
          currentTask={props.currentTask}
          budget={props.budget}
          budgetCapDraft={props.budgetCapDraft}
          budgetLoading={props.budgetLoading}
          budgetConflict={props.budgetConflict}
          busy={props.busy}
          disabled={props.disabled}
          onDraftChange={props.onBudgetCapDraftChange}
          onRefresh={props.onRefreshBudget}
          onSaveCap={props.onSaveBudgetCap}
          onReserve={props.onReserveSegmentBudget}
          onRelease={props.onReleaseBudgetRequest}
        />
      </StudioTool>
    </>
  )
}

function TourFieldsSection(props: EditorFieldsProps) {
  const { form, currentTask, disabled } = props
  return (
    <>
      {form.kind === 'tour' ? (
        <TourSettingsFields
          form={form}
          catalog={props.tour.catalog}
          catalogError={props.tour.catalogError}
          disabled={disabled}
          onTourFieldChange={props.onTourFieldChange}
        />
      ) : null}
      {form.kind === 'tour' || currentTask?.kind === 'tour' ? (
        <TourPlanPanel
          tour={props.tour}
          currentTask={currentTask}
          canWrite={props.canWrite}
          busy={props.busy}
        />
      ) : null}
    </>
  )
}

function EditorFieldsTail(props: EditorFieldsProps) {
  const { models, form, disabled } = props
  const selected = selectedModelOf(models, form.modelProfileKey)
  const missingModel = form.modelProfileKey.length > 0 && selected === undefined

  const onModelField = (field: keyof NarrationForm, value: string) =>
    field === 'modelProfileKey' ? props.onModelChange(value) : props.onFieldChange(field, value)
  return (
    <>
      <StudioTool tool="references">
        <ReferencePanel
          reference={props.references}
          currentTask={props.currentTask}
          canWrite={props.canWrite}
          busy={props.busy}
          disabled={disabled}
          onOpenTask={props.onOpenTask}
        />
      </StudioTool>
      <StudioTool tool="model">
        <NarrationModelFields
          models={models}
          form={form}
          selected={selected}
          missingModel={missingModel}
          disabled={disabled}
          onFieldChange={onModelField}
          onParameterChange={props.onParameterChange}
        />
      </StudioTool>
      <NarrationAuxiliaryPanels key={props.currentTask?.id ?? 'new'} {...props} />
    </>
  )
}

function StudioDesk({ props, disabled }: { props: NarrationEditorProps; disabled: boolean }) {
  const { form, currentTask, libraries } = props
  const selectedLibrary = libraries.find((item) => item.id === form.libraryId)
  const fields = { form, disabled, onFieldChange: props.onFieldChange, kindLocked: currentTask !== null }
  return (
    <div className={studio.desk}>
      <div className={studio.column}>
        <ModeFields {...fields} />
        <ScriptFields {...fields} />
        <section className={studio.card} id="jm-cast">
          <small className={studio.overline}>Cast</small>
          <h2>人物与音色</h2>
          <LibraryFields
            libraries={libraries}
            form={form}
            currentTask={props.currentTask}
            selectedLibrary={selectedLibrary}
            disabled={disabled || props.references.locked}
            onFieldChange={props.onFieldChange}
            onApplyLibrary={props.onApplyLibrary}
          />
        </section>
      </div>
      <div className={studio.column}>
        <StoryboardPreview
          key={currentTask?.id ?? 'new'}
          tour={form.kind === 'tour'}
          script={form.script}
          savedScript={currentTask?.script}
          drafts={props.segmentDrafts}
          speed={Number(form.speed)}
        >
          <RunPanel props={props} disabled={disabled} />
        </StoryboardPreview>
      </div>
    </div>
  )
}

function EditorFields(props: EditorFieldsProps) {
  const { form, currentTask, disabled } = props
  return (
    <>
      <StudioTool tool="settings">
        <TaskSettings {...props} kindLocked={currentTask !== null} />
      </StudioTool>
      <StudioTool tool="presets">
        <JmPresetLibrary
          key={[props.workspaceId, props.projectId, currentTask?.id, form.kind].join('/')}
          {...props}
          disabled={disabled || props.references.locked}
        />
      </StudioTool>
      {form.kind === 'tour' || currentTask?.kind === 'tour' ? (
        <StudioTool tool="tour">
          <TourFieldsSection {...props} />
        </StudioTool>
      ) : null}
      <StudioTool tool="segments">
        <SpeedField {...props} />
        <NarrationTimingPanel
          form={form}
          currentTask={currentTask}
          disabled={disabled}
          onFieldChange={props.onFieldChange}
          onPlan={props.onPlan}
          onCalibrate={props.onCalibrate}
        />
        <NarrationSegmentsEditor
          currentTask={currentTask}
          drafts={props.segmentDrafts}
          disabled={disabled}
          onChange={props.onSegmentFieldChange}
          onSave={props.onSaveSegments}
        />
      </StudioTool>
      <EditorPromptsAndBudget props={props} />
      <EditorFieldsTail {...props} />
    </>
  )
}

export function NarrationEditor(props: NarrationEditorProps) {
  const tourLocked = props.form.kind === 'tour' && props.tour.detail?.locked === true
  const disabled = props.busy || !props.canWrite || tourLocked
  return (
    <GenerationPricing
      task={props.currentTask}
      budget={props.budget}
      models={props.models}
      profile={props.form.modelProfileKey}
    >
      <StudioTools taskId={props.currentTask?.id}>
        <section className={studio.editor} data-testid="narration-editor">
          <EditorHeader props={props} disabled={disabled} />
          <StudioDesk props={props} disabled={disabled} />
          <EditorFields {...props} disabled={disabled} />
          <StudioTool tool="round">
            <TaskRoundPanel
              workspaceId={props.workspaceId}
              projectId={props.projectId}
              currentTask={props.currentTask}
              canWrite={props.canWrite}
              busy={props.busy}
              setNotice={props.setNotice}
              onRestarted={props.onRestartTask}
              onTaskSynced={props.onSyncTaskTemplate}
            />
          </StudioTool>
        </section>
      </StudioTools>
    </GenerationPricing>
  )
}
