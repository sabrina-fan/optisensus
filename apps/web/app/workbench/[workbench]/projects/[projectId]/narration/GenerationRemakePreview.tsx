'use client'

import type {
  JmRemakeBlocker,
  JmRemakePreview,
  JmRemakeStaleSegment,
} from '../../../../../../lib/jm-generation-types.ts'
import {
  remakeBudgetText,
  remakeCompositionRelationText,
  remakeCostText,
  remakePlanText,
  remakeStaleSegmentLine,
  remakeStaleSegmentsAttr,
} from '../../../../../../lib/jm-generation-format.ts'
import { useMeterOnly } from './GenerationPricing.tsx'
import styles from './narration.module.css'

type GenerationRemakePreviewProps = {
  preview: JmRemakePreview
  action: string | null
  working: boolean
  canWrite: boolean
  onConfirm: () => void
  onCancel: () => void
}

function RemakeHeader({ preview }: { preview: JmRemakePreview }) {
  return (
    <div className={styles.remakeHead}>
      <strong>单段重做预览 · 第{preview.segmentIndex}段</strong>
      <span
        className={preview.eligible ? styles.okBadge : styles.dangerBadge}
        data-testid={`narration-remake-eligible-${preview.segmentIndex}`}
      >
        {preview.eligible ? '可重做' : '暂不可重做'}
      </span>
    </div>
  )
}

function RemakePricing({ preview }: { preview: JmRemakePreview }) {
  const index = preview.segmentIndex
  const cost = preview.cost
  const meterOnly = useMeterOnly()
  return (
    <>
      <p
        className={styles.selectedLine}
        data-testid={`narration-remake-cost-${index}`}
        data-additional-amount={
          cost.additionalEstimatedAmount === null ? '' : String(cost.additionalEstimatedAmount)
        }
        data-pricing-status={cost.pricingStatus}
      >
        {remakeCostText(cost)}
      </p>
      <p className={styles.metaText} data-testid={`narration-remake-budget-${index}`}>
        {meterOnly ? '仅计量，不限预算。实扣按原单核对。' : remakeBudgetText(cost)}
      </p>
      <p className={styles.metaText} data-testid={`narration-remake-plan-${index}`}>
        {remakePlanText(preview.plan, preview.model)}
      </p>
    </>
  )
}

function RemakeRelation({ preview }: { preview: JmRemakePreview }) {
  const index = preview.segmentIndex
  const current = preview.currentVersion
  const currentLine =
    current === null
      ? '当前尚无成片版本'
      : `当前 v${current.versionNumber} · ${current.fileName} · 摘要 ${current.sha256}（${current.byteSize} 字节）`
  return (
    <div
      className={styles.remakeSection}
      data-testid={`narration-remake-relation-${index}`}
      data-current-version-id={current?.versionId ?? ''}
      data-current-version-number={current === null ? '' : String(current.versionNumber)}
      data-current-sha256={current?.sha256 ?? ''}
      data-next-version-number={preview.nextVersionNumber}
    >
      <strong>旧版本与新版本关系</strong>
      <p className={styles.metaText}>{currentLine}</p>
      <p className={styles.metaText}>
        {`重做后新增 v${preview.nextVersionNumber} 并设为当前版本；旧版本保留为历史，可随时恢复；仅第${index}段变化。`}
      </p>
    </div>
  )
}

function OtherSegments({ index, segments }: { index: number; segments: JmRemakePreview['otherSegments'] }) {
  return (
    <div className={styles.remakeSection} data-testid={`narration-remake-other-segments-${index}`}>
      <strong>其他分段版本与摘要保持不变</strong>
      {segments.length === 0 ? (
        <p className={styles.metaText}>当前任务没有其他分段。</p>
      ) : (
        <ul className={styles.compactList}>
          {segments.map((other) => (
            <li
              key={other.segmentIndex}
              data-testid={`narration-remake-other-${index}-${other.segmentIndex}`}
              data-active-version-id={other.activeVersionId ?? ''}
              data-version-number={other.versionNumber === null ? '' : String(other.versionNumber)}
              data-sha256={other.sha256 ?? ''}
              data-unchanged={other.unchanged ? 'true' : 'false'}
            >
              {other.versionNumber === null
                ? `第${other.segmentIndex}段：保持不变 · 尚无成片版本`
                : `第${other.segmentIndex}段：保持不变 · v${other.versionNumber} · ${other.fileName ?? '未命名'} · 摘要 ${other.sha256 ?? '无'}`}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function StaleSegments({
  index,
  segments,
  side,
}: {
  index: number
  segments: JmRemakeStaleSegment[]
  side: 'before' | 'after'
}) {
  if (segments.length === 0) return null
  const title = side === 'before' ? '当前成片与分段关系：' : '重做成功后的成片与分段关系：'
  return (
    <div>
      <p className={styles.metaText}>{title}</p>
      <ul className={styles.compactList}>
        {segments.map((stale) => (
          <li
            key={`${side}-${stale.segmentIndex}`}
            data-testid={`narration-remake-composition-${side}-${index}-${stale.segmentIndex}`}
          >
            {remakeStaleSegmentLine(stale)}
          </li>
        ))}
      </ul>
    </div>
  )
}

function RemakeCompositionRelation({ preview }: { preview: JmRemakePreview }) {
  const index = preview.segmentIndex
  const relation = preview.composition
  if (relation === null) {
    return (
      <div
        className={styles.remakeSection}
        data-testid={`narration-remake-composition-${index}`}
        data-latest-status=""
        data-after-status=""
        data-becomes-historical="false"
        data-latest-stale=""
        data-after-stale=""
      >
        <p className={styles.metaText}>{remakeCompositionRelationText(null)}</p>
      </div>
    )
  }
  return (
    <div
      className={styles.remakeSection}
      data-testid={`narration-remake-composition-${index}`}
      data-latest-composition-id={relation.latestCompositionId ?? ''}
      data-latest-version-number={
        relation.latestVersionNumber === null ? '' : String(relation.latestVersionNumber)
      }
      data-latest-status={relation.latestStatus ?? ''}
      data-after-status={relation.afterStatus ?? ''}
      data-becomes-historical={relation.becomesHistorical ? 'true' : 'false'}
      data-latest-stale={remakeStaleSegmentsAttr(relation.latestStaleSegments)}
      data-after-stale={remakeStaleSegmentsAttr(relation.afterStaleSegments)}
    >
      <strong>成片版本关系（重新合成前核对）</strong>
      <p className={styles.selectedLine}>{remakeCompositionRelationText(relation)}</p>
      <StaleSegments index={index} segments={relation.latestStaleSegments} side="before" />
      <StaleSegments index={index} segments={relation.afterStaleSegments} side="after" />
    </div>
  )
}

function RemakeBlockers({ index, blockers }: { index: number; blockers: JmRemakeBlocker[] }) {
  if (blockers.length === 0) return null
  return (
    <div className={styles.noticeError} data-testid={`narration-remake-blockers-${index}`}>
      <ul className={styles.compactList}>
        {blockers.map((blocker) => (
          <li key={blocker.code} data-error-code={blocker.code}>
            {blocker.code}：{blocker.message}
          </li>
        ))}
      </ul>
    </div>
  )
}

function RemakeActions(props: {
  index: number
  action: string | null
  working: boolean
  canWrite: boolean
  eligible: boolean
  nextVersionNumber: number
  onConfirm: () => void
  onCancel: () => void
}) {
  const { index, action, working, canWrite, eligible, nextVersionNumber } = props
  return (
    <div className={styles.actions}>
      <button
        className={styles.primaryButton}
        type="button"
        data-testid={`narration-remake-confirm-${index}`}
        disabled={working || !canWrite || !eligible}
        onClick={props.onConfirm}
      >
        {action === `remake-${index}` ? '正在重做…' : `确认重做第${index}段（v${nextVersionNumber}）`}
      </button>
      <button
        className={styles.ghostButton}
        type="button"
        data-testid={`narration-remake-cancel-${index}`}
        disabled={working}
        onClick={props.onCancel}
      >
        取消预览
      </button>
    </div>
  )
}

export function GenerationRemakePreview(props: GenerationRemakePreviewProps) {
  const { preview, action, working, canWrite, onConfirm, onCancel } = props
  const index = preview.segmentIndex
  return (
    <section
      className={styles.remakeBox}
      data-testid={`narration-remake-preview-${index}`}
      data-segment-index={index}
      data-task-version={preview.taskVersion}
      data-eligible={preview.eligible ? 'true' : 'false'}
      data-next-version-number={preview.nextVersionNumber}
      data-preview-signature={preview.previewSignature}
    >
      <RemakeHeader preview={preview} />
      <RemakePricing preview={preview} />
      <RemakeRelation preview={preview} />
      <OtherSegments index={index} segments={preview.otherSegments} />
      <RemakeCompositionRelation preview={preview} />
      <RemakeBlockers index={index} blockers={preview.blockers} />
      <RemakeActions
        index={index}
        action={action}
        working={working}
        canWrite={canWrite}
        eligible={
          preview.cost.currency === 'CNY' &&
          preview.eligible &&
          ((preview.cost.pricingStatus === 'configured' && preview.cost.additionalEstimatedAmount !== null) ||
            preview.cost.price_source === 'unknown')
        }
        nextVersionNumber={preview.nextVersionNumber}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    </section>
  )
}
