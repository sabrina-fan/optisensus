'use client'

import {
  draftCanDownload,
  draftCanPlay,
  draftGrantExpiry,
  referenceStateLabel,
  type DraftAssetOption,
  type DraftGrantKind,
  type DraftGrantView,
  type DraftReferenceView,
  type DraftView,
} from '../../../lib/draft-model.ts'

function assetNameFor(reference: DraftReferenceView, assets: readonly DraftAssetOption[]): string {
  return assets.find((asset) => asset.assetId === reference.assetId)?.name ?? reference.assetId
}

function ReferenceCard({
  draft,
  reference,
  assetName,
  busyKey,
  onGrant,
}: {
  draft: DraftView
  reference: DraftReferenceView
  assetName: string
  busyKey: string | undefined
  onGrant: (referenceId: string, kind: DraftGrantKind) => Promise<void>
}) {
  const playable = draftCanPlay(draft, reference)
  const downloadable = draftCanDownload(draft, reference)
  return (
    <li
      className="gallery-card draft-ref-card"
      data-testid="draft-ref"
      data-reference-id={reference.referenceId}
      data-asset-id={reference.assetId}
      data-state={reference.state}
      data-publishable={String(reference.publishable)}
    >
      <div className="gallery-card-head">
        <strong className="gallery-card-title">{assetName}</strong>
        <span className="gallery-version-chip" data-testid="draft-ref-state" data-state={reference.state}>
          {referenceStateLabel(reference.state)}
        </span>
      </div>
      <p className="gallery-meta draft-ref-meta">
        <code>{reference.referenceId}</code> · 可发布渲染：
        <span data-testid="draft-ref-publishable">{reference.publishable ? '是' : '否'}</span>
      </p>
      <p className="gallery-note" data-testid="draft-ref-message">
        {reference.message || '引用已确认，可申请短时预览与下载授权。'}
      </p>
      <div className="draft-ref-actions">
        <button
          type="button"
          className="os-button os-button--small os-button--secondary"
          data-testid="draft-ref-play"
          disabled={!playable || busyKey !== undefined}
          onClick={() => void onGrant(reference.referenceId, 'playback')}
        >
          {busyKey === `grant:playback:${reference.referenceId}` ? '正在申请预览…' : '获取预览授权'}
        </button>
        <button
          type="button"
          className="os-button os-button--small os-button--ghost"
          data-testid="draft-ref-download"
          disabled={!downloadable || busyKey !== undefined}
          onClick={() => void onGrant(reference.referenceId, 'download')}
        >
          {busyKey === `grant:download:${reference.referenceId}` ? '正在申请下载…' : '获取下载授权'}
        </button>
      </div>
    </li>
  )
}

function GrantResult({ grant }: { grant: DraftGrantView | undefined }) {
  if (!grant) return null
  return (
    <div
      className="draft-grant-result"
      data-testid="draft-grant-result"
      data-kind={grant.kind}
      data-purpose={grant.purpose}
      data-reference-id={grant.referenceId}
      data-grant-url={grant.url}
    >
      <strong>短时授权已签发</strong>
      <p>
        用途 {grant.purpose === 'preview' ? '预览播放' : '下载'} · 方法 {grant.method} · 到期{' '}
        {draftGrantExpiry(grant.expiresAt)}
      </p>
      <a className="draft-grant-link" href={grant.url} target="_blank" rel="noreferrer">
        打开短时授权
      </a>
    </div>
  )
}

export function DraftReferences({
  draft,
  assets,
  busyKey,
  grant,
  onGrant,
}: {
  draft: DraftView
  assets: readonly DraftAssetOption[]
  busyKey: string | undefined
  grant: DraftGrantView | undefined
  onGrant: (referenceId: string, kind: DraftGrantKind) => Promise<void>
}) {
  return (
    <section className="gallery-section" data-testid="draft-references">
      <div className="gallery-section-head">
        <div>
          <h3>当前版本引用</h3>
          <p className="gallery-hint">
            授权过期时暂停播放与下载；待确认或需重选的引用不会进入发布与渲染，也不会申请短时授权。
          </p>
        </div>
        <span className="count-badge" data-testid="draft-ref-count">
          {draft.references.length} 条引用
        </span>
      </div>
      {draft.references.length === 0 ? (
        <p className="gallery-empty" data-testid="draft-ref-empty">
          当前版本没有引用素材，可仅保存文字。
        </p>
      ) : (
        <ul className="gallery-card-list" data-testid="draft-ref-list">
          {draft.references.map((reference) => (
            <ReferenceCard
              key={reference.referenceId}
              draft={draft}
              reference={reference}
              assetName={assetNameFor(reference, assets)}
              busyKey={busyKey}
              onGrant={onGrant}
            />
          ))}
        </ul>
      )}
      <GrantResult grant={grant} />
    </section>
  )
}
