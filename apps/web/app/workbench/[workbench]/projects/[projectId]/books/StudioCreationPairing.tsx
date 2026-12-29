'use client'

import {
  type CreationPairingFile,
  type CreationPairingKind,
  type CreationPairingResult,
  type CreationPairingRow,
  type CreationPairingSide,
} from '../../../../../../lib/book-studio-creation-batch-client.ts'
import {
  useCreationPairing,
  type CreationPairingController,
  type PairingChoiceOverride,
} from './useStudioCreationPairing.ts'
import styles from './book-studio.module.css'
import batchStyles from './batch.module.css'
import statusStyles from './status.module.css'

const KIND_LABEL: Record<CreationPairingKind, string> = {
  audio: '配音',
  script: '文案',
  insert: '截图',
}

const REASON_LABEL: Record<string, string> = {
  duplicate: '重复添加',
  limit: '超过 30 条上限',
  empty: '空文件',
  'unsupported-format': '格式不支持',
  'too-large': '文件过大',
}

const ACCEPT: Record<CreationPairingKind, string> = {
  audio: '.mp3,.wav,.m4a,.aac,.flac,.ogg,.opus',
  script: '.txt,.docx,.md',
  insert: '.jpg,.jpeg,.png,.webp',
}

type PickHandler = (kind: CreationPairingKind, files: File[]) => void

function PairingFileInput({
  kind,
  disabled,
  count,
  onPick,
}: {
  kind: CreationPairingKind
  disabled: boolean
  count: number
  onPick: PickHandler
}) {
  const label = KIND_LABEL[kind]
  return (
    <label className={styles.fileField}>
      <span>＋ 选择{label}</span>
      <small>已选 {count} 个</small>
      <input
        type="file"
        multiple
        accept={ACCEPT[kind]}
        data-testid={`creation-pair-${kind}s`}
        disabled={disabled}
        onChange={(event) => {
          const selected = Array.from(event.target.files ?? [])
          event.target.value = ''
          onPick(kind, selected)
        }}
      />
    </label>
  )
}

function PairingInputs({
  pairing,
  disabled,
  onPick,
  onClear,
}: {
  pairing: CreationPairingController
  disabled: boolean
  onPick: PickHandler
  onClear: () => void
}) {
  const total = pairing.files.audio.length + pairing.files.script.length + pairing.files.insert.length
  return (
    <div className={batchStyles.pairingInputs}>
      {(['audio', 'script', 'insert'] as const).map((kind) => (
        <PairingFileInput
          key={kind}
          kind={kind}
          disabled={disabled}
          count={pairing.files[kind].length}
          onPick={onPick}
        />
      ))}
      <button
        type="button"
        className={styles.smallButton}
        data-testid="creation-pair-clear"
        disabled={disabled || total === 0}
        onClick={onClear}
      >
        清空配对
      </button>
    </div>
  )
}

function PairingCounts({ pairing }: { pairing: CreationPairingResult }) {
  const { counts } = pairing
  return (
    <div className={batchStyles.pairingCounts} data-testid="creation-pair-counts">
      <span data-testid="creation-pair-accepted">
        接收 {counts.accepted}/{counts.maxItems} 条
      </span>
      <span data-testid="creation-pair-rejected-count">拒绝 {counts.rejected} 个</span>
      <span data-testid="creation-pair-scripts-paired">已配文案 {counts.scriptsPaired} 条</span>
      <span data-testid="creation-pair-inserts-paired">已配截图 {counts.insertsPaired} 条</span>
    </div>
  )
}

function PairingRejections({ pairing }: { pairing: CreationPairingResult }) {
  if (pairing.rejected.length === 0) return null
  return (
    <div className={statusStyles.unavailable} data-testid="creation-pair-rejected">
      <strong>已拒绝 {pairing.rejected.length} 个文件</strong>
      <ul>
        {pairing.rejected.map((entry) => (
          <li
            key={`${entry.kind}:${entry.id}`}
            data-testid="creation-pair-rejected-item"
            data-kind={entry.kind}
            data-reason={entry.reason}
          >
            {KIND_LABEL[entry.kind]} {entry.name}：{REASON_LABEL[entry.reason] ?? entry.reason}
          </li>
        ))}
      </ul>
    </div>
  )
}

function PairingUnused({ pairing }: { pairing: CreationPairingResult }) {
  const unused = [...pairing.unused.scripts, ...pairing.unused.inserts]
  if (unused.length === 0) return null
  return (
    <p className={styles.hint} data-testid="creation-pair-unused">
      未使用 {unused.length} 个文件：{unused.map((file) => file.name).join('、')}。可在对应行手动选择。
    </p>
  )
}

function autoOptionLabel(side: CreationPairingSide, label: string): string {
  if (side.status === 'matched') return `已配对 · ${side.fileName ?? ''}`
  if (side.status === 'ambiguous') return `请选择${label}（歧义 ${side.candidates.length} 个）`
  return `未匹配${label}`
}

function statusTextOf(side: CreationPairingSide, label: string): string {
  if (side.status === 'matched') {
    const prefix = side.source === 'explicit' ? '已明确选择' : '自动配对'
    return `${prefix}：${side.fileName ?? ''}`
  }
  if (side.status === 'ambiguous') {
    const names = side.candidates.map((file) => file.name).join('、')
    return `存在歧义（${side.candidates.length} 个候选：${names}），请明确选择${label}`
  }
  return '未匹配，可保持不使用'
}

function SideOptions({
  side,
  files,
  kind,
}: {
  side: CreationPairingSide
  files: CreationPairingFile[]
  kind: 'script' | 'insert'
}) {
  const label = KIND_LABEL[kind]
  return (
    <>
      <option value="">{autoOptionLabel(side, label)}</option>
      <option value="none">不使用{label}</option>
      {files.map((file) => (
        <option key={file.id} value={file.id}>
          {file.name}
        </option>
      ))}
    </>
  )
}

type SidePickerProps = {
  row: CreationPairingRow & { index: number }
  kind: 'script' | 'insert'
  side: CreationPairingSide
  files: CreationPairingFile[]
  choice: PairingChoiceOverride | undefined
  disabled: boolean
  onChoose: (audioId: string, kind: 'script' | 'insert', value: string) => void
}

function PairingSidePicker(props: SidePickerProps) {
  const { row, kind, side, files, choice, disabled, onChoose } = props
  const label = KIND_LABEL[kind]
  return (
    <div
      className={batchStyles.pairingSide}
      data-testid={`creation-pair-${kind}`}
      data-status={side.status}
      data-source={side.source}
      data-file-id={side.fileId ?? ''}
    >
      <label className={styles.field}>
        <span>
          第 {row.index + 1} 条{label}
        </span>
        <select
          data-testid={`creation-pair-${kind}-choice`}
          value={choice?.[kind] ?? ''}
          disabled={disabled}
          onChange={(event) => onChoose(row.audioId, kind, event.target.value)}
        >
          <SideOptions side={side} files={files} kind={kind} />
        </select>
      </label>
      <span
        className={side.status === 'ambiguous' ? batchStyles.pairingAmbiguous : styles.hint}
        data-testid={`creation-pair-${kind}-status`}
      >
        {statusTextOf(side, label)}
      </span>
    </div>
  )
}

type PairingRowProps = {
  row: CreationPairingRow & { index: number }
  pairing: CreationPairingController
  disabled: boolean
}

function PairingRow({ row, pairing, disabled }: PairingRowProps) {
  const ambiguous = row.script.status === 'ambiguous' || row.insert.status === 'ambiguous'
  return (
    <li
      className={styles.record}
      data-testid="creation-pair-row"
      data-audio-id={row.audioId}
      data-script-status={row.script.status}
      data-insert-status={row.insert.status}
      data-ambiguous={String(ambiguous)}
    >
      <div className={`${styles.cardHead} ${batchStyles.rowHead}`}>
        <strong>
          第 {row.index + 1} 条 · {row.audioName}
        </strong>
        <button
          type="button"
          className={styles.smallButton}
          data-testid="creation-pair-remove"
          disabled={disabled}
          onClick={() => pairing.removeAudio(row.audioId)}
        >
          移除
        </button>
      </div>
      <PairingSidePicker
        row={row}
        kind="script"
        side={row.script}
        files={pairing.files.script}
        choice={pairing.choices[row.audioId]}
        disabled={disabled}
        onChoose={pairing.choose}
      />
      <PairingSidePicker
        row={row}
        kind="insert"
        side={row.insert}
        files={pairing.files.insert}
        choice={pairing.choices[row.audioId]}
        disabled={disabled}
        onChoose={pairing.choose}
      />
    </li>
  )
}

function PairingRows({ pairing, disabled }: { pairing: CreationPairingController; disabled: boolean }) {
  const result = pairing.pairing
  if (result === null) return null
  if (result.rows.length === 0) {
    return (
      <p className={styles.note} data-testid="creation-pair-empty">
        没有可配对的配音文件。请选择支持格式的配音、文案与截图，单批最多 30 条。
      </p>
    )
  }
  return (
    <ol className={batchStyles.batchItems} data-testid="creation-pair-list">
      {result.rows.map((row, index) => (
        <PairingRow key={row.audioId} row={{ ...row, index }} pairing={pairing} disabled={disabled} />
      ))}
    </ol>
  )
}

export function StudioCreationPairing({
  base,
  bookId,
  canWrite,
}: {
  base: string
  bookId: string
  canWrite: boolean
}) {
  const pairing = useCreationPairing(base, bookId)
  const disabled = !canWrite || pairing.busy
  return (
    <section
      className={`${styles.block} ${styles.pairingCard}`}
      data-testid="creation-pairing"
      data-busy={String(pairing.busy)}
      data-can-write={String(canWrite)}
    >
      <div className={`${styles.cardHead} ${batchStyles.batchHead}`}>
        <strong>批量配对（配音 × 文案 × 截图）</strong>
        <span className={styles.hint}>同名优先，其次去前导零后的唯一编号；歧义必须由你明确选择</span>
      </div>
      <PairingInputs
        pairing={pairing}
        disabled={disabled}
        onPick={pairing.addFiles}
        onClear={pairing.clear}
      />
      {pairing.error ? (
        <p className={statusStyles.warning} data-testid="creation-pair-error">
          {pairing.error}
        </p>
      ) : null}
      {pairing.pairing ? <PairingCounts pairing={pairing.pairing} /> : null}
      {pairing.pairing ? <PairingRejections pairing={pairing.pairing} /> : null}
      {pairing.pairing ? <PairingUnused pairing={pairing.pairing} /> : null}
      <PairingRows pairing={pairing} disabled={disabled} />
    </section>
  )
}
