import { useId, useRef, useState } from 'react'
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
    promptLoadError: string | null
    refreshPrompts: () => void
    onSave: () => void
    onFieldChange: (key: keyof NarrationForm, value: string) => void
  }
  projectHeader?: React.ReactNode
  notice?: React.ReactNode
  disabled: boolean
}
export function EditorHeader({ props, projectHeader, notice, disabled }: HeaderProps) {
  const { currentTask, formError } = props
  const promptError = props.draft.restoringPrompts && props.promptLoadError
  const toolsId = useId()
  const [expanded, setExpanded] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const title = useRef<HTMLInputElement>(null)
  return (
    <header
      className={studio.work}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !expanded || !toggle.current?.getClientRects().length) return
        setExpanded(false)
        toggle.current.focus()
      }}
    >
      {projectHeader || notice ? (
        <div className={studio.projectRow}>
          {projectHeader}
          {notice ? <div className={studio.projectNotice}>{notice}</div> : null}
        </div>
      ) : null}
      <TaskLine props={props} title={title} disabled={disabled} />
      {currentTask && (
        <button
          type="button"
          className={studio.taskToggle}
          ref={toggle}
          aria-expanded={expanded}
          aria-controls={toolsId}
          onClick={() => setExpanded(!expanded)}
        >
          任务工具
        </button>
      )}
      <TaskTools id={toolsId} title={title} disabled={disabled} saved={!!currentTask} />
      {promptError || formError ? (
        <p className={styles.noticeError} role="alert" data-testid="narration-form-error">
          {promptError ? (
            <>
              提示词加载失败，草稿已保留。{promptError}
              <button
                type="button"
                className={styles.ghostButton}
                disabled={disabled}
                onClick={props.refreshPrompts}
              >
                重试核对提示词
              </button>
            </>
          ) : (
            formError
          )}
        </p>
      ) : null}
    </header>
  )
}

type TitleRef = { title: React.RefObject<HTMLInputElement | null> }
function TaskLine({ props, title, disabled }: HeaderProps & TitleRef) {
  const { currentTask, form } = props
  const checking = props.draft.restoringPrompts
  const saveLabel = currentTask ? '保存全部修改' : '保存草稿'
  const checkingLabel = props.promptLoadError ? '核对失败' : '正在核对提示词'
  return (
    <div className={studio.taskLine}>
      <div className={studio.taskIdentity}>
        <span className={studio.eyebrow}>{currentTask ? '当前任务' : '新建任务'}</span>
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
      </div>
      <div className={studio.statusRow}>
        <div className={studio.stateGroup}>
          {currentTask && <NarrationDraftStatus draft={props.draft} />}
          <span className={styles.badge} data-testid="narration-task-version">
            {currentTask ? 'v' + currentTask.version : '未保存'}
          </span>
        </div>
        <button
          type="button"
          className={studio.save}
          data-testid="narration-task-save"
          disabled={disabled || checking}
          aria-live="polite"
          onClick={props.onSave}
        >
          {checking ? checkingLabel : saveLabel}
        </button>
      </div>
    </div>
  )
}
function TaskTools({
  id,
  title,
  disabled,
  saved,
}: TitleRef & { id: string; disabled: boolean; saved: boolean }) {
  return (
    <div id={id} className={studio.tools} role="group" aria-label="任务操作">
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
      {saved && <ToolButton tool="round" />}
      {saved && <ToolButton tool="generation">中断恢复</ToolButton>}
    </div>
  )
}
