'use client'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import { DialogTranscript } from './DialogControls.tsx'
import { MediaTurns } from './MediaTurns.tsx'
import { ReferenceFields } from './ReferenceFields.tsx'
import { RunResult } from './RunResult.tsx'
import { ReasoningField, RunForm } from './RunForm.tsx'
import { SystemSkillField } from './SystemSkillField.tsx'
import { ToolModeField } from './ToolModeField.tsx'
import { TurnScopeFields } from './TurnScopeFields.tsx'
import type { AssistantRunProps } from './run-panel-types.ts'
import { useMediaChat } from './use-media-chat.ts'
import { useRunExecution, type useRunPanelState } from './use-run-panel.ts'
import styles from './AssistantLab.module.css'

type ConversationProps = AssistantRunProps & { settings: ReturnType<typeof useRunPanelState> }

function useConversationExecution(props: ConversationProps) {
  const { canvas, canWrite, settings } = props
  return useRunExecution({
    workspaceId: props.workspaceId,
    canvasId: canvas?.id ?? '',
    canvasVersion: canvas?.version ?? 0,
    profile: settings.profile,
    selectedGrantId: settings.selectedGrantId,
    grant: settings.media ? undefined : settings.grant,
    canWrite,
    canvas,
    readable: settings.readable,
    onMutated: props.onMutated,
  })
}

function TurnContext({
  state,
  canvas,
  readable,
}: {
  state: ReturnType<typeof useRunExecution>
  canvas: CanvasProject | null
  readable: readonly string[]
}) {
  if (state.dialog.interaction.questions || state.approval) return <DialogTranscript state={state} />
  return (
    <>
      <DialogTranscript state={state} />
      <TurnScopeFields scope={state.scope} running={state.running} />
      <ReferenceFields state={state} canvas={canvas} readable={readable} />
    </>
  )
}

function ConversationForm(props: {
  execution: ReturnType<typeof useRunExecution>
  settings: ReturnType<typeof useRunPanelState>
  workspaceId: string
  canvas: CanvasProject | null
}) {
  const { execution: state, settings } = props
  const waiting = !!state.dialog.interaction.questions
  return (
    <RunForm
      capabilities={settings.capabilities}
      profileKey={settings.profileKey}
      message={state.message}
      activeGrants={settings.activeGrants}
      selectedGrantId={settings.selectedGrantId}
      running={state.running}
      waitingForChoices={waiting}
      disabled={state.disabled || waiting}
      onProfileChange={settings.setProfileKey}
      onMessageChange={state.setMessage}
      onGrantChange={settings.setSelectedGrantId}
      onRun={state.run}
    >
      <ReasoningField state={state} />
      {settings.grant ? <ToolModeField state={state} modes={settings.profile?.chatModes} /> : null}
      {state.canSelectSkill && (
        <SystemSkillField
          workspaceId={props.workspaceId}
          value={state.systemSkill}
          disabled={state.running}
          onChange={state.setSkill}
        />
      )}
      <TurnContext state={state} canvas={props.canvas} readable={settings.readable} />
    </RunForm>
  )
}

export function LabConversation(props: ConversationProps) {
  const { canvas, settings } = props
  const execution = useConversationExecution(props)
  return (
    <section className={styles.panel} data-testid="assistant-run-panel">
      <div className={styles.panelHeader}>
        <h2 className={styles.panelTitle}>3. 画布助手与工具调用</h2>
        <span className={styles.muted}>受控工具调用</span>
      </div>
      <p className={styles.hint}>
        每轮默认只读。需要修改画布时，请先选择授权和本轮操作，生成的变更由你确认后才会应用。
      </p>
      {settings.capabilityError ? (
        <p className={styles.errorBanner} role="alert" data-testid="model-error">
          {settings.capabilityError}
        </p>
      ) : null}
      <ConversationForm
        execution={execution}
        settings={settings}
        workspaceId={props.workspaceId}
        canvas={canvas}
      />
      {execution.error ? (
        <p
          className={styles.status}
          data-state="error"
          data-testid="run-error"
          data-code={execution.error.code}
        >
          {execution.error.message}（{execution.error.code}）
          {execution.error.code === 'INVALID_MODEL_PARAMETERS' ? '本轮未发送。' : '保持输入不变可重试本轮。'}
        </p>
      ) : null}
      {execution.result ? <RunResult result={execution.result} /> : null}
    </section>
  )
}

export function LabMediaConversation(
  props: AssistantRunProps & {
    canvas: CanvasProject
    profile: ModelCapability
    settings: ReturnType<typeof useRunPanelState>
  },
) {
  const { canvas, settings, workspaceId, canWrite } = props
  const chat = useMediaChat({ ...props, canvasId: canvas.id, grantId: settings.selectedGrantId })
  const grant = settings.media
  if (!grant) return null
  return (
    <section className={styles.panel} data-testid="assistant-run-panel">
      <h2 className={styles.panelTitle}>3. 画布助手 · 媒体对话</h2>
      <p className={styles.hint}>每轮提问调用文本模型。媒体操作需要另行确认，刷新只读取已有回执。</p>
      <RunForm
        {...settings}
        running={chat.running}
        message={chat.message}
        disabled={!canWrite || chat.pending || chat.unavailable}
        onProfileChange={settings.setProfileKey}
        onGrantChange={settings.setSelectedGrantId}
        onMessageChange={chat.setMessage}
        onRun={chat.run}
      >
        <ReasoningField state={chat} />
        <MediaTurns
          chat={chat}
          workspaceId={workspaceId}
          canvas={canvas}
          grant={grant}
          canWrite={canWrite}
          profileKey={props.profile.profileKey}
        />
        {chat.error ? (
          <p role="alert" className={styles.status}>
            {chat.error}
          </p>
        ) : null}
        <ReferenceFields state={chat} canvas={canvas} readable={settings.readable} />
      </RunForm>
    </section>
  )
}
