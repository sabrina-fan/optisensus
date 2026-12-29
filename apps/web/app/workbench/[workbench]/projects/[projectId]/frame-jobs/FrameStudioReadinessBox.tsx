'use client'

import type {
  StudioClientError,
  StudioDisplay,
  StudioProbe,
  StudioReadinessResponse,
  StudioReadinessView,
  StudioSource,
} from '../../../../../../lib/frame-studio-api.ts'
import styles from './frame-studio.module.css'
import { errorText, type SourceSelection } from './frame-studio-workspace-model.ts'

export type ReadinessBoxProps = {
  view: StudioReadinessView | null
  probe: StudioProbe | null
  display: StudioDisplay | null
  source: StudioSource | undefined
  readiness: StudioReadinessResponse | null
  readinessError: StudioClientError | null
  selectedSource: SourceSelection | null
  sourceKindLabel: string
}

const READINESS_STATE_LABELS: Readonly<Record<string, string>> = {
  uploading: '上传中',
  confirming: '确认中',
  locatable: '可定位',
}

function readinessStateText(view: StudioReadinessView | null): string {
  if (view === null) return '尚未核对'
  return READINESS_STATE_LABELS[view.state] ?? '失败'
}

function ReadinessHeader({ view, readinessError }: Pick<ReadinessBoxProps, 'view' | 'readinessError'>) {
  return (
    <>
      <div className={styles.readinessHead}>
        <strong>
          视频状态：
          <span data-testid="studio-readiness-state">{readinessStateText(view)}</span>
        </strong>
        {view?.reason ? <code data-testid="studio-readiness-reason">{view.reason}</code> : null}
      </div>
      {readinessError ? (
        <p className={styles.errorText} role="alert" data-testid="studio-readiness-error">
          {errorText(readinessError)}
        </p>
      ) : null}
      {view ? (
        <p className={styles.note} data-testid="studio-readiness-message">
          {view.message}
        </p>
      ) : null}
      {view?.upload ? (
        <p className={styles.mono} data-testid="studio-readiness-upload">
          上传片段 {view.upload.uploadedPartCount}/{view.upload.partCount} · 会话 {view.upload.status}
        </p>
      ) : null}
    </>
  )
}

function ReadinessSourceMeta({
  source,
  selectedSource,
  sourceKindLabel,
}: Pick<ReadinessBoxProps, 'source' | 'selectedSource' | 'sourceKindLabel'>) {
  if (source) {
    return (
      <dl className={styles.meta} data-testid="studio-source-meta">
        <div>
          <dt>所看版本</dt>
          <dd
            data-testid="studio-source-version"
            data-version-id={source.versionId}
            data-file-name={source.fileName}
          >
            {source.versionId} · {source.fileName} · {sourceKindLabel}
          </dd>
        </div>
        <div>
          <dt>对象摘要 / 大小</dt>
          <dd className={styles.mono} data-testid="studio-source-digest">
            {source.sha256} · {source.byteSize} 字节 · {source.contentType}
          </dd>
        </div>
      </dl>
    )
  }
  if (selectedSource) {
    return (
      <p className={styles.mono} data-testid="studio-source-selection">
        已选版本 {selectedSource.versionId} · {selectedSource.fileName} · {selectedSource.sha256}
      </p>
    )
  }
  return null
}

function ReadinessProbeMeta({
  probe,
  display,
  mapping,
}: {
  probe: StudioProbe | null
  display: StudioDisplay | null
  mapping: StudioReadinessResponse['mapping']
}) {
  return (
    <>
      {probe ? (
        <dl className={styles.meta} data-testid="studio-probe-meta">
          <div>
            <dt>视频轨与探测</dt>
            <dd data-testid="studio-probe-detail">
              {probe.width}×{probe.height} · 旋转 {probe.rotation}° · {probe.videoCodec} · 时基{' '}
              {probe.timeBaseNumerator}/{probe.timeBaseDenominator} · 首 PTS {probe.firstPts} · 时长{' '}
              {probe.durationPts} ticks · {probe.frameRateNumerator}/{probe.frameRateDenominator} fps ·
              末帧确认 {probe.endConfirmed ? '是' : '否'}
            </dd>
          </div>
        </dl>
      ) : null}
      {display ? (
        <p className={styles.mono} data-testid="studio-display-meta">
          展示尺寸 {display.displayWidth}×{display.displayHeight} · 旋转 {display.rotation}° · 截图{' '}
          {display.screenshotWidth}×{display.screenshotHeight}（长边最多 1280）
        </p>
      ) : null}
      {mapping ? (
        <p className={styles.mono} data-testid="studio-readiness-mapping">
          服务端确认映射 {mapping.version} · 帧 {mapping.frameIndex} · [{mapping.frameStartPts},{' '}
          {mapping.frameEndPts})
        </p>
      ) : null}
    </>
  )
}

function versionIdOf(source: StudioSource | undefined, selected: SourceSelection | null) {
  return source?.versionId ?? selected?.versionId ?? ''
}

export function ReadinessBox({
  view,
  probe,
  display,
  source,
  readiness,
  readinessError,
  selectedSource,
  sourceKindLabel,
}: ReadinessBoxProps) {
  return (
    <div
      className={styles.readinessBox}
      data-testid="studio-readiness"
      data-state={view?.state ?? 'none'}
      data-reason={view?.reason ?? ''}
      data-version-id={versionIdOf(source, selectedSource)}
    >
      <ReadinessHeader view={view} readinessError={readinessError} />
      {selectedSource ? (
        <details>
          <summary>版本与视频参数</summary>
          <ReadinessSourceMeta
            source={source}
            selectedSource={selectedSource}
            sourceKindLabel={sourceKindLabel}
          />
          <ReadinessProbeMeta probe={probe} display={display} mapping={readiness?.mapping} />
        </details>
      ) : null}
    </div>
  )
}
