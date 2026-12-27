'use client'

import { citationFrameLabel } from '../../../../../../lib/reference-proposal-model.ts'
import type { ReferenceProposal } from '../../../../../../lib/reference-proposal-types.ts'
import { ReferenceVerification } from './ReferenceVerification.tsx'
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
                {frame ? (
                  <>
                    <span>{frame.fileName}</span>
                    <ReferenceVerification
                      label={`核验引用帧 ${frame.index + 1}`}
                      versionId={frame.versionId}
                      sha256={frame.output.sha256}
                    />
                  </>
                ) : (
                  '引用帧不存在'
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
