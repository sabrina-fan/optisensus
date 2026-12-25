'use client'

import { citationFrameLabel, shortReferenceDigest } from '../../../../../../lib/reference-proposal-model.ts'
import type { ReferenceProposal } from '../../../../../../lib/reference-proposal-types.ts'
import styles from './reference.module.css'

export function ReferenceCitationList({ proposal }: { proposal: ReferenceProposal }) {
  if (proposal.source.kind !== 'reference' && proposal.content.citations.length === 0) return null
  const frames = proposal.source.kind === 'reference' ? proposal.source.frames : []
  return (
    <section className={styles.traceBox} data-testid="reference-citations">
      <h3>关键帧引用追溯</h3>
      {proposal.content.citations.length === 0 ? (
        <p className={styles.note}>该提案没有填写关键帧引用。</p>
      ) : (
        <ul className={styles.citationList}>
          {proposal.content.citations.map((citation) => {
            const frame = frames.find((entry) => entry.index === citation.frameIndex)
            return (
              <li
                key={`${citation.frameIndex}:${citation.note}`}
                className={styles.citationItem}
                data-testid="reference-citation"
                data-frame-index={String(citation.frameIndex)}
                data-actual-seconds={frame?.actualSeconds ?? ''}
                data-sha256={frame?.output.sha256 ?? ''}
                data-version-id={frame?.versionId ?? ''}
              >
                <strong>{citationFrameLabel(proposal.source, citation.frameIndex)}</strong>
                <span>{citation.note}</span>
                <span className={styles.hint} title={frame?.output.sha256 ?? ''}>
                  {frame
                    ? `${frame.fileName} · SHA ${shortReferenceDigest(frame.output.sha256)} · 版本 ${frame.versionId}`
                    : '引用帧不存在'}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
