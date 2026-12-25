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

function ReferencePanelHead({ canWrite }: { canWrite: boolean }) {
  return (
    <div className={styles.panelHead}>
      <div>
        <h3>人物、产品与同服装参考</h3>
        <p className={styles.metaText}>
          参考素材只会绑定到当前用户与当前工作空间可用的处理后资产版本；替换仅影响真正受影响的后续分段。
        </p>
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
          请先保存草稿后再管理人物、产品与服装参考。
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
      disabled={disabled}
      crop={drafts.crops[role]}
      trim={role === 'wardrobe' ? undefined : drafts.trims[role]}
      file={drafts.files[role]}
      attachVersion={drafts.attachVersions[role]}
      onCropChange={(field, value) => drafts.setCropField(role, field, value)}
      onTrimChange={
        role === 'wardrobe' ? undefined : (field, value) => drafts.setTrimField(role, field, value)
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
  const state = reference.state
  return (
    <section className={styles.sectionBlock} data-testid="jm-reference-panel">
      <ReferencePanelHead canWrite={canWrite} />
      <ReferencePanelStatus currentTask={currentTask} reference={reference} busy={busy} />
      {currentTask && state ? (
        <ReferencePanelContent
          currentTask={currentTask}
          state={state}
          reference={reference}
          disabled={disabled}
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
  return <ReferencePanelInner key={props.currentTask?.id ?? 'none'} {...props} />
}
