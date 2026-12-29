'use client'

import { WorkspacePanel } from '../../../../blocks/WorkspacePanel.tsx'
import type { NarrationForm } from '../../../../../../lib/narration-form.ts'
import { libraryAuthorizationText, libraryOptionLabel } from '../../../../../../lib/narration-format.ts'
import type { JmLibrary, JmTask } from '../../../../../../lib/narration-types.ts'
import { VoiceReferenceActions } from './NarrationTimingPanel.tsx'
import styles from './narration.module.css'

type FieldChange = (field: keyof NarrationForm, value: string) => void

function LibraryOptionText({ library }: { library: JmLibrary }) {
  return <>{libraryOptionLabel(library)}</>
}

type LibraryFieldsProps = {
  canWrite: boolean
  libraries: readonly JmLibrary[]
  form: NarrationForm
  currentTask: JmTask | null
  selectedLibrary: JmLibrary | undefined
  disabled: boolean
  onFieldChange: FieldChange
  onApplyLibrary: (measure?: boolean) => void
}

type LibrarySelectProps = Pick<LibraryFieldsProps, 'libraries' | 'form' | 'disabled' | 'onFieldChange'>

function LibrarySelect({ libraries, form, disabled, onFieldChange }: LibrarySelectProps) {
  const selectedInList = libraries.some((library) => library.id === form.libraryId)
  return (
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
  )
}

function TaskMediaSummary({ currentTask }: { currentTask: JmTask | null }) {
  const person = currentTask?.media.person
  const voice = currentTask?.media.voice
  const libraryName = currentTask?.libraryName
  if (!libraryName && !person && !voice) {
    return (
      <p className={styles.metaText} data-testid="narration-task-library">
        <span data-testid="narration-task-media">尚未套用人物与音色</span>
      </p>
    )
  }
  return (
    <>
      <p className={styles.selectedLine} data-testid="narration-task-library">
        当前任务已套用：{libraryName ?? '未套用'}
      </p>
      <p className={styles.metaText} data-testid="narration-task-media">
        {person && voice
          ? `人物 ${person.fileName}（${person.sourceLibraryName} r${person.sourceLibraryRevision}）· 音色 ${voice.fileName}（${voice.sourceLibraryName} r${voice.sourceLibraryRevision}）`
          : '尚未套用人物与音色'}
      </p>
    </>
  )
}

export function LibraryFields({
  canWrite,
  libraries,
  form,
  currentTask,
  selectedLibrary,
  disabled,
  onFieldChange,
  onApplyLibrary,
}: LibraryFieldsProps) {
  const fields = (
    <>
      <LibrarySelect libraries={libraries} form={form} disabled={disabled} onFieldChange={onFieldChange} />
      <VoiceReferenceActions
        currentTask={currentTask}
        libraryId={form.libraryId}
        disabled={disabled}
        onApplyLibrary={onApplyLibrary}
      />
    </>
  )
  return (
    <div className={styles.sectionBlock}>
      {selectedLibrary ? (
        <p className={styles.metaText} data-testid="narration-library-authorization">
          授权范围：{libraryAuthorizationText(selectedLibrary)}
        </p>
      ) : null}
      <TaskMediaSummary currentTask={currentTask} />
      {canWrite ? <WorkspacePanel label="选择人物与音色">{fields}</WorkspacePanel> : fields}
    </div>
  )
}
