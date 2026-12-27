'use client'

import {
  deliveryExportKindLabel,
  deliveryExportStatusLabel,
  formatByteSize,
} from '../../../../../../lib/editor-delivery-model.ts'
import type { DeliveryExport, DeliveryExportItem } from '../../../../../../lib/editor-delivery-types.ts'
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

export function EditorExportPanel({
  state,
  canWrite,
  targetRevision,
  editorBusy,
}: {
  state: EditorDeliveryState
  canWrite: boolean
  targetRevision: number | null
  editorBusy: boolean
}) {
  const actions = state.exportsState
  const disabled = !canWrite || editorBusy || actions.busy || targetRevision === null
  return (
    <section className={styles.panel} id="export" tabIndex={-1} data-testid="editor-export-panel">
      <div className={styles.panelHead}>
        <div>
          <a href="#cut" className={styles.eyebrow}>
            ↑ 返回剪辑台
          </a>
          <p className={styles.eyebrow}>成片交付</p>
          <h2>MP4、SRT 下载与可编辑工程 ZIP 打包</h2>
          <p className={styles.note}>
            基于当前查看修订由 Linux 服务端渲染 MP4 与 SRT、打包可编辑工程
            ZIP；每次导出追加记录，旧导出仍可查，缺素材时明确提示且不破坏原工程。
          </p>
        </div>
        <span className={styles.badge}>服务端生成 ZIP</span>
      </div>
      {canWrite ? (
        <div className={styles.actions}>
          <button
            type="button"
            className="os-button os-button--primary"
            disabled={disabled}
            data-testid="editor-export-create"
            onClick={() => void actions.create(targetRevision ?? undefined)}
          >
            {actions.busy ? '正在渲染与打包…' : '生成 MP4、SRT 与工程 ZIP'}
          </button>
          <span className={styles.hint} data-testid="editor-export-target">
            当前查看修订 {targetRevision ?? '—'}；导出不修改源工程与历史修订。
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
