'use client'

import { proposalKindLabel } from '../../../../../../lib/reference-proposal-model.ts'
import type {
  ReferenceLayoutOption,
  ReferenceProposal,
  ReferenceProposalContent,
} from '../../../../../../lib/reference-proposal-types.ts'
import { ReferenceCitationList } from './ReferenceCitationList.tsx'
import { ReferenceModelTrace } from './ReferenceModelTrace.tsx'
import { ReferenceProposalEditor } from './ReferenceProposalEditor.tsx'
import { ReferenceProposalHistory } from './ReferenceProposalHistory.tsx'
import { ReferenceProposalSource } from './ReferenceProposalSource.tsx'
import styles from './reference.module.css'

function DetailActions({
  proposal,
  busy,
  canWrite,
  onActivate,
}: {
  proposal: ReferenceProposal
  busy: boolean
  canWrite: boolean
  onActivate: (proposalId: string) => Promise<void>
}) {
  const disabled = !canWrite || busy || !proposal.matchesCurrentSource || proposal.isActive
  return (
    <div className={styles.actions}>
      {proposal.isActive ? (
        <span className={styles.tagActive} data-testid="reference-active-note">
          当前启用
        </span>
      ) : null}
      {canWrite && (
        <button
          type="button"
          className="os-button os-button--primary"
          data-testid="reference-activate"
          disabled={disabled}
          onClick={() => void onActivate(proposal.proposalId)}
        >
          {proposal.isActive ? '已启用' : '启用此提案'}
        </button>
      )}
    </div>
  )
}

type DetailProps = {
  proposal: ReferenceProposal | null
  layouts: ReferenceLayoutOption[]
  busy: boolean
  canWrite: boolean
  onSave: (
    proposalId: string,
    expectedRevision: number,
    changes: Partial<ReferenceProposalContent>,
  ) => Promise<void>
  onActivate: (proposalId: string) => Promise<void>
}
export function ReferenceProposalDetail({
  proposal,
  layouts,
  busy,
  canWrite,
  onSave,
  onActivate,
}: DetailProps) {
  if (!proposal) return null
  return (
    <section
      className={styles.panel}
      data-testid="reference-proposal-detail"
      data-proposal-id={proposal.proposalId}
      data-kind={proposal.kind}
      data-revision={String(proposal.revision)}
      data-active={String(proposal.isActive)}
      data-current={String(proposal.matchesCurrentSource)}
      data-stale={String(!proposal.matchesCurrentSource)}
      data-profile-key={proposal.profileKey ?? ''}
    >
      <div className={styles.detailHead}>
        <div>
          <p className={styles.eyebrow}>{proposalKindLabel(proposal.kind)}</p>
          <h2>{proposal.content.title}</h2>
          <p className={styles.note}>{proposal.content.summary}</p>
        </div>
        <DetailActions proposal={proposal} busy={busy} canWrite={canWrite} onActivate={onActivate} />
      </div>
      {!proposal.matchesCurrentSource ? (
        <p className={styles.warning} data-testid="reference-stale-note">
          该提案绑定的参考片来源与当前来源不一致，不可启用。
          {canWrite && '请基于当前参考片重新分析并生成提案。'}
        </p>
      ) : null}
      <ReferenceProposalSource proposal={proposal} />
      <ReferenceModelTrace proposal={proposal} />
      <ReferenceCitationList proposal={proposal} />
      {canWrite ? (
        <ReferenceProposalEditor
          key={`${proposal.proposalId}:${proposal.revision}`}
          proposal={proposal}
          layouts={layouts}
          busy={busy}
          canWrite={canWrite}
          onSave={onSave}
        />
      ) : (
        <ProposalFacts content={proposal.content} layouts={layouts} />
      )}
      <ReferenceProposalHistory proposal={proposal} />
    </section>
  )
}

function ProposalFacts({
  content,
  layouts,
}: {
  content: ReferenceProposalContent
  layouts: ReferenceLayoutOption[]
}) {
  return (
    <dl className={styles.facts}>
      <div>
        <dt>当前排版</dt>
        <dd>{layouts.find((l) => l.key === content.layoutKey)?.name ?? content.layoutKey}</dd>
      </div>
      <div>
        <dt>配色</dt>
        <dd>{content.palette.join(' / ')}</dd>
      </div>
      <div>
        <dt>字体</dt>
        <dd>{content.typography}</dd>
      </div>
      <div>
        <dt>动效</dt>
        <dd>{content.motionNotes.join('；')}</dd>
      </div>
    </dl>
  )
}
