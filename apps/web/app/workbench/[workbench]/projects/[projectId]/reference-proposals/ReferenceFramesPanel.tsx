'use client'

import { referenceSecondsLabel } from '../../../../../../lib/reference-proposal-model.ts'
import type { ReferenceAnalysis, ReferenceFrame } from '../../../../../../lib/reference-proposal-types.ts'
import { ReferenceVerification } from './ReferenceVerification.tsx'
import styles from './reference.module.css'

function FrameCard({ frame }: { frame: ReferenceFrame }) {
  return (
    <article
      className={styles.frameCard}
      data-testid="reference-frame"
      data-index={frame.index}
      data-fraction={String(frame.fraction)}
      data-requested-seconds={frame.requestedSeconds}
      data-point-seconds={frame.pointSeconds}
      data-actual-seconds={frame.actualSeconds}
      data-version-id={frame.versionId}
      data-sha256={frame.output.sha256}
      data-width={frame.output.width}
      data-height={frame.output.height}
    >
      {frame.playback ? (
        <img
          className={styles.frameImage}
          data-testid="reference-frame-image"
          src={frame.playback.url}
          alt={`关键帧 ${frame.index + 1} @ ${referenceSecondsLabel(frame.actualSeconds)}`}
          width={frame.output.width}
          height={frame.output.height}
        />
      ) : (
        <div className={styles.framePlaceholder}>无播放授权</div>
      )}
      <div className={styles.frameMeta}>
        <strong>
          帧 {frame.index + 1} · {referenceSecondsLabel(frame.actualSeconds)}
        </strong>
        <span>
          计划 {referenceSecondsLabel(frame.pointSeconds)} · 实际 {frame.actualSeconds}
        </span>
        <span>
          {frame.output.width}×{frame.output.height} · {frame.fileName}
        </span>
        <ReferenceVerification
          label={`核验关键帧 ${frame.index + 1}`}
          versionId={frame.versionId}
          sha256={frame.output.sha256}
        />
      </div>
    </article>
  )
}

export function ReferenceFramesPanel({ analysis }: { analysis: ReferenceAnalysis | null }) {
  if (!analysis) {
    return (
      <section className={styles.panel} data-testid="reference-no-analysis">
        <p className={styles.note}>
          尚未分析参考片区间。选择视频素材和区间后点击「分析区间并提取关键帧」，将展示四张带播放授权与时间记录的关键帧。
        </p>
      </section>
    )
  }
  return (
    <section
      className={styles.panel}
      data-testid="reference-frames-panel"
      data-analysis-id={analysis.analysisId}
      data-source-asset-id={analysis.source.assetId}
      data-source-version-id={analysis.source.versionId}
      data-start-seconds={String(analysis.interval.startSeconds)}
      data-end-seconds={String(analysis.interval.endSeconds)}
      data-frame-count={analysis.frameCount}
    >
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>关键帧</p>
          <h2>
            {analysis.source.fileName} · {analysis.interval.startSeconds}–{analysis.interval.endSeconds} 秒
          </h2>
          <p className={styles.note}>
            时长 {analysis.source.durationSeconds} 秒 · 共 {analysis.frameCount}{' '}
            张关键帧，每张记录计划点、实际时间与输出摘要。
          </p>
          <ReferenceVerification
            label="核验区间分析"
            versionId={analysis.source.versionId}
            sha256={analysis.source.sha256}
            analysisId={analysis.analysisId}
          />
        </div>
        <span className={styles.badge}>{analysis.frames.length} 张</span>
      </div>
      <div className={styles.framesGrid}>
        {analysis.frames.map((frame) => (
          <FrameCard key={frame.index} frame={frame} />
        ))}
      </div>
    </section>
  )
}
