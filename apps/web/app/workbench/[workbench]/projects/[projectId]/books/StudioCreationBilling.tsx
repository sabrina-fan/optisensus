'use client'

import type { CreationBilling, CreationModel } from '../../../../../../lib/book-studio-creation-client.ts'
import {
  billingDescription,
  legacyBillingTerms,
  billingTermText,
  showsBillingTerms,
} from './studio-creation-model.ts'
import styles from './book-studio.module.css'
import statusStyles from './status.module.css'

export function ModelSummary({ model, testId }: { model: CreationModel; testId?: string }) {
  const expires = model.authorization.expiresAt
  return (
    <div className={statusStyles.terms} data-testid={testId}>
      <strong>
        {model.displayName}（{model.modelId}）
      </strong>
      <span>
        供应商 {model.provider} · 配置 v{model.configVersion} · 能力 {model.capabilities.join('、') || '无'}
      </span>
      <span>
        授权状态 {model.authorization.state} · {model.authorization.authorized ? '已授权' : '未授权'}
        {expires ? ` · 有效期至 ${expires}` : ''}
      </span>
      {model.unavailableReason ? (
        <span className={statusStyles.warning}>不可用原因：{model.unavailableReason}</span>
      ) : null}
    </div>
  )
}

export function BillingCard({
  billing,
  testId,
}: {
  billing: CreationBilling | null | undefined
  testId?: string
}) {
  if (billing === null || billing === undefined) {
    return (
      <p className={styles.note} data-testid={testId}>
        尚未配置计费条件，无法确认执行。
      </p>
    )
  }
  const description = billingDescription(billing)
  const legacy = showsBillingTerms(billing) ? legacyBillingTerms(billing.terms) : []
  return (
    <div className={statusStyles.terms} data-testid={testId}>
      <strong>计费条件：{description}</strong>
      <span>
        任务类型 {billing.taskKind} · 操作 {billing.operation} · 模型 {billing.model}
      </span>
      <span>
        定价规则 {billing.pricingRuleId ?? '未绑定'} · 版本 {billing.pricingRuleVersion ?? '-'}
      </span>
      {showsBillingTerms(billing) &&
      !billing.terms.every((term) => description.includes(billingTermText(term))) ? (
        <ul>
          {billing.terms.map((term, index) => (
            <li key={index}>{billingTermText(term)}</li>
          ))}
        </ul>
      ) : null}
      {legacy.length > 0 && (
        <details>
          <summary>旧版协议明细</summary>
          {legacy.join('；')}
        </details>
      )}
      <code>计费摘要 {billing.digest}</code>
    </div>
  )
}
