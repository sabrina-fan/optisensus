'use client'

import { ParameterFields } from '../../../../settings/models/ModelMemberFields.tsx'
import type { ModelCapability } from '../../../../../../lib/model-settings-model.ts'
import { selectedModelOf, type NarrationForm } from '../../../../../../lib/narration-form.ts'
import {
  libraryAuthorizationText,
  libraryOptionLabel,
  modelAuthorizationText,
  modelStatusText,
} from '../../../../../../lib/narration-format.ts'
import type { JmLibrary, JmTask } from '../../../../../../lib/narration-types.ts'
import { BasicsFields } from './NarrationBasicsFields.tsx'
import { NarrationSegmentsEditor } from './NarrationSegmentsEditor.tsx'
import { NarrationTimingPanel } from './NarrationTimingPanel.tsx'
import { SegmentReviewPanel } from './SegmentReviewPanel.tsx'
import { TranscriptionPanel } from './TranscriptionPanel.tsx'
import type { SegmentDraft } from './use-narration-segmentation.ts'
import styles from './narration.module.css'

type FieldChange = (field: keyof NarrationForm, value: string) => void

function EditorHeader({ currentTask, formError }: { currentTask: JmTask | null; formError: string | null }) {
  return (
    <div className={styles.panelHead}>
      <div>
        <h2>口播任务草稿</h2>
        <p className={styles.metaText}>
          {currentTask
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

function SelectedModelInfo({ model }: { model: ModelCapability }) {
  return (
    <>
      <p className={styles.selectedLine} data-testid="narration-selected-model">
        当前模型：{model.displayName}（<code>{model.profileKey}</code>）· 配置 v{model.configVersion} ·{' '}
        {model.provider} / {model.modelId} · {modelStatusText(model)} · 授权
        {modelAuthorizationText(model.authorization)}
      </p>
      {!model.available ? (
        <p className={styles.noticeError} data-testid="narration-selected-model-warning">
          {modelStatusText(model)}，仍可保存草稿，但不能发起生成。
        </p>
      ) : null}
    </>
  )
}

function ModelFields({
  models,
  form,
  selected,
  missingModel,
  disabled,
  onFieldChange,
  onParameterChange,
}: {
  models: readonly ModelCapability[]
  form: NarrationForm
  selected: ModelCapability | undefined
  missingModel: boolean
  disabled: boolean
  onFieldChange: FieldChange
  onParameterChange: (name: string, value: string | boolean) => void
}) {
  return (
    <div className={styles.sectionBlock}>
      <label className={styles.field}>
        <span>视频生成模型</span>
        <select
          className={styles.select}
          data-testid="narration-model-select"
          value={form.modelProfileKey}
          disabled={disabled}
          onChange={(event) => onFieldChange('modelProfileKey', event.target.value)}
        >
          <option value="">不使用模型（仅保存草稿）</option>
          {missingModel ? (
            <option value={form.modelProfileKey}>{form.modelProfileKey}（平台当前不可见）</option>
          ) : null}
          {models.map((model) => (
            <option key={model.profileKey} value={model.profileKey}>
              {model.displayName}（{model.profileKey}）· {modelStatusText(model)}
            </option>
          ))}
        </select>
      </label>
      {selected ? <SelectedModelInfo model={selected} /> : null}
      {missingModel ? (
        <p className={styles.noticeError} data-testid="narration-selected-model-warning">
          当前模型配置未在平台发布或不可用，保存时保留草稿中的原参数快照。
        </p>
      ) : null}
      {selected ? (
        <ParameterFields
          fields={selected.parameters}
          values={form.parameterValues}
          disabled={disabled}
          onChange={onParameterChange}
        />
      ) : (
        <p className={styles.metaText}>
          {missingModel ? '模型定义暂不可见，参数沿用草稿快照。' : '选择模型后可编辑该模型定义的参数。'}
        </p>
      )}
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
  onApplyLibrary: () => void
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
      <div className={styles.actions}>
        <button
          className={styles.ghostButton}
          type="button"
          data-testid="narration-apply-library"
          disabled={disabled || !currentTask || form.libraryId.length === 0}
          onClick={onApplyLibrary}
        >
          套用人物与音色
        </button>
        {!currentTask ? <span className={styles.metaText}>先保存草稿再套用素材库。</span> : null}
      </div>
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
  onApplyLibrary: () => void
  onGenerate: () => void
  onTranscriptionSucceeded: () => void
  onPlan: () => void
  onCalibrate: () => void
  onSaveSegments: () => void
  onSegmentTaskChanged: () => void
}

type EditorFieldsProps = Omit<NarrationEditorProps, 'formError' | 'onSave' | 'onGenerate'> & {
  disabled: boolean
}

type NarrationAuxiliaryPanelsProps = Pick<
  EditorFieldsProps,
  | 'workspaceId'
  | 'projectId'
  | 'currentTask'
  | 'form'
  | 'canWrite'
  | 'busy'
  | 'onFieldChange'
  | 'onTranscriptionSucceeded'
  | 'onSegmentTaskChanged'
>

function NarrationAuxiliaryPanels(props: NarrationAuxiliaryPanelsProps) {
  return (
    <>
      <TranscriptionPanel
        workspaceId={props.workspaceId}
        projectId={props.projectId}
        currentTask={props.currentTask}
        script={props.form.script}
        canWrite={props.canWrite}
        busy={props.busy}
        onScriptChange={(value) => props.onFieldChange('script', value)}
        onSucceeded={props.onTranscriptionSucceeded}
      />
      <SegmentReviewPanel
        workspaceId={props.workspaceId}
        projectId={props.projectId}
        currentTask={props.currentTask}
        canWrite={props.canWrite}
        busy={props.busy}
        onChanged={props.onSegmentTaskChanged}
      />
    </>
  )
}

function EditorFields(props: EditorFieldsProps) {
  const { models, libraries, form, currentTask, disabled } = props
  const selected = selectedModelOf(models, form.modelProfileKey)
  const missingModel = form.modelProfileKey.length > 0 && selected === undefined
  const selectedLibrary = libraries.find((library) => library.id === form.libraryId)
  return (
    <>
      <BasicsFields form={form} disabled={disabled} onFieldChange={props.onFieldChange} />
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
      <ModelFields
        models={models}
        form={form}
        selected={selected}
        missingModel={missingModel}
        disabled={disabled}
        onFieldChange={(field, value) => {
          if (field === 'modelProfileKey') props.onModelChange(value)
          else props.onFieldChange(field, value)
        }}
        onParameterChange={props.onParameterChange}
      />
      <LibraryFields
        libraries={libraries}
        form={form}
        currentTask={currentTask}
        selectedLibrary={selectedLibrary}
        disabled={disabled}
        onFieldChange={props.onFieldChange}
        onApplyLibrary={props.onApplyLibrary}
      />
      <NarrationAuxiliaryPanels {...props} />
    </>
  )
}

export function NarrationEditor(props: NarrationEditorProps) {
  const disabled = props.busy || !props.canWrite
  return (
    <section className={styles.panel} data-testid="narration-editor">
      <EditorHeader currentTask={props.currentTask} formError={props.formError} />
      <EditorFields
        workspaceId={props.workspaceId}
        projectId={props.projectId}
        models={props.models}
        libraries={props.libraries}
        form={props.form}
        currentTask={props.currentTask}
        segmentDrafts={props.segmentDrafts}
        busy={props.busy}
        canWrite={props.canWrite}
        disabled={disabled}
        onFieldChange={props.onFieldChange}
        onModelChange={props.onModelChange}
        onParameterChange={props.onParameterChange}
        onSegmentFieldChange={props.onSegmentFieldChange}
        onApplyLibrary={props.onApplyLibrary}
        onTranscriptionSucceeded={props.onTranscriptionSucceeded}
        onPlan={props.onPlan}
        onCalibrate={props.onCalibrate}
        onSaveSegments={props.onSaveSegments}
        onSegmentTaskChanged={props.onSegmentTaskChanged}
      />
      <EditorActions
        currentTask={props.currentTask}
        disabled={disabled}
        onSave={props.onSave}
        onGenerate={props.onGenerate}
      />
    </section>
  )
}
