import { WorkspaceLayout } from '../../workbench/layouts/WorkspaceLayout.tsx'
import { CurrentVersionSummary, VersionMarkers } from './VersionSelector.tsx'
import type {
  AttachEvidence,
  AttachGateResult,
  MediaVersion,
  ObservedDisplay,
  PositionSuccess,
  SelectionResult,
} from './positioning.ts'
import type { FramePlayerConfig } from './samples.ts'
import { KIND_LABEL, observationBanner, observationSourceLabel } from './player-presentation.ts'
import { usePlayerSession, type PlayerSession } from './usePlayerSession.ts'
import styles from './FramePlayer.module.css'

interface PlayerSessionViewProps {
  version: MediaVersion
  selection: Extract<SelectionResult, { ok: true }>
  config: FramePlayerConfig
  onAttach: (evidence: AttachEvidence) => void
}

function ObservationBanner({ version, config }: { version: MediaVersion; config: FramePlayerConfig }) {
  return (
    <p
      className={styles.hint}
      data-testid="observation-source"
      data-mode={config.observationMode}
      data-version-id={version.id}
    >
      {observationBanner(config)}
    </p>
  )
}

function PlaybackControls({ session }: { session: PlayerSession }) {
  const controlsDisabled = !session.media.loaded
  return (
    <div className={styles.controls}>
      <button
        type="button"
        className={styles.button}
        data-testid="play-toggle"
        onClick={() => void session.togglePlayback()}
        disabled={controlsDisabled}
      >
        {session.playing ? '暂停' : '播放'}
      </button>
      <label className={styles.sliderLabel}>
        定位（秒）
        <input
          type="range"
          data-testid="seek-slider"
          aria-label="定位时间（秒）"
          min={0}
          max={session.sliderMax}
          step="any"
          value={session.sliderValue}
          onChange={session.handleSliderChange}
          disabled={controlsDisabled}
        />
      </label>
      <span className={styles.time} data-testid="player-time">
        {session.playerTimeText}
      </span>
    </div>
  )
}

function PlayerVideo({ version, session }: { version: MediaVersion; session: PlayerSession }) {
  const observedSource = session.position?.ok === true ? session.position.observed.source : undefined
  return (
    <div className={styles.stage}>
      <video
        ref={session.videoRef}
        className={styles.video}
        data-testid="player-video"
        data-version-id={version.id}
        src={version.source}
        preload="metadata"
        playsInline
        muted
        onLoadedMetadata={session.handleLoadedMetadata}
        onPlay={session.handlePlay}
        onPause={session.handlePause}
        onEnded={session.handleEnded}
        onError={session.handleError}
      />
      <div
        className={styles.markerBadge}
        data-testid="frame-marker"
        data-marker={session.markerText}
        data-observed-source={observedSource ?? 'none'}
        data-confirmed={session.position?.ok === true ? 'true' : 'false'}
      >
        {session.markerText} · {KIND_LABEL[version.kind]}
      </div>
    </div>
  )
}

function FrameStatus({ gate }: { gate: AttachGateResult }) {
  const statusState = gate.waiting ? 'waiting' : gate.enabled ? 'ready' : 'blocked'
  return (
    <div className={styles.statusBox} data-testid="frame-status" data-state={statusState}>
      <p data-testid="attach-status">{gate.prompt ?? '已核对所见版本与画面，可附上当前帧。'}</p>
      {!gate.enabled && (
        <p className={styles.reason} data-testid="not-executed-reason">
          未执行依据：{gate.prompt ?? '条件未满足'}
        </p>
      )}
    </div>
  )
}

function PositionDetails({ position }: { position: PositionSuccess }) {
  const exact = position.exactPosition
  const presented =
    exact.presentedMediaTimeSeconds === null
      ? '未读取'
      : `${exact.presentedMediaTimeSeconds} s / ${exact.presentedMediaTimeMs} ms`
  return (
    <dl className={styles.meta}>
      <div>
        <dt>当前帧</dt>
        <dd data-testid="frame-position">
          帧 #{position.frameIndex} · PTS {position.framePts}（原 {position.originalPts}）· 时基{' '}
          {position.timeBase.num}/{position.timeBase.den} · 区间 [{position.displayIntervalMs[0]},{' '}
          {position.displayIntervalMs[1]}) ms
        </dd>
      </div>
      <div>
        <dt>附件标签</dt>
        <dd data-testid="attachment-label">{position.attachmentLabel}</dd>
      </div>
      <div>
        <dt>精确定位</dt>
        <dd data-testid="exact-position">
          请求 {exact.requestedSeconds ?? '—'} s / {exact.requestedMs ?? '—'} ms；回读 {exact.readbackSeconds}{' '}
          s / {exact.readbackMs} ms；呈现 {presented}；烧录帧 {position.burnedLabel}；契约 {position.contract}
        </dd>
      </div>
      {position.warnings.length > 0 && (
        <div>
          <dt>提示</dt>
          <dd data-testid="position-warning">{position.warnings.join('；')}</dd>
        </div>
      )}
    </dl>
  )
}

function ObservedDisplayNotice({ observed }: { observed: ObservedDisplay }) {
  return (
    <p className={styles.hint} data-testid="observed-display" data-source={observed.source ?? 'unknown'}>
      所见标记（{observationSourceLabel(observed.source)}）：{observed.versionMarker}#{observed.frameLabel}
    </p>
  )
}

function AttachButton({ enabled, onAttach }: { enabled: boolean; onAttach: () => void }) {
  return (
    <button
      type="button"
      className={styles.primaryButton}
      data-testid="attach-button"
      onClick={onAttach}
      disabled={!enabled}
    >
      附上当前帧
    </button>
  )
}

function FrameTimeline({ session }: { session: PlayerSession }) {
  return (
    <>
      <PlaybackControls session={session} />
      <section className={styles.attach} aria-label="定位结果与附图">
        <FrameStatus gate={session.gate} />
        <AttachButton enabled={session.gate.enabled} onAttach={session.handleAttach} />
      </section>
    </>
  )
}

export function PlayerSessionView({ version, selection, config, onAttach }: PlayerSessionViewProps) {
  const session = usePlayerSession(version, selection, config, onAttach)
  return (
    <WorkspaceLayout
      variant="timeline"
      label="画面观测"
      player={<PlayerVideo version={version} session={session} />}
      timeline={<FrameTimeline session={session} />}
      tools={{
        label: '版本与定位',
        placement: 'after',
        children: (
          <div className={styles.details}>
            <CurrentVersionSummary selection={selection} />
            {session.position?.ok === true && <PositionDetails position={session.position} />}
            {session.observed !== null && <ObservedDisplayNotice observed={session.observed} />}
            <VersionMarkers versions={config.versions} />
          </div>
        ),
      }}
    >
      <ObservationBanner version={version} config={config} />
    </WorkspaceLayout>
  )
}
