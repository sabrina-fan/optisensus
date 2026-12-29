'use client'

import { ModelFee } from '../../../../lib/model-fee.tsx'
import { formatDateTime, type ModelInvocation } from '../../../../lib/model-settings-model.ts'
import styles from './ModelSettingsPanel.module.css'
import { errorCodeLabel, invocationStatusLabel } from './model-settings-ui.ts'

function InvocationHeader({
  invocation,
  refreshing,
  onRefresh,
}: {
  invocation: ModelInvocation
  refreshing: boolean
  onRefresh: (invocationId: string) => void
}) {
  return (
    <div className={styles.inlineForm}>
      <strong data-testid="model-invocation-status">{invocationStatusLabel(invocation.status)}</strong>
      <span className={styles.badge}>v{invocation.configVersion}</span>
      <span className={styles.metaText}>
        {invocation.provider} / {invocation.modelId} · {invocation.profileKey}
      </span>
      <span className={styles.metaText}>{formatDateTime(invocation.createdAt)}</span>
      <button
        className={styles.smallButton}
        type="button"
        data-testid="model-invocation-refresh"
        disabled={refreshing}
        onClick={() => onRefresh(invocation.invocationId)}
      >
        {refreshing ? '刷新中…' : '刷新状态'}
      </button>
    </div>
  )
}

function InvocationMetaGrid({ invocation }: { invocation: ModelInvocation }) {
  return (
    <div className={styles.metaGrid}>
      <div>
        <span className={styles.metaText}>任务 ID</span>
        <code className={styles.code}>{invocation.invocationId}</code>
      </div>
      <div>
        <span className={styles.metaText}>受理固定版本</span>
        <span data-testid="model-invocation-version">{`v${invocation.configVersion} · ${invocation.modelId}`}</span>
      </div>
      <div>
        <span className={styles.metaText}>用途</span>
        <span>{invocation.purpose}</span>
      </div>
      <div>
        <span className={styles.metaText}>凭据别名</span>
        <code className={styles.code}>{invocation.credentialAlias}</code>
      </div>
      <div>
        <span className={styles.metaText}>参数</span>
        <code className={styles.code}>{JSON.stringify(invocation.parameters)}</code>
      </div>
      <div>
        <span className={styles.metaText}>输入摘要</span>
        <code className={styles.code}>{invocation.inputDigest}</code>
      </div>
    </div>
  )
}

function InvocationCard({
  invocation,
  refreshing,
  onRefresh,
}: {
  invocation: ModelInvocation
  refreshing: boolean
  onRefresh: (invocationId: string) => void
}) {
  const outputText =
    invocation.output === null || invocation.output === undefined
      ? null
      : JSON.stringify(invocation.output, null, 2)
  return (
    <article
      className={styles.invocationItem}
      data-testid="model-invocation-item"
      data-invocation-id={invocation.invocationId}
      data-config-version={invocation.configVersion}
      data-model-id={invocation.modelId}
      data-status={invocation.status}
    >
      <InvocationHeader invocation={invocation} refreshing={refreshing} onRefresh={onRefresh} />
      <InvocationMetaGrid invocation={invocation} />
      {invocation.usage && (
        <p className={styles.metaText}>
          供应商费用 <ModelFee usage={invocation.usage} /> · 输入 {invocation.usage.inputTokens ?? '—'} / 输出{' '}
          {invocation.usage.outputTokens ?? '—'} / 合计 {invocation.usage.totalTokens ?? '—'} Token · 时长{' '}
          {invocation.usage.audioMs ?? '—'} 毫秒
        </p>
      )}
      {invocation.error ? (
        <p className={styles.noticeError} data-testid="model-invocation-error">
          {errorCodeLabel(invocation.error.code)}（{invocation.error.code}）
        </p>
      ) : null}
      {outputText ? (
        <pre className={styles.pre} data-testid="model-invocation-output">
          {outputText}
        </pre>
      ) : null}
    </article>
  )
}

export function InvocationHistory({
  invocations,
  refreshingIds,
  onRefresh,
}: {
  invocations: readonly ModelInvocation[]
  refreshingIds: ReadonlySet<string>
  onRefresh: (invocationId: string) => void
}) {
  return (
    <div className={styles.section} data-testid="model-invocations">
      <div className={styles.sectionHead}>
        <div>
          <h3>我的调用记录</h3>
          <p className={styles.hint}>
            受理后固定版本、模型、参数与凭据引用；刷新状态不会切换版本或重复扣费。
          </p>
        </div>
      </div>
      {invocations.length === 0 ? (
        <p className={styles.metaText} data-testid="model-invocations-empty">
          尚未提交模型调用。
        </p>
      ) : (
        <div className={styles.list}>
          {invocations.map((invocation) => (
            <InvocationCard
              key={invocation.invocationId}
              invocation={invocation}
              refreshing={refreshingIds.has(invocation.invocationId)}
              onRefresh={onRefresh}
            />
          ))}
        </div>
      )}
    </div>
  )
}
