'use client'

import { useState, type ChangeEvent, type FormEvent, type RefObject } from 'react'
import type {
  RemakeFrame,
  RemakeProjectOption,
  RemakeReference,
  RemakeWorkspaceOption,
} from '../../../lib/remake-types.ts'
import type { BusyKind, StatusLine } from './use-remake-workspace.ts'
import styles from './Remake.module.css'

export function RemakeHeader() {
  return (
    <header className={styles.header}>
      <p className={styles.eyebrow}>IC-015 · 视频复刻</p>
      <h1>参考片导入与按时间点取帧</h1>
      <p className={styles.lede}>
        仅开通无限画布即可导入本地参考片：通过通用素材接口上传并由 MP-003
        探测锁定源版本；按指定时间点取帧后核对实际显示帧与输出依据，异常源或无法确定时拒绝生成依据。
      </p>
    </header>
  )
}

export function RemakeToolbar({
  workspaces,
  workspaceId,
  onWorkspaceChange,
  projects,
  projectId,
  onProjectChange,
  projectsLoading,
  canWrite,
  activeWorkspace,
  busy,
  onRefresh,
}: {
  workspaces: readonly RemakeWorkspaceOption[]
  workspaceId: string
  onWorkspaceChange: (workspaceId: string) => void
  projects: readonly RemakeProjectOption[]
  projectId: string
  onProjectChange: (projectId: string) => void
  projectsLoading: boolean
  canWrite: boolean
  activeWorkspace: RemakeWorkspaceOption | undefined
  busy: BusyKind
  onRefresh: () => void
}) {
  return (
    <div className={styles.toolbar}>
      <label className={styles.toolbarField} htmlFor="remake-workspace">
        工作空间
        <select
          id="remake-workspace"
          className={styles.select}
          data-testid="remake-workspace-select"
          value={workspaceId}
          onChange={(event) => onWorkspaceChange(event.target.value)}
          disabled={busy !== null}
        >
          {workspaces.map((workspace) => (
            <option key={workspace.id} value={workspace.id}>
              {workspace.name}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.toolbarField} htmlFor="remake-project">
        项目
        <select
          id="remake-project"
          className={styles.select}
          data-testid="remake-project-select"
          value={projectId}
          onChange={(event) => onProjectChange(event.target.value)}
          disabled={projectsLoading || projects.length === 0 || busy !== null}
        >
          {projectId === '' ? (
            <option value="" disabled>
              {projectsLoading ? '正在加载项目…' : projects.length === 0 ? '暂无项目' : '请选择项目'}
            </option>
          ) : null}
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      </label>
      <span
        className={canWrite ? styles.badgeWritable : styles.badgeReadonly}
        data-testid="remake-permission"
        data-can-write={String(canWrite)}
      >
        {activeWorkspace ? `${activeWorkspace.role} · ${canWrite ? '可导入与取帧' : '只读'}` : '—'}
      </span>
      <button
        type="button"
        className={styles.button}
        data-testid="remake-refresh-button"
        onClick={onRefresh}
        disabled={busy !== null || projectId === ''}
      >
        刷新参考片
      </button>
    </div>
  )
}

export function ReferenceImportPanel({
  canWrite,
  busy,
  projectId,
  projectsLoading,
  selectedFile,
  fileInputRef,
  importStatus,
  onFileChange,
  onImport,
}: {
  canWrite: boolean
  busy: BusyKind
  projectId: string
  projectsLoading: boolean
  selectedFile: File | null
  fileInputRef: RefObject<HTMLInputElement | null>
  importStatus: StatusLine
  onFileChange: (event: ChangeEvent<HTMLInputElement>) => void
  onImport: () => void
}) {
  const disabled = !canWrite || busy !== null || projectId === ''
  return (
    <section className={styles.panel} data-testid="remake-import-panel">
      <div className={styles.panelHeader}>
        <h2>导入参考片</h2>
        <span className={styles.toolbarTag}>上传 + MP-003 探测</span>
      </div>
      <p className={styles.hint}>
        选择本地视频文件。系统通过通用素材接口分片上传并调用 MP-003
        探测；只有源版本与结束位置均可确认时才锁定源版本并保存参考片。
      </p>
      <div className={styles.importControls}>
        <input
          ref={fileInputRef}
          className={styles.fileInput}
          data-testid="remake-file-input"
          type="file"
          accept="video/*,.mp4,.mov,.m4v,.webm"
          onChange={onFileChange}
          disabled={disabled}
        />
        <button
          type="button"
          className={styles.primaryButton}
          data-testid="remake-import-button"
          onClick={onImport}
          disabled={disabled || selectedFile === null}
        >
          {busy === 'import' ? '正在上传并导入…' : '上传并导入'}
        </button>
      </div>
      {!canWrite ? <p className={styles.hint}>当前角色只读，不能导入参考片或发起取帧。</p> : null}
      {!projectsLoading && projectId === '' ? (
        <p className={styles.hint}>请先在无限画布中创建项目，再导入参考片。</p>
      ) : null}
      <p
        className={styles.status}
        data-testid="remake-import-status"
        data-state={importStatus.state}
        data-code={importStatus.code ?? ''}
        role={importStatus.state === 'error' ? 'alert' : undefined}
        aria-live="polite"
      >
        {importStatus.message || '等待选择参考片视频文件'}
      </p>
    </section>
  )
}

export function ReferenceListPanel({
  references,
  loading,
  error,
  selectedReferenceId,
  busy,
  onSelect,
}: {
  references: readonly RemakeReference[]
  loading: boolean
  error: string | null
  selectedReferenceId: string | null
  busy: BusyKind
  onSelect: (referenceId: string) => void
}) {
  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <h2>参考片列表</h2>
        <span className={styles.muted}>{references.length} 个</span>
      </div>
      {loading ? (
        <p className={styles.muted} data-testid="remake-references-loading">
          正在加载参考片…
        </p>
      ) : error ? (
        <p className={styles.errorText} role="alert" data-testid="remake-references-error">
          {error}
        </p>
      ) : references.length === 0 ? (
        <p className={styles.empty} data-testid="remake-empty">
          当前项目暂无参考片，可先导入视频。
        </p>
      ) : (
        <ul className={styles.itemList}>
          {references.map((reference) => (
            <li key={reference.id}>
              <button
                type="button"
                className={
                  reference.id === selectedReferenceId
                    ? `${styles.itemButton} ${styles.itemButtonActive}`
                    : styles.itemButton
                }
                data-testid="remake-reference-item"
                data-reference-id={reference.id}
                data-source-version-id={reference.sourceVersionId}
                data-source-object-version={reference.sourceObjectVersion}
                data-source-sha256={reference.sha256}
                data-selected={String(reference.id === selectedReferenceId)}
                onClick={() => onSelect(reference.id)}
                disabled={busy !== null}
              >
                <span className={styles.itemName}>{reference.fileName}</span>
                <span className={styles.itemMeta}>
                  {`${reference.probe.width}×${reference.probe.height} · ${reference.durationSeconds ?? '—'} 秒`}
                </span>
                <span className={`${styles.itemMeta} ${styles.mono}`}>
                  {`源版本 ${reference.sourceVersionId}`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function DetailCell({
  label,
  value,
  testId,
  mono,
}: {
  label: string
  value: string
  testId: string
  mono?: boolean
}) {
  return (
    <div className={styles.detailCell}>
      <dt>{label}</dt>
      <dd className={mono ? styles.mono : undefined} data-testid={testId}>
        {value}
      </dd>
    </div>
  )
}

export function ReferenceDetailPanel({
  reference,
  canWrite,
  busy,
  actionStatus,
  onExtract,
}: {
  reference: RemakeReference | null
  canWrite: boolean
  busy: BusyKind
  actionStatus: StatusLine
  onExtract: (timeSeconds: string, requestKey: string) => Promise<boolean>
}) {
  if (!reference) {
    return (
      <section className={styles.panel} data-testid="remake-reference-empty">
        <div className={styles.panelHeader}>
          <h2>参考片与锁定源</h2>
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

function ReferenceDetailBody({
  reference,
  canWrite,
  busy,
  actionStatus,
  onExtract,
}: {
  reference: RemakeReference
  canWrite: boolean
  busy: BusyKind
  actionStatus: StatusLine
  onExtract: (timeSeconds: string, requestKey: string) => Promise<boolean>
}) {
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
        <h2>参考片与锁定源</h2>
        <span className={styles.lockBadge} data-testid="remake-source-lock-badge">
          源版本已锁定
        </span>
      </div>
      <dl className={styles.detailGrid}>
        <DetailCell label="文件" value={reference.fileName} testId="reference-file-name" />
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
        <DetailCell label="时长（秒）" value={reference.durationSeconds ?? '—'} testId="reference-duration" />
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
      </dl>
      <div className={styles.extractBox}>
        <h3>按时间点取帧</h3>
        <p className={styles.hint}>
          按锁定的源版本取帧；时间点支持分数（如 1/3）或小数秒（如
          0.5）。请求键可选，相同请求键用于不同时间点会被拒绝。
        </p>
        <form className={styles.extractForm} onSubmit={(event) => void handleSubmit(event)}>
          <label className={styles.field} htmlFor="remake-time-input">
            时间点（秒）
            <input
              id="remake-time-input"
              className={styles.input}
              data-testid="remake-time-input"
              type="text"
              inputMode="decimal"
              placeholder="如 1/3 或 0.5"
              value={timeInput}
              onChange={(event) => setTimeInput(event.target.value)}
              disabled={!canWrite || busy !== null}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <label className={styles.field} htmlFor="remake-request-key-input">
            请求键（可选）
            <input
              id="remake-request-key-input"
              className={styles.input}
              data-testid="remake-request-key-input"
              type="text"
              placeholder="留空自动生成"
              value={requestKey}
              onChange={(event) => setRequestKey(event.target.value)}
              disabled={!canWrite || busy !== null}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <button
            type="submit"
            className={styles.primaryButton}
            data-testid="remake-extract-button"
            disabled={!canWrite || busy !== null || timeInput.trim().length === 0}
          >
            {busy === 'extract' ? '正在取帧…' : '按时间点取帧'}
          </button>
        </form>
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
      </div>
    </section>
  )
}

function frameStatusLabel(status: RemakeFrame['status']): string {
  if (status === 'ready') return '已生成依据'
  if (status === 'rejected') return '已拒绝 · 未生成依据'
  return '处理中'
}

function frameStatusClass(status: RemakeFrame['status']): string {
  if (status === 'ready') return styles.statusReady ?? ''
  if (status === 'rejected') return styles.statusRejected ?? ''
  return styles.statusPending ?? ''
}

function BasisBlock({ frame, basis }: { frame: RemakeFrame; basis: NonNullable<RemakeFrame['basis']> }) {
  return (
    <div
      className={styles.basisBox}
      data-testid="frame-basis"
      data-source-version-id={basis.sourceVersionId}
      data-source-object-version={basis.sourceObjectVersion}
      data-source-sha256={basis.sourceSha256}
      data-actual-seconds={basis.actualSeconds}
      data-actual-pts={String(basis.actual.pts)}
      data-actual-time-base-numerator={String(basis.actual.timeBaseNumerator)}
      data-actual-time-base-denominator={String(basis.actual.timeBaseDenominator)}
      data-output-sha256={basis.output.sha256}
      data-output-object-version={basis.output.objectVersion}
      data-output-width={String(basis.output.width)}
      data-output-height={String(basis.output.height)}
      data-output-byte-size={String(basis.output.byteSize)}
      data-output-content-type={basis.output.contentType}
    >
      <h4>帧依据 · {frame.id}</h4>
      <dl className={styles.basisGrid}>
        <DetailCell label="实际显示时间点（秒）" value={basis.actualSeconds} testId="frame-actual-seconds" />
        <DetailCell
          label="实际显示帧 PTS"
          value={`${basis.actual.pts} × ${basis.actual.timeBaseNumerator}/${basis.actual.timeBaseDenominator} 秒`}
          testId="frame-actual-pts"
          mono
        />
        <DetailCell label="帧时长（秒）" value={basis.frameDurationSeconds} testId="frame-frame-duration" />
        <DetailCell label="锁定源版本" value={basis.sourceVersionId} testId="frame-source-version-id" mono />
        <DetailCell
          label="锁定源对象版本"
          value={basis.sourceObjectVersion}
          testId="frame-source-object-version"
          mono
        />
        <DetailCell label="锁定源摘要" value={basis.sourceSha256} testId="frame-source-sha256" mono />
        <DetailCell
          label="源显示尺寸"
          value={`${basis.sourceWidth}×${basis.sourceHeight}`}
          testId="frame-source-dimensions"
        />
        <DetailCell
          label="输出内容类型"
          value={basis.output.contentType}
          testId="frame-output-content-type"
        />
        <DetailCell
          label="输出对象版本"
          value={basis.output.objectVersion}
          testId="frame-output-object-version"
          mono
        />
        <DetailCell label="输出摘要 SHA-256" value={basis.output.sha256} testId="frame-output-sha256" mono />
        <DetailCell
          label="输出尺寸"
          value={`${basis.output.width}×${basis.output.height}`}
          testId="frame-output-dimensions"
        />
        <DetailCell label="输出字节数" value={String(basis.output.byteSize)} testId="frame-output-bytes" />
      </dl>
    </div>
  )
}

function FrameItem({
  frame,
  selected,
  canWrite,
  busy,
  onReconcile,
}: {
  frame: RemakeFrame
  selected: boolean
  canWrite: boolean
  busy: BusyKind
  onReconcile: (frameId: string) => void
}) {
  return (
    <li
      className={selected ? `${styles.frameItem} ${styles.frameItemActive}` : styles.frameItem}
      data-testid="remake-frame-item"
      data-frame-id={frame.id}
      data-reference-id={frame.referenceId}
      data-request-key={frame.requestKey}
      data-status={frame.status}
      data-task-id={frame.taskId}
      data-task-status={frame.taskStatus}
      data-execution-id={frame.executionId ?? ''}
      data-selected={String(selected)}
    >
      <div className={styles.frameHeader}>
        <span
          className={`${styles.statusBadge} ${frameStatusClass(frame.status)}`}
          data-testid="frame-status"
        >
          {frameStatusLabel(frame.status)}
        </span>
        <span className={`${styles.mono} ${styles.frameId}`} data-testid="frame-id">
          {frame.id}
        </span>
      </div>
      <dl className={styles.frameMeta}>
        <div>
          <dt>请求键</dt>
          <dd className={styles.mono} data-testid="frame-request-key">
            {frame.requestKey}
          </dd>
        </div>
        <div>
          <dt>请求时间点（秒）</dt>
          <dd data-testid="frame-requested-seconds">{frame.requestedSeconds}</dd>
        </div>
        <div>
          <dt>落点时间点（秒）</dt>
          <dd data-testid="frame-point-seconds">{frame.pointSeconds ?? '—'}</dd>
        </div>
        <div>
          <dt>落点时长（秒）</dt>
          <dd data-testid="frame-duration-seconds">{frame.durationSeconds ?? '—'}</dd>
        </div>
        <div>
          <dt>任务</dt>
          <dd data-testid="frame-task-id">
            <span className={styles.mono}>{frame.taskId}</span>
            <span>{` · ${frame.taskStatus}`}</span>
          </dd>
        </div>
        <div>
          <dt>执行编号</dt>
          <dd className={styles.mono} data-testid="frame-execution-id">
            {frame.executionId ?? '—'}
          </dd>
        </div>
      </dl>
      {frame.basis ? <BasisBlock frame={frame} basis={frame.basis} /> : null}
      {frame.status === 'rejected' ? (
        <div
          className={styles.errorBox}
          data-testid="frame-error"
          data-code={frame.error?.code ?? ''}
          data-reason={frame.error?.reason ?? ''}
          role="alert"
        >
          <strong>未生成依据</strong>
          <span>
            {`${frame.error?.message ?? '取帧结果无效'}${frame.error?.code ? `（${frame.error.code}）` : ''}`}
          </span>
        </div>
      ) : null}
      {frame.status === 'pending' ? (
        <div className={styles.pendingBox} data-testid="frame-pending">
          <span>取帧处理中，执行完成后点击刷新以核对实际显示帧与输出依据。</span>
          {canWrite ? (
            <button
              type="button"
              className={styles.button}
              data-testid="frame-refresh-button"
              onClick={() => onReconcile(frame.id)}
              disabled={busy !== null}
            >
              {busy === 'reconcile' ? '正在刷新…' : '刷新状态'}
            </button>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}

export function FramesPanel({
  frames,
  loading,
  error,
  selectedFrameId,
  canWrite,
  busy,
  onReconcile,
}: {
  frames: readonly RemakeFrame[]
  loading: boolean
  error: string | null
  selectedFrameId: string | null
  canWrite: boolean
  busy: BusyKind
  onReconcile: (frameId: string) => void
}) {
  return (
    <section className={styles.panel} data-testid="remake-frames-panel">
      <div className={styles.panelHeader}>
        <h2>取帧结果与依据</h2>
        <span className={styles.muted}>{frames.length} 条</span>
      </div>
      {loading ? (
        <p className={styles.muted} data-testid="remake-frames-loading">
          正在加载取帧记录…
        </p>
      ) : error ? (
        <p className={styles.errorText} role="alert" data-testid="remake-frames-error">
          {error}
        </p>
      ) : frames.length === 0 ? (
        <p className={styles.empty} data-testid="remake-frames-empty">
          尚未取帧。提交时间点后，取帧完成会在此展示实际显示帧与输出依据。
        </p>
      ) : (
        <ul className={styles.frameList}>
          {frames.map((frame) => (
            <FrameItem
              key={frame.id}
              frame={frame}
              selected={frame.id === selectedFrameId}
              canWrite={canWrite}
              busy={busy}
              onReconcile={onReconcile}
            />
          ))}
        </ul>
      )}
    </section>
  )
}
