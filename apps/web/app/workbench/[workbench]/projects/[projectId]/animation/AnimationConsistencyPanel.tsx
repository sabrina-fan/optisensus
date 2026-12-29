'use client'

import {
  checkCount,
  consistencyChecksOf,
  consistencySummary,
  formatByteSize,
  passedCheckCount,
  shortDigest,
} from '../../../../../../lib/animation-model.ts'
import type { AnimationConsistency, AnimationRenderView } from '../../../../../../lib/animation-types.ts'
import { AnimationChecks } from './AnimationChecks.tsx'
import type { ConsistencyState } from './use-animation-consistency.ts'
import styles from './animation.module.css'
import renderStyles from './animation-render.module.css'

function ComparisonCard({
  label,
  testId,
  render,
}: {
  label: string
  testId: string
  render: AnimationRenderView
}) {
  return (
    <div className={renderStyles.compareCard} data-testid={testId}>
      <span className={styles.eyebrow}>{label}</span>
      <p className={renderStyles.compareLine}>
        渲染 <code>{render.renderId}</code>
      </p>
      <p className={renderStyles.compareLine}>
        输出摘要 <code>{render.outputSha256}</code>
      </p>
      <p className={renderStyles.compareLine}>
        版本 <code>{render.outputVersionId}</code> · {formatByteSize(render.outputBytes)} · 模板{' '}
        {render.template.id}@{render.template.version}
      </p>
      <p className={renderStyles.compareLine}>
        时间轴 {render.manifest.output.width}×{render.manifest.output.height} @ {render.manifest.output.fps}
        fps · {render.manifest.output.frames} 帧
      </p>
    </div>
  )
}

function ConsistencyBody({
  consistency,
  state,
  error,
  preview,
  final,
}: {
  consistency: AnimationConsistency | null
  state: ConsistencyState
  error: string | null
  preview: AnimationRenderView | undefined
  final: AnimationRenderView | undefined
}) {
  if (error) {
    return (
      <p className={styles.warning} data-testid="animation-consistency-error">
        {error}
      </p>
    )
  }
  if (!preview || !final) {
    return (
      <p className={styles.note} data-testid="animation-consistency-hint">
        生成两版后可核对。当前
        {preview ? '已有预览' : '缺少预览'}、{final ? '已有正式渲染' : '缺少正式渲染'}。
      </p>
    )
  }
  if (!consistency) {
    return (
      <p className={styles.note} data-testid="animation-consistency-loading">
        {state === 'loading' ? '正在核对预览与正式渲染的一致性…' : '等待一致性核对…'}
      </p>
    )
  }
  return (
    <>
      <strong data-testid="animation-consistency-summary">{consistencySummary(consistency)}</strong>
      <p className={styles.note}>
        模板 {consistency.template.templateId}@{consistency.template.version} · 模板摘要{' '}
        {shortDigest(consistency.template.snapshotHash, 16)} · 动效 {consistency.effect} · 时间轴{' '}
        {consistency.timeline.width}×{consistency.timeline.height} @ {consistency.timeline.fps}fps ·{' '}
        {consistency.timeline.frames} 帧
      </p>
      <details open={!consistency.ok}>
        <summary>查看逐项对照</summary>
        <AnimationChecks
          listTestId="animation-consistency-checks"
          itemTestId="animation-consistency-check"
          checks={consistencyChecksOf(consistency)}
        />
        <div className={renderStyles.compareGrid}>
          <ComparisonCard label="预览对照" testId="animation-consistency-preview" render={preview} />
          <ComparisonCard label="正式对照" testId="animation-consistency-final" render={final} />
        </div>
      </details>
    </>
  )
}

type ConsistencyAttrs = Record<string, string | number>

function previewIdentityAttrs(
  consistency: AnimationConsistency | null,
  preview: AnimationRenderView | undefined,
  final: AnimationRenderView | undefined,
): ConsistencyAttrs {
  return {
    'data-preview-render-id': consistency?.preview.renderId ?? preview?.renderId ?? '',
    'data-final-render-id': consistency?.final.renderId ?? final?.renderId ?? '',
  }
}

function previewShaAttrs(
  consistency: AnimationConsistency | null,
  preview: AnimationRenderView | undefined,
  final: AnimationRenderView | undefined,
): ConsistencyAttrs {
  return {
    'data-preview-sha256': consistency?.preview.outputSha256 ?? preview?.outputSha256 ?? '',
    'data-final-sha256': consistency?.final.outputSha256 ?? final?.outputSha256 ?? '',
  }
}

function templateAttrs(consistency: AnimationConsistency | null): ConsistencyAttrs {
  return {
    'data-template-id': consistency?.template.templateId ?? '',
    'data-template-version': consistency?.template.version ?? '',
    'data-template-snapshot-hash': consistency?.template.snapshotHash ?? '',
  }
}

function outcomeAttrs(consistency: AnimationConsistency | null): ConsistencyAttrs {
  return {
    'data-ok': String(consistency?.ok ?? false),
    'data-snapshot-id': consistency?.snapshotId ?? '',
  }
}

function effectAttrs(consistency: AnimationConsistency | null): ConsistencyAttrs {
  return {
    'data-effect': consistency?.effect ?? '',
    'data-recipe-digest': consistency?.recipeDigest ?? '',
    'data-failed': consistency?.failures.join(',') ?? '',
  }
}

function consistencyAttrs(
  consistency: AnimationConsistency | null,
  preview: AnimationRenderView | undefined,
  final: AnimationRenderView | undefined,
): ConsistencyAttrs {
  return {
    ...previewIdentityAttrs(consistency, preview, final),
    ...previewShaAttrs(consistency, preview, final),
    ...templateAttrs(consistency),
    ...outcomeAttrs(consistency),
    ...effectAttrs(consistency),
  }
}

export function AnimationConsistencyPanel({
  consistency,
  state,
  error,
  busy,
  preview,
  final,
  onCheck,
}: {
  consistency: AnimationConsistency | null
  state: ConsistencyState
  error: string | null
  busy: string | null
  preview: AnimationRenderView | undefined
  final: AnimationRenderView | undefined
  onCheck: () => Promise<void>
}) {
  const passed = consistency ? passedCheckCount(consistency.checks) : 0
  const total = consistency ? checkCount(consistency.checks) : 0
  const canCheck = preview !== undefined && final !== undefined && busy === null
  return (
    <section
      className={renderStyles.consistencyPanel}
      data-testid="animation-consistency"
      data-state={state}
      {...consistencyAttrs(consistency, preview, final)}
      data-check-count={total}
      data-passed-count={passed}
    >
      <div className={styles.panelHead}>
        <div>
          <h3>预览与正式渲染一致性</h3>
        </div>
        <button
          type="button"
          className="os-button os-button--ghost"
          disabled={!canCheck}
          data-testid="animation-consistency-button"
          onClick={() => void onCheck()}
        >
          {busy === 'consistency' || state === 'loading' ? '核对中…' : '核对一致性'}
        </button>
      </div>
      <ConsistencyBody
        consistency={consistency}
        state={state}
        error={error}
        preview={preview}
        final={final}
      />
    </section>
  )
}
