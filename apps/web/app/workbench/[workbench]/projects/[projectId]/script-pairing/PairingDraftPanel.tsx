'use client'

import { ActionButton } from '@optisensus/ui'
import { useEffect, useState } from 'react'
import { draftStatusText, reasonLabels } from '../../../../../../lib/script-pairing-labels.ts'
import type {
  ScriptDraftCorrectionSentence,
  ScriptDraftView,
  ScriptPairingVideoView,
} from '../../../../../../lib/script-pairing-types.ts'
import { PairingDraftEvidence } from './PairingDraftEvidence.tsx'
import type { ScriptPairingModelState } from './use-script-pairing-model.ts'
import styles from './script-pairing.module.css'

function DraftError({ draft }: { draft: ScriptDraftView }) {
  if (!draft.error) return null
  const suffix = draft.error.retryable ? '，可重试' : ''
  return (
    <p
      className={styles.errorBox}
      data-testid="pairing-draft-error"
      data-code={draft.error.code}
      data-retryable={String(draft.error.retryable)}
    >
      转写失败：{draft.error.message}（{draft.error.code}
      {suffix}）
    </p>
  )
}

function draftBadgeClass(draft: ScriptDraftView): string | undefined {
  if (draft.status === 'failed') return styles.warnBadge
  if (draft.status === 'generating') return styles.mutedBadge
  return draft.reviewRequired ? styles.warnBadge : styles.badge
}

function draftBadgeLabel(draft: ScriptDraftView): string {
  if (draft.status === 'generating') return '生成中'
  if (draft.status === 'failed') return '转写失败'
  return '底稿就绪'
}

function DraftHeader({ draft }: { draft: ScriptDraftView }) {
  return (
    <div className={styles.rowBetween}>
      <p className={styles.note} data-testid="pairing-draft-status">
        {draftStatusText(draft)}
      </p>
      <span className={draftBadgeClass(draft)}>{draftBadgeLabel(draft)}</span>
    </div>
  )
}

function DraftNotices({ draft }: { draft: ScriptDraftView }) {
  return (
    <>
      {draft.status === 'generating' ? (
        <p className={styles.note} data-testid="pairing-draft-generating">
          转写任务 {draft.transcriptionId ?? '（等待编号）'} 生成中，点击“刷新底稿”获取带时间结果。
        </p>
      ) : null}
      {draft.reviewRequired ? (
        <p
          className={styles.warningBox}
          data-testid="pairing-review-summary"
          data-reasons={draft.reviewReasons.join(',')}
        >
          待核：{reasonLabels(draft.reviewReasons)}
        </p>
      ) : null}
    </>
  )
}

function DraftBody({
  draft,
  canWrite,
  busy,
  onSaveCorrections,
}: {
  draft: ScriptDraftView
  canWrite: boolean
  busy: boolean
  onSaveCorrections: (videoId: string, sentences: ScriptDraftCorrectionSentence[]) => void
}) {
  return (
    <div
      className={styles.draftMount}
      data-testid="pairing-draft"
      data-video-id={draft.videoId}
      data-status={draft.status}
      data-revision={draft.revision}
      data-transcription-id={draft.transcriptionId ?? ''}
      data-review-required={String(draft.reviewRequired)}
      data-error-code={draft.error?.code ?? ''}
    >
      <DraftHeader draft={draft} />
      <DraftError draft={draft} />
      <DraftNotices draft={draft} />
      {draft.original ? (
        <PairingDraftEvidence
          key={`${draft.videoId}:${draft.revision}:${draft.updatedAt}`}
          videoId={draft.videoId}
          original={draft.original}
          corrected={draft.corrected}
          canWrite={canWrite}
          busy={busy}
          onSaveCorrections={onSaveCorrections}
        />
      ) : null}
    </div>
  )
}

function PairingDraftIntro({ paired }: { paired: boolean }) {
  if (paired)
    return (
      <div>
        <h3>原声时间与校订</h3>
        <p className={styles.hint} data-testid="pairing-paired-note">
          保留配稿和手稿。点击提取会将原片交给所选语音服务，可能产生费用。时间来自原声，请对照文案校订。
        </p>
      </div>
    )
  return (
    <div>
      <h3>手稿与转写</h3>
      <p className={styles.hint}>
        可先保存手稿。点击转写会将原片交给所选语音服务，可能产生费用。手稿保留供校订，时间来自原声。
      </p>
    </div>
  )
}

function ManuscriptEditor({
  manuscript,
  blocked,
  onChange,
}: {
  manuscript: string
  blocked: boolean
  onChange: (value: string) => void
}) {
  return (
    <label className={styles.field}>
      <span>原片手稿（转写失败仍保留）</span>
      <textarea
        className={styles.textarea}
        data-testid="pairing-manuscript-input"
        placeholder="输入与这段原片对应的中文手稿…"
        value={manuscript}
        disabled={blocked}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

function hasTranscription(draft: ScriptDraftView | null) {
  return draft?.status === 'generating' || Boolean(draft?.original)
}

function DraftActions({
  video,
  manuscript,
  canWrite,
  busy,
  modelReady,
  onSaveManuscript,
  onTranscribe,
  onRefreshDraft,
}: {
  video: ScriptPairingVideoView
  manuscript: string
  canWrite: boolean
  busy: boolean
  modelReady: boolean
  onSaveManuscript: (videoId: string, text: string) => void
  onTranscribe: (videoId: string) => void
  onRefreshDraft: (videoId: string) => void
}) {
  const blocked = !canWrite || busy
  return (
    <div className={styles.row}>
      <ActionButton
        label="保存手稿"
        testId="pairing-save-manuscript"
        variant="secondary"
        busy={busy}
        disabled={blocked || manuscript === (video.manuscript ?? '')}
        onClick={() => onSaveManuscript(video.videoId, manuscript)}
      />
      <ActionButton
        label={video.pairing.scriptId ? '提取原声时间' : '缺稿转写生成底稿'}
        testId="pairing-transcribe"
        busy={busy}
        disabled={blocked || !modelReady || hasTranscription(video.draft)}
        onClick={() => onTranscribe(video.videoId)}
      />
      {video.draft?.transcriptionId ? (
        <ActionButton
          label="刷新底稿"
          testId="pairing-refresh-draft"
          variant="secondary"
          busy={busy}
          disabled={blocked}
          onClick={() => onRefreshDraft(video.videoId)}
        />
      ) : null}
    </div>
  )
}

function TranscribeBlockedHint({
  model,
  modelReady,
}: {
  model: ScriptPairingModelState
  modelReady: boolean
}) {
  if (modelReady || model.loading || model.error) return null
  return (
    <p className={styles.hint} data-testid="pairing-transcribe-blocked">
      当前没有可用的语音配置，仍可选择文案和保存手稿。
    </p>
  )
}

function DraftSection({
  video,
  canWrite,
  busy,
  onSaveCorrections,
}: {
  video: ScriptPairingVideoView
  canWrite: boolean
  busy: boolean
  onSaveCorrections: (videoId: string, sentences: ScriptDraftCorrectionSentence[]) => void
}) {
  if (!video.draft) {
    return (
      <p className={styles.note} data-testid="pairing-draft-empty">
        尚未转写。
      </p>
    )
  }
  return (
    <DraftBody draft={video.draft} canWrite={canWrite} busy={busy} onSaveCorrections={onSaveCorrections} />
  )
}

export function PairingDraftPanel({
  video,
  model,
  canWrite,
  busy,
  onSaveManuscript,
  onTranscribe,
  onRefreshDraft,
  onSaveCorrections,
}: {
  video: ScriptPairingVideoView
  model: ScriptPairingModelState
  canWrite: boolean
  busy: boolean
  onSaveManuscript: (videoId: string, text: string) => void
  onTranscribe: (videoId: string) => void
  onRefreshDraft: (videoId: string) => void
  onSaveCorrections: (videoId: string, sentences: ScriptDraftCorrectionSentence[]) => void
}) {
  const [manuscript, setManuscript] = useState(video.manuscript ?? '')
  useEffect(() => setManuscript(video.manuscript ?? ''), [video.videoId, video.manuscript])
  const blocked = !canWrite || busy
  const modelReady = model.selectedProfile?.available === true
  return (
    <section
      className={styles.draftPanel}
      data-testid={video.pairing.scriptId ? 'pairing-timing-panel' : 'pairing-draft-panel'}
      data-video-id={video.videoId}
    >
      {canWrite && (
        <>
          <PairingDraftIntro paired={Boolean(video.pairing.scriptId)} />
          <ManuscriptEditor manuscript={manuscript} blocked={blocked} onChange={setManuscript} />
          <DraftActions
            video={video}
            manuscript={manuscript}
            canWrite={canWrite}
            busy={busy}
            modelReady={modelReady}
            onSaveManuscript={onSaveManuscript}
            onTranscribe={onTranscribe}
            onRefreshDraft={onRefreshDraft}
          />
          <TranscribeBlockedHint model={model} modelReady={modelReady} />
        </>
      )}
      <DraftSection video={video} canWrite={canWrite} busy={busy} onSaveCorrections={onSaveCorrections} />
    </section>
  )
}
