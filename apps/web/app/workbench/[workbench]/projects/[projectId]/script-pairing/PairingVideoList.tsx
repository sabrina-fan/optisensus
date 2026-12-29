'use client'

import { useRef, useEffect } from 'react'
import {
  activeScriptId,
  autoScriptName,
  choiceSelectValue,
  needsManuscript,
  pairingStatusText,
} from '../../../../../../lib/script-pairing-labels.ts'
import type {
  ScriptDocumentView,
  ScriptDraftCorrectionSentence,
  ScriptPairingVideoView,
} from '../../../../../../lib/script-pairing-types.ts'
import { PairingDraftPanel } from './PairingDraftPanel.tsx'
import type { ScriptPairingModelState } from './use-script-pairing-model.ts'
import styles from './script-pairing.module.css'

const PREVIEW_LIMIT = 280

function previewText(content: string): string {
  if (content.length <= PREVIEW_LIMIT) return content
  return `${content.slice(0, PREVIEW_LIMIT)}…（共 ${content.length} 字符）`
}

type CardProps = {
  video: ScriptPairingVideoView
  scripts: readonly ScriptDocumentView[]
  model: ScriptPairingModelState
  canWrite: boolean
  busy: boolean
  onChoice: (videoId: string, value: string) => void
  onSaveManuscript: (videoId: string, text: string) => void
  onTranscribe: (videoId: string, pairedScriptId?: string) => void
  onRefreshDraft: (videoId: string) => void
  onSaveCorrections: (videoId: string, sentences: ScriptDraftCorrectionSentence[]) => void
}

function ChoiceRow({
  video,
  scripts,
  canWrite,
  busy,
  onChoice,
}: {
  video: ScriptPairingVideoView
  scripts: readonly ScriptDocumentView[]
  canWrite: boolean
  busy: boolean
  onChoice: (videoId: string, value: string) => void
}) {
  const pending = useRef<HTMLSelectElement | null>(null)
  useEffect(() => {
    if (busy) return
    const select = pending.current
    pending.current = null
    if (canWrite && select && document.activeElement === document.body) select.focus()
  }, [busy, canWrite])
  if (!canWrite) return null
  const autoName = autoScriptName(video, scripts)
  return (
    <label className={styles.field}>
      <span>配对文案</span>
      <select
        className={styles.select}
        data-testid="pairing-choice-select"
        aria-label={`文案选择 · ${video.fileName}`}
        value={choiceSelectValue(video)}
        disabled={busy}
        onChange={(event) => {
          if (document.activeElement === event.currentTarget) pending.current = event.currentTarget
          onChoice(video.videoId, event.currentTarget.value)
        }}
      >
        <option value="auto">{autoName ? `自动配对：${autoName}` : '自动配对（按同名）'}</option>
        <option value="none">不使用文案</option>
        {scripts.map((option) => (
          <option key={option.scriptId} value={`script:${option.scriptId}`}>
            {`${option.format.toUpperCase()} · ${option.fileName}`}
          </option>
        ))}
      </select>
    </label>
  )
}

function PairedScriptPreview({
  video,
  scripts,
}: {
  video: ScriptPairingVideoView
  scripts: readonly ScriptDocumentView[]
}) {
  const scriptId = activeScriptId(video)
  const script = scriptId ? scripts.find((item) => item.scriptId === scriptId) : undefined
  if (!script) return null
  return (
    <div
      className={styles.field}
      data-testid="pairing-paired-script"
      data-script-id={script.scriptId}
      data-format={script.format}
    >
      <span>
        当前采用文案：{script.fileName}（{script.format.toUpperCase()}）
      </span>
      <pre className={styles.preview}>{previewText(script.content)}</pre>
    </div>
  )
}

function PairingSummary({
  video,
  scripts,
}: {
  video: ScriptPairingVideoView
  scripts: readonly ScriptDocumentView[]
}) {
  const statusClass =
    video.pairing.status === 'ambiguous'
      ? styles.warnBadge
      : video.pairing.status === 'missing' || video.pairing.status === 'none'
        ? styles.mutedBadge
        : styles.badge
  return (
    <div
      data-testid={video.pairing.candidates.length ? 'pairing-candidates' : undefined}
      data-count={video.pairing.candidates.length}
    >
      <p
        className={styles.pairingLine}
        data-testid="pairing-status"
        data-status={video.pairing.status}
        data-reason={video.pairing.reason}
      >
        <span className={statusClass}>{pairingStatusText(video, scripts)}</span>
        <span className={styles.hint}>
          {video.choice === 'auto'
            ? '按同名自动配对'
            : video.choice === 'script'
              ? '手动指定文案'
              : '已关闭自动配对'}
        </span>
      </p>
    </div>
  )
}

function VideoMeta({ video }: { video: ScriptPairingVideoView }) {
  return (
    <div className={styles.videoMeta}>
      <span className={styles.fileName}>{video.fileName}</span>

      <span className={styles.hint}>
        {video.contentType.split('/').at(-1)?.toUpperCase()} · {video.byteSize} 字节
      </span>
    </div>
  )
}

function NonDraftNote({ video }: { video: ScriptPairingVideoView }) {
  if (video.pairing.status === 'ambiguous') {
    return (
      <p className={styles.warningBox} data-testid="pairing-ambiguous-note">
        请选择一份同名文案，或选“不使用文案”转写原声。
      </p>
    )
  }
  return (
    <p className={styles.hint} data-testid="pairing-paired-note">
      所选文案已不可用，请重新选择。
    </p>
  )
}

function VideoCard({
  video,
  scripts,
  model,
  canWrite,
  busy,
  onChoice,
  onSaveManuscript,
  onTranscribe,
  onRefreshDraft,
  onSaveCorrections,
}: CardProps) {
  const missing = needsManuscript(video)
  return (
    <article
      className={styles.videoCard}
      aria-label={video.fileName}
      data-testid="pairing-video-item"
      data-video-id={video.videoId}
      data-file-name={video.fileName}
      data-stem={video.stem}
      data-pairing-status={video.pairing.status}
      data-choice={video.choice}
      data-script-id={video.scriptId ?? ''}
      data-manuscript={String(video.manuscript !== null)}
      data-draft-status={video.draft?.status ?? ''}
    >
      <div className={styles.match}>
        <div>
          <VideoMeta video={video} />
          <PairingSummary video={video} scripts={scripts} />
        </div>
        <ChoiceRow video={video} scripts={scripts} canWrite={canWrite} busy={busy} onChoice={onChoice} />
      </div>
      <PairedScriptPreview video={video} scripts={scripts} />
      {video.manuscript !== null ? (
        <p className={styles.preview} data-testid="pairing-manuscript-preview">
          当前手稿：{video.manuscript || '（空）'}
        </p>
      ) : null}
      {missing || video.pairing.scriptId ? (
        <PairingDraftPanel
          video={video}
          model={model}
          canWrite={canWrite}
          busy={busy}
          onSaveManuscript={onSaveManuscript}
          onTranscribe={(id) => onTranscribe(id, video.pairing.scriptId ?? undefined)}
          onRefreshDraft={onRefreshDraft}
          onSaveCorrections={onSaveCorrections}
        />
      ) : canWrite ? (
        <NonDraftNote video={video} />
      ) : (
        <p className={styles.note}>尚未完成配对。</p>
      )}
    </article>
  )
}

export function PairingVideoList({
  videos,
  scripts,
  model,
  canWrite,
  busy,
  onChoice,
  onSaveManuscript,
  onTranscribe,
  onRefreshDraft,
  onSaveCorrections,
}: {
  videos: readonly ScriptPairingVideoView[]
  scripts: readonly ScriptDocumentView[]
  model: ScriptPairingModelState
  canWrite: boolean
  busy: boolean
  onChoice: (videoId: string, value: string) => void
  onSaveManuscript: (videoId: string, text: string) => void
  onTranscribe: (videoId: string, pairedScriptId?: string) => void
  onRefreshDraft: (videoId: string) => void
  onSaveCorrections: (videoId: string, sentences: ScriptDraftCorrectionSentence[]) => void
}) {
  return (
    <section className={styles.panel} data-testid="pairing-video-panel">
      <h2>原片</h2>
      {videos.length === 0 ? (
        <p className={styles.note} data-testid="pairing-video-empty">
          {canWrite ? '导入原片后，在此逐条选择文案或填写手稿。' : '暂无可查看的原片。'}
        </p>
      ) : (
        <div className={styles.videoList}>
          {videos.map((video) => (
            <VideoCard
              key={video.videoId}
              video={video}
              scripts={scripts}
              model={model}
              canWrite={canWrite}
              busy={busy}
              onChoice={onChoice}
              onSaveManuscript={onSaveManuscript}
              onTranscribe={onTranscribe}
              onRefreshDraft={onRefreshDraft}
              onSaveCorrections={onSaveCorrections}
            />
          ))}
        </div>
      )}
    </section>
  )
}
