'use client'

import type { ModelCapability } from '../../../../../../lib/model-settings-model.ts'
import { selectedModelOf, type NarrationForm } from '../../../../../../lib/narration-form.ts'
import { libraryAuthorizationText, libraryOptionLabel } from '../../../../../../lib/narration-format.ts'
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
import { NarrationTimingPanel, VoiceReferenceActions } from './NarrationTimingPanel.tsx'
import { NarrationDraftStatus } from './NarrationDraftStatus.tsx'
import { ReferencePanel } from './ReferencePanel.tsx'
import { TaskRoundPanel } from './TaskRoundPanel.tsx'
import { TourPlanPanel } from './TourPlanPanel.tsx'
import { TourSettingsFields } from './TourSettingsFields.tsx'
import type { NarrationDraftController } from './use-narration-draft.ts'
import type { ReferenceEditorState } from './use-reference-state.ts'
import type { TourEditorState } from './use-tour-state.ts'
import type { SegmentDraft } from './use-narration-segmentation.ts'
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
        <h2>{tourMode ? '场景带看草稿' : '口播任务草稿'}</h2>
        <p className={styles.metaText}>
          {tourMode
            ? currentTask
              ? `任务 ${currentTask.id} · 按风格、区域、动线、动作与声音编排带看路线；已生成片段锁定并保留原视频与摘要。`
              : '先选择场景带看类型并保存草稿，完成分段后即可编排路线与局部优化。'
            : currentTask
              ? `任务 ${currentTask.id} · 人物、音色、文案、场景和模型参数均可编辑后保存。`
              : '填写人物、音色、文案、场景与模型参数，先保存草稿再套用素材或发起生成。'}
        </p>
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

function LibraryOptionText({ library }: { library: JmLibrary }) {
  return <>{libraryOptionLabel(library)}</>
}

type LibraryFieldsProps = {
  libraries: readonly JmLibrary[]
  form: NarrationForm
  currentTask: JmTask | null
  selectedLibrary: JmLibrary | undefined
  disabled: boolean
  onFieldChange: FieldChange
  onApplyLibrary: (measure?: boolean) => void
}

type LibrarySelectProps = Pick<
  LibraryFieldsProps,
  'libraries' | 'form' | 'selectedLibrary' | 'disabled' | 'onFieldChange'
>

function LibrarySelect({ libraries, form, selectedLibrary, disabled, onFieldChange }: LibrarySelectProps) {
  const selectedInList = libraries.some((library) => library.id === form.libraryId)
  return (
    <>
      <label className={styles.field}>
        <span>人物与音色素材库</span>
        <select
          className={styles.select}
          data-testid="narration-library-select"
          value={form.libraryId}
          disabled={disabled}
          onChange={(event) => onFieldChange('libraryId', event.target.value)}
        >
          <option value="">选择授权素材库</option>
          {form.libraryId.length > 0 && !selectedInList ? (
            <option value={form.libraryId}>{form.libraryId}（当前不可用）</option>
          ) : null}
          {libraries.map((library) => (
            <option key={library.id} value={library.id} disabled={!library.ready}>
              <LibraryOptionText library={library} />
            </option>
          ))}
        </select>
      </label>
      {selectedLibrary ? (
        <p className={styles.metaText} data-testid="narration-library-authorization">
          授权范围：{libraryAuthorizationText(selectedLibrary)}
        </p>
      ) : null}
    </>
  )
}

function TaskMediaSummary({ currentTask }: { currentTask: JmTask | null }) {
  const person = currentTask?.media.person
  const voice = currentTask?.media.voice
  return (
    <>
      <p className={styles.selectedLine} data-testid="narration-task-library">
        当前任务已套用：{currentTask?.libraryName ?? '未套用'}
      </p>
      <p className={styles.metaText} data-testid="narration-task-media">
        {person && voice
          ? `人物 ${person.fileName}（${person.sourceLibraryName} r${person.sourceLibraryRevision}）· 音色 ${voice.fileName}（${voice.sourceLibraryName} r${voice.sourceLibraryRevision}）`
          : '尚未套用人物与音色'}
      </p>
    </>
  )
}

function LibraryFields({
  libraries,
  form,
  currentTask,
  selectedLibrary,
  disabled,
  onFieldChange,
  onApplyLibrary,
}: LibraryFieldsProps) {
  return (
    <div className={styles.sectionBlock}>
      <LibrarySelect
        libraries={libraries}
        form={form}
        selectedLibrary={selectedLibrary}
        disabled={disabled}
        onFieldChange={onFieldChange}
      />
      <TaskMediaSummary currentTask={currentTask} />
      <VoiceReferenceActions
        currentTask={currentTask}
        libraryId={form.libraryId}
        disabled={disabled}
        onApplyLibrary={onApplyLibrary}
      />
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
        发起生成
      </button>
      <span className={styles.metaText}>
        发起生成前会校验文案、授权素材、模型授权与配置版本；失败时保留草稿。
      </span>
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
      <NarrationPromptsSection {...props} />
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
      <ReferencePanel
        reference={props.references}
        currentTask={props.currentTask}
        canWrite={props.canWrite}
        busy={props.busy}
        disabled={disabled}
        onOpenTask={props.onOpenTask}
      />
      <NarrationModelFields
        models={models}
        form={form}
        selected={selected}
        missingModel={missingModel}
        disabled={disabled}
        onFieldChange={onModelField}
        onParameterChange={props.onParameterChange}
      />
      <LibraryFields
        libraries={libraries}
        form={form}
        currentTask={props.currentTask}
        selectedLibrary={selectedLibrary}
        disabled={disabled}
        onFieldChange={props.onFieldChange}
        onApplyLibrary={props.onApplyLibrary}
      />
      <NarrationAuxiliaryPanels {...props} />
    </>
  )
}

function EditorFields(props: EditorFieldsProps) {
  const { form, currentTask, disabled } = props
  return (
    <>
      <BasicsFields
        form={form}
        disabled={disabled}
        kindLocked={currentTask !== null}
        onFieldChange={props.onFieldChange}
      />
      <JmPresetLibrary
        key={[props.workspaceId, props.projectId, currentTask?.id, form.kind].join('/')}
        {...props}
      />
      <TourFieldsSection {...props} />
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
      <EditorFields {...fieldProps} disabled={disabled} />
      <EditorActions
        currentTask={props.currentTask}
        disabled={disabled}
        onSave={onSave}
        onGenerate={onGenerate}
      />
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
    </section>
  )
}
