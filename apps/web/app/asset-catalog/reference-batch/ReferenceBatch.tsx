'use client'
import { useEffect, useRef, useState } from 'react'
import type { CatalogScope } from '../../../lib/asset-catalog-types.ts'
import { saveReference } from '../../../lib/reference-entry-client.ts'
import {
  readReferenceFile,
  previewReferences,
  importReferences,
  batchStatus,
  rowDetails,
  type PreviewRow,
} from '../../../lib/reference-batch.ts'

function useBatch(scope: CatalogScope) {
  const [rows, setRows] = useState<PreviewRow[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const active = useRef<AbortController | null>(null)
  const saved = useRef(new Map<string, string>())
  useEffect(() => () => active.current?.abort(), [])
  async function run(task: (signal: AbortSignal) => Promise<PreviewRow[]>, label: string) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    setMessage(label)
    try {
      const next = await task(controller.signal)
      if (controller.signal.aborted) return
      for (const row of next)
        if (row.savedId && row.input) saved.current.set(row.input.requestId, row.savedId)
      setRows(next)
      setMessage('')
    } catch (error) {
      if (controller.signal.aborted) return
      setRows([])
      setMessage(error instanceof Error ? error.message : '请重新选择文件')
    } finally {
      active.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  const load = (file: File) =>
    run(async () => previewReferences(await readReferenceFile(file), scope, saved.current), '正在读取文件…')
  const submit = () =>
    run(
      (signal) =>
        importReferences(
          rows,
          (input, s) => saveReference(scope, input, s),
          signal,
          (n) => setMessage('已处理 ' + n + ' 条'),
        ),
      '正在保存…',
    )
  function clear() {
    setRows([])
    setMessage('')
  }
  return { rows, busy, message, load, submit, clear }
}

function Preview({ rows }: { rows: PreviewRow[] }) {
  return (
    <>
      <table aria-label="导入预览">
        <thead>
          <tr>
            <th>行号</th>
            <th>资料与字段</th>
            <th>状态</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.line} data-state={row.savedId ? 'saved' : row.error ? 'error' : 'ready'}>
              <td>{row.line}</td>
              <td>
                <details>
                  <summary>{row.fields.title || '未命名资料'}</summary>
                  {rowDetails(row).map((text) => (
                    <small key={text}>{text}</small>
                  ))}
                </details>
                <small>{row.fields.sourceLabel || '未填写来源'}</small>
              </td>
              <td>{row.savedId ? '已保存' : row.error || '可导入'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <small>需修正的行请在源文件中修改后重新选择。已保存的相同资料将跳过。</small>
    </>
  )
}

function Importer(scope: CatalogScope) {
  const { rows, busy, message, load, submit, clear } = useBatch(scope)
  const { count, action, summary } = batchStatus(rows)
  const [filename, setFilename] = useState('')
  return (
    <>
      <details className="format">
        <summary>查看文件格式与字段</summary>
        <p>
          CSV 和 Excel 首行为表头，JSON 使用对象数组。Excel 仅读取首张表，请使用纯文本，不含公式和外部链接。
        </p>
        <p>
          必填列为标题、摘要、来源、采集时间（如
          2026-11-09T08:30:00+08:00）。文案、来源链接、素材编号至少填一项。用途默认 reference，仅供参考。
        </p>
      </details>
      <div className="picker">
        <label>
          选择文件
          <input
            type="file"
            accept=".csv,.xlsx,.json"
            aria-label="选择资料文件"
            disabled={busy}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0]
              if (file) {
                event.currentTarget.value = ''
                setFilename(file.name)
                void load(file)
              }
            }}
          />
        </label>
        <span>{filename}</span>
        <small>CSV、XLSX 或 JSON · 最多 500 条，5 MB</small>
      </div>
      <div className="batch-actions">
        <button type="button" hidden={!count} disabled={busy} onClick={() => void submit()}>
          {action}
        </button>
        <button
          type="button"
          hidden={!rows.length}
          disabled={busy}
          onClick={() => {
            setFilename('')
            clear()
          }}
        >
          {rows.some((row) => row.savedId) ? '清空列表' : '取消预览'}
        </button>
      </div>
      <div role="status">{message || (rows.length ? summary : '选择文件后先在本地预览。')}</div>
      {!!rows.length && <Preview rows={rows} />}
    </>
  )
}

export function ReferenceBatch({ canWrite, ...scope }: CatalogScope & { canWrite: boolean }) {
  return (
    <main className="catalog ref-batch">
      <header>个人库　/　对标资料</header>
      <h1>批量导入对标资料</h1>
      <p>确认后仅保存到个人库，标记为待核实。链接只作记录，导入不会分析或计费。</p>
      {canWrite ? (
        <Importer key={scope.workspaceId + '/' + scope.workbench} {...scope} />
      ) : (
        <div role="status">当前账号没有导入权限。</div>
      )}
    </main>
  )
}
