'use client'

import type { RefObject } from 'react'
import {
  studioSourceVideoUrl,
  type StudioDisplay,
  type StudioProbe,
  type StudioReadinessResponse,
} from '../../../../../../lib/frame-studio-api.ts'
import {
  formatRationalTime,
  savedSecondsOfPoint,
  screenshotDimensions,
  type FrameMapping,
  type FrameMediaTime,
} from '../../../../../../lib/frame-studio-rational.ts'
import { FrameViewport, type FrameControls } from './FrameViewport.tsx'
import styles from './frame-studio.module.css'
import type { FrameProofState, SourceSelection } from './frame-studio-workspace-model.ts'

export type PlayerPanelProps = FrameControls & {
  children?: React.ReactNode
  canWrite: boolean
  selectedSource: SourceSelection | null
  base: string
  videoRef: RefObject<HTMLVideoElement | null>
  sourceKindLabel: string
  readiness: StudioReadinessResponse | null
  display: StudioDisplay | null
  pointInput: string
  onPointInput: (value: string) => void
  onLocate: () => void
  point: FrameMediaTime | null
  mappingError: string
  proof: FrameProofState
  callbackSupported: boolean
  videoError: string
  onAttachCurrent: () => void
  attachDisabledReason: string
}

type VideoBoxProps = Pick<PlayerPanelProps, 'selectedSource' | 'base' | 'videoRef'>

function PlayerVideoBox({ selectedSource, base, videoRef }: VideoBoxProps) {
  const videoSrc = selectedSource ? studioSourceVideoUrl(base, selectedSource.versionId) : undefined
  return (
    <div className={styles.videoBox}>
      {videoSrc ? (
        <video
          key={videoSrc}
          data-testid="studio-player"
          ref={videoRef}
          className={styles.video}
          src={videoSrc}
          muted
          playsInline
          preload="auto"
          controls
        />
      ) : (
        <div className={styles.videoPlaceholder} data-testid="studio-player-placeholder">
          <svg
            aria-hidden="true"
            width="64"
            height="48"
            viewBox="0 0 64 48"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <rect x="3" y="4" width="58" height="40" rx="6" />
            <path d="M27 16v16l13-8z" strokeLinejoin="round" />
          </svg>
          选择项目视频或上传新片源，即可预览画面
        </div>
      )}
    </div>
  )
}

function VideoInfo({ selectedSource, sourceKindLabel, videoError }: PlayerPanelProps) {
  return (
    <>
      <p className={styles.mono} data-testid="studio-player-source">
        {selectedSource ? `${selectedSource.fileName} · ${sourceKindLabel}` : '未选择视频版本'}
      </p>
      {videoError ? (
        <p className={styles.errorText} role="alert" data-testid="studio-video-error">
          {videoError}
        </p>
      ) : null}
    </>
  )
}

function FramePosition({
  point,
  mapping,
  sourceFirstPts,
}: {
  point: FrameMediaTime
  mapping: FrameMapping
  sourceFirstPts: number
}) {
  return (
    <dl className={styles.meta} data-testid="studio-frame-position" data-frame-index={mapping.frameIndex}>
      <div>
        <dt>请求点（展示时钟 / 原始源 PTS）</dt>
        <dd className={styles.mono} data-testid="studio-request-point" data-pts={point.pts}>
          {formatRationalTime(point, sourceFirstPts)} · 保存 {savedSecondsOfPoint(point, sourceFirstPts)} 秒
        </dd>
      </div>
      <div>
        <dt>命中的映射帧（绝对源 PTS 区间）</dt>
        <dd className={styles.mono} data-testid="studio-frame-mapping" data-mapping-version={mapping.version}>
          {mapping.version} · 帧 {mapping.frameIndex} · [{mapping.frameStartPts}, {mapping.frameEndPts}) ·
          时基 {mapping.timeBaseNumerator}/{mapping.timeBaseDenominator}
        </dd>
      </div>
    </dl>
  )
}

type LocateControlsProps = PlayerPanelProps

function sourceFirstPtsOf(probe: StudioProbe | null, mapping: FrameMapping): number {
  return probe?.firstPts ?? mapping.sourceFirstPts ?? 0
}

function PositionDetails(props: LocateControlsProps) {
  const { point, mapping, probe, display } = props
  if (!point || !mapping) return null
  return (
    <details className={styles.position}>
      <summary>定位详情</summary>
      <FramePosition point={point} mapping={mapping} sourceFirstPts={sourceFirstPtsOf(probe, mapping)} />
      <p className={styles.note}>
        requestVideoFrameCallback：{props.callbackSupported ? '可用' : '不可用'} · 最近报告 mediaTime=
        {props.observation ? String(props.observation.mediaTime) : '未报告'}
        {props.observation?.presentedFrames !== undefined
          ? ` · presentedFrames=${props.observation.presentedFrames}`
          : ''}
      </p>
      {display ? <ScreenshotSpec display={display} /> : null}
    </details>
  )
}

function LocateControls(props: LocateControlsProps) {
  const { probe, display, pointInput, onPointInput, onLocate, busy, mappingError, proof } = props
  const disabled = !pointInput || busy || probe === null || !display || mappingError.length > 0
  return (
    <div className={styles.locateBox}>
      <label className={styles.field}>
        <span>指定时间（秒）</span>
        <input
          data-testid="studio-point-seconds"
          type="text"
          inputMode="decimal"
          placeholder="输入秒数定位"
          value={pointInput}
          onChange={(event) => onPointInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && !disabled) onLocate()
          }}
          disabled={probe === null}
        />
      </label>
      <button
        type="button"
        className={styles.secondaryButton}
        data-testid="studio-locate"
        disabled={disabled}
        onClick={onLocate}
      >
        定位画面
      </button>
      {mappingError ? (
        <p className={styles.errorText} role="alert" data-testid="studio-mapping-error">
          {mappingError}
        </p>
      ) : null}
      <BrowserProofBox proof={proof} />
      {props.canWrite && (
        <AttachRow
          canAttach={attachAllowed(props)}
          onAttachCurrent={props.onAttachCurrent}
          attachDisabledReason={props.attachDisabledReason}
        />
      )}
      <PositionDetails {...props} />
    </div>
  )
}

function attachAllowed(props: LocateControlsProps): boolean {
  if (props.busy) return false
  if (!isLocatable(props.readiness)) return false
  if (props.proof?.ok !== true) return false
  return props.attachDisabledReason.length === 0
}

function isLocatable(readiness: StudioReadinessResponse | null): boolean {
  return readiness?.readiness.state === 'locatable'
}

function ProofMessage({ proof }: { proof: FrameProofState }) {
  return (
    <>
      {proof === null ? (
        <p className={styles.note}>等待核对画面，核对完成后可附图。</p>
      ) : proof.ok ? (
        <p className={styles.okText} data-testid="studio-browser-proof-message">
          画面已核对 · 实际 PTS {proof.actualPts}
        </p>
      ) : (
        <p className={styles.errorText} role="alert" data-testid="studio-browser-proof-message">
          {proof.message}
        </p>
      )}
    </>
  )
}

function BrowserProofBox({ proof }: { proof: FrameProofState }) {
  return (
    <div
      className={proof?.ok === false ? styles.errorBox : styles.proofBox}
      data-testid="studio-browser-proof"
      data-ok={proof === null ? 'pending' : proof.ok ? 'true' : 'false'}
      data-code={proof?.ok === false ? proof.code : ''}
      data-actual-pts={proof?.ok ? proof.actualPts : ''}
    >
      <ProofMessage proof={proof} />
    </div>
  )
}

function AttachRow({
  canAttach,
  onAttachCurrent,
  attachDisabledReason,
}: {
  canAttach: boolean
  onAttachCurrent: () => void
  attachDisabledReason: string
}) {
  return (
    <div className={styles.attachRow}>
      <button
        type="button"
        className={styles.primaryButton}
        data-testid="studio-attach-current"
        disabled={!canAttach}
        onClick={onAttachCurrent}
      >
        附上当前帧
      </button>
      {attachDisabledReason ? (
        <p className={styles.warning} data-testid="studio-attach-blocked">
          {attachDisabledReason}
        </p>
      ) : null}
    </div>
  )
}

function ScreenshotSpec({ display }: { display: StudioDisplay }) {
  const dims = screenshotDimensions(display.displayWidth, display.displayHeight, 0)
  return (
    <p className={styles.note} data-testid="studio-screenshot-spec">
      截图规格：{dims.width}×{dims.height} JPEG · 质量 88%
    </p>
  )
}

export function PlayerPanel(props: PlayerPanelProps) {
  return (
    <section className={styles.panel} data-testid="studio-player-panel">
      <div className={styles.panelHead}>
        <div>
          <h2>逐帧预览</h2>
          <p className={styles.note}>
            {props.canWrite ? '拖动时间轴或输入秒数定位，核对画面后附图。' : '拖动时间轴或输入秒数核对画面。'}
          </p>
        </div>
      </div>
      <div className={styles.playerGrid}>
        <div className={styles.videoBox}>
          <FrameViewport
            key={props.selectedSource?.versionId}
            probe={props.probe}
            mapping={props.mapping}
            busy={props.busy}
            observation={props.observation}
            onFrame={props.onFrame}
          >
            <PlayerVideoBox
              selectedSource={props.selectedSource}
              base={props.base}
              videoRef={props.videoRef}
            />
          </FrameViewport>
          <VideoInfo {...props} />
        </div>
        <LocateControls {...props} />
        {props.children}
      </div>
    </section>
  )
}
