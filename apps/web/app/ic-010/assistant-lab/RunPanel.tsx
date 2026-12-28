'use client'
import { ToolModeField } from './ToolModeField.tsx'
import { useId } from 'react'
import { RunResult } from './RunResult.tsx'
import { SystemSkillField } from './SystemSkillField.tsx'
import { TurnScopeFields } from './TurnScopeFields.tsx'
import { DialogTranscript } from './DialogControls.tsx'
import { ReferenceFields } from './ReferenceFields.tsx'
import { useMediaChat } from './use-media-chat.ts'
import { MediaTurns } from './MediaTurns.tsx'
import { mediaTool } from './media-tools.ts'
import type { CanvasProject } from '../../../lib/canvas-archive-types.ts'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import type { AssistantGrant } from './assistant-types.ts'
import { useRunExecution, useRunPanelState } from './use-run-panel.ts'
import styles from './AssistantLab.module.css'

type Props = {
  workspaceId: string
  canvas: CanvasProject | null
  grants: readonly AssistantGrant[]
  canWrite: boolean
  onMutated: () => void
  refresh: () => void
}

function ProfileField(props: {
  capabilities: readonly ModelCapability[]
  profileKey: string
  running: boolean
  onProfileChange: (value: string) => void
}) {
  return (
    <label className={`${styles.field} ${styles.modelField}`} htmlFor="assistant-profile">
      模型配置
      <select
        id="assistant-profile"
        className={styles.select}
        data-testid="model-profile-select"
        value={props.profileKey}
        onChange={(event) => props.onProfileChange(event.target.value)}
        disabled={props.running || props.capabilities.length === 0}
      >
        {props.capabilities.length === 0 ? <option value="">暂无可用文本模型</option> : null}
        {props.capabilities.map((item) => (
          <option key={item.profileKey} value={item.profileKey}>
            {item.profileKey} · {item.modelId}（{item.provider}）
          </option>
        ))}
      </select>
    </label>
  )
}

function GrantField(props: {
  activeGrants: readonly AssistantGrant[]
  selectedGrantId: string
  running: boolean
  onGrantChange: (value: string) => void
}) {
  const description = useId()
  const selected = props.activeGrants.find((grant) => grant.id === props.selectedGrantId)
  return (
    <div className={styles.grantField}>
      <label className={styles.field} htmlFor="assistant-grant">
        授权
        <select
          id="assistant-grant"
          aria-describedby={selected ? description : undefined}
          className={styles.select}
          data-testid="grant-select"
          value={props.selectedGrantId}
          onChange={(event) => props.onGrantChange(event.target.value)}
          disabled={props.running}
        >
          <option value="">不使用授权（普通对话）</option>
          {props.activeGrants.map((grant) => (
            <option key={grant.id} value={grant.id}>
              {grant.allowedTools
                .map((n) => mediaTool(n)?.label)
                .filter(Boolean)
                .join('、') || `画布工具 · …${grant.id.slice(-8)}`}
              （{grant.revision}）
            </option>
          ))}
        </select>
      </label>
      {selected ? (
        <div id={description} className={styles.grantNumber}>
          授权编号 <span className={styles.mono}>{selected.id}</span>
        </div>
      ) : null}
    </div>
  )
}

function MessageField(props: {
  running: boolean
  message: string
  onMessageChange: (value: string) => void
}) {
  return (
    <>
      <label className={styles.muted} htmlFor="assistant-message">
        助手消息
      </label>
      <textarea
        id="assistant-message"
        className={styles.textarea}
        data-testid="assistant-message"
        value={props.message}
        disabled={props.running}
        maxLength={4000}
        onChange={(event) => props.onMessageChange(event.target.value)}
      />
    </>
  )
}

function RunControls(props: {
  disabled: boolean
  running: boolean
  profileKey: string
  message: string
  onRun: () => void
}) {
  const disabled = props.disabled || props.running || !props.profileKey || props.message.trim().length === 0
  return (
    <div className={styles.row}>
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="assistant-run"
        disabled={disabled}
        onClick={props.onRun}
      >
        {props.running ? '调用中…' : '运行画布助手'}
      </button>
      <span className={styles.muted}>未选择授权时仅进行普通对话。</span>
    </div>
  )
}

function ReasoningField({
  state,
}: {
  state: Pick<ReturnType<typeof useRunExecution>, 'running' | 'reasoning' | 'setReasoning'>
}) {
  return (
    <label className={styles.field}>
      推理模式
      <select
        className={styles.select}
        disabled={state.running}
        value={state.reasoning}
        onChange={(event) => {
          const value = event.target.value
          if (value === 'profile' || value === 'on' || value === 'off') state.setReasoning(value)
        }}
      >
        <option value="profile">沿用档案</option>
        <option value="on">开启推理</option>
        <option value="off">关闭推理</option>
      </select>
    </label>
  )
}

function RunForm(props: {
  waitingForChoices?: boolean
  children: React.ReactNode
  capabilities: readonly ModelCapability[]
  profileKey: string
  message: string
  activeGrants: readonly AssistantGrant[]
  selectedGrantId: string
  running: boolean
  disabled: boolean
  onProfileChange: (value: string) => void
  onMessageChange: (value: string) => void
  onGrantChange: (value: string) => void
  onRun: () => void
}) {
  const selected = props.capabilities.find((item) => item.profileKey === props.profileKey)
  return (
    <div data-testid="run-form">
      <div className={styles.row}>
        <ProfileField
          capabilities={props.capabilities}
          profileKey={props.profileKey}
          running={props.running}
          onProfileChange={props.onProfileChange}
        />
        <GrantField
          activeGrants={props.activeGrants}
          selectedGrantId={props.selectedGrantId}
          running={props.running}
          onGrantChange={props.onGrantChange}
        />
      </div>
      {selected ? (
        <p className={`${styles.muted} ${styles.modelInfo}`} data-testid="model-capability-meta">
          配置：{selected.profileKey} · 网关动态模型：{selected.provider} / {selected.modelId} · 配置版本{' '}
          {selected.configVersion}
        </p>
      ) : (
        <p className={styles.hint} data-testid="model-empty">
          当前工作空间没有已发布且可用的 text.generate 模型配置，请先在模型设置发布或等待管理员配置。
        </p>
      )}
      {props.children}
      <MessageField
        running={props.running || !!props.waitingForChoices}
        message={props.message}
        onMessageChange={props.onMessageChange}
      />
      <RunControls
        disabled={props.disabled}
        running={props.running}
        profileKey={props.profileKey}
        message={props.message}
        onRun={props.onRun}
      />
    </div>
  )
}

export function RunPanel(props: Props) {
  const { canvas } = props
  const state = useRunPanelState({
    workspaceId: props.workspaceId,
    canvas,
    grants: props.grants,
  })
  if (state.media && canvas && state.profile)
    return (
      <MediaConversation
        key={JSON.stringify([
          props.workspaceId,
          state.media.revision,
          canvas.id,
          canvas.version,
          state.media.id,
          state.profileKey,
          state.profile.configVersion,
        ])}
        {...props}
        canvas={canvas}
        profile={state.profile}
        settings={state}
      />
    )
  return (
    <Conversation
      key={JSON.stringify([
        props.workspaceId,
        canvas?.id,
        canvas?.version,
        state.selectedGrantId,
        state.grant?.revision,
        state.profileKey,
        state.profile?.configVersion,
      ])}
      {...props}
      settings={state}
    />
  )
}

type ConversationProps = Props & { settings: ReturnType<typeof useRunPanelState> }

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

function Conversation(props: ConversationProps) {
  const { canvas, settings } = props
  const execution = useConversationExecution(props)
  const state = { ...settings, ...execution }
  return (
    <section className={styles.panel} data-testid="assistant-run-panel">
      <div className={styles.panelHeader}>
        <h2 className={styles.panelTitle}>3. 画布助手与工具调用</h2>
        <span className={styles.muted}>模型与参数来自 SH-004 能力目录</span>
      </div>
      <p className={styles.hint}>
        每轮默认只读。需要修改画布时，请先选择授权和本轮操作，生成的变更由你确认后才会应用。
      </p>
      {state.capabilityError ? (
        <p className={styles.errorBanner} role="alert" data-testid="model-error">
          {state.capabilityError}
        </p>
      ) : null}
      <RunForm
        capabilities={state.capabilities}
        profileKey={state.profileKey}
        message={state.message}
        activeGrants={state.activeGrants}
        selectedGrantId={state.selectedGrantId}
        running={state.running}
        waitingForChoices={!!state.dialog.interaction.questions}
        disabled={state.disabled || !!state.dialog.interaction.questions}
        onProfileChange={state.setProfileKey}
        onMessageChange={state.setMessage}
        onGrantChange={state.setSelectedGrantId}
        onRun={state.run}
      >
        <ReasoningField state={execution} />
        {settings.grant ? <ToolModeField state={execution} modes={settings.profile?.chatModes} /> : null}
        {execution.canSelectSkill && (
          <SystemSkillField
            workspaceId={props.workspaceId}
            value={execution.systemSkill}
            disabled={state.running}
            onChange={execution.setSkill}
          />
        )}
        <TurnContext state={execution} canvas={canvas} readable={settings.readable} />
      </RunForm>
      {state.error ? (
        <p className={styles.status} data-state="error" data-testid="run-error" data-code={state.error.code}>
          {state.error.message}（{state.error.code}）
          {state.error.code === 'INVALID_MODEL_PARAMETERS' ? '本轮未发送。' : '保持输入不变可重试本轮。'}
        </p>
      ) : null}
      {state.result ? <RunResult result={state.result} /> : null}
    </section>
  )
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

function MediaConversation(
  props: Props & {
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
