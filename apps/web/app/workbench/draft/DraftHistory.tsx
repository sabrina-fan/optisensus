'use client'

import type { DraftView } from '../../../lib/draft-model.ts'

function DraftVersionSection({ draft }: { draft: DraftView }) {
  return (
    <section className="gallery-section" data-testid="draft-version-history">
      <div className="gallery-section-head">
        <div>
          <h3>历史版本</h3>
          <p className="gallery-hint">版本仅追加保留；当前离线可读回业务库中已保存的标题与正文。</p>
        </div>
        <span className="count-badge" data-testid="draft-version-count">
          {draft.versions.length} 个版本
        </span>
      </div>
      <ul className="gallery-card-list" data-testid="draft-versions">
        {draft.versions.map((version) => (
          <li
            key={version.version}
            className="gallery-card draft-version-card"
            data-testid="draft-version"
            data-version={version.version}
            data-current={String(version.current)}
          >
            <div className="gallery-card-head">
              <strong className="gallery-card-title">
                版本 {version.version} · {version.title}
              </strong>
              {version.current ? <span className="gallery-version-chip">当前版本</span> : null}
            </div>
            <p className="gallery-meta">
              引用 {version.referenceCount} 条 · {version.createdAt}
            </p>
            <p className="draft-version-text" data-testid="draft-version-text">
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
    <section className="gallery-section" data-testid="draft-render-history">
      <div className="gallery-section-head">
        <div>
          <h3>渲染请求</h3>
          <p className="gallery-hint">仅在授权有效且引用全部确认后创建；同请求键重试不会重复创建。</p>
        </div>
        <span className="count-badge" data-testid="draft-render-count">
          {draft.renderRequests.length} 条请求
        </span>
      </div>
      {draft.renderRequests.length === 0 ? (
        <p className="gallery-empty" data-testid="draft-render-empty">
          当前没有渲染请求。
        </p>
      ) : (
        <ul className="gallery-card-list" data-testid="draft-render-requests">
          {draft.renderRequests.map((request) => (
            <li
              key={request.requestId}
              className="gallery-card draft-render-card"
              data-testid="draft-render-request"
              data-request-id={request.requestId}
              data-version={request.version}
              data-status={request.status}
            >
              <strong>{request.requestId}</strong>
              <p className="gallery-meta">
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
