'use client'

import { proposalKindLabel, proposalSourceSummary } from '../../../../../../lib/reference-proposal-model.ts'
import type { ReferenceProposal } from '../../../../../../lib/reference-proposal-types.ts'
import styles from './reference.module.css'

function ProposalTags({ proposal }: { proposal: ReferenceProposal }) {
  return (
    <span className={styles.tags}>
      {proposal.isActive ? (
        <span className={styles.tagActive} data-testid="reference-proposal-active-tag">
          当前启用
        </span>
      ) : null}
      {!proposal.matchesCurrentSource ? (
        <span className={styles.tagStale} data-testid="reference-proposal-stale-tag">
          旧来源
        </span>
      ) : null}
      {proposal.kind === 'layouts' ? <span className={styles.tag}>无参考</span> : null}
    </span>
  )
}

export function ReferenceProposalList({
  proposals,
  selectedId,
  busy,
  onSelect,
}: {
  proposals: ReferenceProposal[]
  selectedId: string | null
  busy: string | null
  onSelect: (proposalId: string) => void
}) {
  return (
    <section className={styles.panel} data-testid="reference-proposal-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>风格提案</p>
          <h2>提案列表</h2>
        </div>
        <span className={styles.badge} data-testid="reference-proposal-count">
          {proposals.length} 份提案
        </span>
      </div>
      {proposals.length === 0 ? (
        <p className={styles.note} data-testid="reference-proposal-empty">
          暂无风格提案。无参考片时可选择排版方案；有参考片时先分析区间再经模型网关生成。
        </p>
      ) : (
        <ul className={styles.proposalList}>
          {proposals.map((proposal) => (
            <li key={proposal.proposalId}>
              <button
                type="button"
                className={
                  proposal.proposalId === selectedId ? styles.proposalItemActive : styles.proposalItem
                }
                data-testid="reference-proposal-item"
                data-proposal-id={proposal.proposalId}
                data-kind={proposal.kind}
                data-revision={String(proposal.revision)}
                data-active={String(proposal.isActive)}
                data-current={String(proposal.matchesCurrentSource)}
                data-stale={String(!proposal.matchesCurrentSource)}
                disabled={busy !== null}
                onClick={() => onSelect(proposal.proposalId)}
              >
                <span className={styles.proposalTitle}>{proposal.content.title}</span>
                <ProposalTags proposal={proposal} />
                <span className={styles.proposalMeta}>
                  {proposalKindLabel(proposal.kind)} · 修订 v{proposal.revision} ·{' '}
                  {proposalSourceSummary(proposal)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
