'use client'

import { ApprovalSource } from './ApprovalSource.tsx'
import { editorBasePath } from '../../../../../../lib/editor-client.ts'
import type { EditOriginalInput } from '../../../../../../lib/edit-approval-types.ts'
import { useState } from 'react'
import {
  originalRangeError,
  type EditOriginalChoice,
} from '../../../../../../lib/edit-approval-original-client.ts'
import {
  createOriginal,
  rangeOf,
  useOriginalChoices,
  useOriginalVideo,
  usePreviewResource,
  type PreviewResource,
} from './original-source-state.ts'
import styles from './edit-approval.module.css'

function OriginalChoiceSelect({
  choices,
  selectedId,
  blockedAssetId,
  disabled,
  onChange,
}: {
  choices: EditOriginalChoice[] | null
  selectedId: string
  blockedAssetId: string | null
  disabled: boolean
  onChange: (value: string) => void
}) {
  return (
    <label className={styles.field}>
      <span>项目原片</span>
      <select
        data-testid="edit-original-select"
        disabled={disabled || !choices}
        value={selectedId}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">{choices === null ? '正在核对授权原片…' : '请选择本项目授权原片'}</option>
        {(choices ?? []).map((item) => (
          <option key={item.id} value={item.id} disabled={item.assetId === blockedAssetId}>
            {item.name} · {item.fileName} · {item.origin}
            {item.assetId === blockedAssetId ? '（提案参考片不可选）' : ''}
          </option>
        ))}
      </select>
    </label>
  )
}

function OriginalPreview({
  selected,
  resource,
  controls,
}: {
  selected: EditOriginalChoice | undefined
  resource: PreviewResource
  controls: ReturnType<typeof useOriginalVideo>
}) {
  if (!selected) return null
  return (
    <div className={styles.videoFrame}>
      <video
        ref={controls.videoRef}
        className={styles.video}
        data-testid="edit-original-preview"
        aria-label="原片预览"
        src={resource.previewUrl || undefined}
        controls
        playsInline
        preload="metadata"
        onLoadedMetadata={controls.onLoadedMetadata}
        onTimeUpdate={controls.onTimeUpdate}
        onError={controls.onError}
      />
    </div>
  )
}

function OriginalRangeInputs({
  duration,
  start,
  end,
  disabled,
  setStart,
  setEnd,
}: {
  duration: number | null
  start: string
  end: string
  disabled: boolean
  setStart: (value: string) => void
  setEnd: (value: string) => void
}) {
  if (duration === null || duration < 12) return null
  return (
    <div className={styles.fieldGrid}>
      <label className={styles.field}>
        <span>起点（秒）</span>
        <input
          type="number"
          min={0}
          max={duration - 8}
          step={1}
          value={start}
          disabled={disabled}
          onChange={(event) => setStart(event.target.value)}
        />
      </label>
      <label className={styles.field}>
        <span>终点（秒）</span>
        <input
          type="number"
          min={8}
          max={Math.floor(duration)}
          step={1}
          value={end}
          disabled={disabled}
          onChange={(event) => setEnd(event.target.value)}
        />
      </label>
    </div>
  )
}

function AvailabilityNotice({
  choices,
  loadError,
}: {
  choices: EditOriginalChoice[] | null
  loadError: string | null
}) {
  return (
    <>
      {loadError ? <p className={styles.warning}>{loadError}</p> : null}
      {choices?.length === 0 && !loadError ? (
        <p className={styles.warning}>当前项目没有可用的授权视频原片。</p>
      ) : null}
    </>
  )
}

function RangeNotice({
  duration,
  rangeError,
  message,
}: {
  duration: number | null
  rangeError: string | null
  message: string | null
}) {
  const long = duration !== null && duration >= 12
  return (
    <>
      {duration !== null ? (
        <p className={styles.hint} data-testid="edit-original-duration">
          原片 {duration.toFixed(2)} 秒 ·{' '}
          {duration < 12 ? '不足 12 秒，审批整片。' : '请选择 8～12 秒代表段，左闭右开。'}
        </p>
      ) : null}
      {long && rangeError ? (
        <p className={styles.warning} data-testid="edit-original-range-error">
          {rangeError}
        </p>
      ) : null}
      {message ? (
        <p className={styles.warning} data-testid="edit-original-preview-error">
          {message}
        </p>
      ) : null}
    </>
  )
}

function OriginalActions({
  disabled,
  selected,
  duration,
  rangeError,
  blocked,
  busy,
  onPlay,
  onCreate,
}: {
  disabled: boolean
  selected: EditOriginalChoice | undefined
  duration: number | null
  rangeError: string | null
  blocked: boolean
  busy: string | null
  onPlay: () => void
  onCreate: () => void
}) {
  const playDisabled = disabled || !selected || duration === null || rangeError !== null
  const createDisabled = disabled || !selected || blocked || duration === null || rangeError !== null
  return (
    <div className={styles.actions}>
      <button
        type="button"
        className="os-button"
        data-testid="edit-original-play"
        disabled={playDisabled}
        onClick={onPlay}
      >
        播放代表段
      </button>
      <button
        type="button"
        className="os-button os-button--primary"
        data-testid="edit-original-create"
        disabled={createDisabled}
        onClick={onCreate}
      >
        {busy === 'create' ? '正在创建审批流程…' : '创建原片审批'}
      </button>
    </div>
  )
}

function originalBlocked(
  selected: EditOriginalChoice | undefined,
  blockedAssetId: string | null,
  snapshotId: string,
  proposalId: string,
) {
  return !snapshotId || !proposalId || (blockedAssetId !== null && selected?.assetId === blockedAssetId)
}

type SourceProps = {
  base: string
  workspaceId: string
  projectId: string
  animationSnapshotId: string
  proposalId: string
  busy: string | null
  canWrite: boolean
  onCreate: (original: EditOriginalInput) => void
}
function useOriginalSourceModel({
  base,
  workspaceId,
  projectId,
  animationSnapshotId,
  proposalId,
  busy,
  canWrite,
  onCreate,
}: SourceProps) {
  const source = useOriginalChoices(base, workspaceId, projectId, proposalId)
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const selected = source.choices?.find((item) => item.id === source.selectedId)
  const resource = usePreviewResource(base, selected)
  const controls = useOriginalVideo(base, selected, resource)
  const activeRange = rangeOf(resource.duration, start, end)
  const rangeError =
    resource.duration === null
      ? '请等待原片时长读取完成。'
      : resource.duration < 12
        ? null
        : originalRangeError(resource.duration, activeRange)
  const disabled = !canWrite || busy !== null
  const create = async () => {
    if (!selected || resource.duration === null || rangeError) return
    const input = await createOriginal(base, projectId, selected, {
      blockedAssetId: source.blockedAssetId,
      duration: resource.duration,
      range: activeRange,
    })
    if (typeof input === 'string') resource.setMessage(input)
    else onCreate(input)
  }
  return {
    source,
    resource,
    controls,
    selected,
    start,
    end,
    activeRange,
    rangeError,
    disabled,
    busy,
    onCreate,
    editorBase: editorBasePath(workspaceId, projectId),
    blocked: originalBlocked(selected, source.blockedAssetId, animationSnapshotId, proposalId),
    setStart,
    setEnd,
    create,
  }
}

type SourceModel = ReturnType<typeof useOriginalSourceModel>
function OriginalFields({ model }: { model: SourceModel }) {
  const { resource, controls, selected, start, end, activeRange, rangeError, disabled, busy, blocked } = model
  return (
    <>
      {' '}
      <OriginalRangeInputs
        duration={resource.duration}
        start={start}
        end={end}
        disabled={disabled}
        setStart={model.setStart}
        setEnd={model.setEnd}
      />
      <RangeNotice duration={resource.duration} rangeError={rangeError} message={resource.message} />
      <OriginalActions
        disabled={disabled}
        selected={selected}
        duration={resource.duration}
        rangeError={rangeError}
        blocked={blocked}
        busy={busy}
        onPlay={() => controls.play(activeRange, rangeError)}
        onCreate={() => void model.create()}
      />
      <p className={styles.hint}>
        保留所选动画快照与风格提案作为画面叠层。审批代表段后，再审批按原片完整时长生成的全片；原片、版本与选区将冻结到流程。
      </p>
    </>
  )
}
function OriginalSourceLayout({ model }: { model: SourceModel }) {
  const { source, selected, resource, controls, disabled, blocked } = model
  const choose = (value: string) => {
    source.setSelectedId(value)
    model.setStart('')
    model.setEnd('')
  }
  return (
    <div className={styles.stack}>
      <OriginalChoiceSelect
        choices={source.choices}
        selectedId={source.selectedId}
        blockedAssetId={source.blockedAssetId}
        disabled={disabled}
        onChange={choose}
      />
      <AvailabilityNotice choices={source.choices} loadError={source.loadError} />
      <OriginalPreview selected={selected} resource={resource} controls={controls} />
      {selected ? (
        <ApprovalSource
          key={selected.id}
          source={selected}
          editorBase={model.editorBase}
          disabled={disabled}
          action={(input) => (
            <>
              <p className={styles.note}>
                上方仅预览原片。工程版按剪后时间生成样片和成片，字幕分别从各自的零点开始。
              </p>
              {resource.message && (
                <p role="alert" className={styles.warning}>
                  {resource.message}
                </p>
              )}
              <button
                type="button"
                className="os-button os-button--primary"
                data-testid="edit-original-create"
                disabled={disabled || blocked || !input || resource.duration === null}
                onClick={() => input && model.onCreate(input)}
              >
                创建工程版审批
              </button>
            </>
          )}
        >
          <OriginalFields model={model} />
        </ApprovalSource>
      ) : (
        <OriginalFields model={model} />
      )}
    </div>
  )
}

export function OriginalSourcePanel(props: SourceProps) {
  const model = useOriginalSourceModel(props)
  return <OriginalSourceLayout model={model} />
}
