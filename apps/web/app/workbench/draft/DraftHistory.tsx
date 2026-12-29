'use client'

import styles from './Draft.module.css'
import parts from '../CatalogParts.module.css'
import type { DraftView } from '../../../lib/draft-model.ts'

function DraftVersionSection({ draft }: { draft: DraftView }) {
  return (
    <section data-testid="draft-version-history">
      <div className={styles.sectionHead}>
        <h3>历史版本</h3>
        <span className="count-badge" data-testid="draft-version-count">
          {draft.versions.length} 个版本
        </span>
      </div>
      <ul className={styles.cardList} data-testid="draft-versions">
        {draft.versions.map((version) => (
          <li
            key={version.version}
            data-testid="draft-version"
            data-version={version.version}
            data-current={String(version.current)}
          >
            <div className={parts.cardHead}>
              <strong className={parts.cardTitle}>
                版本 {version.version} · {version.title}
              </strong>
              {version.current ? <span className={parts.versionChip}>当前版本</span> : null}
            </div>
            <p className={parts.meta}>
              引用 {version.referenceCount} 条 · {version.createdAt}
            </p>
            <p className={styles.versionText} data-testid="draft-version-text">
              {version.text || '（无正文文字）'}
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}

function DraftRenderSection({ draft }: { draft: DraftView }) {
  return (
    <section data-testid="draft-render-history">
      <div className={styles.sectionHead}>
        <h3>渲染请求</h3>
        <span className="count-badge" data-testid="draft-render-count">
          {draft.renderRequests.length} 条请求
        </span>
      </div>
      {draft.renderRequests.length === 0 ? (
        <p className={styles.empty} data-testid="draft-render-empty">
          当前没有渲染请求。
        </p>
      ) : (
        <ul className={styles.cardList} data-testid="draft-render-requests">
          {draft.renderRequests.map((request) => (
            <li
              key={request.requestId}
              className={styles.renderCard}
              data-testid="draft-render-request"
              data-request-id={request.requestId}
              data-version={request.version}
              data-status={request.status}
            >
              <strong>{request.requestId}</strong>
              <p className={parts.meta}>
                版本 {request.version} · {request.status} · 请求键 {request.requestKey}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function DraftHistory({ draft }: { draft: DraftView }) {
  return (
    <>
      <DraftVersionSection draft={draft} />
      <DraftRenderSection draft={draft} />
    </>
  )
}
