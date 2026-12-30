'use client'

import type { StudioDraft } from '../../../../../../lib/book-studio-client.ts'
import { StudioExportCard } from './StudioExportCard.tsx'
import styles from './book-studio.module.css'
import previewStyles from './preview.module.css'

// 书架与草稿异步加载，首次解析地址时浏览器可能还找不到锚点。
function focusFilmHistory(panel: HTMLDivElement | null) {
  if (!panel || window.location.hash !== '#films') return
  panel.focus({ preventScroll: true })
  panel.scrollIntoView({ block: 'start' })
}

function PublishHeader({ count }: { count: number }) {
  return (
    <div className={styles.cardHead}>
      <div>
        <span className={styles.eyebrow}>审批与交付</span>
        <h3>
          渲染出片 <small>{count > 0 ? `${count} 条成片` : '尚无成片'}</small>
        </h3>
        <p className={styles.hint}>一键出片将自动锁定、生成排版并确认默认纸感版。</p>
      </div>
    </div>
  )
}

function PublishActions({
  draft,
  busy,
  canWrite,
  canPublish,
  onFinal,
  onOneClick,
}: {
  draft: StudioDraft
  busy: string | null
  canWrite: boolean
  canPublish: boolean
  onFinal: () => void
  onOneClick: () => void
}) {
  return (
    <div className={styles.actions}>
      <button
        type="button"
        className="os-button os-button--primary"
        data-testid="book-studio-final"
        data-can-publish={String(canPublish)}
        disabled={busy !== null || !canWrite || !canPublish}
        onClick={onFinal}
      >
        {busy === 'final' ? '渲染成片中…' : '确认后渲染成片'}
      </button>
      <button
        type="button"
        className="os-button os-button--secondary"
        data-testid="book-studio-one-click"
        disabled={busy !== null || !canWrite || !draft.audio}
        onClick={onOneClick}
      >
        {busy === 'one-click' ? '一键出片中…' : '一键出片'}
      </button>
    </div>
  )
}

type PublishPanelProps = {
  base: string
  bookId: string
  draft: StudioDraft
  canPublish: boolean
  busy: string | null
  canWrite: boolean
  onFinal: () => void
  onOneClick: () => void
}

export function StudioPublishPanel({
  base,
  bookId,
  draft,
  canPublish,
  busy,
  canWrite,
  onFinal,
  onOneClick,
}: PublishPanelProps) {
  return (
    <div
      className={`${styles.subPanel} ${styles.publishSurface}`}
      id="films"
      ref={focusFilmHistory}
      tabIndex={-1}
      data-testid="book-studio-publish-panel"
    >
      <PublishHeader count={draft.exports.length} />
      <PublishActions
        draft={draft}
        busy={busy}
        canWrite={canWrite}
        canPublish={canPublish}
        onFinal={onFinal}
        onOneClick={onOneClick}
      />
      {draft.exports.length === 0 ? (
        <p className={styles.note} data-testid="book-studio-no-exports">
          尚未生成成片。
        </p>
      ) : (
        <div className={previewStyles.exportList} data-testid="book-studio-exports">
          {[...draft.exports].reverse().map((entry) => (
            <StudioExportCard
              key={JSON.stringify([
                base,
                bookId,
                draft.id,
                entry.id,
                entry.filmVersionId,
                entry.sha256,
                entry.playbackUrl,
              ])}
              scope={{ base, bookId, draftId: draft.id }}
              entry={entry}
            />
          ))}
        </div>
      )}
    </div>
  )
}
