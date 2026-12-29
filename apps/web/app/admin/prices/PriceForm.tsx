'use client'
import type { FormEvent } from 'react'
import {
  bases,
  inputs,
  units,
  type PriceHistory,
  type PriceVersion,
} from '../../../lib/model-settings-prices.ts'
import controls from './PriceControls.module.css'
import styles from './PriceEditor.module.css'
import type { PriceNotice } from './use-price-request.ts'

export type PriceDraft = { row?: PriceVersion; enabled: boolean }

function options(values: Record<string, string>) {
  return Object.entries(values).map(([key, label]) => (
    <option key={key} value={key}>
      {label}
    </option>
  ))
}

export function PriceForm({
  history,
  draft,
  busy,
  notice,
  onSubmit,
  onReset,
}: {
  history: PriceHistory
  draft: PriceDraft
  busy: boolean
  notice: PriceNotice | undefined
  onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>
  onReset: () => void
}) {
  const { row, enabled } = draft
  return (
    <section>
      <h2>
        {!enabled ? '停用估价' : row ? '更新估价' : '创建估价'} · {history.profileKey} v
        {history.profileVersion}
      </h2>
      <p>
        渠道 {history.channel}　模型 {history.modelId}　
        {row
          ? '基于 ' + row.priceVersion + ' 发布新版本，保留原记录。'
          : '更新、停用需新版本。同一规格和输入类型按最新生效版本核价。'}
      </p>
      <form
        aria-busy={busy || undefined}
        className={controls.form + ' ' + styles.fields}
        onSubmit={(event) => {
          void onSubmit(event)
        }}
      >
        <input type="hidden" name="profileKey" value={history.profileKey} />
        <input type="hidden" name="modelId" value={history.modelId} />
        <input type="hidden" name="profileVersion" value={history.profileVersion} />
        <input type="hidden" name="enabled" value={String(enabled)} />
        <ScopeFields {...draft} />
        <UnitFields {...draft} />
        <EstimateFields {...draft} />
        <VersionFields limit={history.limit} />
        <div className={styles.actions}>
          <button className="os-button os-button--primary" disabled={busy} type="submit">
            {busy ? '提交中…' : enabled ? '发布估价' : '确认停用'}
          </button>
          {row && (
            <button className="os-button os-button--ghost" disabled={busy} type="button" onClick={onReset}>
              取消
            </button>
          )}
          {notice && <p role={notice.ok ? 'status' : 'alert'}>{notice.message}</p>}
        </div>
      </form>
    </section>
  )
}

function ScopeFields({ row }: PriceDraft) {
  return (
    <>
      <label>
        规格
        <input
          name="resolution"
          required
          pattern="default|[1-9][0-9]{0,3}p"
          defaultValue={row?.resolution ?? '720p'}
          readOnly={!!row}
        />
      </label>
      <label>
        输入类型
        <select name="inputType" defaultValue={row?.inputType ?? 'text'}>
          {options(row ? { [row.inputType]: inputs[row.inputType] } : inputs)}
        </select>
      </label>
    </>
  )
}

function UnitFields({ row, enabled }: PriceDraft) {
  return (
    <>
      <label>
        计价单位
        <select name="unit" defaultValue={row?.unit}>
          {options(!enabled && row ? { [row.unit]: units[row.unit] } : units)}
        </select>
      </label>
      <label>
        每份单位数
        <input
          name="perUnits"
          required
          type="number"
          min="1"
          max="2147483647"
          defaultValue={row?.perUnits ?? 1}
          readOnly={!enabled}
        />
      </label>
      <label>
        估算基准
        <select name="estimateBasis" defaultValue={row?.estimateBasis}>
          {options(!enabled && row ? { [row.estimateBasis]: bases[row.estimateBasis] } : bases)}
        </select>
      </label>
    </>
  )
}

function EstimateFields({ row, enabled }: PriceDraft) {
  return (
    <>
      <label>
        估算单位数
        <input
          name="estimateUnits"
          required
          type="number"
          min="1"
          max="2147483647"
          defaultValue={row?.estimateUnits ?? 1}
          readOnly={!enabled}
        />
      </label>
      <label>
        最低单位数
        <input
          name="minimumUnits"
          required
          type="number"
          min="0"
          max="2147483647"
          defaultValue={row?.minimumUnits ?? 0}
          readOnly={!enabled}
        />
      </label>
      <label>
        单价（元）
        <input
          name="amount"
          required
          inputMode="decimal"
          placeholder="最多 6 位小数"
          defaultValue={row?.amount}
          readOnly={!enabled}
        />
      </label>
    </>
  )
}

function VersionFields({ limit }: { limit: PriceHistory['limit'] }) {
  return (
    <>
      <label>
        渠道预算上限（元）
        <input
          name="limit"
          required
          inputMode="decimal"
          defaultValue={limit?.amount}
          readOnly={limit !== null}
          placeholder="首次发布时创建账户"
        />
      </label>
      <label>
        价格版本
        <input required name="priceVersion" maxLength={128} placeholder="新的唯一标识" />
      </label>
      <label className={styles.date}>
        生效时间（本地，留空立即）
        <input name="effectiveAt" type="datetime-local" step="1" />
      </label>
    </>
  )
}
