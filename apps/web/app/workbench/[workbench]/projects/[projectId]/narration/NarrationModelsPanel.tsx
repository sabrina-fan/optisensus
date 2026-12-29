'use client'
import { cnyFromMicros } from '../../../../../../lib/cny.ts'
import { unknownFeeLabel } from '../../../../../../lib/usage-units.ts'
import { feeUnit, usageText, usageUnit } from '../../../../../../lib/usage-amount.ts'

import { useState } from 'react'
import { BudgetUnitTotals } from '../../../../BudgetUnitTotals.tsx'
import { errorMessageOf } from '../../../../../../lib/narration-client.ts'
import {
  formatAmount,
  modelAuthorizationText,
  modelStatusText,
  unitLabel,
} from '../../../../../../lib/narration-format.ts'
import type { ModelCapability } from '../../../../../../lib/model-settings-model.ts'
import type { JmBudget, JmModels, NarrationNotice } from '../../../../../../lib/narration-types.ts'
import styles from './narration.module.css'

function accountAmounts(a: JmBudget['accounts'][number]) {
  if (a.unit !== feeUnit) return a
  if (a.currency !== 'CNY')
    return {
      unit: a.unit,
      limitAmount: null,
      settledAmount: null,
      reservedAmount: null,
      reversedAmount: null,
      availableAmount: null,
    }
  return {
    ...a,
    limitAmount: cnyFromMicros(a.limitAmount) ?? null,
    reservedAmount: cnyFromMicros(a.reservedAmount) ?? null,
    settledAmount: cnyFromMicros(a.settledAmount) ?? null,
    reversedAmount: cnyFromMicros(a.reversedAmount) ?? null,
    availableAmount: cnyFromMicros(a.availableAmount) ?? null,
  }
}
function ModelCard({ model }: { model: ModelCapability }) {
  const status = modelStatusText(model)
  const parameters = Object.keys(model.parameters)
  return (
    <article
      className={model.available ? styles.modelCard : styles.modelCardBlocked}
      data-testid="narration-model-card"
      data-profile-key={model.profileKey}
      data-available={String(model.available)}
      data-authorization-state={model.authorization.state}
      data-config-version={model.configVersion}
      data-unavailable-reason={model.unavailableReason ?? ''}
    >
      <div className={styles.modelHead}>
        <strong>{model.displayName}</strong>
        <span className={model.available ? styles.okBadge : styles.dangerBadge}>{status}</span>
      </div>
      <div className={styles.modelMeta}>
        <code>{model.profileKey}</code>
        <span>v{model.configVersion}</span>
        <span>
          {model.provider} / {model.modelId}
        </span>
      </div>
      <p className={styles.modelLine} data-testid={`narration-model-status-${model.profileKey}`}>
        {status} · 授权{modelAuthorizationText(model.authorization)}
      </p>
      <p className={styles.metaText}>
        能力 {model.capabilities.join('、')}
        {model.rateLimit ? ` · 限流 ${model.rateLimit.maxRequests} 次 / ${model.rateLimit.windowMs}ms` : ''}
      </p>
      <p className={styles.metaText}>参数 {parameters.length > 0 ? parameters.join('、') : '无'}</p>
    </article>
  )
}

function BudgetAccountRow({ account }: { account: JmBudget['accounts'][number] }) {
  const fee = account.unit === feeUnit
  const label = fee
    ? account.currency === 'CNY'
      ? usageUnit(account.unit)
      : unknownFeeLabel
    : unitLabel(account.unit)
  const display = fee
    ? (n: number) => usageText(account.unit, account.currency === 'CNY' ? n : null)
    : formatAmount
  return (
    <div
      className={styles.budgetRow}
      data-testid="narration-budget-account"
      data-unit={account.unit}
      data-model={account.model}
    >
      <div>
        <strong>{label}</strong>
        <code>{account.model}</code>
      </div>
      <div className={styles.budgetAmounts}>
        <span>可用 {display(account.availableAmount)}</span>
        <span>总额 {display(account.limitAmount)}</span>
        <span>已结算 {display(account.settledAmount)}</span>
        <span>预留 {display(account.reservedAmount)}</span>
        <span>冲正 {display(account.reversedAmount)}</span>
      </div>
    </div>
  )
}

function BudgetBlock({ budget }: { budget: JmBudget | null }) {
  const accounts = budget?.accounts ?? []
  const totals = accounts.map(accountAmounts)
  return (
    <section className={styles.budgetPanel} data-testid="narration-budget">
      <div className={styles.subHead}>
        <h3>预算与额度</h3>
        <span className={styles.badge}>按当前平台身份</span>
      </div>
      {budget ? (
        <>
          <BudgetUnitTotals showCny accounts={totals} testPrefix="narration-budget" groupDigits />
          {budget.accounts.length === 0 ? (
            <p className={styles.metaText} data-testid="narration-budget-empty">
              当前身份尚未配置预算额度。
            </p>
          ) : (
            <div className={styles.budgetList}>
              {budget.accounts.map((account) => (
                <BudgetAccountRow key={`${account.model}:${account.unit}`} account={account} />
              ))}
            </div>
          )}
        </>
      ) : (
        <p className={styles.metaText}>预算额度尚未加载。</p>
      )}
    </section>
  )
}

export function NarrationModelsPanel({
  models,
  onRefresh,
  setNotice,
}: {
  models: JmModels | null
  onRefresh: () => Promise<unknown>
  setNotice: (notice: NarrationNotice | null) => void
}) {
  const [refreshing, setRefreshing] = useState(false)
  async function refresh(): Promise<void> {
    setRefreshing(true)
    setNotice(null)
    try {
      await onRefresh()
      setNotice({ tone: 'ok', text: '已刷新授权模型与预算' })
    } catch (error) {
      setNotice({ tone: 'error', text: errorMessageOf(error) })
    } finally {
      setRefreshing(false)
    }
  }
  return (
    <section className={styles.panel} data-testid="narration-models-panel">
      <div className={styles.panelHead}>
        <div>
          <h2>授权模型与预算</h2>
          <p className={styles.metaText}>
            仅展示当前平台身份在视频生成用途下已发布的模型与授权状态，不展示任何供应商密钥。
          </p>
        </div>
        <button
          className={styles.ghostButton}
          type="button"
          data-testid="narration-models-refresh"
          disabled={refreshing}
          onClick={() => {
            void refresh()
          }}
        >
          {refreshing ? '刷新中…' : '刷新模型与预算'}
        </button>
      </div>
      {models && models.models.length > 0 ? (
        <div className={styles.modelGrid} data-testid="narration-model-list">
          {models.models.map((model) => (
            <ModelCard key={model.profileKey} model={model} />
          ))}
        </div>
      ) : (
        <p className={styles.metaText} data-testid="narration-models-empty">
          {models ? '当前平台没有已发布的视频生成模型。' : '授权模型尚未加载。'}
        </p>
      )}
      <BudgetBlock budget={models?.budget ?? null} />
    </section>
  )
}
