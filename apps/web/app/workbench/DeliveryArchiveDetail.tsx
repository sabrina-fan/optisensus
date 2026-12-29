'use client'

import { useState } from 'react'
import styles from './DeliveryArchive.module.css'
import {
  formatBytes,
  grantExpired,
  itemStatusLabel,
  shortDigest,
  statusLabel,
  type DeliveryArchiveView,
  type DeliveryGrantView,
  type DeliveryItemView,
} from '../../lib/delivery-model.ts'

function itemGrantHint(item: DeliveryItemView, grant: DeliveryGrantView | undefined): string {
  if (!grant || grant.archiveId === undefined) return ''
  if (grantExpired(grant)) return '下载授权已过期，点击下载将续签同一归档版本'
  return `下载授权有效至 ${new Date(grant.expiresAt).toLocaleTimeString('zh-CN', { hour12: false })}`
}

function DeliveryItemRow({
  archive,
  item,
  canWrite,
  busyKey,
  grant,
  onDownload,
}: {
  archive: DeliveryArchiveView
  item: DeliveryItemView
  canWrite: boolean
  busyKey: string | undefined
  grant: DeliveryGrantView | undefined
  onDownload: (archive: DeliveryArchiveView, item: DeliveryItemView) => void
}) {
  const downloadable = archive.status === 'complete' && item.status === 'uploaded'
  const hint = itemGrantHint(item, grant)
  return (
    <li
      className={styles.item}
      data-testid="delivery-item"
      data-item-id={item.id}
      data-item-key={item.itemKey}
      data-kind={item.kind}
      data-status={item.status}
    >
      <div className={styles.itemMain}>
        <span className={styles.kindChip}>{item.kindLabel}</span>
        <span className={styles.itemName}>{item.fileName}</span>
        <span className={styles.itemMeta}>
          {formatBytes(item.byteSize)} · {itemStatusLabel(item.status)} · 尝试 {item.attempts} 次
        </span>
        <span className={styles.itemSha} data-testid="delivery-item-sha" title={item.sha256}>
          SHA-256 {shortDigest(item.sha256)}
        </span>
        {item.lastErrorCode ? <code className={styles.errorCode}>{item.lastErrorCode}</code> : null}
      </div>
      <div className={styles.itemActions}>
        {hint ? (
          <span className={styles.grantHint} data-testid="delivery-grant-hint">
            {hint}
          </span>
        ) : null}
        <button
          type="button"
          className="os-button os-button--secondary os-button--small"
          data-testid="delivery-download"
          disabled={!downloadable || busyKey !== undefined}
          onClick={() => onDownload(archive, item)}
        >
          {busyKey === `download:${item.id}` ? '正在获取授权…' : '浏览器下载'}
        </button>
        {!canWrite && downloadable ? <span className={styles.hint}>只读角色可下载</span> : null}
      </div>
    </li>
  )
}

function DeliveryDetailHeader({
  archive,
  canWrite,
  busyKey,
  onRetry,
  onDownloadManifest,
}: {
  archive: DeliveryArchiveView
  canWrite: boolean
  busyKey: string | undefined
  onRetry: (archive: DeliveryArchiveView) => void
  onDownloadManifest: (archive: DeliveryArchiveView) => void
}) {
  return (
    <div className={`section-head ${styles.detailHead}`}>
      <div>
        <h3>
          {archive.archiveDate} · {statusLabel(archive.status)}
        </h3>
      </div>
      <div className={styles.detailActions}>
        {archive.status === 'partial_failure' && canWrite ? (
          <button
            type="button"
            className="os-button os-button--primary os-button--small"
            data-testid="delivery-retry"
            disabled={busyKey !== undefined}
            onClick={() => onRetry(archive)}
          >
            {busyKey === 'retry' ? '仅补传失败项…' : '仅补传失败项'}
          </button>
        ) : null}
        {archive.manifest ? (
          <button
            type="button"
            className="os-button os-button--secondary os-button--small"
            data-testid="delivery-manifest-download"
            disabled={busyKey !== undefined}
            onClick={() => onDownloadManifest(archive)}
          >
            下载清单 JSON
          </button>
        ) : null}
      </div>
    </div>
  )
}

function DeliveryManifestBanner({ archive }: { archive: DeliveryArchiveView }) {
  const manifest = archive.manifest
  if (manifest) {
    return (
      <p className={styles.manifestSummary} data-testid="delivery-manifest-summary">
        清单 {manifest.schema} · 共 {manifest.items.length} 项 / {formatBytes(manifest.totalByteSize)} ·
        生成时间 {manifest.generatedAt}
      </p>
    )
  }
  return (
    <p className={styles.manifestSummary} data-testid="delivery-manifest-missing">
      部分项目上传失败，清单尚未生成。补传只上传失败项，成功项不重复上传；清单生成后不会覆盖。
    </p>
  )
}

function ManifestDigest({ digest }: { digest: string }) {
  const [message, setMessage] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(digest)
      setMessage('已复制')
    } catch {
      setMessage('请选中校验码手动复制')
    }
  }
  return (
    <details className={styles.digest}>
      <summary>
        清单校验码 <code data-testid="delivery-manifest-sha">{digest}</code>
      </summary>
      <button
        className="os-button os-button--small os-button--ghost"
        type="button"
        onClick={() => void copy()}
      >
        复制 SHA-256
      </button>
      <span role="status">{message}</span>
    </details>
  )
}

export function DeliveryArchiveDetail({
  archive,
  canWrite,
  busyKey,
  grants,
  onRetry,
  onDownloadItem,
  onDownloadManifest,
}: {
  archive: DeliveryArchiveView
  canWrite: boolean
  busyKey: string | undefined
  grants: Readonly<Record<string, DeliveryGrantView>>
  onRetry: (archive: DeliveryArchiveView) => void
  onDownloadItem: (archive: DeliveryArchiveView, item: DeliveryItemView) => void
  onDownloadManifest: (archive: DeliveryArchiveView) => void
}) {
  return (
    <section className={styles.detail} data-testid="delivery-archive-detail" data-archive-id={archive.id}>
      <DeliveryDetailHeader
        archive={archive}
        canWrite={canWrite}
        busyKey={busyKey}
        onRetry={onRetry}
        onDownloadManifest={onDownloadManifest}
      />

      <ul className={styles.itemList}>
        {archive.items.map((item) => (
          <DeliveryItemRow
            key={item.id}
            archive={archive}
            item={item}
            canWrite={canWrite}
            busyKey={busyKey}
            grant={grants[item.id]}
            onDownload={onDownloadItem}
          />
        ))}
      </ul>
      <DeliveryManifestBanner archive={archive} />
      {archive.archiveKey ? (
        <p className={styles.hint}>
          归档标识 <code>{archive.archiveKey}</code>
        </p>
      ) : null}
      {archive.manifestSha256 ? (
        <ManifestDigest key={archive.manifestSha256} digest={archive.manifestSha256} />
      ) : null}
    </section>
  )
}
