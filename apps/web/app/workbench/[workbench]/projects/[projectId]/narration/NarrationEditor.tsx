'use client'
import { yuan } from '../../../../../../lib/jm-cny.ts'

import { EditorHeader } from './EditorHeader.tsx'
import type { ModelCapability } from '../../../../../../lib/model-settings-model.ts'
import {
  type BudgetFields,
  selectedModelOf,
  type NarrationForm,
} from '../../../../../../lib/narration-form.ts'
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
import { GenerationPricing, CostSummary } from './GenerationPricing.tsx'
import { StudioLooks } from './StudioLooks.tsx'
import { StudioShelf, StudioTools, StudioTool, ToolButton } from './StudioTool.tsx'
import { ModeFields, ScriptFields, TaskSettings, SpeedField } from './NarrationBasicsFields.tsx'
import { NarrationBudgetPanel } from './NarrationBudgetPanel.tsx'
import { NarrationAuxiliaryPanels, NarrationPromptsSection } from './NarrationEditorSections.tsx'
import { NarrationModelFields } from './NarrationModelFields.tsx'
import { NarrationSegmentsEditor } from './NarrationSegmentsEditor.tsx'
import { NarrationTimingPanel } from './NarrationTimingPanel.tsx'
import { AssetPickerReferences } from './AssetPickerReferences.tsx'
import { ReferencePanel } from './ReferencePanel.tsx'
import { TaskRoundPanel } from './TaskRoundPanel.tsx'
import { TourPlanPanel } from './TourPlanPanel.tsx'
import { TourSettingsFields } from './TourSettingsFields.tsx'
import type { NarrationDraftController } from './use-narration-draft.ts'
import type { ReferenceEditorState } from './use-reference-state.ts'
import type { TourEditorState } from './use-tour-state.ts'
import type { SegmentDraft } from './use-narration-segmentation.ts'
import studio from './studio.module.css'
import { FilmScreen } from './StudioFilm.tsx'
import { StoryboardPreview } from './StoryboardPreview.tsx'

type FieldChange = (field: keyof NarrationForm, value: string) => void

function budgetLabel({ currentTask, form }: NarrationEditorProps) {
  if (currentTask) return 'API 预算 ' + yuan(currentTask.budget_cny)
  const amount = form.budgetCny.trim()
  return amount ? 'API 预算 ' + amount + ' 元' : 'API 预算待填写'
}

function RunPanel({ props, disabled }: { props: NarrationEditorProps; disabled: boolean }) {
  const task = props.currentTask
  return (
    <section className={studio.run} data-new={!task}>
      <div className={studio.runHead}>
        <h2>生成费用</h2>
        <span className={studio.runTag}>{task ? '先核价再生成' : '保存后核价'}</span>
      </div>
      <div className={studio.row}>
        <ToolButton tool={task ? 'budget' : 'settings'}>{budgetLabel(props)}</ToolButton>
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
        {task ? '检查素材与授权' : '保存后可检查授权和报价'}
      </button>
      {task && <small>仅检查已保存版本 · 生成前确认费用</small>}
      {task && (
        <div className={studio.row}>
          <ToolButton tool="generation">分段生成</ToolButton>
          <ToolButton tool="review" />
          <ToolButton tool="output" />
        </div>
      )}
    </section>
  )
}

type NarrationEditorProps = {
  modelPanel: React.ReactNode
  projectHeader?: React.ReactNode
  notice?: React.ReactNode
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
  budget: JmTaskBudget | null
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
        <AssetPickerReferences target={props} />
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

function referenceLibrary({ currentTask, libraries, canWrite, references }: NarrationEditorProps) {
  if (!canWrite || references.locked) return undefined
  const person = currentTask?.media.person
  return libraries.find(
    (item) =>
      item.ready &&
      item.id === person?.sourceLibraryId &&
      item.assetRevision === person.sourceLibraryRevision &&
      item.media.person?.sha256 === person.sha256,
  )?.id
}
function StudioDesk({ props, disabled }: { props: NarrationEditorProps; disabled: boolean }) {
  const { form, currentTask } = props
  const planned = form.script === currentTask?.script && props.segmentDrafts.length > 0
  const fields = { form, disabled, onFieldChange: props.onFieldChange, kindLocked: currentTask !== null }
  return (
    <div
      className={studio.desk}
      data-planned={planned}
      data-new={!currentTask}
      data-empty={!currentTask && !form.script.trim()}
    >
      <div className={studio.column}>
        <ModeFields {...fields} />
        <ScriptFields {...fields} />
      </div>
      <StoryboardPreview
        key={currentTask?.id ?? 'new'}
        tour={form.kind === 'tour'}
        script={form.script}
        planned={planned}
        person={referenceLibrary(props)}
        scenes={props.tour.detail?.task_id === currentTask?.id ? props.tour.detail?.segments : undefined}
        drafts={props.segmentDrafts}
        disabled={disabled}
        onChange={props.onSegmentFieldChange}
        onSave={props.onSaveSegments}
        speed={Number(form.speed)}
      >
        <RunPanel props={props} disabled={disabled} />
      </StoryboardPreview>
      <MediaSettings props={props} disabled={disabled} planned={planned} />
    </div>
  )
}

function MediaSettings({
  props,
  disabled,
  planned,
}: {
  props: NarrationEditorProps
  disabled: boolean
  planned: boolean
}) {
  const { form, currentTask, libraries } = props
  const selectedLibrary = libraries.find((item) => item.id === form.libraryId)
  const applied = currentTask?.media.person && currentTask.media.voice && planned
  return (
    <details
      className={studio.cast}
      id="jm-cast"
      open={!applied}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented || !event.currentTarget.open) return
        event.currentTarget.open = false
        event.currentTarget.querySelector('summary')?.focus()
      }}
    >
      <summary>人物、音色与画面设置</summary>
      <StudioLooks workspaceId={props.workspaceId} projectId={props.projectId} tour={form.kind === 'tour'} />
      <LibraryFields
        canWrite={props.canWrite}
        libraries={libraries}
        form={form}
        currentTask={props.currentTask}
        selectedLibrary={selectedLibrary}
        disabled={disabled || props.references.locked}
        onFieldChange={props.onFieldChange}
        onApplyLibrary={props.onApplyLibrary}
      />
    </details>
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
      <FilmScreen>
        <StudioTools taskId={props.currentTask?.id}>
          <section className={studio.editor} data-testid="narration-editor">
            <EditorHeader
              props={props}
              projectHeader={props.projectHeader}
              notice={props.notice}
              disabled={disabled}
            />
            <StudioDesk props={props} disabled={disabled} />
            <StudioShelf tour={props.form.kind === 'tour'}>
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
              {props.modelPanel}
            </StudioShelf>
          </section>
        </StudioTools>
      </FilmScreen>
    </GenerationPricing>
  )
}
