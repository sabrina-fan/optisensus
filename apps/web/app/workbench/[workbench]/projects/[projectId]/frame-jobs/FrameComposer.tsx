'use client'

import type { Dispatch, ReactNode } from 'react'
import type { FrameDraft, FrameDraftAction } from '../../../../../../lib/frame-jobs-draft.ts'
import {
  FRAME_MAPPING,
  FRAME_OUTPUT,
  FRAME_REQUEST_POINT,
  FRAME_SOURCE_PRESETS,
  FRAME_VERSION_KEYS,
  mappingEndMs,
  mappingStartMs,
  versionKeyOf,
  type FrameAttachment,
  type FrameVersionKey,
} from '../../../../../../lib/frame-jobs-model.ts'
import { formatMs, FRAME_MAX_ATTACHMENTS, timeMs } from '../../../../../../lib/frame-jobs-types.ts'
import type { FrameAttemptView } from './useFrameJobsController.ts'
import styles from './frame-jobs.module.css'

function VersionOption({
  versionKey,
  active,
  onSelect,
}: {
  versionKey: FrameVersionKey
  active: boolean
  onSelect: (key: FrameVersionKey) => void
}) {
  const preset = FRAME_SOURCE_PRESETS[versionKey]
  return (
    <button
      type="button"
      className={styles.versionOption}
      data-testid={`frame-version-${versionKey}`}
      data-version-id={preset.source.versionId}
      data-marker={preset.marker}
      aria-pressed={active}
      onClick={() => onSelect(versionKey)}
    >
      <span className={styles.versionTitle}>{preset.displayName}</span>
      <span className={styles.mono}>{preset.source.fileName}</span>
      <span className={styles.mono}>
        {preset.source.versionId} · {preset.marker}
      </span>
    </button>
  )
}

function VersionSelector({
  value,
  onSelect,
}: {
  value: FrameVersionKey
  onSelect: (key: FrameVersionKey) => void
}) {
  return (
    <div className={styles.versionRow} data-testid="frame-source-versions">
      {FRAME_VERSION_KEYS.map((key) => (
        <VersionOption key={key} versionKey={key} active={key === value} onSelect={onSelect} />
      ))}
    </div>
  )
}

function MetaItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function RequestMeta({
  projectRevision,
  versionKey,
}: {
  projectRevision: number
  versionKey: FrameVersionKey
}) {
  const preset = FRAME_SOURCE_PRESETS[versionKey]
  const requestMs = timeMs(FRAME_REQUEST_POINT)
  const startMs = mappingStartMs(FRAME_MAPPING)
  const endMs = mappingEndMs(FRAME_MAPPING)
  return (
    <dl className={styles.meta} data-testid="frame-request-meta">
      <MetaItem label="工程修订">
        <span data-testid="frame-project-revision" data-revision={projectRevision}>
          v{projectRevision}
        </span>
      </MetaItem>
      <MetaItem label="播放器版本">
        <span
          data-testid="frame-player-version"
          data-version-id={preset.source.versionId}
          data-marker={preset.marker}
        >
          {preset.source.versionId} · {preset.source.fileName} · {preset.marker}
        </span>
      </MetaItem>
      <MetaItem label="请求点">
        <span
          data-testid="frame-request-point"
          data-pts={FRAME_REQUEST_POINT.pts}
          data-time-base={`${FRAME_REQUEST_POINT.timeBaseNumerator}/${FRAME_REQUEST_POINT.timeBaseDenominator}`}
        >
          {formatMs(requestMs ?? 0)}（pts {FRAME_REQUEST_POINT.pts} / 时基 1/12000）
        </span>
      </MetaItem>
      <MetaItem label="帧映射">
        <span data-testid="frame-frame-mapping">
          {FRAME_MAPPING.version} · 帧 {FRAME_MAPPING.frameIndex} · [{FRAME_MAPPING.frameStartPts},
          {FRAME_MAPPING.frameEndPts}) · 时基 1/12000
        </span>
      </MetaItem>
      <MetaItem label="实际帧时间">
        <span data-testid="frame-actual-frame-time">
          命中帧起点 {formatMs(startMs ?? 0)}（帧区间 {formatMs(startMs ?? 0)}–{formatMs(endMs ?? 0)}）
        </span>
      </MetaItem>
      <MetaItem label="输出要求">
        <span data-testid="frame-output-spec">
          {String(FRAME_OUTPUT.format).toUpperCase()} · 长边最多 {FRAME_OUTPUT.sizing.maxLongEdge} · 质量{' '}
          {FRAME_OUTPUT.quality} · 不放大小图
        </span>
      </MetaItem>
    </dl>
  )
}

function AttachmentList({
  attachments,
  disabled,
  onRemove,
}: {
  attachments: readonly FrameAttachment[]
  disabled: boolean
  onRemove: (id: string) => void
}) {
  return (
    <ul className={styles.attachmentList} data-testid="frame-attachment-list">
      {attachments.map((entry) => (
        <li key={entry.id} data-testid="frame-attachment-item" data-attachment-id={entry.id}>
          <span>{entry.label}</span>
          <button
            type="button"
            className={styles.linkButton}
            data-testid={`frame-remove-attachment-${entry.id}`}
            disabled={disabled}
            onClick={() => onRemove(entry.id)}
          >
            移除
          </button>
        </li>
      ))}
    </ul>
  )
}

function AttachmentControls({
  draft,
  disabled,
  onAddExisting,
  onToggleAuth,
  onRemove,
}: {
  draft: FrameDraft
  disabled: boolean
  onAddExisting: () => void
  onToggleAuth: () => void
  onRemove: (id: string) => void
}) {
  return (
    <div className={styles.attachmentBlock}>
      <div className={styles.attachmentHead}>
        <strong
          data-testid="frame-attachment-count"
          data-count={draft.attachments.length}
          data-limit={FRAME_MAX_ATTACHMENTS}
        >
          已附 {draft.attachments.length} / {FRAME_MAX_ATTACHMENTS} 张（本轮附上当前帧后共{' '}
          {Math.min(draft.attachments.length + 1, FRAME_MAX_ATTACHMENTS)} 张）
        </strong>
        <button
          type="button"
          className={styles.secondaryButton}
          data-testid="frame-add-existing"
          disabled={disabled || draft.attachments.length >= FRAME_MAX_ATTACHMENTS}
          onClick={onAddExisting}
        >
          添加既有合成图片
        </button>
      </div>
      <AttachmentList attachments={draft.attachments} disabled={disabled} onRemove={onRemove} />
      <div className={styles.authRow}>
        <span data-testid="frame-source-auth-state" data-valid={String(draft.authorizationValid)}>
          素材版本授权：{draft.authorizationValid ? '有效（合成）' : '已失效（合成控制）'}
        </span>
        <button
          type="button"
          className={styles.linkButton}
          data-testid="frame-auth-toggle"
          onClick={onToggleAuth}
        >
          {draft.authorizationValid ? '模拟素材授权失效' : '恢复素材授权（续签）'}
        </button>
      </div>
    </div>
  )
}

function SubmitRow({
  busy,
  disabled,
  attempt,
  blockedMessage,
  blockedReason,
  onSubmit,
}: {
  busy: string | null
  disabled: boolean
  attempt: FrameAttemptView | null
  blockedMessage: string
  blockedReason: string
  onSubmit: () => void
}) {
  const label =
    busy === 'submit'
      ? '提交中…'
      : busy === 'reconcile'
        ? '提交并查单中…'
        : attempt?.state === 'unknown'
          ? '重试提交原请求（同业务号）'
          : '附上当前帧并提交'
  return (
    <div className={styles.submitRow}>
      {blockedReason !== 'none' ? (
        <p className={styles.warning} data-testid="frame-attach-blocked" data-reason={blockedReason}>
          {blockedMessage}
        </p>
      ) : null}
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="frame-attach-submit"
        data-intent-key={attempt?.intentKey ?? ''}
        disabled={disabled || busy !== null}
        onClick={onSubmit}
      >
        {label}
      </button>
    </div>
  )
}

function ComposerHeader() {
  return (
    <div className={styles.panelHead}>
      <div>
        <h2>选择样片版本</h2>
        <p className={styles.note}>
          CFR-A 合成样例 · 2 秒 25 fps · 请求点 750 ms 精确命中帧 18。提交前请核对版本。
        </p>
      </div>
      <span className={styles.badge} data-testid="frame-synthetic-badge">
        合成样例 · 本机模拟
      </span>
    </div>
  )
}

function DraftSummary({ versionKey }: { versionKey: FrameVersionKey }) {
  const preset = FRAME_SOURCE_PRESETS[versionKey]
  return (
    <p className={styles.note} data-testid="frame-draft-version-summary">
      当前请求版本：{preset.source.versionId} · {versionKeyOf(preset.source.versionId) ?? 'unknown'} ·
      重复提交会沿用原业务号。
    </p>
  )
}

type FrameComposerProps = {
  draft: FrameDraft
  dispatchDraft: Dispatch<FrameDraftAction>
  projectRevision: number
  canWrite: boolean
  busy: string | null
  blockedReason: string
  blockedMessage: string
  attempt: FrameAttemptView | null
  onSubmit: () => void
}

export function FrameComposer({
  draft,
  dispatchDraft,
  projectRevision,
  canWrite,
  busy,
  blockedReason,
  blockedMessage,
  attempt,
  onSubmit,
}: FrameComposerProps) {
  const controlsDisabled = busy !== null || !canWrite
  return (
    <section className={styles.panel} data-testid="frame-composer">
      <ComposerHeader />
      <VersionSelector
        value={draft.versionKey}
        onSelect={(versionKey) => {
          if (!controlsDisabled) dispatchDraft({ type: 'set_version', versionKey })
        }}
      />
      <details className={styles.parameters}>
        <summary>取帧参数与版本</summary>
        <RequestMeta projectRevision={projectRevision} versionKey={draft.versionKey} />
      </details>
      <AttachmentControls
        draft={draft}
        disabled={controlsDisabled}
        onAddExisting={() => dispatchDraft({ type: 'add_existing_attachment' })}
        onToggleAuth={() =>
          dispatchDraft({ type: 'set_authorization_valid', valid: !draft.authorizationValid })
        }
        onRemove={(attachmentId) => dispatchDraft({ type: 'remove_attachment', attachmentId })}
      />
      {draft.attachments.length >= FRAME_MAX_ATTACHMENTS ? (
        <p className={styles.warning} data-testid="frame-attachment-limit-message">
          图片已满 3 张：阻止新建取帧任务，请先主动移除一张再重新附图。
        </p>
      ) : null}
      <SubmitRow
        busy={busy}
        disabled={!canWrite || blockedReason !== 'none'}
        attempt={attempt}
        blockedMessage={blockedMessage}
        blockedReason={blockedReason}
        onSubmit={onSubmit}
      />
      <DraftSummary versionKey={draft.versionKey} />
    </section>
  )
}
