'use client'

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
  onTranscribe: (videoId: string) => void
  onRefreshDraft: (videoId: string) => void
  onSaveCorrections: (videoId: string, sentences: ScriptDraftCorrectionSentence[]) => void
}

function scriptOptions(video: ScriptPairingVideoView, scripts: readonly ScriptDocumentView[]) {
  const list = video.pairing.candidates.map((item) => ({
    scriptId: item.scriptId,
    fileName: item.fileName,
  }))
  const selected = video.scriptId ? scripts.find((script) => script.scriptId === video.scriptId) : undefined
  if (selected && !list.some((item) => item.scriptId === selected.scriptId)) {
    list.push({ scriptId: selected.scriptId, fileName: selected.fileName })
  }
  return list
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
  const autoName = autoScriptName(video, scripts)
  return (
    <label className={styles.field}>
      <span>文案选择（同名多份须手动选择，不静默覆盖）</span>
      <select
        className={styles.select}
        data-testid="pairing-choice-select"
        value={choiceSelectValue(video)}
        disabled={!canWrite || busy}
        onChange={(event) => onChoice(video.videoId, event.target.value)}
      >
        <option value="auto">{autoName ? `自动配对：${autoName}` : '自动配对（按同名）'}</option>
        <option value="none">不使用文案</option>
        {scriptOptions(video, scripts).map((option) => (
          <option key={option.scriptId} value={`script:${option.scriptId}`}>
            {`选择文案：${option.fileName}`}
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
    <>
      <p
        className={styles.pairingLine}
        data-testid="pairing-status"
        data-status={video.pairing.status}
        data-reason={video.pairing.reason}
      >
        <span className={statusClass}>{pairingStatusText(video, scripts)}</span>
        <span className={styles.hint}>choice={video.choice}</span>
      </p>
      {video.pairing.candidates.length > 0 ? (
        <div
          className={styles.row}
          data-testid="pairing-candidates"
          data-count={video.pairing.candidates.length}
        >
          {video.pairing.candidates.map((candidate) => (
            <span
              key={candidate.scriptId}
              className={styles.mutedBadge}
              data-script-id={candidate.scriptId}
              data-format={candidate.format}
            >
              {candidate.fileName}
            </span>
          ))}
        </div>
      ) : null}
    </>
  )
}

function VideoMeta({ video }: { video: ScriptPairingVideoView }) {
  return (
    <div className={styles.videoMeta}>
      <span className={styles.fileName}>{video.fileName}</span>
      <span className={styles.mutedBadge}>同名键：{video.stem}</span>
      <span className={styles.hint}>
        {video.contentType} · {video.byteSize} B
      </span>
    </div>
  )
}

function NonDraftNote({ video }: { video: ScriptPairingVideoView }) {
  if (video.pairing.status === 'ambiguous') {
    return (
      <p className={styles.warningBox} data-testid="pairing-ambiguous-note">
        同名多份待选择：请在上方选择采用哪份 TXT/MD，或改为“不使用文案”后进入缺稿转写。
      </p>
    )
  }
  return (
    <p className={styles.hint} data-testid="pairing-paired-note">
      已有同名或已选文案，无需缺稿转写；可随时调整文案选择。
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
      <VideoMeta video={video} />
      <PairingSummary video={video} scripts={scripts} />
      <ChoiceRow video={video} scripts={scripts} canWrite={canWrite} busy={busy} onChoice={onChoice} />
      <PairedScriptPreview video={video} scripts={scripts} />
      {video.manuscript !== null ? (
        <p className={styles.preview} data-testid="pairing-manuscript-preview">
          当前手稿：{video.manuscript || '（空）'}
        </p>
      ) : null}
      {missing ? (
        <PairingDraftPanel
          video={video}
          model={model}
          canWrite={canWrite}
          busy={busy}
          onSaveManuscript={onSaveManuscript}
          onTranscribe={onTranscribe}
          onRefreshDraft={onRefreshDraft}
          onSaveCorrections={onSaveCorrections}
        />
      ) : (
        <NonDraftNote video={video} />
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
  onTranscribe: (videoId: string) => void
  onRefreshDraft: (videoId: string) => void
  onSaveCorrections: (videoId: string, sentences: ScriptDraftCorrectionSentence[]) => void
}) {
  return (
    <section className={styles.panel} data-testid="pairing-video-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>原片配稿</p>
          <h2>原片与配稿（{videos.length}）</h2>
          <p className={styles.note}>
            每张原片独立匹配同名 TXT/MD；缺稿原片可保存手稿并提交转写，底稿保留句级与词级时间证据。
          </p>
        </div>
      </div>
      {videos.length === 0 ? (
        <p className={styles.note} data-testid="pairing-video-empty">
          尚未上传原片，可在上方多选原片与文案。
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
