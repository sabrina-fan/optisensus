import { DialogInteraction } from './DialogInteraction.tsx'
import { useEffect, useRef } from 'react'
import type { useRunExecution } from './use-run-panel.ts'
import styles from './AssistantLab.module.css'
export function DialogControls({ state }: { state: ReturnType<typeof useRunExecution> }) {
  const { dialog, running } = state
  return (
    <>
      <div className={styles.row}>
        <label className={styles.field}>
          历史记录
          <select
            className={styles.select}
            data-testid="history-select"
            value={dialog.key}
            disabled={state.submitting}
            onChange={(e) => state.open(e.target.value)}
          >
            <option value="">新对话</option>
            {dialog.sessions.map((s, i) => (
              <option key={s.key} value={s.key}>
                {i + 1} · {s.title}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className={styles.primaryButton}
          data-testid="history-new"
          disabled={state.submitting}
          onClick={() => state.open('')}
        >
          新对话
        </button>
        {dialog.earlier ? (
          <button type="button" disabled={running} onClick={() => void dialog.open(dialog.earlier, true)}>
            查看更早记录
          </button>
        ) : null}
      </div>
      {dialog.failed ? <p role="alert">无法核实历史记录，请检查授权与画布版本后刷新。</p> : null}
    </>
  )
}

export function SummaryOption({ state }: { state: ReturnType<typeof useRunExecution> }) {
  const { summary, dialog, result } = state
  const through = dialog.checkpointThrough
  return (
    <>
      {dialog.contextStart > 1 ? (
        <p role="status" className={styles.hint}>
          {through > 0 ? '长期检查点已覆盖第 ' + (through === 1 ? '1' : '1–' + through) + ' 轮。' : ''}
          下一轮发送第 {dialog.contextStart} 轮起的完整对话。
          {dialog.contextStart > through + 1 ? '未摘要的更早记录仅供回看。' : ''}
        </p>
      ) : null}
      {result?.summaryCount ? (
        <p role="status" className={styles.hint}>
          本轮摘要调用 {result.summaryCount} 次
        </p>
      ) : null}
      <label className={styles.hint}>
        <input
          type="checkbox"
          checked={summary.accepted}
          disabled={state.running || !summary.profile}
          onChange={(e) => summary.setAccepted(e.target.checked)}
        />
        本轮允许摘要 · 最多额外调用 2 次，可能扣费
      </label>
      <p className={styles.hint}>
        超出窗口时，使用当前模型 {summary.profile?.modelId}（v{summary.profile?.configVersion}
        ）生成长期检查点和步骤摘要，各限一次。摘要仅作参考，不执行工具或审批。原文可回看，已有检查点会继续使用。
      </p>
    </>
  )
}
export function DialogTranscript({ state }: { state: ReturnType<typeof useRunExecution> }) {
  const transcript = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const list = transcript.current
    if (list) list.scrollTop = list.scrollHeight
  }, [state.dialog.key])
  return (
    <>
      <DialogControls state={state} />
      <div ref={transcript} data-testid="history-transcript" className={styles.transcript}>
        {state.turns.map((turn, index) => (
          <div key={turn.number} className={styles.card}>
            <strong>
              第 {turn.number} 轮 · {turn.question}
            </strong>
            {index < state.turns.length - 1 || !state.result ? <p>{turn.answer}</p> : null}
          </div>
        ))}
      </div>
      <DialogInteraction key={state.dialog.key} state={state} />
      {!state.dialog.interaction.questions && !state.approval ? <SummaryOption state={state} /> : null}
    </>
  )
}
