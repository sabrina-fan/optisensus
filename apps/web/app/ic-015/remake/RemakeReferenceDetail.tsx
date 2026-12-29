'use client'

import { useState, type FormEvent } from 'react'
import type { RemakeProbe, RemakeReference } from '../../../lib/remake-types.ts'
import { DetailCell } from './RemakeDetailCell.tsx'
import type { BusyKind, StatusLine } from './remake-workspace-model.ts'
import contentStyles from './RemakeContent.module.css'
import styles from './Remake.module.css'

type ReferenceActionProps = {
  canWrite: boolean
  busy: BusyKind
  actionStatus: StatusLine
  onExtract: (timeSeconds: string, requestKey: string) => Promise<boolean>
}

function ReferenceSourceCells({ reference }: { reference: RemakeReference }) {
  return (
    <>
      <DetailCell label="内容类型" value={reference.contentType} testId="reference-content-type" />
      <DetailCell
        label="源版本（锁定）"
        value={reference.sourceVersionId}
        testId="reference-source-version"
        mono
      />
      <DetailCell
        label="源对象版本（锁定）"
        value={reference.sourceObjectVersion}
        testId="reference-source-object-version"
        mono
      />
      <DetailCell label="源摘要 SHA-256" value={reference.sha256} testId="reference-source-sha256" mono />
      <DetailCell label="字节数" value={String(reference.byteSize)} testId="reference-byte-size" />
    </>
  )
}

function ReferenceProbeCells({ probe }: { probe: RemakeProbe }) {
  return (
    <>
      <DetailCell
        label="显示尺寸"
        value={`${probe.width}×${probe.height}`}
        testId="reference-display-dimensions"
      />
      <DetailCell
        label="编码尺寸"
        value={`${probe.codedWidth}×${probe.codedHeight}`}
        testId="reference-coded-dimensions"
      />
      <DetailCell label="旋转" value={`${probe.rotation}°`} testId="reference-rotation" />
      <DetailCell
        label="帧率"
        value={`${probe.frameRateNumerator}/${probe.frameRateDenominator}`}
        testId="reference-frame-rate"
      />
      <DetailCell
        label="时间基（首帧 / 跨度）"
        value={`${probe.firstPts}+${probe.durationPts} @ ${probe.timeBaseNumerator}/${probe.timeBaseDenominator}`}
        testId="reference-time-base"
      />
      <DetailCell
        label="结束位置已确认"
        value={probe.endConfirmed ? '是' : `否${probe.endReason ? `（${probe.endReason}）` : ''}`}
        testId="reference-end-confirmed"
      />
      <DetailCell
        label="编码"
        value={`${probe.videoCodec}${probe.audioCodec ? ` / ${probe.audioCodec}` : ' / 无音频'} · ${probe.formatName}`}
        testId="reference-codecs"
      />
    </>
  )
}

function ReferenceDetailCells({ reference }: { reference: RemakeReference }) {
  return (
    <dl className={contentStyles.detailGrid}>
      <ReferenceSourceCells reference={reference} />
      <ReferenceProbeCells probe={reference.probe} />
    </dl>
  )
}

function TimePointInput({
  value,
  disabled,
  onChange,
}: {
  value: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  return (
    <label className={styles.field} htmlFor="remake-time-input">
      时间点（秒）
      <input
        id="remake-time-input"
        className={styles.input}
        data-testid="remake-time-input"
        type="text"
        inputMode="decimal"
        placeholder="如 1/3 或 0.5"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        autoComplete="off"
        spellCheck={false}
      />
    </label>
  )
}

function RequestKeyInput({
  value,
  disabled,
  onChange,
}: {
  value: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  return (
    <label className={styles.field} htmlFor="remake-request-key-input">
      请求键（可选）
      <input
        id="remake-request-key-input"
        className={styles.input}
        data-testid="remake-request-key-input"
        type="text"
        placeholder="留空自动生成"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        autoComplete="off"
        spellCheck={false}
      />
    </label>
  )
}

function ActionStatusLine({ actionStatus }: { actionStatus: StatusLine }) {
  return (
    <p
      className={styles.status}
      data-testid="remake-action-status"
      data-state={actionStatus.state}
      data-code={actionStatus.code ?? ''}
      role={actionStatus.state === 'error' ? 'alert' : undefined}
      aria-live="polite"
    >
      {actionStatus.message || '选择时间点后提交取帧'}
    </p>
  )
}

function ExtractBox({
  canWrite,
  busy,
  actionStatus,
  timeInput,
  requestKey,
  onTimeChange,
  onRequestKeyChange,
  onSubmit,
}: {
  canWrite: boolean
  busy: BusyKind
  actionStatus: StatusLine
  timeInput: string
  requestKey: string
  onTimeChange: (value: string) => void
  onRequestKeyChange: (value: string) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}) {
  const disabled = !canWrite || busy !== null
  return (
    <div className={styles.extractBox}>
      <h3>按时间点取帧</h3>
      <p className={styles.hint}>可输入分数或小数秒。不同时间点不能共用同一请求键。</p>
      <form className={styles.extractForm} onSubmit={onSubmit}>
        <TimePointInput value={timeInput} disabled={disabled} onChange={onTimeChange} />
        <RequestKeyInput value={requestKey} disabled={disabled} onChange={onRequestKeyChange} />
        <button
          type="submit"
          className={styles.primaryButton}
          data-testid="remake-extract-button"
          disabled={disabled || timeInput.trim().length === 0}
        >
          {busy === 'extract' ? '正在取帧…' : '按时间点取帧'}
        </button>
      </form>
      <ActionStatusLine actionStatus={actionStatus} />
    </div>
  )
}

function ReferenceDetailBody({
  reference,
  canWrite,
  busy,
  actionStatus,
  onExtract,
}: ReferenceActionProps & { reference: RemakeReference }) {
  const [timeInput, setTimeInput] = useState('')
  const [requestKey, setRequestKey] = useState('')

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const ok = await onExtract(timeInput, requestKey)
    if (ok) setRequestKey('')
  }

  const probe = reference.probe
  return (
    <section
      className={styles.panel}
      id="remake-frame"
      tabIndex={-1}
      data-testid="remake-reference-detail"
      data-reference-id={reference.id}
      data-asset-id={reference.assetId}
      data-source-version-id={reference.sourceVersionId}
      data-source-object-version={reference.sourceObjectVersion}
      data-source-sha256={reference.sha256}
      data-source-byte-size={String(reference.byteSize)}
      data-duration-seconds={reference.durationSeconds ?? ''}
      data-width={String(probe.width)}
      data-height={String(probe.height)}
      data-rotation={String(probe.rotation)}
      data-end-confirmed={String(probe.endConfirmed)}
    >
      <div className={styles.panelHeader}>
        <h2 data-testid="reference-file-name">{reference.fileName}</h2>
        <span>
          <span data-testid="reference-duration">{reference.durationSeconds ?? '—'}</span> 秒
        </span>
        <span className={styles.lockBadge} data-testid="remake-source-lock-badge">
          源版本已锁定
        </span>
      </div>
      <details className={contentStyles.metadata}>
        <summary>源版本与视频参数</summary>
        <ReferenceDetailCells reference={reference} />
      </details>
      <ExtractBox
        canWrite={canWrite}
        busy={busy}
        actionStatus={actionStatus}
        timeInput={timeInput}
        requestKey={requestKey}
        onTimeChange={setTimeInput}
        onRequestKeyChange={setRequestKey}
        onSubmit={(event) => void handleSubmit(event)}
      />
    </section>
  )
}

export function ReferenceDetailPanel({
  reference,
  canWrite,
  busy,
  actionStatus,
  onExtract,
}: ReferenceActionProps & { reference: RemakeReference | null }) {
  if (!reference) {
    return (
      <section className={styles.panel} data-testid="remake-reference-empty">
        <div className={styles.panelHeader}>
          <h2>参考片</h2>
        </div>
        <p className={styles.empty}>请选择或导入参考片后查看锁定源版本并取帧。</p>
      </section>
    )
  }
  return (
    <ReferenceDetailBody
      reference={reference}
      canWrite={canWrite}
      busy={busy}
      actionStatus={actionStatus}
      onExtract={onExtract}
    />
  )
}
