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
import { WorkspaceLayout } from '../../workbench/layouts/WorkspaceLayout.tsx'
import { Versions } from './Versions.tsx'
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

type PriceEditorProps = { history: PriceHistory | undefined; toolbar: ReactNode }

export function PriceEditor({ history, toolbar }: PriceEditorProps) {
  if (!history)
    return (
      <WorkspaceLayout variant="management" label="价格历史" toolbar={toolbar}>
        {null}
      </WorkspaceLayout>
    )
  return <PriceWorkspace history={history} toolbar={toolbar} />
}

function PriceWorkspace({ history, toolbar }: { history: PriceHistory; toolbar: ReactNode }) {
  const [draft, setDraft] = useState<Draft>({ enabled: true })
  const [open, setOpen] = useState(true)
  const editor = useRef<HTMLDivElement>(null)
  const origin = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    if (!origin.current) return
    const field = !draft.row ? 'resolution' : draft.enabled ? 'unit' : 'priceVersion'
    editor.current?.querySelector<HTMLElement>('[name="' + field + '"]')?.focus()
  }, [draft])
  function edit(row: PriceVersion, enabled: boolean, button: HTMLButtonElement) {
    origin.current = button
    setOpen(true)
    setDraft({ row, enabled })
  }
  function jump(button: HTMLButtonElement) {
    origin.current = button
    setOpen(true)
    setDraft({ ...draft })
  }
  function reset() {
    origin.current?.focus()
    origin.current = null
    setDraft({ enabled: true })
  }
  const inspector = {
    label: '估价表单',
    open,
    onOpenChange(next: boolean) {
      setOpen(next)
      if (!next) origin.current?.focus()
    },
    children: (
      <div className={styles.editor} ref={editor}>
        <Editor
          key={JSON.stringify([draft.row?.priceVersion, draft.enabled])}
          draft={draft}
          history={history}
          onReset={reset}
        />
      </div>
    ),
  }
  return (
    <WorkspaceLayout variant="management" toolbar={toolbar} label="价格历史" inspector={inspector}>
      <Versions history={history} edit={edit} jump={jump} />
    </WorkspaceLayout>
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
