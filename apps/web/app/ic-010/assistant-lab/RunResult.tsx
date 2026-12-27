import type { AssistantRunResponse, AssistantToolResult } from './assistant-types.ts'
import { GenerationReadout } from './GenerationReadout.tsx'
import { toolLabel } from './dialog-interaction.ts'
import styles from './AssistantLab.module.css'

function formatUsage(usage: unknown): string {
  if (typeof usage !== 'object' || usage === null || Array.isArray(usage)) return '—'
  const total = (usage as Record<string, unknown>).totalTokens
  return typeof total === 'number' ? `${total} tokens` : '—'
}

function ToolResults({ results }: { results: readonly AssistantToolResult[] }) {
  if (results.length === 0) {
    return (
      <p className={styles.muted} data-testid="tool-results-empty">
        本次调用未执行画布工具。
      </p>
    )
  }
  return (
    <ul className={styles.list} data-testid="tool-results">
      {results.map((result, index) => (
        <li key={result.callId} data-testid={`tool-result-${index}`} data-tool={result.name}>
          <span className={styles.mono}>{result.name}</span>（{toolLabel(result)}）
          <GenerationReadout tool={result} />
        </li>
      ))}
    </ul>
  )
}

export function RunResult({ result }: { result: AssistantRunResponse }) {
  const { invocation } = result
  return (
    <div className={styles.reply} data-testid="run-result">
      <div className={styles.card}>
        <div className={styles.row}>
          <span className={styles.badge} data-outcome="ok">
            模型回复
          </span>
          <strong data-testid="run-reply">{result.reply}</strong>
        </div>
        <div className={styles.muted} data-testid="run-invocation">
          {invocation.profileKey} · {invocation.provider} / {invocation.modelId} · {invocation.status} ·{' '}
          {formatUsage(invocation.usage)}
        </div>
        <ToolResults results={result.toolResults} />
        {result.change ? (
          <p className={styles.muted} data-testid="run-change" data-change-id={result.change.id}>
            已保存待确认变更 <span className={styles.mono}>{result.change.id}</span>：{result.change.summary}
            （未自动应用，画布仍为 v{result.canvasVersion}）
          </p>
        ) : (
          <p className={styles.muted} data-testid="run-no-change">
            本次调用未生成画布变更。
          </p>
        )}
      </div>
    </div>
  )
}
