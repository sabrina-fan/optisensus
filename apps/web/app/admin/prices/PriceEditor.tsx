'use client'
import { useRouter } from 'next/navigation.js'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  bases,
  inputs,
  units,
  type PriceHistory,
  type PriceVersion,
} from '../../../lib/model-settings-prices.ts'
import { saveEstimate } from './actions.ts'
import shared from '../roles/roles.module.css'
import styles from './prices.module.css'

type Draft = { row?: PriceVersion; enabled: boolean }
function options(values: Record<string, string>) {
  return Object.entries(values).map(([key, label]) => (
    <option key={key} value={key}>
      {label}
    </option>
  ))
}

function Editor({ history, draft, onReset }: { history: PriceHistory; draft: Draft; onReset: () => void }) {
  const { row, enabled } = draft
  const { busy, notice, submit } = useEstimateSubmission()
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
        className={shared.form + ' ' + styles.fields}
        onSubmit={(event) => {
          void submit(event)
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

export function PriceEditor({ history }: { history: PriceHistory }) {
  const [draft, setDraft] = useState<Draft>({ enabled: true })
  const editor = useRef<HTMLDivElement>(null)
  const origin = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    if (!draft.row) {
      origin.current?.focus()
      origin.current = null
      return
    }
    const field = draft.enabled ? 'unit' : 'priceVersion'
    editor.current?.querySelector<HTMLElement>('[name="' + field + '"]')?.focus()
  }, [draft])
  function edit(row: PriceVersion, enabled: boolean, button: HTMLButtonElement) {
    origin.current = button
    setDraft({ row, enabled })
  }
  return (
    <>
      <div ref={editor}>
        <Editor
          key={JSON.stringify([draft.row?.priceVersion, draft.enabled])}
          draft={draft}
          history={history}
          onReset={() => setDraft({ enabled: true })}
        />
      </div>
      <Versions history={history} edit={edit} />
    </>
  )
}

function ScopeFields({ row }: Draft) {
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
function UnitFields({ row, enabled }: Draft) {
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
function EstimateFields({ row, enabled }: Draft) {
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
function useEstimateSubmission() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Awaited<ReturnType<typeof saveEstimate>>>()
  const immediate = useRef('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget)
    const time = data.get('effectiveAt')
    if (typeof time !== 'string') return
    if (time && !Number.isFinite(Date.parse(time))) {
      setNotice({ ok: false, message: '生效时间无效。' })
      return
    }
    if (!time) immediate.current ||= new Date().toISOString()
    data.set('effectiveAt', time ? new Date(time).toISOString() : immediate.current)
    setNotice(undefined)
    setBusy(true)
    try {
      const result = await saveEstimate(data)
      setNotice(result)
      if (result.ok) router.refresh()
    } catch {
      setNotice({ ok: false, message: '未能确认保存结果，请先重新查询价格版本。' })
    } finally {
      setBusy(false)
    }
  }
  return { busy, notice, submit }
}
type VersionActions = {
  history: PriceHistory
  edit: (row: PriceVersion, enabled: boolean, button: HTMLButtonElement) => void
}

const columns = [
  '版本 / 生效时间',
  '渠道 / 模型',
  '规格 / 输入',
  '单价 / 计价单位',
  '估算 / 最低单位',
  '来源 / 状态',
  '操作',
]

function VersionCell({ column, children }: { column: number; children: ReactNode }) {
  return (
    <td>
      <span aria-hidden="true" className={styles.column}>
        {columns[column]}
      </span>
      {children}
    </td>
  )
}

function VersionRow({ row, history, edit }: VersionActions & { row: PriceVersion }) {
  return (
    <tr>
      <VersionCell column={0}>
        <strong>{row.priceVersion}</strong>
        <br />
        {row.effectiveAt.slice(0, 10)}
        <br />
        {row.effectiveAt.slice(11, -1)}
      </VersionCell>
      <VersionCell column={1}>
        {row.channel}
        <br />
        {row.modelId}
      </VersionCell>
      <VersionCell column={2}>
        {row.resolution}
        <br />
        {inputs[row.inputType]}
      </VersionCell>
      <VersionCell column={3}>
        <strong>¥{row.amount}</strong>
        <br />每 {row.perUnits} {units[row.unit]}
      </VersionCell>
      <VersionCell column={4}>
        {bases[row.estimateBasis]} {row.estimateUnits}
        <br />
        最低 {row.minimumUnits}
      </VersionCell>
      <VersionCell column={5}>
        {row.priceSource === 'admin' ? '管理员估价' : '供应商报价'}
        <br />
        {row.enabled ? '已启用' : '已停用'}
      </VersionCell>
      <td>
        {row.priceSource === 'admin' && row.channel === history.channel && row.modelId === history.modelId ? (
          <div>
            <button type="button" onClick={(event) => edit(row, true, event.currentTarget)}>
              更新
            </button>
            {row.enabled && (
              <button type="button" onClick={(event) => edit(row, false, event.currentTarget)}>
                停用
              </button>
            )}
          </div>
        ) : (
          '只读'
        )}
      </td>
    </tr>
  )
}
function Versions({ history, edit }: VersionActions) {
  return (
    <section>
      <h2>价格版本 · {history.prices.length}</h2>
      {!history.prices.length ? (
        <p>此档案暂无价格版本。</p>
      ) : (
        <div className={styles.history}>
          <table>
            <caption>按生效时间倒序展示，时间为 UTC。启停状态仅表示该版本的设置。</caption>
            <thead>
              <tr>
                {columns.map((title) => (
                  <th scope="col" key={title}>
                    {title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {history.prices.map((row) => (
                <VersionRow key={row.priceVersion} row={row} history={history} edit={edit} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
