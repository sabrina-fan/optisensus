'use client'

import type { JmTranscriptionView } from '../../../../../../lib/jm-transcription-types.ts'
import { TranscriptionCopyButton } from './TranscriptionCopyButton.tsx'
import styles from './transcription.module.css'

function OriginalTextBlock({ originalText }: { originalText: string }) {
  return (
    <section className={styles.sourceBlock} data-testid="transcription-original-block">
      <div className={styles.sourceHead}>
        <h4>识别原文（保留）</h4>
        <TranscriptionCopyButton text={originalText} label="复制原文" testId="transcription-copy-original" />
      </div>
      <pre className={styles.sourceText} data-testid="transcription-original-text">
        {originalText}
      </pre>
    </section>
  )
}

function RawTextBlock({ rawText }: { rawText: string }) {
  return (
    <section className={styles.sourceBlock} data-testid="transcription-raw-block">
      <div className={styles.sourceHead}>
        <h4>原始识别（繁简 / 原写法）</h4>
        <TranscriptionCopyButton text={rawText} label="复制原始识别" testId="transcription-copy-raw" />
      </div>
      <pre className={styles.sourceText} data-testid="transcription-raw-text">
        {rawText}
      </pre>
    </section>
  )
}

function BeforePunctuationBlock({ text }: { text: string }) {
  return (
    <section className={styles.sourceBlock} data-testid="transcription-before-punctuation-block">
      <h4>标点恢复前</h4>
      <pre className={styles.sourceText} data-testid="transcription-before-punctuation">
        {text}
      </pre>
    </section>
  )
}

function TranscriptionVersionState({
  script,
  originalText,
}: {
  script: string
  originalText: string | null
}) {
  const edited = originalText !== null && script !== originalText
  const message =
    originalText === null
      ? '尚无识别原文；下方文案为草稿。'
      : edited
        ? '当前文案为校订版；识别原文单独保留。'
        : '当前文案与识别原文一致。'
  return (
    <p
      className={styles.versionState}
      data-testid="transcription-version-state"
      data-edited={edited ? 'true' : 'false'}
    >
      {message}
    </p>
  )
}

export function TranscriptionSourceTexts({
  transcription,
  script,
}: {
  transcription: JmTranscriptionView
  script: string
}) {
  return (
    <section className={styles.subSection} data-testid="transcription-source-texts">
      <TranscriptionVersionState script={script} originalText={transcription.originalText} />
      {transcription.originalText !== null ? (
        <OriginalTextBlock originalText={transcription.originalText} />
      ) : null}
      {transcription.rawText !== null ? <RawTextBlock rawText={transcription.rawText} /> : null}
      {transcription.beforePunctuation !== null &&
      transcription.beforePunctuation !== transcription.originalText ? (
        <BeforePunctuationBlock text={transcription.beforePunctuation} />
      ) : null}
      {transcription.note.length > 0 ? (
        <p className={styles.metaText} data-testid="transcription-review-note">
          {transcription.note}
        </p>
      ) : null}
    </section>
  )
}
