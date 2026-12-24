'use client'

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
      className="delivery-item"
      data-testid="delivery-item"
      data-item-id={item.id}
      data-item-key={item.itemKey}
      data-kind={item.kind}
      data-status={item.status}
    >
      <div className="delivery-item-main">
        <span className="delivery-kind-chip">{item.kindLabel}</span>
        <span className="delivery-item-name">{item.fileName}</span>
        <span className="delivery-item-meta">
          {formatBytes(item.byteSize)} · {itemStatusLabel(item.status)} · 尝试 {item.attempts} 次
        </span>
        <span className="delivery-item-sha" title={item.sha256}>
          SHA-256 {shortDigest(item.sha256)}
        </span>
        {item.lastErrorCode ? <code className="delivery-error-code">{item.lastErrorCode}</code> : null}
      </div>
      <div className="delivery-item-actions">
        {hint ? (
          <span className="delivery-grant-hint" data-testid="delivery-grant-hint">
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
        {!canWrite && downloadable ? <span className="delivery-hint">只读角色可下载</span> : null}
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
    <div className="section-head delivery-detail-head">
      <div>
        <p className="eyebrow">ARCHIVE · {archive.archiveDate}</p>
        <h3>{statusLabel(archive.status)}</h3>
        <p className="lede">
          归档标识：<code>{archive.archiveKey ?? '未设置'}</code> · 清单摘要：{' '}
          <code data-testid="delivery-manifest-sha">{archive.manifestSha256 ?? '尚未生成'}</code>
        </p>
      </div>
      <div className="delivery-detail-actions">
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
      <p className="delivery-manifest-summary" data-testid="delivery-manifest-summary">
        清单 {manifest.schema} · 共 {manifest.items.length} 项 / {formatBytes(manifest.totalByteSize)} ·
        生成时间 {manifest.generatedAt}
      </p>
    )
  }
  return (
    <p className="delivery-manifest-summary" data-testid="delivery-manifest-missing">
      部分项目上传失败，清单尚未生成。补传只上传失败项，成功项不重复上传；清单生成后不会覆盖。
    </p>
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
    <section className="delivery-detail" data-testid="delivery-archive-detail" data-archive-id={archive.id}>
      <DeliveryDetailHeader
        archive={archive}
        canWrite={canWrite}
        busyKey={busyKey}
        onRetry={onRetry}
        onDownloadManifest={onDownloadManifest}
      />
      <DeliveryManifestBanner archive={archive} />
      <ul className="delivery-item-list">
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
    </section>
  )
}
