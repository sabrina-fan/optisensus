'use client'

import { useState } from 'react'
import type { DepthJob, DepthJobResult, DepthTrajectory } from '../../lib/depth-types.ts'
import { useDepthVideo } from './use-depth-video.ts'
import styles from './DepthJobPanel.module.css'

function ResultSummary(props: { result: DepthJobResult }) {
  const { result } = props
  return (
    <dl className={styles.resultGrid} data-testid="depth-result-summary">
      <div>
        <dt>源帧数 / 帧间隔</dt>
        <dd data-testid="depth-result-timeline">
          {result.frameCount} 帧 · {result.frameIntervalMs} ms · 时长{' '}
          {result.frameCount * result.frameIntervalMs} ms
        </dd>
      </div>
      <div>
        <dt>深度尺寸</dt>
        <dd data-testid="depth-result-dimensions">
          {result.dimensions.width}×{result.dimensions.height}
        </dd>
      </div>
      <div>
        <dt>重排帧数</dt>
        <dd data-testid="depth-result-reordered">{result.reorderedFrames}</dd>
      </div>
      <div>
        <dt>分段与接缝</dt>
        <dd data-testid="depth-result-seam">
          {result.seam.segmentCount} 段 · {result.seam.boundaryCount} 接缝 · 重叠 {result.seam.overlapFrames}{' '}
          帧 · 融合 {result.seam.fusedFrames} 帧
        </dd>
      </div>
      <div>
        <dt>轨迹算法</dt>
        <dd className={styles.mono}>{result.trajectory.algorithm}</dd>
      </div>
      <div>
        <dt>完整轨迹</dt>
        <dd data-testid="depth-result-tracked">
          已跟踪 {result.trajectory.trackedFrames} / {result.trajectory.sourceFrameCount} 帧
        </dd>
      </div>
      <div>
        <dt>相机补偿</dt>
        <dd data-testid="depth-result-camera">{result.trajectory.cameraCompensated ? '已补偿' : '未补偿'}</dd>
      </div>
      <div>
        <dt>深度视频</dt>
        <dd data-testid="depth-result-video">
          {result.depthVideo.width}×{result.depthVideo.height} · {result.depthVideo.bytes} B · 时长{' '}
          {result.depthVideo.durationMs} ms
        </dd>
      </div>
    </dl>
  )
}

function TrajectoryTable(props: { trajectory: DepthTrajectory }) {
  return (
    <div className={styles.tableWrap}>
      <h5>轨迹关键帧</h5>
      <table className={styles.table} data-testid="depth-trajectory-table">
        <thead>
          <tr>
            <th>帧号</th>
            <th>dx</th>
            <th>dy</th>
            <th>权重</th>
            <th>角度</th>
          </tr>
        </thead>
        <tbody>
          {props.trajectory.keys.map((key) => (
            <tr
              key={key.frameIndex}
              data-testid="depth-trajectory-key"
              data-frame-index={String(key.frameIndex)}
              data-dx={String(key.dx)}
              data-dy={String(key.dy)}
              data-weight={String(key.weight)}
              data-angle={String(key.angle)}
            >
              <td>{key.frameIndex}</td>
              <td>{key.dx}</td>
              <td>{key.dy}</td>
              <td>{key.weight}</td>
              <td>{key.angle}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function VideoPreview({ url }: { url: string | undefined }) {
  const [unavailable, setUnavailable] = useState(false)
  return (
    <>
      <video
        className={styles.video}
        data-testid="depth-video-preview"
        aria-label="深度视频预览"
        data-ready={!unavailable}
        controls
        preload="metadata"
        src={url}
        hidden={unavailable}
        onError={() => setUnavailable(true)}
      />
      {unavailable && (
        <p role="status" className={styles.hint}>
          浏览器无法预览此视频，可下载后在本机播放。
        </p>
      )}
    </>
  )
}

function DepthVideoView(props: { workspaceId: string; workbench: string; projectId: string; job: DepthJob }) {
  const { workspaceId, workbench, projectId, job } = props
  const video = useDepthVideo(workspaceId, workbench, projectId, job)
  if (video.state === 'loading' || video.state === 'idle') {
    return (
      <p className={styles.muted} data-testid="depth-video-loading">
        正在加载深度视频…
      </p>
    )
  }
  if (video.state === 'error') {
    return (
      <p className={styles.errorText} data-testid="depth-video-error" data-code={video.code ?? ''}>
        {video.message}
      </p>
    )
  }
  return (
    <div
      className={styles.videoBlock}
      data-testid="depth-video-block"
      data-ready="true"
      data-file-name={video.fileName}
      data-frames={String(video.frames ?? '')}
      data-interval-ms={String(video.intervalMs ?? '')}
      data-sha256={video.sha256}
      data-bytes={String(video.bytes ?? '')}
    >
      <VideoPreview key={video.url} url={video.url} />
      <a
        className={styles.button}
        data-testid="depth-video-download"
        href={video.url}
        download={video.fileName}
      >
        下载深度视频
      </a>
      <details className={styles.diagnostics}>
        <summary>视频文件详情</summary>
        <p className={styles.mono} data-testid="depth-video-meta">
          {video.fileName} ·{video.frames} 帧 · {video.intervalMs} ms · {video.bytes} B · sha256{' '}
          {video.sha256}
        </p>
      </details>
    </div>
  )
}

export function DepthResultPanel(props: {
  workspaceId: string
  workbench: string
  projectId: string
  job: DepthJob
  result: DepthJobResult
}) {
  const { job, result } = props
  return (
    <section
      className={styles.resultBox}
      data-testid="depth-result"
      data-frame-count={String(result.frameCount)}
      data-frame-interval-ms={String(result.frameIntervalMs)}
      data-tracked-frames={String(result.trajectory.trackedFrames)}
      data-source-frame-count={String(result.trajectory.sourceFrameCount)}
      data-camera-compensated={String(result.trajectory.cameraCompensated)}
      data-reordered-frames={String(result.reorderedFrames)}
      data-segment-count={String(result.segmentCount)}
      data-algorithm={result.trajectory.algorithm}
      data-video-content-type={result.depthVideo.contentType}
      data-video-bytes={String(result.depthVideo.bytes)}
      data-video-sha256={result.depthVideo.sha256}
      data-video-duration-ms={String(result.depthVideo.durationMs)}
      data-video-frame-count={String(result.depthVideo.frameCount)}
    >
      <h4>完整深度轨迹与视频</h4>
      <DepthVideoView
        workspaceId={props.workspaceId}
        workbench={props.workbench}
        projectId={props.projectId}
        job={job}
      />
      <ResultSummary result={result} />
      <TrajectoryTable trajectory={result.trajectory} />
    </section>
  )
}
