'use client'

import { ActionButton } from '@optisensus/ui'
import { useState } from 'react'
import { formatTime, reasonLabel, reasonLabels } from '../../../../../../lib/script-pairing-labels.ts'
import type {
  ScriptDraftCorrection,
  ScriptDraftCorrectionSentence,
  ScriptDraftOriginal,
  ScriptDraftSentence,
  ScriptDraftWord,
} from '../../../../../../lib/script-pairing-types.ts'
import styles from './script-pairing.module.css'

function EvidenceWord({ word }: { word: ScriptDraftWord }) {
  return (
    <span
      className={styles.wordChip}
      data-testid="pairing-draft-word"
      data-index={word.index}
      data-text={word.text}
      data-begin-ms={word.beginMs === null ? '' : String(word.beginMs)}
      data-end-ms={word.endMs === null ? '' : String(word.endMs)}
      data-timing-gap={String(word.timingGap)}
      data-timing-reason={word.timingReason ?? ''}
      data-confidence={word.confidence === null ? '' : String(word.confidence)}
      data-review-required={String(word.reviewRequired)}
      data-review-reasons={word.reviewReasons.join(',')}
    >
      <span>{word.text}</span>
      <span className={styles.wordMeta}>
        {formatTime(word.beginMs)}–{formatTime(word.endMs)}
      </span>
      <span className={styles.wordMeta}>
        置信度 {word.confidence === null ? '缺失' : word.confidence.toFixed(2)}
      </span>
      {word.timingReason ? <span className={styles.wordMeta}>{reasonLabel(word.timingReason)}</span> : null}
      {word.reviewRequired ? (
        <span className={styles.warnBadge} data-testid="pairing-word-review-badge">
          待核
        </span>
      ) : null}
    </span>
  )
}

function EvidenceSentence({ sentence }: { sentence: ScriptDraftSentence }) {
  return (
    <li
      className={styles.sentenceItem}
      data-testid="pairing-draft-sentence"
      data-index={sentence.index}
      data-begin-ms={sentence.beginMs === null ? '' : String(sentence.beginMs)}
      data-end-ms={sentence.endMs === null ? '' : String(sentence.endMs)}
      data-timing-gap={String(sentence.timingGap)}
      data-review-required={String(sentence.reviewRequired)}
      data-review-reasons={sentence.reviewReasons.join(',')}
    >
      <div className={styles.sentenceHead}>
        <strong>{sentence.text}</strong>
        <span className={styles.wordMeta}>
          句时间 {formatTime(sentence.beginMs)}–{formatTime(sentence.endMs)}
        </span>
        {sentence.reviewRequired ? (
          <span className={styles.warnBadge} data-testid="pairing-review-badge">
            待核
          </span>
        ) : null}
        {sentence.reviewReasons.length > 0 ? (
          <span className={styles.wordMeta} data-testid="pairing-sentence-reasons">
            {reasonLabels(sentence.reviewReasons)}
          </span>
        ) : null}
      </div>
      <div className={styles.wordRow}>
        {sentence.words.map((word) => (
          <EvidenceWord key={word.index} word={word} />
        ))}
      </div>
    </li>
  )
}

function OriginalEvidence({ original }: { original: ScriptDraftOriginal }) {
  return (
    <div
      className={styles.originalBox}
      data-testid="pairing-draft-original"
      data-schema-version={original.schemaVersion}
      data-sentence-count={original.sentenceCount}
      data-word-count={original.wordCount}
      data-gap-count={original.gapCount}
      data-review-required={String(original.reviewRequired)}
    >
      <div className={styles.rowBetween}>
        <h3>带时间底稿（原始证据）</h3>
        <span className={styles.hint}>
          {original.sentenceCount} 句 · {original.wordCount} 词 · 时间缺口 {original.gapCount}
        </span>
      </div>
      <ol className={styles.sentenceList}>
        {original.sentences.map((sentence) => (
          <EvidenceSentence key={sentence.index} sentence={sentence} />
        ))}
      </ol>
      {original.timingGaps.length > 0 ? (
        <p className={styles.warningBox} data-testid="pairing-timing-gaps">
          时间缺口：
          {original.timingGaps
            .map(
              (gap) =>
                `句 ${gap.sentenceIndex}${gap.wordIndex === null ? '' : ` 词 ${gap.wordIndex}`}：${reasonLabel(gap.reason)}「${gap.text}」`,
            )
            .join('；')}
        </p>
      ) : null}
    </div>
  )
}

function CorrectedBox({ corrected }: { corrected: ScriptDraftCorrection }) {
  return (
    <div
      className={styles.correctedBox}
      data-testid="pairing-corrected"
      data-revision={corrected.revision}
      data-updated-at={corrected.updatedAt}
    >
      <strong>校订稿（第 {corrected.revision} 版 · 已保存并重新打开底稿）</strong>
      <ol className={styles.sentenceList}>
        {corrected.sentences.map((sentence) => (
          <li key={sentence.index} data-testid="pairing-corrected-sentence" data-index={sentence.index}>
            {sentence.text}
          </li>
        ))}
      </ol>
    </div>
  )
}

type CorrectionsFormProps = {
  sentences: ScriptDraftCorrectionSentence[]
  canWrite: boolean
  busy: boolean
  onChange: (index: number, text: string) => void
  onSave: () => void
}

function CorrectionsForm({ sentences, canWrite, busy, onChange, onSave }: CorrectionsFormProps) {
  const blocked = !canWrite || busy
  return (
    <div className={styles.correctionGrid} data-testid="pairing-corrections">
      <h3>校订底稿</h3>
      {sentences.map((sentence) => (
        <label key={sentence.index} className={styles.correctionField}>
          <span>第 {sentence.index + 1} 句</span>
          <input
            className={styles.input}
            data-testid="pairing-sentence-input"
            data-index={sentence.index}
            value={sentence.text}
            disabled={blocked}
            onChange={(event) => onChange(sentence.index, event.target.value)}
          />
        </label>
      ))}
      <div>
        <ActionButton
          label="保存校订并重开底稿"
          testId="pairing-save-corrections"
          busy={busy}
          disabled={blocked}
          onClick={onSave}
        />
      </div>
    </div>
  )
}

function initialSentences(
  original: ScriptDraftOriginal,
  corrected: ScriptDraftCorrection | null,
): ScriptDraftCorrectionSentence[] {
  if (corrected && corrected.sentences.length === original.sentences.length) {
    return corrected.sentences.map((sentence) => ({ ...sentence }))
  }
  return original.sentences.map((sentence) => ({ index: sentence.index, text: sentence.text }))
}

export function PairingDraftEvidence({
  videoId,
  original,
  corrected,
  canWrite,
  busy,
  onSaveCorrections,
}: {
  videoId: string
  original: ScriptDraftOriginal
  corrected: ScriptDraftCorrection | null
  canWrite: boolean
  busy: boolean
  onSaveCorrections: (videoId: string, sentences: ScriptDraftCorrectionSentence[]) => void
}) {
  const [sentences, setSentences] = useState<ScriptDraftCorrectionSentence[]>(() =>
    initialSentences(original, corrected),
  )
  const updateSentence = (index: number, text: string): void => {
    setSentences((current) =>
      current.map((sentence) => (sentence.index === index ? { ...sentence, text } : sentence)),
    )
  }
  return (
    <div
      className={styles.originalBox}
      data-testid="pairing-draft-evidence"
      data-video-id={videoId}
      data-review-required={String(original.reviewRequired)}
    >
      <OriginalEvidence original={original} />
      {corrected ? <CorrectedBox corrected={corrected} /> : null}
      <CorrectionsForm
        sentences={sentences}
        canWrite={canWrite}
        busy={busy}
        onChange={updateSentence}
        onSave={() => onSaveCorrections(videoId, sentences)}
      />
    </div>
  )
}
