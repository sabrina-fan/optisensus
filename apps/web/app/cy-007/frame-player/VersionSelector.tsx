import type { MediaVersion, SelectionResult } from './positioning.ts'
import type { FramePlayerConfig } from './samples.ts'
import { KIND_LABEL, selectionReasonLabel } from './player-presentation.ts'
import styles from './FramePlayer.module.css'

export interface VersionSelectorProps {
  config: FramePlayerConfig
  entry: 'main' | 'output'
  selection: SelectionResult
  onSelectMain: () => void
  onSelectOutput: (id: string) => void
}

interface SwitchBarProps {
  outputCandidates: FramePlayerConfig['candidates']
  entry: 'main' | 'output'
  selection: SelectionResult
  onSelectMain: () => void
  onSelectOutput: (id: string) => void
}

function OutputList({
  candidates,
  selection,
  onSelectOutput,
}: Pick<SwitchBarProps, 'selection' | 'onSelectOutput'> & { candidates: FramePlayerConfig['candidates'] }) {
  if (candidates.length === 0) return null
  return (
    <div className={styles.outputList}>
      <span className={styles.label}>输出列表</span>
      <ul className={styles.inlineList} data-testid="output-list">
        {candidates.map((candidate) => (
          <li key={candidate.version.id}>
            <button
              type="button"
              className={styles.button}
              data-testid={`output-${candidate.version.id}`}
              aria-pressed={selection.ok && selection.version.id === candidate.version.id}
              onClick={() => onSelectOutput(candidate.version.id)}
            >
              {candidate.version.filename} · {candidate.version.marker}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function VersionSwitchBar({
  outputCandidates,
  entry,
  selection,
  onSelectMain,
  onSelectOutput,
}: SwitchBarProps) {
  return (
    <div className={styles.selectionBar}>
      <button
        type="button"
        className={styles.button}
        data-testid="select-main"
        aria-pressed={entry === 'main'}
        onClick={onSelectMain}
      >
        主播放器（当前阶段）
      </button>
      <OutputList candidates={outputCandidates} selection={selection} onSelectOutput={onSelectOutput} />
    </div>
  )
}

function VersionMarkers({ versions }: { versions: MediaVersion[] }) {
  return (
    <div>
      <span className={styles.label}>同屏版本标记</span>
      <ul className={styles.markerList} data-testid="version-markers">
        {versions.map((version) => (
          <li key={version.id} data-testid={`version-marker-${version.id}`} data-marker={version.marker}>
            {version.marker} · {version.filename} · 修订 {version.revision} · {KIND_LABEL[version.kind]}
          </li>
        ))}
      </ul>
    </div>
  )
}

function CurrentVersionSummary({ selection }: { selection: SelectionResult }) {
  return (
    <section className={styles.section} aria-label="当前版本">
      {selection.ok ? (
        <dl className={styles.meta} data-testid="current-version">
          <div>
            <dt>当前文件</dt>
            <dd data-testid="current-filename">{selection.version.filename}</dd>
          </div>
          <div>
            <dt>版本标记</dt>
            <dd data-testid="current-marker">{selection.version.marker}</dd>
          </div>
          <div>
            <dt>类型 / 修订</dt>
            <dd>
              {KIND_LABEL[selection.version.kind]} · 修订 {selection.version.revision}
            </dd>
          </div>
          <div>
            <dt>选择依据</dt>
            <dd data-testid="current-reason">{selectionReasonLabel(selection.reason)}</dd>
          </div>
        </dl>
      ) : (
        <p className={styles.alert} role="alert" data-testid="selection-prompt">
          {selection.userPrompt}
        </p>
      )}
    </section>
  )
}

export function VersionSelector({
  config,
  entry,
  selection,
  onSelectMain,
  onSelectOutput,
}: VersionSelectorProps) {
  const outputCandidates = config.candidates
    .filter((candidate) => candidate.slot === 'output')
    .sort((left, right) => left.order - right.order)
  return (
    <>
      <section className={styles.section} aria-label="版本切换">
        <VersionSwitchBar
          outputCandidates={outputCandidates}
          entry={entry}
          selection={selection}
          onSelectMain={onSelectMain}
          onSelectOutput={onSelectOutput}
        />
        <VersionMarkers versions={config.versions} />
      </section>
      <CurrentVersionSummary selection={selection} />
    </>
  )
}
