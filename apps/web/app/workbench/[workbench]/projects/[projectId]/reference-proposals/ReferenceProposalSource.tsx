'use client'

import { referenceSecondsLabel } from '../../../../../../lib/reference-proposal-model.ts'
import type { ReferenceProposal } from '../../../../../../lib/reference-proposal-types.ts'
import { ReferenceVerification } from './ReferenceVerification.tsx'
import { referenceAssetLabel } from './reference-asset-label.ts'
import styles from './reference.module.css'

export function ReferenceProposalSource({ proposal }: { proposal: ReferenceProposal }) {
  const source = proposal.source
  if (source.kind === 'no-reference') {
    return (
      <section
        className={styles.traceBox}
        data-testid="reference-proposal-source"
        data-source-kind="no-reference"
        data-analysis-id=""
      >
        <h3>提案来源</h3>
        <p className={styles.note}>无参考片排版提案，未绑定参考片来源，未生成关键帧引用。</p>
      </section>
    )
  }
  return (
    <section
      className={styles.traceBox}
      data-testid="reference-proposal-source"
      data-source-kind="reference"
      data-analysis-id={source.analysisId}
      data-asset-id={source.source.assetId}
      data-version-id={source.source.versionId}
      data-source-sha256={source.source.sha256}
      data-start-seconds={String(source.interval.startSeconds)}
      data-end-seconds={String(source.interval.endSeconds)}
      data-frame-count={String(source.frames.length)}
    >
      <h3>提案来源</h3>
      <dl className={styles.facts}>
        <div>
          <dt>参考片</dt>
          <dd>{referenceAssetLabel(source.source)}</dd>
        </div>
        <div>
          <dt>分析区间</dt>
          <dd>
            {source.interval.startSeconds}–{source.interval.endSeconds} 秒 · 时长{' '}
            {referenceSecondsLabel(source.source.durationSeconds)}
          </dd>
        </div>
        <div>
          <dt>关键帧</dt>
          <dd>{source.frames.length} 张 · 每张追溯实际时间、版本与摘要</dd>
        </div>
      </dl>
      <ReferenceVerification
        label="核验提案来源"
        versionId={source.source.versionId}
        sha256={source.source.sha256}
        analysisId={source.analysisId}
      />
    </section>
  )
}
