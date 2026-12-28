'use client'

import { useState } from 'react'
import { triggerDeliveryDownload } from '../../../../../../lib/editor-delivery-client.ts'
import type { EditorRevisionDetail } from '../../../../../../lib/editor-types.ts'
import {
  deliverySize,
  deliveryExportKindLabel,
  deliveryExportStatusLabel,
  formatByteSize,
} from '../../../../../../lib/editor-delivery-model.ts'
import type {
  DeliveryExport,
  DeliveryExportItem,
  ExportResolution,
} from '../../../../../../lib/editor-delivery-types.ts'
import type { EditorDeliveryState } from './use-editor-delivery.ts'
import styles from './editor.module.css'

function compactTime(iso: string): string {
  return iso.slice(0, 19).replace('T', ' ')
}

function itemBusyKeyOf(kind: 'retry' | 'download', exportId: string, itemId: string): string {
  return `${kind}:${exportId}:${itemId}`
}

function ExportItemActions({
  exported,
  item,
  actions,
  canWrite,
}: {
  exported: DeliveryExport
  item: DeliveryExportItem
  actions: EditorDeliveryState['exportsState']
  canWrite: boolean
}) {
  const retryKey = itemBusyKeyOf('retry', exported.id, item.id)
  const downloadKey = itemBusyKeyOf('download', exported.id, item.id)
  const retrying = actions.itemBusyKey === retryKey
  const downloading = actions.itemBusyKey === downloadKey
  return (
    <div className={styles.actions}>
      {item.status === 'ready' ? (
        <button
          type="button"
          className="os-button os-button--secondary"
          disabled={downloading}
          data-testid="editor-export-download"
          onClick={() => void actions.download(exported.id, item)}
        >
          {downloading ? '正在下载…' : `下载${deliveryExportKindLabel(item.kind)}`}
        </button>
      ) : null}
      {item.status !== 'ready' && canWrite ? (
        <button
          type="button"
          className="os-button os-button--secondary"
          disabled={retrying}
          data-testid="editor-export-retry"
          onClick={() => void actions.retry(exported.id, item.id)}
        >
          {retrying ? '正在重试…' : '重试导出项'}
        </button>
      ) : null}
      {item.status !== 'ready' && !canWrite ? <span className={styles.hint}>只读权限不可重试</span> : null}
    </div>
  )
}

function ExportItemRow({
  exported,
  item,
  state,
  canWrite,
}: {
  exported: DeliveryExport
  item: DeliveryExportItem
  state: EditorDeliveryState
  canWrite: boolean
}) {
  const shaText = item.sha256 ? ` · SHA-256 ${item.sha256.slice(0, 12)}…` : ''
  return (
    <li
      className={styles.exportItem}
      data-testid="editor-export-item"
      data-export-id={exported.id}
      data-item-id={item.id}
      data-kind={item.kind}
      data-status={item.status}
    >
      <div className={styles.historyTop}>
        <strong>
          {deliveryExportKindLabel(item.kind)} · {item.fileName}
        </strong>
        <span className={styles.segmentTag} data-status={item.status}>
          {deliveryExportStatusLabel(item.status)}
        </span>
      </div>
      <p className={styles.historyMeta}>
        类型 {item.contentType} · 大小 {formatByteSize(item.byteSize)} · 尝试 {item.attemptCount} 次{shaText}
      </p>
      {item.status === 'failed' ? (
        <p className={styles.exportError} data-testid="editor-export-item-error">
          {item.errorMessage ?? '导出项处理失败'}
          {item.errorCode ? `（${item.errorCode}）` : ''}
        </p>
      ) : null}
      <ExportItemActions exported={exported} item={item} actions={state.exportsState} canWrite={canWrite} />
    </li>
  )
}

function ExportRecordCard({
  exported,
  state,
  canWrite,
}: {
  exported: DeliveryExport
  state: EditorDeliveryState
  canWrite: boolean
}) {
  const size = exported.output ?? exported.snapshot.source
  return (
    <li
      className={styles.historyItem}
      data-testid="editor-export-record"
      data-export-id={exported.id}
      data-revision={exported.revision}
    >
      <div className={styles.historyContent}>
        <div className={styles.historyTop}>
          <strong>修订 {exported.revision} · 导出记录</strong>
          <span className={styles.historyTime}>{compactTime(exported.createdAt)}</span>
        </div>
        <p className={styles.historyMeta}>
          {exported.output?.resolution ?? '源规格'} · {size.width} × {size.height} ·{' '}
          {exported.summary.description} · {exported.summary.subtitleCount} 条字幕 ·{' '}
          {exported.summary.replacementCount} 处替换
        </p>
        <ul className={styles.exportItems}>
          {exported.items.map((item) => (
            <ExportItemRow key={item.id} exported={exported} item={item} state={state} canWrite={canWrite} />
          ))}
        </ul>
      </div>
    </li>
  )
}

function ExportMessages({ state }: { state: EditorDeliveryState }) {
  const { error, notice } = state.exportsState
  return (
    <>
      {error ? (
        <div
          className={styles.deliveryError}
          role="alert"
          data-testid="editor-export-error"
          data-code={error.code}
        >
          {error.message}
        </div>
      ) : null}
      {notice ? (
        <div
          className="os-form-message os-form-message--success form-success"
          role="status"
          data-testid="editor-export-notice"
        >
          {notice}
        </div>
      ) : null}
    </>
  )
}

function ExportHistory({ state, canWrite }: { state: EditorDeliveryState; canWrite: boolean }) {
  return (
    <div className={styles.listBlock}>
      <div className={styles.listHead}>
        <h3 className={styles.listTitle}>导出历史</h3>
        <span className={styles.hint} data-testid="editor-export-count">
          共 {state.exports.length} 条导出
        </span>
      </div>
      {state.exportLoadError ? (
        <div role="alert" data-testid="editor-export-load-error" data-code={state.exportLoadError.code}>
          {state.exportLoadError.message}
        </div>
      ) : null}
      {state.exports.length === 0 && !state.exportLoadError ? (
        <p className={styles.emptyNote} data-testid="editor-export-empty">
          暂无导出记录；导出后会在此保留修订、MP4、SRT 与工程 ZIP 的下载与重试入口。
        </p>
      ) : null}
      <ul className={styles.rows} data-testid="editor-export-history">
        {state.exports.map((exported) => (
          <ExportRecordCard key={exported.id} exported={exported} state={state} canWrite={canWrite} />
        ))}
      </ul>
    </div>
  )
}

function ExportHeader() {
  return (
    <div className={styles.panelHead}>
      <div>
        <a href="#cut" className={styles.eyebrow}>
          ↑ 返回剪辑台
        </a>
        <p className={styles.eyebrow}>成片交付</p>
        <h2>MP4、SRT 下载与可编辑工程 ZIP 打包</h2>
        <p className={styles.note}>
          规格仅影响 MP4。高清成片按横版 16∶9、竖版 9∶16 或方形等比留边，字幕单独下载为 SRT。工程 ZIP
          保留原素材。
        </p>
      </div>
      <span className={styles.badge}>服务端生成 ZIP</span>
    </div>
  )
}

function downloadProject({ revision, snapshot }: EditorRevisionDetail) {
  const json = JSON.stringify(
    { revision, snapshot },
    (key, value: unknown) => {
      if ((key === 'fileName' || key === 'name') && typeof value === 'string') {
        return value.split(/[?#]/u)[0]?.split(/[\\/]/u).at(-1)
      }
      return value
    },
    2,
  )
  triggerDeliveryDownload(new Blob([json], { type: 'application/json' }), `project-r${revision}.json`)
}

function ResolutionSelect({
  viewed,
  value,
  onChange,
  disabled,
}: {
  viewed: EditorRevisionDetail | null
  value: ExportResolution | undefined
  onChange: (value: ExportResolution | undefined) => void
  disabled: boolean
}) {
  return (
    <label className={styles.compactField}>
      成片规格
      <select
        disabled={disabled}
        value={value ?? 'source'}
        onChange={(event) => {
          const next = event.target.value
          onChange(next === '720p' || next === '1080p' ? next : undefined)
        }}
      >
        <option value="source">源规格</option>
        {(['1080p', '720p'] as const).map((resolution) => {
          const size = viewed && deliverySize(viewed.snapshot.source, resolution)
          return (
            <option key={resolution} value={resolution}>
              {resolution}
              {size ? ` · ${size.width} × ${size.height}` : ''}
            </option>
          )
        })}
      </select>
    </label>
  )
}

export function EditorExportPanel({
  state,
  canWrite,
  viewed,
  editorBusy,
}: {
  state: EditorDeliveryState
  canWrite: boolean
  viewed: EditorRevisionDetail | null
  editorBusy: boolean
}) {
  const [resolution, setResolution] = useState<ExportResolution>()
  const actions = state.exportsState
  const targetRevision = viewed?.revision ?? null
  const disabled = !canWrite || editorBusy || actions.busy || targetRevision === null
  return (
    <section className={styles.panel} id="export" tabIndex={-1} data-testid="editor-export-panel">
      <ExportHeader />
      {canWrite ? (
        <div className={styles.actions}>
          <ResolutionSelect viewed={viewed} value={resolution} onChange={setResolution} disabled={disabled} />
          <button
            type="button"
            className="os-button os-button--primary"
            disabled={disabled}
            data-testid="editor-export-create"
            onClick={() => void actions.create(targetRevision ?? undefined, resolution)}
          >
            {actions.busy ? '正在渲染与打包…' : '生成 MP4、SRT 与工程 ZIP'}
          </button>
          <button
            type="button"
            className="os-button os-button--secondary"
            disabled={disabled}
            onClick={() => viewed && downloadProject(viewed)}
          >
            下载工程 JSON
          </button>
          <span className={styles.hint} data-testid="editor-export-target">
            当前查看修订 {targetRevision ?? '—'}；JSON 仅含已保存的剪辑数据和素材引用，不含媒体文件。
          </span>
        </div>
      ) : (
        <p className={styles.readonlyNote} data-testid="editor-export-readonly">
          只读权限：不能发起导出或重试，仍可查看导出历史并下载已就绪文件。
        </p>
      )}
      <ExportMessages state={state} />
      <ExportHistory state={state} canWrite={canWrite} />
    </section>
  )
}
