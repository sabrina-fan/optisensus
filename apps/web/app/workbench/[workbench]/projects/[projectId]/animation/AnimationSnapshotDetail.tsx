'use client'

import {
  formatByteSize,
  formatDuration,
  formatTimestamp,
  recipeBadge,
  templateBadge,
} from '../../../../../../lib/animation-model.ts'
import type {
  AnimationConsistency,
  AnimationRenderView,
  AnimationSnapshotDetail,
  AnimationSnapshotView,
} from '../../../../../../lib/animation-types.ts'
import { AnimationConsistencyPanel } from './AnimationConsistencyPanel.tsx'
import { AnimationRenderPanel } from './AnimationRenderPanel.tsx'
import type { ConsistencyState } from './use-animation-consistency.ts'
import styles from './animation.module.css'
import renderStyles from './animation-render.module.css'
import snapshotStyles from './animation-snapshot.module.css'

type DetailProps = {
  sound: React.ReactNode
  source: React.ReactNode
  detail: AnimationSnapshotDetail
  preview: AnimationRenderView | undefined
  final: AnimationRenderView | undefined
  consistency: AnimationConsistency | null
  consistencyState: ConsistencyState
  consistencyError: string | null
  busy: string | null
  canWrite: boolean
  onRender: (mode: 'preview' | 'final') => Promise<void>
  onVerify: (render: AnimationRenderView) => Promise<void>
  onConsistency: () => Promise<void>
}

function SnapshotFields({ snapshot }: { snapshot: AnimationSnapshotView }) {
  const asset = snapshot.input.asset
  const doc = snapshot.template.snapshot
  return (
    <dl className={snapshotStyles.facts}>
      <div>
        <dt>授权配方</dt>
        <dd data-testid="animation-snapshot-recipe">
          {snapshot.recipe.label} · <code>{recipeBadge(snapshot.recipe)}</code> · 引擎 {snapshot.engine} ·
          渲染模板 <code>{templateBadge(snapshot.renderTemplate)}</code>
        </dd>
      </div>
      <div>
        <dt>效果与字体</dt>
        <dd>
          动效 {snapshot.effect} · 字体 {snapshot.font.family} · 音频 {snapshot.audio.mode}
        </dd>
      </div>
      <div>
        <dt>输入素材</dt>
        <dd
          data-testid="animation-snapshot-asset"
          data-asset-id={asset.assetId}
          data-version-id={asset.versionId}
          data-sha256={asset.sha256}
        >
          {asset.name} · 版本 <code>{asset.versionId}</code> · {asset.contentType} · {asset.fileName} ·{' '}
          {formatByteSize(asset.byteSize)} · SHA-256 <code>{asset.sha256}</code>
        </dd>
      </div>
      <div>
        <dt>模板原文快照</dt>
        <dd data-testid="animation-template-document">
          {doc.format} · 配方 {recipeBadge(doc.recipe)} · 动效 {doc.effect} · 标题「{doc.title}」 · 字体{' '}
          {doc.font.family} · 音频 {doc.audio.mode}
        </dd>
      </div>
    </dl>
  )
}

function DetailActions({
  sound,
  busy,
  canWrite,
  onRender,
}: {
  sound: React.ReactNode
  busy: string | null
  canWrite: boolean
  onRender: (mode: 'preview' | 'final') => Promise<void>
}) {
  const disabled = !canWrite || busy !== null
  return (
    <div className={snapshotStyles.renderToolActions}>
      <button
        type="button"
        className="os-button os-button--primary"
        disabled={disabled}
        data-testid="animation-preview-button"
        onClick={() => void onRender('preview')}
      >
        {busy === 'preview' ? '预览渲染中…' : '生成预览'}
      </button>
      <button
        type="button"
        className="os-button os-button--secondary"
        disabled={disabled}
        data-testid="animation-final-button"
        onClick={() => void onRender('final')}
      >
        {busy === 'final' ? '正式渲染中…' : '正式渲染'}
      </button>
      {sound}
      <span className={styles.hint} data-testid="animation-render-hint">
        两种渲染使用同一快照，修改模板不影响旧结果。
      </span>
    </div>
  )
}

function DetailHead({ snapshot }: { snapshot: AnimationSnapshotView }) {
  return (
    <div className={snapshotStyles.renderToolHead}>
      <div>
        <h2 data-testid="animation-snapshot-title">{snapshot.title}</h2>
        <div className={renderStyles.renderMeta}>
          <span>模板 v{snapshot.template.version}</span>
          <span data-testid="animation-snapshot-timeline">
            <span>
              {snapshot.timeline.width}×{snapshot.timeline.height} @ {snapshot.timeline.fps}fps
            </span>{' '}
            ·{' '}
            <span>
              {snapshot.timeline.frames} 帧 · {formatDuration(snapshot.timeline.durationSeconds)}
            </span>
          </span>
        </div>
        <details>
          <summary>核对模板与输入快照</summary>
          <p className={styles.note}>
            {snapshot.recipe.label} · {formatTimestamp(snapshot.createdAt)}
          </p>
          <p>
            快照 <code>{snapshot.snapshotId}</code>
          </p>
          <p
            className={snapshotStyles.freezeLine}
            data-testid="animation-template-freeze"
            data-template-id={snapshot.template.templateId}
            data-template-version={snapshot.template.version}
            data-template-snapshot-hash={snapshot.template.snapshotHash}
          >
            模板「{snapshot.template.name}」v{snapshot.template.version} 已冻结 · 模板摘要{' '}
            <code>{snapshot.template.snapshotHash}</code>
          </p>
          <p className={snapshotStyles.digestLine}>
            快照摘要 <code data-testid="animation-snapshot-digest">{snapshot.snapshotDigest}</code>
          </p>
          <SnapshotFields snapshot={snapshot} />
        </details>
      </div>
    </div>
  )
}

function detailAttrs(
  snapshot: AnimationSnapshotView,
  preview: AnimationRenderView | undefined,
  final: AnimationRenderView | undefined,
  consistency: AnimationConsistency | null,
): Record<string, string | number> {
  return {
    'data-snapshot-id': snapshot.snapshotId,
    'data-snapshot-digest': snapshot.snapshotDigest,
    'data-template-id': snapshot.template.templateId,
    'data-template-version': snapshot.template.version,
    'data-template-snapshot-hash': snapshot.template.snapshotHash,
    'data-effect': snapshot.effect,
    'data-title': snapshot.title,
    'data-recipe': recipeBadge(snapshot.recipe),
    'data-engine': snapshot.engine,
    'data-render-template': templateBadge(snapshot.renderTemplate),
    'data-recipe-digest': preview?.recipeDigest ?? final?.recipeDigest ?? consistency?.recipeDigest ?? '',
  }
}

export function AnimationSnapshotDetail({
  sound,
  source,
  detail,
  preview,
  final,
  consistency,
  consistencyState,
  consistencyError,
  busy,
  canWrite,
  onRender,
  onVerify,
  onConsistency,
}: DetailProps) {
  const snapshot = detail.snapshot
  const frozenTemplate = { templateId: snapshot.template.templateId, version: snapshot.template.version }
  const verify = (render: AnimationRenderView) => {
    void onVerify(render)
  }
  return (
    <section
      className={styles.panel}
      data-testid="animation-snapshot-detail"
      {...detailAttrs(snapshot, preview, final, consistency)}
    >
      {source}
      <div className={snapshotStyles.renderTools}>
        <DetailHead snapshot={snapshot} />
        <DetailActions sound={sound} busy={busy} canWrite={canWrite} onRender={onRender} />
      </div>
      <div className={renderStyles.renderGrid}>
        {(['preview', 'final'] as const).map((mode) => (
          <AnimationRenderPanel
            key={mode}
            mode={mode}
            render={mode === 'preview' ? preview : final}
            busy={busy}
            canWrite={canWrite}
            frozenTemplate={frozenTemplate}
            onVerify={verify}
          />
        ))}
      </div>
      <AnimationConsistencyPanel
        consistency={consistency}
        state={consistencyState}
        error={consistencyError}
        busy={busy}
        preview={preview}
        final={final}
        onCheck={onConsistency}
      />
    </section>
  )
}
