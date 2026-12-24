'use client'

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
      className="gallery-clip-card"
      data-testid="gallery-clip"
      data-clip-id={clip.clipId}
      data-status={clip.status}
      data-reference-allowed={String(clip.referenceAllowed)}
      data-project-id={clip.projectId}
    >
      <div className="gallery-card-head">
        <strong className="gallery-card-title">{clip.title}</strong>
        <span className="gallery-version-chip">版本 {clip.version}</span>
      </div>
      <p className="gallery-entry-state" data-testid="gallery-clip-state">
        {clipCardState(clip)}
      </p>
      <p className="gallery-auth-line" data-testid="gallery-clip-auth">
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
    <section className="gallery-section" data-testid="gallery-history-section">
      <div className="gallery-section-head">
        <div>
          <h3>历史成片参考</h3>
          <p className="gallery-hint">删除历史成片后新任务不可引用，既有任务仍保留；恢复后可重新绑定。</p>
        </div>
        <span className="count-badge" data-testid="gallery-clip-count">
          {clips.length} 条历史成片
        </span>
      </div>
      {clips.length === 0 ? (
        <p className="gallery-empty" data-testid="gallery-clips-empty">
          当前项目暂无历史成片记录。
        </p>
      ) : (
        <ul className="gallery-card-list" data-testid="gallery-clip-list">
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
