'use client'
import { useEffect, useRef, type RefObject } from 'react'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import { Composer, EmptyState, TurnList } from './EmbeddedParts.tsx'
import { DialogInteraction } from './DialogInteraction.tsx'
import { DialogControls, SummaryOption } from './DialogControls.tsx'
import { MediaTurns } from './MediaTurns.tsx'
import { ModelTechnicalDetails } from './ModelTechnicalDetails.tsx'
import { ReferenceFields } from './ReferenceFields.tsx'
import { RunResult } from './RunResult.tsx'
import { ReasoningField } from './RunForm.tsx'
import { SystemSkillField } from './SystemSkillField.tsx'
import { ToolModeField } from './ToolModeField.tsx'
import { TurnScopeFields } from './TurnScopeFields.tsx'
import type { AssistantGrant } from './assistant-types.ts'
import type { AssistantRunProps } from './run-panel-types.ts'
import { useMediaChat } from './use-media-chat.ts'
import { useRunExecution, type useRunPanelState } from './use-run-panel.ts'
import styles from './AssistantLab.module.css'

type Settings = ReturnType<typeof useRunPanelState>
type Execution = ReturnType<typeof useRunExecution>

function ChatOptions(props: {
  state: Execution
  settings: Settings
  workspaceId: string
  canvas: CanvasProject | null
}) {
  const { state, settings } = props
  const waiting = !!state.dialog.interaction.questions || !!state.approval
  return (
    <>
      <DialogControls state={state} />
      <div className={styles.optionFields}>
        <ReasoningField state={state} />
        {settings.grant ? <ToolModeField state={state} modes={settings.profile?.chatModes} /> : null}
        {state.canSelectSkill ? (
          <SystemSkillField
            workspaceId={props.workspaceId}
            value={state.systemSkill}
            disabled={state.running}
            onChange={state.setSkill}
          />
        ) : null}
      </div>
      {waiting ? null : (
        <>
          <TurnScopeFields scope={state.scope} running={state.running} />
          <ReferenceFields state={state} canvas={props.canvas} readable={settings.readable} />
          <SummaryOption state={state} />
        </>
      )}
      <ModelTechnicalDetails selected={settings.profile} />
    </>
  )
}

function useStreamRef() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = ref.current
    if (element) element.scrollTop = element.scrollHeight
  })
  return ref
}

function useEmbeddedExecution(props: AssistantRunProps, settings: Settings) {
  const { canvas } = props
  return useRunExecution({
    workspaceId: props.workspaceId,
    canvasId: canvas?.id ?? '',
    canvasVersion: canvas?.version ?? 0,
    profile: settings.profile,
    selectedGrantId: settings.selectedGrantId,
    grant: settings.media ? undefined : settings.grant,
    canWrite: props.canWrite,
    canvas,
    readable: settings.readable,
    onMutated: props.onMutated,
  })
}

function ChatLog(props: { settings: Settings; state: Execution; stream: RefObject<HTMLDivElement | null> }) {
  const { settings, state } = props
  return (
    <div ref={props.stream} className={styles.chatStream}>
      {settings.capabilityError ? (
        <p className={styles.errorBanner} role="alert" data-testid="model-error">
          {settings.capabilityError}
        </p>
      ) : null}
      <TurnList turns={state.turns} showAnswers={!state.result} />
      {state.turns.length === 0 && !state.result ? <EmptyState /> : null}
      {state.result ? <RunResult result={state.result} /> : null}
      <DialogInteraction key={state.dialog.key} state={state} />
      {state.error ? (
        <p
          className={styles.chatError}
          data-state="error"
          data-testid="run-error"
          data-code={state.error.code}
        >
          {state.error.message}（{state.error.code}）
          {state.error.code === 'INVALID_MODEL_PARAMETERS' ? '本轮未发送。' : '保持输入不变可重试本轮。'}
        </p>
      ) : null}
    </div>
  )
}

function EmbeddedConversation(props: AssistantRunProps & { settings: Settings }) {
  const { canvas, settings } = props
  const execution = useEmbeddedExecution(props, settings)
  const stream = useStreamRef()
  const waiting = !!execution.dialog.interaction.questions
  return (
    <section className={`${styles.panel} ${styles.embeddedPanel}`} data-testid="assistant-run-panel">
      <ChatLog settings={settings} state={execution} stream={stream} />
      <Composer
        capabilities={settings.capabilities}
        profileKey={settings.profileKey}
        activeGrants={settings.activeGrants}
        selectedGrantId={settings.selectedGrantId}
        message={execution.message}
        running={execution.running}
        disabled={execution.disabled || waiting}
        inputDisabled={execution.running || waiting}
        options={
          <ChatOptions
            state={execution}
            settings={settings}
            workspaceId={props.workspaceId}
            canvas={canvas}
          />
        }
        onProfileChange={settings.setProfileKey}
        onGrantChange={settings.setSelectedGrantId}
        onMessageChange={execution.setMessage}
        onRun={execution.run}
      />
    </section>
  )
}

function MediaOptions(props: {
  chat: ReturnType<typeof useMediaChat>
  canvas: CanvasProject
  profile: ModelCapability
  settings: Settings
}) {
  return (
    <>
      <div className={styles.optionFields}>
        <ReasoningField state={props.chat} />
      </div>
      <ReferenceFields state={props.chat} canvas={props.canvas} readable={props.settings.readable} />
      <ModelTechnicalDetails selected={props.profile} />
    </>
  )
}

function MediaLog(props: {
  chat: ReturnType<typeof useMediaChat>
  canvas: CanvasProject
  grant: AssistantGrant
  workspaceId: string
  profileKey: string
  canWrite: boolean
  stream: RefObject<HTMLDivElement | null>
}) {
  const { chat } = props
  const turns = chat.history?.turns ?? []
  return (
    <div ref={props.stream} className={styles.chatStream}>
      <div data-testid="history-transcript" className={styles.chatTurns}>
        <MediaTurns
          chat={chat}
          workspaceId={props.workspaceId}
          canvas={props.canvas}
          grant={props.grant}
          canWrite={props.canWrite}
          profileKey={props.profileKey}
        />
      </div>
      {turns.length === 0 && !props.grant.allowedTools.includes('hypit_build_svml') ? <EmptyState /> : null}
      {chat.error ? (
        <p role="alert" className={styles.chatError}>
          {chat.error}
        </p>
      ) : null}
    </div>
  )
}

function EmbeddedMediaConversation(
  props: AssistantRunProps & { canvas: CanvasProject; profile: ModelCapability; settings: Settings },
) {
  const { canvas, profile, settings } = props
  const chat = useMediaChat({
    workspaceId: props.workspaceId,
    canvasId: canvas.id,
    grantId: settings.selectedGrantId,
    profile,
    onMutated: props.onMutated,
    refresh: props.refresh,
  })
  const stream = useStreamRef()
  const grant = settings.media
  if (!grant) return null
  const disabled = !props.canWrite || chat.pending || chat.unavailable
  return (
    <section className={`${styles.panel} ${styles.embeddedPanel}`} data-testid="assistant-run-panel">
      <MediaLog
        chat={chat}
        canvas={canvas}
        grant={grant}
        workspaceId={props.workspaceId}
        profileKey={profile.profileKey}
        canWrite={props.canWrite}
        stream={stream}
      />
      <Composer
        capabilities={settings.capabilities}
        profileKey={settings.profileKey}
        activeGrants={settings.activeGrants}
        selectedGrantId={settings.selectedGrantId}
        message={chat.message}
        running={chat.running}
        disabled={disabled}
        inputDisabled={chat.running}
        options={<MediaOptions chat={chat} canvas={canvas} profile={profile} settings={settings} />}
        onProfileChange={settings.setProfileKey}
        onGrantChange={settings.setSelectedGrantId}
        onMessageChange={chat.setMessage}
        onRun={chat.run}
      />
    </section>
  )
}

function embeddedKey(props: AssistantRunProps, settings: Settings) {
  return JSON.stringify([
    props.workspaceId,
    props.canvas?.id,
    props.canvas?.version,
    settings.selectedGrantId,
    settings.grant?.revision,
    settings.profileKey,
    settings.profile?.configVersion,
  ])
}

export function EmbeddedPanel(props: AssistantRunProps & { settings: Settings }) {
  const { canvas, settings } = props
  if (settings.media && canvas && settings.profile) {
    return (
      <EmbeddedMediaConversation
        key={JSON.stringify([
          props.workspaceId,
          settings.media.revision,
          canvas.id,
          canvas.version,
          settings.media.id,
          settings.profileKey,
          settings.profile.configVersion,
        ])}
        {...props}
        canvas={canvas}
        profile={settings.profile}
        settings={settings}
      />
    )
  }
  return <EmbeddedConversation key={embeddedKey(props, settings)} {...props} settings={settings} />
}
