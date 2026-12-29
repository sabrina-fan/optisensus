'use client'

import {
  archiveStatusLabel,
  manifestFacts,
  renderStatusLabel,
  shortDigest,
} from '../../../../../../lib/script-video-model.ts'
import type {
  ScriptArchive,
  ScriptDownloadGrant,
  ScriptRenderView,
} from '../../../../../../lib/script-video-types.ts'
import detailStyles from './script-video-detail.module.css'
import styles from './script-video.module.css'

export type RenderActionsProps = {
  onRetryRender: (renderId: string) => void
  onArchive: (renderId: string) => void
  onRetryArchive: (renderId: string) => void
  onDownloadGrant: (renderId: string) => void
}

function factText(value: string | number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value)
}

function factDisplay(value: string | number | null | undefined): string {
  return value === null || value === undefined ? '—' : String(value)
}

function ManifestSummary({ render }: { render: ScriptRenderView }) {
  const facts = manifestFacts(render.manifest)
  if (Object.keys(render.manifest).length === 0) return null
  return (
    <div
      className={detailStyles.manifest}
      data-testid="script-video-render-manifest"
      data-format={factText(facts.format)}
      data-engine={factText(facts.engine)}
      data-width={factText(facts.width)}
      data-height={factText(facts.height)}
      data-frames={factText(facts.frames)}
      data-fps={factText(facts.fps)}
      data-video-codec={factText(facts.videoCodec)}
      data-audio-codec={factText(facts.audioCodec)}
      data-sha256={factText(facts.sha256)}
      data-bytes={factText(facts.bytes)}
      data-sandbox-clean={String(facts.sandboxClean)}
    >
      <div className={styles.small}>
        渲染清单：{factDisplay(facts.format)} · {factDisplay(facts.engine)} · {factDisplay(facts.width)}x
        {factDisplay(facts.height)} · {factDisplay(facts.frames)} 帧 @ {factDisplay(facts.fps)} fps ·{' '}
        {factDisplay(facts.videoCodec)}/{factDisplay(facts.audioCodec)} · 沙箱清理{' '}
        {facts.sandboxClean ? '通过' : '未通过'}
      </div>
      <div className={styles.small}>
        输出 sha {shortDigest(facts.sha256, 20)} · {factDisplay(facts.bytes)} B · 配方{' '}
        {shortDigest(render.recipeDigest, 12)}
      </div>
    </div>
  )
}

function ArchiveItems({ archive }: { archive: ScriptArchive }) {
  return (
    <ul className={detailStyles.archiveItems}>
      {archive.items.map((item) => (
        <li
          key={item.id}
          className={detailStyles.archiveItem}
          data-testid="script-video-archive-item"
          data-item-key={item.itemKey}
          data-status={item.status}
          data-version-id={item.versionId ?? ''}
        >
          {item.itemKey} · {item.fileName} · {item.contentType} · {item.byteSize} B ·{' '}
          {item.status === 'uploaded' ? '已上传' : '失败'}
          {item.lastErrorCode ? `（${item.lastErrorCode}）` : ''}
        </li>
      ))}
    </ul>
  )
}

function DownloadArea({
  render,
  archive,
  grant,
  busy,
  onDownloadGrant,
}: {
  render: ScriptRenderView
  archive: ScriptArchive
  grant: ScriptDownloadGrant | undefined
  busy: boolean
  onDownloadGrant: (renderId: string) => void
}) {
  if (archive.status !== 'complete') {
    return (
      <p className={styles.small} data-testid="script-video-download-pending">
        归档完成后可申请下载授权。
      </p>
    )
  }
  if (!grant) {
    return (
      <button
        type="button"
        className={styles.buttonSecondary}
        data-testid="script-video-download-grant"
        data-render-id={render.renderId}
        disabled={busy}
        onClick={() => onDownloadGrant(render.renderId)}
      >
        获取下载授权
      </button>
    )
  }
  return (
    <div className={detailStyles.grantBox} data-testid="script-video-download-box">
      <a
        className={detailStyles.downloadLink}
        data-testid="script-video-download-link"
        data-grant-id={grant.grantId}
        data-expires-at={grant.expiresAt}
        href={grant.url}
        download={render.fileName ?? undefined}
        target="_blank"
        rel="noopener noreferrer"
      >
        下载 MP4 · {render.fileName}
      </a>
      <span className={styles.small}>
        授权 {shortDigest(grant.grantId, 12)} · 到期 {grant.expiresAt}
      </span>
    </div>
  )
}

function ArchiveHeader({ archive }: { archive: ScriptArchive }) {
  return (
    <div className={detailStyles.archiveHead}>
      <strong>
        {archiveStatusLabel(archive.status)}
        <span className={styles.small}> · {archive.id}</span>
      </strong>
      <span className={styles.small}>
        已上传 {archive.uploadedCount}/{archive.itemCount} · 清单 sha{' '}
        {shortDigest(archive.manifestSha256, 16)}
      </span>
    </div>
  )
}

function ArchiveRetryButton({
  render,
  archive,
  busy,
  canWrite,
  actions,
}: {
  render: ScriptRenderView
  archive: ScriptArchive
  busy: boolean
  canWrite: boolean
  actions: RenderActionsProps
}) {
  if (archive.status === 'complete') return null
  return (
    <button
      type="button"
      className={styles.button}
      data-testid="script-video-archive-retry"
      data-render-id={render.renderId}
      disabled={busy || !canWrite}
      onClick={() => actions.onRetryArchive(render.renderId)}
    >
      重试归档
    </button>
  )
}

function ArchiveEmptyBox({
  render,
  busy,
  canWrite,
  actions,
}: {
  render: ScriptRenderView
  busy: boolean
  canWrite: boolean
  actions: RenderActionsProps
}) {
  return (
    <div className={detailStyles.archiveBox}>
      <button
        type="button"
        className={styles.button}
        data-testid="script-video-archive-button"
        data-render-id={render.renderId}
        disabled={busy || !canWrite}
        onClick={() => actions.onArchive(render.renderId)}
      >
        归档渲染结果
      </button>
    </div>
  )
}

function ArchiveBox({
  render,
  archive,
  grant,
  busy,
  canWrite,
  actions,
}: {
  render: ScriptRenderView
  archive: ScriptArchive | undefined
  grant: ScriptDownloadGrant | undefined
  busy: boolean
  canWrite: boolean
  actions: RenderActionsProps
}) {
  if (!archive) {
    return <ArchiveEmptyBox render={render} busy={busy} canWrite={canWrite} actions={actions} />
  }
  return (
    <div
      className={detailStyles.archiveBox}
      data-testid="script-video-archive"
      data-render-id={render.renderId}
      data-archive-id={archive.id}
      data-status={archive.status}
      data-manifest-sha256={archive.manifestSha256 ?? ''}
    >
      <ArchiveHeader archive={archive} />
      <ArchiveItems archive={archive} />
      <div className={styles.buttonRow}>
        <ArchiveRetryButton
          render={render}
          archive={archive}
          busy={busy}
          canWrite={canWrite}
          actions={actions}
        />
        <DownloadArea
          render={render}
          archive={archive}
          grant={grant}
          busy={busy}
          onDownloadGrant={actions.onDownloadGrant}
        />
      </div>
    </div>
  )
}

function PlaybackBlock({ render }: { render: ScriptRenderView }) {
  const playback = render.playback
  if (!playback) {
    return (
      <p className={styles.small} data-testid="script-video-no-playback">
        暂无播放授权。
      </p>
    )
  }
  return (
    <div className={detailStyles.playerBox}>
      <video
        playsInline
        aria-label={render.title}
        className={detailStyles.player}
        data-testid="script-video-player"
        data-render-id={render.renderId}
        data-src={playback.url}
        data-version-id={playback.versionId}
        data-expires-at={playback.expiresAt}
        src={playback.url}
        controls
        preload="metadata"
      />
      <span className={styles.small} data-testid="script-video-playback-meta">
        {playback.method} 短期播放授权 · 版本 {playback.versionId} · 到期 {playback.expiresAt}
      </span>
    </div>
  )
}

function renderBadgeClass(status: ScriptRenderView['status']): string | undefined {
  if (status === 'failed') return styles.badgeDanger
  if (status === 'succeeded') return styles.badge
  return styles.badgeMuted
}

function RenderCardHeader({ render }: { render: ScriptRenderView }) {
  return (
    <div className={detailStyles.taskHead}>
      <strong>
        {render.title} · v{render.version} · {renderStatusLabel(render.status)}
      </strong>
      <span className={renderBadgeClass(render.status)}>第 {render.attempt} 次</span>
    </div>
  )
}

function RenderErrorAndRetry({
  render,
  busy,
  canWrite,
  actions,
}: {
  render: ScriptRenderView
  busy: boolean
  canWrite: boolean
  actions: RenderActionsProps
}) {
  return (
    <>
      {render.errorCode ? (
        <p className={detailStyles.taskError} data-testid="script-video-render-error">
          {render.errorCode}：{render.errorMessage ?? '渲染失败'}
        </p>
      ) : null}
      {render.status === 'failed' ? (
        <button
          type="button"
          className={styles.button}
          data-testid="script-video-render-retry"
          data-render-id={render.renderId}
          disabled={busy || !canWrite}
          onClick={() => actions.onRetryRender(render.renderId)}
        >
          重试渲染
        </button>
      ) : null}
    </>
  )
}

function RenderSuccessBody({
  render,
  archive,
  grant,
  busy,
  canWrite,
  actions,
}: {
  render: ScriptRenderView
  archive: ScriptArchive | undefined
  grant: ScriptDownloadGrant | undefined
  busy: boolean
  canWrite: boolean
  actions: RenderActionsProps
}) {
  if (render.status !== 'succeeded') return null
  return (
    <>
      <PlaybackBlock render={render} />
      <ManifestSummary render={render} />
      <ArchiveBox
        render={render}
        archive={archive}
        grant={grant}
        busy={busy}
        canWrite={canWrite}
        actions={actions}
      />
    </>
  )
}

export function RenderCard({
  render,
  archive,
  grant,
  busy,
  canWrite,
  actions,
}: {
  render: ScriptRenderView
  archive: ScriptArchive | undefined
  grant: ScriptDownloadGrant | undefined
  busy: boolean
  canWrite: boolean
  actions: RenderActionsProps
}) {
  return (
    <li
      className={detailStyles.renderCard}
      data-testid="script-video-render-item"
      data-render-id={render.renderId}
      data-status={render.status}
      data-version={render.version}
      data-attempt={render.attempt}
      data-request-key={render.requestKey}
      data-archive-id={render.archiveId ?? ''}
      data-output-version-id={render.outputVersionId ?? ''}
      data-file-name={render.fileName ?? ''}
    >
      <RenderCardHeader render={render} />
      <RenderErrorAndRetry render={render} busy={busy} canWrite={canWrite} actions={actions} />
      <RenderSuccessBody
        render={render}
        archive={archive}
        grant={grant}
        busy={busy}
        canWrite={canWrite}
        actions={actions}
      />
    </li>
  )
}
