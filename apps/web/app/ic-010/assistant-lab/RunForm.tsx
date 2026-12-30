'use client'
import { useId, type ReactNode } from 'react'
import { ModelTechnicalDetails } from './ModelTechnicalDetails.tsx'
import { mediaTool } from './media-tools.ts'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import type { AssistantGrant } from './assistant-types.ts'
import type { useRunExecution } from './use-run-panel.ts'
import styles from './AssistantLab.module.css'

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
        {!props.profileKey && props.capabilities.length > 0 ? (
          <option value="" disabled>
            请重新选择模型
          </option>
        ) : null}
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

export function ReasoningField({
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

export function RunForm(props: {
  waitingForChoices?: boolean
  children: ReactNode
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
      <MessageField
        running={props.running || !!props.waitingForChoices}
        message={props.message}
        onMessageChange={props.onMessageChange}
      />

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
          当前模型：{selected.profileKey} · {selected.modelId}
        </p>
      ) : (
        <p className={styles.hint} data-testid="model-empty">
          {props.capabilities.length
            ? '原模型不可用，请重新选择模型。'
            : '当前工作空间还没有可用的文本模型配置，请联系管理员在模型设置中发布后再试。'}
        </p>
      )}
      {props.children}
      <RunControls
        disabled={props.disabled}
        running={props.running}
        profileKey={props.profileKey}
        message={props.message}
        onRun={props.onRun}
      />
      <ModelTechnicalDetails selected={selected} />
    </div>
  )
}
