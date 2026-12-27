import { useState, useEffect } from 'react'
import { asRecord } from '../../../lib/identity-client.ts'
import { mediaId, positive } from '../../../lib/hypit-media.ts'
import { loadFile } from './hypit-file.ts'
import type { HypitScope } from './HypitApproval.tsx'
import type { Data } from './use-media-chat.ts'
import styles from './Hypit.module.css'

type Props = { scope: HypitScope; id: string; pages: number; video: boolean }
type FileView = { url: string; frames: string[] }
function useFile({ id, scope, video }: Props, page: number) {
  const [view, set] = useState<FileView>()
  const [error, fail] = useState('')
  const {
    workspaceId,
    canvas: { id: canvasId },
    grant: { id: grantId },
    profileKey,
  } = scope
  useEffect(() => {
    const controller = new AbortController()
    let url = ''
    void loadFile({ workspaceId, canvasId, grantId, profileKey }, id, page, video, controller.signal)
      .then(({ frames, blob }) => {
        if (!controller.signal.aborted) {
          url = URL.createObjectURL(blob)
          set({ url, frames })
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        const denied = err instanceof Error && ['401', '403', '404', '409'].includes(err.message)
        fail(denied ? '授权、版本或结果已失效，请重新核对。' : '取回失败或文件校验不通过，请重新查询。')
      })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [workspaceId, canvasId, grantId, profileKey, id, page, video])
  return { view, error }
}
function FilePage(props: Props & { page: number }) {
  const { view, error } = useFile(props, props.page)
  if (error) return <p role="alert">{error}</p>
  if (!view) return <p role="status">正在核对文件…</p>
  return (
    <>
      {props.video ? (
        <video controls src={view.url} aria-label="剪段预览" />
      ) : (
        <img src={view.url} alt={'宫格第 ' + props.page + ' 页'} />
      )}
      {view.frames.length > 0 && (
        <ol aria-label="源帧与相对时间">
          {view.frames.map((label, i) => (
            <li key={i}>{label}</li>
          ))}
        </ol>
      )}
      <a href={view.url} download={props.video ? 'clip.mp4' : 'tiles-' + props.page + '.jpg'}>
        下载{props.video ? ' MP4' : '本页 JPEG'}
      </a>
    </>
  )
}
function Viewer(props: Props) {
  const [page, show] = useState(0)
  if (!page)
    return (
      <button data-testid="hypit-open" onClick={() => show(1)}>
        取回{props.video ? '片段' : '宫格'}
      </button>
    )
  return (
    <div className={styles.card} data-testid="hypit-file">
      <div className={styles.actions}>
        {!props.video && (
          <>
            <button data-testid="hypit-prev" disabled={page <= 1} onClick={() => show(page - 1)}>
              上一页
            </button>
            <span>
              第 {page} / {props.pages} 页
            </span>
            <button data-testid="hypit-next" disabled={page >= props.pages} onClick={() => show(page + 1)}>
              下一页
            </button>
          </>
        )}
        <button onClick={() => show(0)}>关闭预览</button>
      </div>
      <FilePage {...props} key={page} page={page} />
    </div>
  )
}
function summary(data: Data | undefined, video: boolean) {
  if (!data) return
  if (video) {
    const { durationPts, timeBaseNumerator: n, timeBaseDenominator: d } = data
    if (!positive(durationPts) || !positive(n) || !positive(d)) return
    return '实际时长 ' + ((durationPts * n) / d).toFixed(3) + ' 秒'
  }
  if (!positive(data.frameCount, 200) || typeof data.truncated !== 'boolean') return
  return data.frameCount + ' 帧' + (data.truncated ? ' · 已达采样上限，仅展示部分画面' : '')
}
export function HypitResult({ scope, result }: { scope: HypitScope; result: Data }) {
  const { action, jobId, nodeId, maxJobs, completedJobs, pageCount } = result
  const video = action === 'cut'
  const description = summary(asRecord(result.data), video)
  if (result.status !== 'succeeded') return <p role="alert">操作未完成，请核对可用授权、费用和运行条件。</p>
  if (!allowed(scope, action, nodeId)) return <p role="alert">请核对视频授权并保存画布。</p>
  if (
    !description ||
    !mediaId(jobId) ||
    !positive(pageCount, video ? 1 : 200) ||
    !positive(maxJobs, 400) ||
    !positive(completedJobs, maxJobs)
  )
    return <p role="alert">结果回执不完整，已停止取回。</p>
  return (
    <div className={styles.card}>
      <strong>
        {video ? '视频剪段' : '视频宫格'} · {description}
      </strong>
      <span>
        完成 {completedJobs} / 最多 {maxJobs} 笔作业 · {pageCount} 页
      </span>
      <Viewer scope={scope} id={jobId} key={jobId} video={video} pages={pageCount} />
    </div>
  )
}
function allowed(scope: HypitScope, action: unknown, nodeId: unknown) {
  return (
    scope.canWrite &&
    scope.grant.allowedTools.includes('hypit_media_' + String(action)) &&
    scope.grant.allowedNodeIds.includes(String(nodeId))
  )
}
