'use client'

import styles from './Draft.module.css'
import parts from '../CatalogParts.module.css'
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
      className={styles.refCard}
      data-testid="draft-ref"
      data-reference-id={reference.referenceId}
      data-asset-id={reference.assetId}
      data-state={reference.state}
      data-publishable={String(reference.publishable)}
    >
      <div className={parts.cardHead}>
        <strong className={parts.cardTitle}>{assetName}</strong>
        <span className={parts.versionChip} data-testid="draft-ref-state" data-state={reference.state}>
          {referenceStateLabel(reference.state)}
        </span>
      </div>
      <p className={`${parts.meta} ${styles.refMeta}`}>
        <code>{reference.referenceId}</code> · 可发布渲染：
        <span data-testid="draft-ref-publishable">{reference.publishable ? '是' : '否'}</span>
      </p>
      <p className={parts.note} data-testid="draft-ref-message">
        {reference.message || '引用已确认，可申请短时预览与下载授权。'}
      </p>
      <div className={styles.refActions}>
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
      className={styles.grantResult}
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
      <a className={styles.grantLink} href={grant.url} target="_blank" rel="noreferrer">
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
    <section data-testid="draft-references">
      <div className={styles.sectionHead}>
        <h3>当前版本引用</h3>
        <span className="count-badge" data-testid="draft-ref-count">
          {draft.references.length} 条引用
        </span>
      </div>
      {draft.references.length === 0 ? (
        <p className={styles.empty} data-testid="draft-ref-empty">
          当前版本没有引用素材，可仅保存文字。
        </p>
      ) : (
        <ul className={styles.cardList} data-testid="draft-ref-list">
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
