'use client'

import css from './styles.module.css'
import parts from '../CatalogParts.module.css'
import {
  AUTHORIZATION_LABELS,
  clipCardState,
  formatExpiry,
  type GalleryClipView,
} from '../../../lib/gallery-model.ts'

function ClipCard({
  clip,
  canWrite,
  busyKey,
  onChange,
}: {
  clip: GalleryClipView
  canWrite: boolean
  busyKey: string | undefined
  onChange: (clipId: string, action: 'delete' | 'restore') => Promise<void>
}) {
  const action = clip.status === 'deleted' ? 'restore' : 'delete'
  const disabled = !canWrite || busyKey !== undefined
  return (
    <li
      className={css.clipCard}
      data-testid="gallery-clip"
      data-clip-id={clip.clipId}
      data-status={clip.status}
      data-reference-allowed={String(clip.referenceAllowed)}
      data-project-id={clip.projectId}
    >
      <div className={parts.cardHead}>
        <strong className={parts.cardTitle}>{clip.title}</strong>
        <span className={parts.versionChip}>版本 {clip.version}</span>
      </div>
      <p className={css.entryState} data-testid="gallery-clip-state">
        {clipCardState(clip)}
      </p>
      <p className={css.authLine} data-testid="gallery-clip-auth">
        {AUTHORIZATION_LABELS[clip.authorization.status]} · {clip.authorization.scope} ·{' '}
        {clip.authorization.licenseId ?? '无授权编号'} · {formatExpiry(clip.authorization.expiresAt)}
      </p>
      <button
        type="button"
        className={`os-button os-button--small ${
          action === 'delete' ? 'os-button--ghost' : 'os-button--secondary'
        }`}
        data-testid={action === 'delete' ? 'gallery-clip-delete' : 'gallery-clip-restore'}
        disabled={disabled}
        onClick={() => void onChange(clip.clipId, action)}
      >
        {busyKey === `clip:${clip.clipId}:${action}`
          ? action === 'delete'
            ? '正在删除历史成片…'
            : '正在恢复历史成片…'
          : action === 'delete'
            ? '删除历史成片'
            : '恢复历史成片'}
      </button>
    </li>
  )
}

export function GalleryHistory({
  clips,
  canWrite,
  busyKey,
  onChange,
}: {
  clips: readonly GalleryClipView[]
  canWrite: boolean
  busyKey: string | undefined
  onChange: (clipId: string, action: 'delete' | 'restore') => Promise<void>
}) {
  return (
    <section className={css.section} data-testid="gallery-history-section">
      <div className={parts.sectionHead}>
        <div>
          <h3>历史成片参考</h3>
          <p className={parts.hint}>删除历史成片后新任务不可引用，既有任务仍保留；恢复后可重新绑定。</p>
        </div>
        <span className="count-badge" data-testid="gallery-clip-count">
          {clips.length} 条历史成片
        </span>
      </div>
      {clips.length === 0 ? (
        <p className={parts.empty} data-testid="gallery-clips-empty">
          当前项目暂无历史成片记录。
        </p>
      ) : (
        <ul className={parts.cardList} data-testid="gallery-clip-list">
          {clips.map((clip) => (
            <ClipCard
              key={clip.clipId}
              clip={clip}
              canWrite={canWrite}
              busyKey={busyKey}
              onChange={onChange}
            />
          ))}
        </ul>
      )}
    </section>
  )
}
