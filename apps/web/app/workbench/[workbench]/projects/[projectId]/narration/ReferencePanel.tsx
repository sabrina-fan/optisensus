'use client'

import type { ReferenceRole, ReferenceState } from '../../../../../../lib/jm-reference-types.ts'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import { AppearanceCopySection } from './ReferenceAppearanceCopySection.tsx'
import { ReferenceReconfirmBar } from './ReferenceReconfirmBar.tsx'
import { RoleCard } from './ReferenceRoleCard.tsx'
import { WardrobeSection } from './ReferenceWardrobeSection.tsx'
import { REFERENCE_ROLES } from './reference-panel-format.ts'
import { createReferencePanelActions, type ReferencePanelActions } from './reference-panel-actions.ts'
import { useReferencePanelDrafts, type ReferencePanelDraftState } from './use-reference-panel-drafts.ts'
import type { ReferenceEditorState } from './use-reference-state.ts'
import styles from './narration.module.css'

function ReferencePanelHead({ canWrite, lockedTask }: { canWrite: boolean; lockedTask: JmTask | null }) {
  return (
    <div className={styles.panelHead} data-testid="jm-reference-header">
      <div>
        <h3>参考素材</h3>
        {lockedTask ? (
          <p className={styles.readonlyNote} role="status" data-testid="jm-reference-locked">
            本轮已有费用、视频或提交记录，全部参考素材已锁定，无法上传、绑定或移除。
            {canWrite ? '如需更换，请在「剪辑稿导出与同任务重新制作」中选择「重新制作（保存历史）」。' : null}
            {canWrite && lockedTask.kind === 'tour' ? '也可在下方「复制换装」中选择「复制为新任务」。' : null}
          </p>
        ) : (
          <p className={styles.metaText}>
            请在生成或导入分段视频前选好参考素材。本轮产生费用或已有分段视频后，全部参考素材将锁定。
          </p>
        )}
      </div>
      {!canWrite ? (
        <span className={styles.readonlyNote} data-testid="jm-reference-readonly">
          只读模式：仅可查看参考素材与换装关系
        </span>
      ) : null}
    </div>
  )
}

function ReferencePanelStatus(props: {
  currentTask: JmTask | null
  reference: ReferenceEditorState
  busy: boolean
}) {
  const { currentTask, reference, busy } = props
  const state = reference.state
  return (
    <>
      {!currentTask ? (
        <p className={styles.metaText} data-testid="jm-reference-needs-task">
          请先保存草稿后再管理参考素材。
        </p>
      ) : null}
      {currentTask && reference.loading && state === null ? (
        <p className={styles.metaText} data-testid="jm-reference-loading">
          正在加载参考素材状态…
        </p>
      ) : null}
      {currentTask && reference.error && state === null ? (
        <div className={styles.actions} data-testid="jm-reference-load-error">
          <span className={styles.noticeError}>{reference.error}</span>
          <button
            className={styles.ghostButton}
            type="button"
            data-testid="jm-reference-reload"
            disabled={busy}
            onClick={() => reference.refresh()}
          >
            重新加载
          </button>
        </div>
      ) : null}
    </>
  )
}

function RoleCardBinding(props: {
  role: ReferenceRole
  state: ReferenceState
  reference: ReferenceEditorState
  disabled: boolean
  drafts: ReferencePanelDraftState
  actions: ReferencePanelActions
}) {
  const { role, state, reference, disabled, drafts, actions } = props
  return (
    <RoleCard
      role={role}
      view={state.references[role]}
      lastResult={reference.lastResults[role]}
      previewUrl={reference.previewUrls[role]}
      error={reference.roleErrors[role]}
      disabled={disabled || reference.locked}
      previewDisabled={disabled}
      crop={drafts.crops[role]}
      trim={role === 'wardrobe' || role === 'scene_image' ? undefined : drafts.trims[role]}
      file={drafts.files[role]}
      attachVersion={drafts.attachVersions[role]}
      onCropChange={(field, value) => drafts.setCropField(role, field, value)}
      onTrimChange={
        role === 'wardrobe' || role === 'scene_image'
          ? undefined
          : (field, value) => drafts.setTrimField(role, field, value)
      }
      onFileChange={(file) => drafts.setFile(role, file)}
      onAttachVersionChange={(value) => drafts.setAttachVersion(role, value)}
      onUpload={() => actions.uploadOf(role)}
      onAttach={() => actions.attachOf(role)}
      onRemove={() => reference.remove(role)}
      onPreview={() => reference.preview(role)}
    />
  )
}

function ReferenceRoleCards(props: {
  state: ReferenceState
  reference: ReferenceEditorState
  disabled: boolean
  drafts: ReferencePanelDraftState
  actions: ReferencePanelActions
}) {
  const { state, reference, disabled, drafts, actions } = props
  return (
    <>
      {REFERENCE_ROLES.map((role) => (
        <RoleCardBinding
          key={role}
          role={role}
          state={state}
          reference={reference}
          disabled={disabled}
          drafts={drafts}
          actions={actions}
        />
      ))}
    </>
  )
}

type ReferencePanelContentProps = {
  currentTask: JmTask
  state: ReferenceState
  reference: ReferenceEditorState
  disabled: boolean
  drafts: ReferencePanelDraftState
  actions: ReferencePanelActions
  onOpenTask: (taskId: string) => void
}

function ReferenceTourSections(props: ReferencePanelContentProps) {
  const { currentTask, state, reference, disabled, drafts, actions, onOpenTask } = props
  return (
    <>
      <RoleCardBinding
        role="location"
        state={state}
        reference={reference}
        disabled={disabled}
        drafts={drafts}
        actions={actions}
      />
      <WardrobeSection
        state={state}
        reference={reference}
        disabled={disabled}
        crop={drafts.wardrobeCrop}
        onCropChange={drafts.setWardrobeCropField}
        onExtract={actions.extractOfWardrobe}
      />
      <AppearanceCopySection
        currentTask={currentTask}
        state={state}
        reference={reference}
        disabled={disabled}
        onOpenTask={onOpenTask}
      />
    </>
  )
}

function ReferencePanelContent(props: ReferencePanelContentProps) {
  const { currentTask, state, reference, disabled, drafts, actions, onOpenTask } = props
  return (
    <>
      <ReferenceReconfirmBar
        state={state}
        disabled={disabled}
        error={reference.reconfirmError}
        onReconfirm={reference.reconfirm}
      />
      <ReferenceRoleCards
        state={state}
        reference={reference}
        disabled={disabled}
        drafts={drafts}
        actions={actions}
      />
      {currentTask.kind === 'tour' ? (
        <ReferenceTourSections
          currentTask={currentTask}
          state={state}
          reference={reference}
          disabled={disabled}
          drafts={drafts}
          actions={actions}
          onOpenTask={onOpenTask}
        />
      ) : null}
    </>
  )
}

type ReferencePanelInnerProps = {
  reference: ReferenceEditorState
  currentTask: JmTask | null
  canWrite: boolean
  busy: boolean
  disabled: boolean
  onOpenTask: (taskId: string) => void
}

function ReferencePanelInner(props: ReferencePanelInnerProps) {
  const { reference, currentTask, canWrite, busy, disabled, onOpenTask } = props
  const drafts = useReferencePanelDrafts()
  const actions = createReferencePanelActions(drafts, reference)
  const state = reference.state?.taskId === currentTask?.id ? reference.state : null
  return (
    <section className={styles.sectionBlock} data-testid="jm-reference-panel">
      <ReferencePanelHead canWrite={canWrite} lockedTask={reference.locked ? currentTask : null} />
      <ReferencePanelStatus currentTask={currentTask} reference={reference} busy={busy} />
      {currentTask && state ? (
        <ReferencePanelContent
          currentTask={currentTask}
          state={state}
          reference={reference}
          disabled={reference.locked ? busy || !canWrite : disabled}
          drafts={drafts}
          actions={actions}
          onOpenTask={onOpenTask}
        />
      ) : null}
    </section>
  )
}

export function ReferencePanel(props: {
  reference: ReferenceEditorState
  currentTask: JmTask | null
  canWrite: boolean
  busy: boolean
  disabled: boolean
  onOpenTask: (taskId: string) => void
}) {
  const task = props.currentTask
  return <ReferencePanelInner key={task ? `${task.id}:${task.round_key}` : 'none'} {...props} />
}
