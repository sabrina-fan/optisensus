import { useRef } from 'react'
import type { NarrationForm } from '../../../../../../lib/narration-form.ts'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import type { NarrationDraftController } from './use-narration-draft.ts'
import { ToolButton } from './StudioTool.tsx'
import { StudioIcon } from './StudioIcon.tsx'
import { NarrationDraftStatus } from './NarrationDraftStatus.tsx'
import studio from './studio.module.css'
import styles from './narration.module.css'
type HeaderProps = {
  props: {
    form: NarrationForm
    currentTask: JmTask | null
    formError: string | null
    draft: NarrationDraftController
    onSave: () => void
    onFieldChange: (key: keyof NarrationForm, value: string) => void
  }
  disabled: boolean
}
export function EditorHeader({ props, disabled }: HeaderProps) {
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
          {currentTask && <NarrationDraftStatus draft={props.draft} />}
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
        <div className={studio.tools} role="group" aria-label="任务操作">
          <button
            type="button"
            aria-label="任务改名"
            title="任务改名"
            disabled={disabled}
            onClick={() => {
              title.current?.focus()
              title.current?.select()
            }}
          >
            <StudioIcon name="rename" />
          </button>
          <ToolButton tool="settings" />
          <ToolButton tool="presets" />
          {currentTask && <ToolButton tool="round" />}
          {currentTask && <ToolButton tool="generation">中断恢复</ToolButton>}
        </div>
      </div>
      {formError ? (
        <p className={styles.noticeError} role="alert" data-testid="narration-form-error">
          {formError}
        </p>
      ) : null}
    </header>
  )
}
