'use client'
import { useId, useState, type ReactNode } from 'react'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'
import { mediaTool } from './media-tools.ts'
import type { AssistantGrant } from './assistant-types.ts'
import styles from './AssistantLab.module.css'

export type Turn = { number: number; question: string; answer: string }

function SparkGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path
        d="M11 4l1.7 5 5 1.7-5 1.7L11 17.4l-1.7-5-5-1.7 5-1.7L11 4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2" fill="currentColor" />
    </svg>
  )
}

export function EmptyState() {
  return (
    <div className={styles.chatEmpty} data-testid="assistant-empty">
      <span className={styles.emptyGlyph} aria-hidden="true">
        <SparkGlyph />
      </span>
      <h3>从一个想法开始</h3>
      <p>描述故事、画面或要修改的内容。助手会先给出建议，画布修改都需你确认。</p>
    </div>
  )
}

export function TurnList({ turns, showAnswers }: { turns: readonly Turn[]; showAnswers: boolean }) {
  return (
    <div data-testid="history-transcript" className={styles.chatTurns}>
      {turns.map((turn, index) => (
        <article key={turn.number} className={styles.chatTurn}>
          <span className={styles.chatMeta}>第 {turn.number} 轮</span>
          <p className={styles.chatQuestion}>{turn.question}</p>
          {index < turns.length - 1 || showAnswers ? (
            <p className={styles.chatAnswer}>{turn.answer}</p>
          ) : null}
        </article>
      ))}
    </div>
  )
}

function grantLabel(grant: AssistantGrant) {
  const tools = grant.allowedTools
    .map((name) => mediaTool(name)?.label)
    .filter(Boolean)
    .join('、')
  return `${tools || '画布工具 · …' + grant.id.slice(-8)}（${grant.revision}）`
}

function ModelSelect(props: {
  capabilities: readonly ModelCapability[]
  profileKey: string
  running: boolean
  onChange: (value: string) => void
}) {
  return (
    <label className={styles.chipField} htmlFor="assistant-profile">
      <span className={styles.srOnly}>模型配置</span>
      <select
        id="assistant-profile"
        className={styles.chipSelect}
        data-testid="model-profile-select"
        value={props.profileKey}
        onChange={(event) => props.onChange(event.target.value)}
        disabled={props.running || props.capabilities.length === 0}
      >
        {props.capabilities.length === 0 ? <option value="">暂无模型</option> : null}
        {!props.profileKey && props.capabilities.length > 0 ? (
          <option value="" disabled>
            请重新选择模型
          </option>
        ) : null}
        {props.capabilities.map((item) => (
          <option key={item.profileKey} value={item.profileKey}>
            {item.profileKey}
          </option>
        ))}
      </select>
    </label>
  )
}

function GrantSelect(props: {
  activeGrants: readonly AssistantGrant[]
  selectedGrantId: string
  running: boolean
  descriptionId: string
  onChange: (value: string) => void
}) {
  const selected = props.activeGrants.find((grant) => grant.id === props.selectedGrantId)
  return (
    <label className={styles.chipField} htmlFor="assistant-grant">
      <span className={styles.srOnly}>授权</span>
      <select
        id="assistant-grant"
        className={styles.chipSelect}
        data-testid="grant-select"
        aria-describedby={selected ? props.descriptionId : undefined}
        value={props.selectedGrantId}
        onChange={(event) => props.onChange(event.target.value)}
        disabled={props.running}
      >
        <option value="">普通对话</option>
        {props.activeGrants.map((grant) => (
          <option key={grant.id} value={grant.id}>
            {grantLabel(grant)}
          </option>
        ))}
      </select>
    </label>
  )
}

type ComposerData = {
  capabilities: readonly ModelCapability[]
  profileKey: string
  activeGrants: readonly AssistantGrant[]
  selectedGrantId: string
  message: string
  running: boolean
  disabled: boolean
  inputDisabled: boolean
}

type ComposerHandlers = {
  onProfileChange: (value: string) => void
  onGrantChange: (value: string) => void
  onMessageChange: (value: string) => void
  onRun: () => void
}

function ComposerToolbar(
  props: Pick<
    ComposerData,
    'capabilities' | 'profileKey' | 'activeGrants' | 'selectedGrantId' | 'running' | 'disabled' | 'message'
  > &
    Pick<ComposerHandlers, 'onProfileChange' | 'onGrantChange' | 'onRun'> & {
      open: boolean
      onToggle: () => void
      descriptionId: string
    },
) {
  const canSend = !props.disabled && !props.running && !!props.profileKey && props.message.trim().length > 0
  return (
    <div className={styles.composerRow}>
      <ModelSelect
        capabilities={props.capabilities}
        profileKey={props.profileKey}
        running={props.running}
        onChange={props.onProfileChange}
      />
      <GrantSelect
        activeGrants={props.activeGrants}
        selectedGrantId={props.selectedGrantId}
        running={props.running}
        descriptionId={props.descriptionId}
        onChange={props.onGrantChange}
      />
      <button
        type="button"
        className={styles.paramsButton}
        data-testid="assistant-options-toggle"
        aria-expanded={props.open}
        aria-controls="assistant-options"
        onClick={props.onToggle}
      >
        参数
      </button>
      <button
        type="button"
        className={styles.sendButton}
        data-testid="assistant-run"
        disabled={!canSend}
        onClick={props.onRun}
      >
        {props.running ? '发送中' : '发送'}
      </button>
    </div>
  )
}

function ComposerMeta(props: {
  capabilities: readonly ModelCapability[]
  profileKey: string
  selectedGrantId: string
  descriptionId: string
}) {
  const grant = props.selectedGrantId
  const model = props.capabilities.find((item) => item.profileKey === props.profileKey)
  return (
    <>
      {grant ? (
        <div id={props.descriptionId} className={styles.chipGrant}>
          授权编号 <span className={styles.mono}>{grant}</span>
        </div>
      ) : null}
      {model ? (
        <p className={styles.modelMeta} data-testid="model-capability-meta">
          当前模型：{model.profileKey} · {model.modelId}
        </p>
      ) : (
        <p className={styles.composerHint} data-testid="model-empty">
          {props.capabilities.length
            ? '原模型不可用，请重新选择模型。'
            : '还没有可用的文本模型，请联系管理员在模型设置中发布。'}
        </p>
      )}
    </>
  )
}

export function Composer(props: ComposerData & ComposerHandlers & { options: ReactNode }) {
  const [open, setOpen] = useState(false)
  const descriptionId = useId()
  return (
    <div className={styles.composerWrap}>
      <div
        id="assistant-options"
        className={styles.optionsSheet}
        data-testid="assistant-options"
        hidden={!open}
      >
        {props.options}
      </div>
      <div data-testid="run-form" className={styles.composer}>
        <div className={styles.composerBox}>
          <label className={styles.srOnly} htmlFor="assistant-message">
            助手消息
          </label>
          <textarea
            id="assistant-message"
            className={styles.composerInput}
            data-testid="assistant-message"
            value={props.message}
            disabled={props.inputDisabled}
            maxLength={4000}
            placeholder="描述创作目标，或让我继续操作画布"
            rows={2}
            onChange={(event) => props.onMessageChange(event.target.value)}
          />
          <ComposerToolbar
            capabilities={props.capabilities}
            profileKey={props.profileKey}
            activeGrants={props.activeGrants}
            selectedGrantId={props.selectedGrantId}
            running={props.running}
            disabled={props.disabled}
            message={props.message}
            open={open}
            descriptionId={descriptionId}
            onToggle={() => setOpen((value) => !value)}
            onProfileChange={props.onProfileChange}
            onGrantChange={props.onGrantChange}
            onRun={props.onRun}
          />
        </div>
        <ComposerMeta
          capabilities={props.capabilities}
          profileKey={props.profileKey}
          selectedGrantId={props.selectedGrantId}
          descriptionId={descriptionId}
        />
      </div>
    </div>
  )
}
