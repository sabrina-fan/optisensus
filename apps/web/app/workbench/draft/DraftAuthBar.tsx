'use client'

import styles from './Draft.module.css'
import { draftAuthorizationLabel, draftGrantExpiry, type DraftView } from '../../../lib/draft-model.ts'

function GateNotes({ draft }: { draft: DraftView }) {
  if (draft.pendingReferenceCount > 0) {
    return (
      <p className={styles.gateNote} data-testid="draft-pending-note" data-gate="pending">
        存在 {draft.pendingReferenceCount} 条待确认引用：请等待中台恢复后补登引用，未确认前不能发布或渲染。
      </p>
    )
  }
  if (draft.needsReselectCount > 0) {
    return (
      <p className={styles.gateNote} data-testid="draft-reselect-note" data-gate="reselect">
        存在 {draft.needsReselectCount} 条需重新选择的引用：缺失素材不会进入渲染，请重新选择素材并保存新版本。
      </p>
    )
  }
  if (draft.authorization.state === 'expired') {
    return (
      <p className={styles.gateNote} data-testid="draft-expired-note" data-gate="expired">
        授权已过期：播放、下载与发布已暂停，请重新授权后再操作。
      </p>
    )
  }
  return null
}

function PauseBanners({ draft }: { draft: DraftView }) {
  return (
    <>
      {draft.authorization.playbackPaused ? (
        <p className={styles.pause} data-testid="draft-playback-pause">
          播放已暂停：授权已过期或缺失，请重新授权。
        </p>
      ) : null}
      {draft.authorization.downloadPaused ? (
        <p className={styles.pause} data-testid="draft-download-pause">
          下载已暂停：授权已过期或缺失，请重新授权。
        </p>
      ) : null}
    </>
  )
}

function ActionButtons({
  draft,
  canWrite,
  busyKey,
  onReauthorize,
  onReconcile,
  onPublish,
  onRender,
}: {
  draft: DraftView
  canWrite: boolean
  busyKey: string | undefined
  onReauthorize: () => Promise<void>
  onReconcile: () => Promise<void>
  onPublish: () => Promise<void>
  onRender: () => Promise<void>
}) {
  const disabled = !canWrite || busyKey !== undefined
  return (
    <div className={`${styles.formActions} ${styles.actionRow}`}>
      <button
        type="button"
        className="os-button os-button--secondary"
        data-testid="draft-reauthorize"
        disabled={disabled}
        onClick={() => void onReauthorize()}
      >
        {busyKey === `authorize:${draft.draftId}` ? '正在重新授权…' : '重新授权'}
      </button>
      <button
        type="button"
        className="os-button os-button--secondary"
        data-testid="draft-reconcile"
        disabled={disabled}
        onClick={() => void onReconcile()}
      >
        {busyKey === `reconcile:${draft.draftId}` ? '正在补登引用…' : '补登引用'}
      </button>
      <button
        type="button"
        className="os-button os-button--secondary"
        data-testid="draft-publish"
        disabled={disabled || !draft.publishable}
        onClick={() => void onPublish()}
      >
        {busyKey === `publish:${draft.draftId}` ? '正在发布…' : '发布草稿'}
      </button>
      <button
        type="button"
        className="os-button os-button--secondary"
        data-testid="draft-render"
        disabled={disabled || !draft.renderable}
        onClick={() => void onRender()}
      >
        {busyKey === `render:${draft.draftId}` ? '正在提交渲染…' : '提交渲染'}
      </button>
    </div>
  )
}

export function DraftAuthBar({
  draft,
  canWrite,
  busyKey,
  onReauthorize,
  onReconcile,
  onPublish,
  onRender,
}: {
  draft: DraftView
  canWrite: boolean
  busyKey: string | undefined
  onReauthorize: () => Promise<void>
  onReconcile: () => Promise<void>
  onPublish: () => Promise<void>
  onRender: () => Promise<void>
}) {
  const authorization = draft.authorization
  return (
    <section
      className={styles.auth}
      data-testid="draft-authorization"
      data-state={authorization.state}
      data-playback-paused={String(authorization.playbackPaused)}
      data-download-paused={String(authorization.downloadPaused)}
      data-publishable={String(draft.publishable)}
      data-renderable={String(draft.renderable)}
      data-pending-count={draft.pendingReferenceCount}
      data-reselect-count={draft.needsReselectCount}
    >
      <div className={styles.authLine}>
        <strong data-testid="draft-auth-state" data-state={authorization.state}>
          {draftAuthorizationLabel(authorization)}
        </strong>
        <span data-testid="draft-auth-expiry">到期时间：{draftGrantExpiry(authorization.expiresAt)}</span>
      </div>
      <PauseBanners draft={draft} />
      <GateNotes draft={draft} />
      <ActionButtons
        draft={draft}
        canWrite={canWrite}
        busyKey={busyKey}
        onReauthorize={onReauthorize}
        onReconcile={onReconcile}
        onPublish={onPublish}
        onRender={onRender}
      />
    </section>
  )
}
