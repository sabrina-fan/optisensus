'use client'

import styles from './frame-studio.module.css'
import type { PreviewView } from './frame-studio-workspace-model.ts'

export type PreviewBoxProps = {
  preview: PreviewView | null
  previewBusy: boolean
  previewAllowed: boolean
  onIssuePreview: () => void
  onRefreshPreview: () => void
  onReloadPreview: () => void
  onRevokePreview: () => void
}

function PreviewActions({
  previewBusy,
  previewAllowed,
  hasPreview,
  onIssuePreview,
  onRefreshPreview,
  onReloadPreview,
  onRevokePreview,
}: {
  previewBusy: boolean
  previewAllowed: boolean
  hasPreview: boolean
  onIssuePreview: () => void
  onRefreshPreview: () => void
  onReloadPreview: () => void
  onRevokePreview: () => void
}) {
  return (
    <div className={styles.buttonRow}>
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="studio-preview-issue"
        disabled={previewBusy || !previewAllowed}
        onClick={onIssuePreview}
      >
        签发预览链接（最长 60 秒）
      </button>
      <button
        type="button"
        className={styles.secondaryButton}
        data-testid="studio-preview-refresh"
        disabled={previewBusy || !previewAllowed}
        onClick={onRefreshPreview}
      >
        刷新链接（不重新执行）
      </button>
      <button
        type="button"
        className={styles.secondaryButton}
        data-testid="studio-preview-reload"
        disabled={previewBusy || !hasPreview}
        onClick={onReloadPreview}
      >
        重新读取当前链接
      </button>
      <button
        type="button"
        className={styles.secondaryButton}
        data-testid="studio-preview-revoke"
        disabled={previewBusy || !previewAllowed}
        onClick={onRevokePreview}
      >
        撤销预览链接
      </button>
    </div>
  )
}

function PreviewMessages({ preview }: { preview: PreviewView }) {
  return (
    <>
      <p className={styles.mono}>
        链接 TTL {preview.link.ttlSeconds} 秒 · 签发 {preview.link.issuedAt} · 到期 {preview.link.expiresAt} ·
        重新执行 {preview.link.reexecuted ? '是' : '否'} · 对象 {preview.link.outputObjectVersion}
      </p>
      {preview.revokedAt ? (
        <p className={styles.warning} data-testid="studio-preview-revoked">
          已撤销于 {preview.revokedAt}；旧链接立即失效，需重新取得原单权限后再签发。
        </p>
      ) : null}
      {preview.error ? (
        <p
          className={styles.errorText}
          role="alert"
          data-testid="studio-preview-error"
          data-code={preview.errorCode}
          data-status={preview.status ?? ''}
        >
          预览读取失败：{preview.error}
          {preview.errorCode ? `（${preview.errorCode}）` : ''}
        </p>
      ) : null}
    </>
  )
}

function PreviewMeta({ preview }: { preview: PreviewView }) {
  return (
    <div
      className={styles.previewState}
      data-testid="studio-preview-meta"
      data-token-prefix={preview.link.token.slice(0, 12)}
      data-token-tail={preview.link.token.slice(-12)}
      data-ttl={preview.link.ttlSeconds}
      data-reexecuted={String(preview.link.reexecuted)}
      data-output-object-version={preview.link.outputObjectVersion}
      data-asset-version-id={preview.link.assetVersionId}
      data-expires-at={preview.link.expiresAt}
      data-revoked-at={preview.revokedAt}
      data-status={preview.status ?? ''}
    >
      <PreviewMessages preview={preview} />
      {preview.blobUrl ? (
        <img
          data-testid="studio-preview-image"
          className={styles.previewImage}
          src={preview.blobUrl}
          alt="取帧结果重鉴权预览"
        />
      ) : null}
    </div>
  )
}

export function PreviewBox(props: PreviewBoxProps) {
  return (
    <div className={styles.previewBox} data-testid="studio-preview-panel">
      <h3>结果预览（需重新鉴权，历史结果不串版本）</h3>
      <PreviewActions
        previewBusy={props.previewBusy}
        previewAllowed={props.previewAllowed}
        hasPreview={props.preview !== null}
        onIssuePreview={props.onIssuePreview}
        onRefreshPreview={props.onRefreshPreview}
        onReloadPreview={props.onReloadPreview}
        onRevokePreview={props.onRevokePreview}
      />
      {props.preview ? (
        <PreviewMeta preview={props.preview} />
      ) : (
        <p className={styles.note} data-testid="studio-preview-empty">
          尚未签发预览链接；历史任务可按原单权限重新签发并核对版本。
        </p>
      )}
    </div>
  )
}
