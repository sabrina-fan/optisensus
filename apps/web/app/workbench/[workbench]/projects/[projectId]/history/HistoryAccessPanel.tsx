'use client'

import {
  historyAccessPurposeLabel,
  historyByteSize,
  historyDigestShort,
} from '../../../../../../lib/project-history-model.ts'
import type {
  ProjectHistoryAccess,
  ProjectHistoryEntry,
} from '../../../../../../lib/project-history-types.ts'
import styles from './history.module.css'

function PreviewMedia({ access }: { access: ProjectHistoryAccess }) {
  return (
    <div className={styles.stack}>
      <div className={styles.videoFrame}>
        <video
          className={styles.video}
          data-testid="history-preview-video"
          src={access.url}
          controls
          preload="metadata"
        />
      </div>
      <a
        className="os-button os-button--ghost"
        data-testid="history-preview-link"
        href={access.url}
        target="_blank"
        rel="noreferrer"
      >
        打开预览链接
      </a>
    </div>
  )
}

function DownloadLink({ access }: { access: ProjectHistoryAccess }) {
  return (
    <a
      className="os-button os-button--primary"
      data-testid="history-download-link"
      href={access.url}
      download={access.fileName}
      data-expires-at={access.expiresAt}
    >
      下载 {access.fileName}
    </a>
  )
}

function AccessFacts({ access, entry }: { access: ProjectHistoryAccess; entry: ProjectHistoryEntry }) {
  return (
    <dl className={styles.facts}>
      <div>
        <dt>访问用途</dt>
        <dd data-testid="history-access-purpose">{historyAccessPurposeLabel(access.purpose)}</dd>
      </div>
      <div>
        <dt>到期时间</dt>
        <dd data-testid="history-access-expiry" data-expires-at={access.expiresAt}>
          {access.expiresAt}（{access.expiresInSeconds} 秒内有效）
        </dd>
      </div>
      <div>
        <dt>成片摘要</dt>
        <dd title={entry.outputSha256}>
          {historyDigestShort(entry.outputSha256)} · {historyByteSize(entry.outputBytes)}
        </dd>
      </div>
      <div>
        <dt>访问链接</dt>
        <dd>
          <code data-testid="history-access-url">{access.url}</code>
        </dd>
      </div>
    </dl>
  )
}

export function HistoryAccessPanel({
  entry,
  access,
}: {
  entry: ProjectHistoryEntry
  access: ProjectHistoryAccess
}) {
  return (
    <section
      className={styles.accessBox}
      data-testid="history-access-panel"
      data-purpose={access.purpose}
      data-grant-id={access.grantId}
    >
      <p className={styles.note} data-testid="history-access-summary">
        {historyAccessPurposeLabel(access.purpose)}链接已生成，有效期至{' '}
        <time dateTime={access.expiresAt}>
          {new Date(access.expiresAt).toLocaleString('zh-CN', { hour12: false })}
        </time>
      </p>
      {access.purpose === 'preview' ? (
        <PreviewMedia access={access} />
      ) : (
        <div className={styles.actions}>
          <DownloadLink access={access} />
          <span className={styles.hint}>下载链接到期后会自动失效，请重新获取。</span>
        </div>
      )}
      <details key={access.grantId} className={styles.info}>
        <summary>链接详情</summary>
        <AccessFacts access={access} entry={entry} />
      </details>
    </section>
  )
}
