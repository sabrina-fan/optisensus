'use client'

import type { ModelCapability } from '../../../../../../lib/model-settings-model.ts'
import { selectedModelOf, type NarrationForm } from '../../../../../../lib/narration-form.ts'
import { LibraryFields } from './NarrationLibraryFields.tsx'
import type { JmTaskBudget } from '../../../../../../lib/narration-budget-types.ts'
import type { TourSettingsField } from '../../../../../../lib/narration-tour-types.ts'
import type {
  JmLibrary,
  JmShootingMode,
  JmTask,
  JmTaskPrompts,
  NarrationNotice,
} from '../../../../../../lib/narration-types.ts'
import { JmPresetLibrary } from './JmPresetLibrary.tsx'
import { BasicsFields } from './NarrationBasicsFields.tsx'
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

function EditorHeader({
  currentTask,
  formError,
  tourMode,
}: {
  currentTask: JmTask | null
  formError: string | null
  tourMode: boolean
}) {
  return (
    <div className={styles.panelHead}>
      <div>
        <h2>{currentTask?.name || (tourMode ? '新建场景带看' : '新建口播任务')}</h2>
      </div>
      <span className={styles.badge} data-testid="narration-task-version">
        {currentTask ? `v${currentTask.version}` : '未保存'}
      </span>
      {formError ? (
        <p className={styles.noticeError} data-testid="narration-form-error">
          {formError}
        </p>
      ) : null}
    </div>
  )
}

function EditorActions({
  currentTask,
  disabled,
  onSave,
  onGenerate,
}: {
  currentTask: JmTask | null
  disabled: boolean
  onSave: () => void
  onGenerate: () => void
}) {
  return (
    <div className={styles.actions}>
      <button
        className={styles.primaryButton}
        type="button"
        data-testid="narration-task-save"
        disabled={disabled}
        onClick={onSave}
      >
        {currentTask ? '保存修改' : '保存草稿'}
      </button>
      <button
        className={styles.ghostButton}
        type="button"
        data-testid="narration-task-generate"
        disabled={disabled || !currentTask}
        onClick={onGenerate}
      >
        检查素材与授权
      </button>
      <span className={styles.metaText}>仅检查已保存版本。核对报价后，请到分段生成区确认费用。</span>
    </div>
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
  onGenerationTaskChanged: () => Promise<void> | void
  tour: TourEditorState
  onTourFieldChange: (field: TourSettingsField, value: string | boolean) => void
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
  budget: JmTaskBudget | null
  budgetCapDraft: string
  budgetLoading: boolean
  onBudgetCapDraftChange: (value: string) => void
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
      <NarrationPromptsSection {...props} styleLocked={props.references.locked} />
      <div id="jm-budget" tabIndex={-1}>
        <NarrationBudgetPanel
          currentTask={props.currentTask}
          budget={props.budget}
          budgetCapDraft={props.budgetCapDraft}
          budgetLoading={props.budgetLoading}
          disabled={props.disabled}
          onDraftChange={props.onBudgetCapDraftChange}
          onRefresh={props.onRefreshBudget}
          onSaveCap={props.onSaveBudgetCap}
          onReserve={props.onReserveSegmentBudget}
          onRelease={props.onReleaseBudgetRequest}
        />
      </div>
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
  const { models, libraries, form, disabled } = props
  const selected = selectedModelOf(models, form.modelProfileKey)
  const missingModel = form.modelProfileKey.length > 0 && selected === undefined
  const selectedLibrary = libraries.find((library) => library.id === form.libraryId)
  const onModelField = (field: keyof NarrationForm, value: string) =>
    field === 'modelProfileKey' ? props.onModelChange(value) : props.onFieldChange(field, value)
  return (
    <>
      <div id="jm-cast" tabIndex={-1}>
        <LibraryFields
          libraries={libraries}
          form={form}
          currentTask={props.currentTask}
          selectedLibrary={selectedLibrary}
          disabled={disabled || props.references.locked}
          onFieldChange={props.onFieldChange}
          onApplyLibrary={props.onApplyLibrary}
        />
      </div>
      <div id="jm-references" tabIndex={-1}>
        <ReferencePanel
          reference={props.references}
          currentTask={props.currentTask}
          canWrite={props.canWrite}
          busy={props.busy}
          disabled={disabled}
          onOpenTask={props.onOpenTask}
        />
      </div>
      <NarrationModelFields
        models={models}
        form={form}
        selected={selected}
        missingModel={missingModel}
        disabled={disabled}
        onFieldChange={onModelField}
        onParameterChange={props.onParameterChange}
      />
      <NarrationAuxiliaryPanels key={props.currentTask?.id ?? 'new'} {...props} />
    </>
  )
}

function EditorFields(props: EditorFieldsProps) {
  const { form, currentTask, disabled } = props
  return (
    <>
      <div className={studio.desk}>
        <BasicsFields
          form={form}
          disabled={disabled}
          kindLocked={currentTask !== null}
          onFieldChange={props.onFieldChange}
        />
        <StoryboardPreview
          key={currentTask?.id ?? 'new'}
          tour={form.kind === 'tour'}
          script={form.script}
          savedScript={currentTask?.script}
          drafts={props.segmentDrafts}
        />
      </div>
      <JmPresetLibrary
        key={[props.workspaceId, props.projectId, currentTask?.id, form.kind].join('/')}
        {...props}
        disabled={disabled || props.references.locked}
      />
      <TourFieldsSection {...props} />
      <div id="jm-segments" tabIndex={-1}>
        <NarrationTimingPanel
          form={form}
          currentTask={currentTask}
          disabled={disabled}
          onFieldChange={props.onFieldChange}
          onPlan={props.onPlan}
          onCalibrate={props.onCalibrate}
        />
      </div>
      <NarrationSegmentsEditor
        currentTask={currentTask}
        drafts={props.segmentDrafts}
        disabled={disabled}
        onChange={props.onSegmentFieldChange}
        onSave={props.onSaveSegments}
      />
      <EditorPromptsAndBudget props={props} />
      <EditorFieldsTail {...props} />
    </>
  )
}

export function NarrationEditor(props: NarrationEditorProps) {
  const tourMode = props.form.kind === 'tour' || props.currentTask?.kind === 'tour'
  const tourLocked = props.form.kind === 'tour' && props.tour.detail?.locked === true
  const disabled = props.busy || !props.canWrite || tourLocked
  const { formError, onSave, onGenerate, ...fieldProps } = props
  return (
    <section className={styles.panel} data-testid="narration-editor">
      <EditorHeader currentTask={props.currentTask} formError={formError} tourMode={tourMode} />
      <NarrationDraftStatus draft={props.draft} />
      <EditorActions
        currentTask={props.currentTask}
        disabled={disabled}
        onSave={onSave}
        onGenerate={onGenerate}
      />
      <nav className={studio.tools} aria-label="制作步骤">
        <a href="#jm-cast">人物与音色</a>
        <a href="#jm-references">服装与场景</a>
        <a href="#jm-transcribe">视频转写</a>
        <a href="#jm-budget">费用估算</a>
        <a href="#jm-generation">生成与恢复</a>
        <a href="#jm-review">复核片段</a>
        <a href="#jm-output">成片下载</a>
        <a href="#jm-round">历史与重制</a>
      </nav>
      <EditorFields {...fieldProps} disabled={disabled} />
      <div id="jm-round" tabIndex={-1}>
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
      </div>
    </section>
  )
}
