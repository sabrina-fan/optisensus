'use client'

import { proposalKindLabel, shortReferenceDigest } from '../../../../../../lib/reference-proposal-model.ts'
import type {
  ReferenceProposal,
  ReferenceProposalHistoryEntry,
} from '../../../../../../lib/reference-proposal-types.ts'
import styles from './reference.module.css'

function HistoryItem({ entry }: { entry: ReferenceProposalHistoryEntry }) {
  return (
    <li
      className={styles.historyItem}
      data-testid="reference-history-item"
      data-revision={String(entry.revision)}
      data-title={entry.content.title}
      data-layout-key={entry.content.layoutKey}
    >
      <strong>修订 v{entry.revision}</strong>
      <span>{entry.content.title}</span>
      <span className={styles.hint}>
        {entry.editedAt} · 编辑人 {shortReferenceDigest(entry.editedByUserId)} · 引用{' '}
        {entry.content.citations.length} 条
      </span>
    </li>
  )
}

export function ReferenceProposalHistory({ proposal }: { proposal: ReferenceProposal }) {
  const original = proposal.originalContent
  return (
    <section className={styles.traceBox} data-testid="reference-proposal-history">
      <h3>原始提案与修订历史</h3>
      <div
        className={styles.historyOriginal}
        data-testid="reference-original"
        data-title={original.title}
        data-summary={original.summary}
        data-layout-key={original.layoutKey}
        data-palette={original.palette.join(',')}
      >
        <strong>原始提案（v1）</strong>
        <span>{original.title}</span>
        <p className={styles.note}>{original.summary}</p>
        <span className={styles.hint}>
          配色 {original.palette.join(' / ')} · 字体 {original.typography} · 动效{' '}
          {original.motionNotes.join('；')} · 引用 {original.citations.length} 条
        </span>
      </div>
      <ul className={styles.historyList}>
        {proposal.history.map((entry) => (
          <HistoryItem key={entry.revision} entry={entry} />
        ))}
      </ul>
      <p className={styles.hint}>
        {proposalKindLabel(proposal.kind)} · 当前修订 v{proposal.revision} · 历史记录{' '}
        {proposal.history.length} 条
      </p>
    </section>
  )
}
