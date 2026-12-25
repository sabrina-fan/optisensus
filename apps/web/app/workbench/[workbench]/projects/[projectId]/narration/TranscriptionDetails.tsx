'use client'

import type {
  JmTranscriptionBackup,
  JmTranscriptionTimelineSummary,
  JmTranscriptionView,
} from '../../../../../../lib/jm-transcription-types.ts'
import { TranscriptionChangeList } from './TranscriptionChangeList.tsx'
import { TranscriptionCopyButton } from './TranscriptionCopyButton.tsx'
import styles from './transcription.module.css'

function PunctuationChangesBlock({ changes }: { changes: JmTranscriptionView['punctuationChanges'] }) {
  if (changes.length === 0) return null
  return (
    <section className={styles.subSection} data-testid="transcription-punctuation-changes">
      <h4>标点恢复记录（{changes.length}处）</h4>
      <TranscriptionChangeList changes={changes} testIdPrefix="transcription-punctuation-change" />
    </section>
  )
}

function TimelineSummaryBlock({ summary }: { summary: JmTranscriptionTimelineSummary | null }) {
  if (!summary) return null
  return (
    <section className={styles.subSection} data-testid="transcription-timeline-summary">
      <h4>时间轴摘要</h4>
      <p className={styles.metaText}>
        结构 {summary.schemaVersion} · 句 {summary.sentenceCount} · 词 {summary.wordCount} · 缺口{' '}
        {summary.gapCount} · 重复台词{summary.repeatedLinesPreserved ? '已保留' : '未保留'}
      </p>
    </section>
  )
}

function BackupItem({ backup, index }: { backup: JmTranscriptionBackup; index: number }) {
  return (
    <li className={styles.backupItem} data-testid={`transcription-backup-${index}`}>
      <div className={styles.backupHead}>
        <div>
          <strong>{backup.fileName}</strong>
          <p className={styles.metaText}>{backup.createdAt}</p>
        </div>
        <TranscriptionCopyButton
          text={backup.text}
          label="复制备份"
          testId={`transcription-copy-backup-${index}`}
        />
      </div>
      <pre className={styles.sourceText} data-testid={`transcription-backup-text-${index}`}>
        {backup.text}
      </pre>
    </li>
  )
}

function BackupsBlock({ backups }: { backups: readonly JmTranscriptionBackup[] }) {
  return (
    <section className={styles.subSection} data-testid="transcription-backups">
      <h4>重识别前备份（{backups.length}）</h4>
      {backups.length === 0 ? (
        <p className={styles.metaText} data-testid="transcription-backups-empty">
          暂无重新识别备份。
        </p>
      ) : (
        <ul className={styles.backupList}>
          {backups.map((backup, index) => (
            <BackupItem key={`${backup.fileName}-${index}`} backup={backup} index={index} />
          ))}
        </ul>
      )}
    </section>
  )
}

export function TranscriptionDetails({ transcription }: { transcription: JmTranscriptionView }) {
  return (
    <div className={styles.details}>
      <PunctuationChangesBlock changes={transcription.punctuationChanges} />
      <TimelineSummaryBlock summary={transcription.timelineSummary} />
      <BackupsBlock backups={transcription.backups} />
    </div>
  )
}
