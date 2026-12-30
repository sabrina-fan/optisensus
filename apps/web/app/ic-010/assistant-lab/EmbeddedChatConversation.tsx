'use client'
import type { RefObject } from 'react'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import { Composer, EmptyState, TurnList } from './EmbeddedParts.tsx'
import { DialogInteraction } from './DialogInteraction.tsx'
import { DialogControls, SummaryOption } from './DialogControls.tsx'
import { ModelTechnicalDetails } from './ModelTechnicalDetails.tsx'
import { ReferenceFields } from './ReferenceFields.tsx'
import { RunResult } from './RunResult.tsx'
import { ReasoningField } from './RunForm.tsx'
import { SkillPicker } from './SkillPicker.tsx'
import { ToolModeField } from './ToolModeField.tsx'
import { TurnScopeFields } from './TurnScopeFields.tsx'
import type { AssistantRunProps } from './run-panel-types.ts'
import { useAssistantConversationRun, type useRunExecution, type useRunPanelState } from './use-run-panel.ts'
import { useStreamRef } from './use-stream-ref.ts'
import styles from './AssistantLab.module.css'

type Settings = ReturnType<typeof useRunPanelState>
type Execution = ReturnType<typeof useRunExecution>

function ChatOptions(props: {
  state: Execution
  canWrite: boolean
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
          <SkillPicker
            workspaceId={props.workspaceId}
            value={state.selectedSkills}
            disabled={state.running || !props.canWrite}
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

export function EmbeddedConversation(props: AssistantRunProps & { settings: Settings }) {
  const { canvas, settings } = props
  const execution = useAssistantConversationRun(props, settings)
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
        inputDisabled={(execution.running && !execution.dialog.loading) || waiting}
        options={
          <ChatOptions
            state={execution}
            canWrite={props.canWrite}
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
