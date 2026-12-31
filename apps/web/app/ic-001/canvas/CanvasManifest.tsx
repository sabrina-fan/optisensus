'use client'

import { useState, type ChangeEvent } from 'react'
import { importCanvasPackage } from '../../../lib/ic/canvas/canvas-package-client.ts'
import {
  manifestIssues,
  manifestLabel,
  readManifest,
  submitManifest,
} from '../../../lib/ic/canvas/manifest.ts'
import type { CanvasExportPackage, CanvasProject } from '../../../lib/canvas-archive-types.ts'
import { useCanvasActionButton } from './CanvasArchiveControl.tsx'
import styles from './CanvasArchive.module.css'
import local from './CanvasManifest.module.css'

type Props = { workspaceId: string; disabled: boolean; onImported: (copy: CanvasProject) => void }
type Receipt = Awaited<ReturnType<typeof submitManifest>>

function message(error: unknown) {
  if (error instanceof SyntaxError) return '无法解析 JSON，请重新选择清单。'
  return error instanceof Error ? error.message : '清单读取失败，请重试。'
}

function useManifest({ workspaceId, onImported, disabled }: Props) {
  const [data, setData] = useState<CanvasExportPackage>()
  const [index, setIndex] = useState(-1)
  const [error, setError] = useState('')
  const [receipt, setReceipt] = useState<Receipt>()
  const [pending, setPending] = useState('')
  function reset() {
    setIndex(-1)
    setData(undefined)
    setError('')
    setReceipt(undefined)
  }
  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    event.target.value = ''
    reset()
    setPending('正在读取清单…')
    try {
      setData(await readManifest(file))
    } catch (e) {
      setError(message(e))
    } finally {
      setPending('')
    }
  }
  async function save() {
    if (!data || index < 0) return
    setPending('正在核对媒体与导入回执…')
    setError('')
    try {
      const result = await submitManifest(workspaceId, data, index, importCanvasPackage)
      setReceipt(result)
      setData(undefined)
      setIndex(-1)
      onImported(result.copy)
    } catch (e) {
      setError(message(e))
    } finally {
      setPending('')
    }
  }
  const locked = disabled || !!pending
  const action = useCanvasActionButton(save, locked || index < 0)
  return { data, index, setIndex, reset, choose, action, locked, pending, error, receipt }
}

export function CanvasManifest(props: Props) {
  const { data, index, setIndex, reset, choose, action, locked, pending, error, receipt } = useManifest(props)
  return (
    <details className={local.manifest}>
      <summary>导入 JSON 清单</summary>
      <p className={styles.hint}>从 v3 清单选择一张画布新建副本。媒体沿用当前空间的授权版本。</p>
      <label className={styles.zipPicker}>
        选择 JSON 清单
        <input
          type="file"
          accept=".json,application/json"
          className={styles.fileInput}
          disabled={locked}
          onChange={(event) => void choose(event)}
        />
      </label>
      {data && (
        <fieldset disabled={locked}>
          <legend>选择画布 · 共 {data.projects.length} 张</legend>
          <Choices data={data} index={index} setIndex={setIndex} />
          <div className={styles.importControls}>
            <button
              type="button"
              className={styles.primaryButton}
              disabled={locked || index < 0}
              ref={action.buttonRef}
              onClick={action.onClick}
            >
              导入副本
            </button>
            <button type="button" className={styles.button} onClick={reset}>
              取消
            </button>
          </div>
        </fieldset>
      )}
      <div role="status" className={styles.status} data-state={error ? 'error' : 'idle'}>
        {pending || error}
        {receipt && (
          <>
            已导入 {receipt.copy.name}　<a href={receipt.href}>打开副本</a>
          </>
        )}
      </div>
    </details>
  )
}

function Choices({
  data,
  index,
  setIndex,
}: {
  data: CanvasExportPackage
  index: number
  setIndex: (value: number) => void
}) {
  return (
    <>
      {' '}
      {data.projects.map((entry, i) => {
        const issues = manifestIssues(entry)
        return (
          <label key={entry.project.id}>
            <input
              type="radio"
              name="manifest-canvas"
              checked={index === i}
              disabled={!!issues.length}
              onChange={() => setIndex(i)}
            />
            <span>
              {manifestLabel(entry)}
              {issues.map((issue, j) => (
                <small key={j}>{issue}</small>
              ))}
            </span>
          </label>
        )
      })}
    </>
  )
}

export function HistoryImportLink({ workspaceId }: { workspaceId: string }) {
  return (
    <a
      className={local.history}
      href={`/history-import?workspaceId=${encodeURIComponent(workspaceId)}&workbench=ic`}
    >
      导入历史工程
    </a>
  )
}
