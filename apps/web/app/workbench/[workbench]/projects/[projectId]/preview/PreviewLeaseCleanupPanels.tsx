'use client'

import { cleanupText, type PreviewCleanup, type PreviewView } from '../../../../../../lib/preview-model.ts'
import styles from './preview.module.css'

export function PreviewLeasePanel({
  preview,
  leaseMessage,
  busy,
  canWrite,
  onRelease,
}: {
  preview: PreviewView
  leaseMessage: string | null
  busy: boolean
  canWrite: boolean
  onRelease: () => void
}) {
  return (
    <section className={styles.panel} data-testid="preview-lease-panel">
      <h2>使用中保护与清理</h2>
      <p data-testid="preview-lease" data-lease-id={preview.lease?.id ?? ''}>
        {preview.lease
          ? `使用中租约 ${preview.lease.id}（有效至 ${preview.lease.expiresAt}），清理会跳过使用中的代理。`
          : '当前无使用中租约。'}
      </p>
      {leaseMessage ? (
        <p className={styles.note} data-testid="preview-lease-message">
          {leaseMessage}
        </p>
      ) : null}
      {canWrite && preview.lease ? (
        <button
          type="button"
          className="os-button os-button--ghost"
          data-testid="preview-release-lease"
          disabled={busy}
          onClick={onRelease}
        >
          释放预览租约
        </button>
      ) : null}
    </section>
  )
}

export function PreviewCleanupPanel({
  canWrite,
  busy,
  cleanup,
  error,
  onCleanup,
}: {
  canWrite: boolean
  busy: boolean
  cleanup: PreviewCleanup | null
  error: string | null
  onCleanup: () => void
}) {
  return (
    <section className={styles.panel} data-testid="preview-cleanup-panel">
      <h2>清理代理缓存</h2>
      <p className={styles.note}>清理仅释放代理版本的持有并删除本地索引，不会触碰原版本或其持有。</p>
      {canWrite ? (
        <button
          type="button"
          className="os-button os-button--ghost"
          data-testid="preview-cleanup"
          disabled={busy}
          onClick={onCleanup}
        >
          清理代理
        </button>
      ) : null}
      {cleanup ? (
        <p
          className={styles.note}
          data-testid="preview-cleanup-result"
          data-outcome={cleanup.outcome}
          data-reason={cleanup.reason ?? ''}
        >
          {cleanupText(cleanup)}
        </p>
      ) : null}
      {error ? (
        <p className={styles.resultError} data-testid="preview-cleanup-error">
          {error}
        </p>
      ) : null}
    </section>
  )
}
