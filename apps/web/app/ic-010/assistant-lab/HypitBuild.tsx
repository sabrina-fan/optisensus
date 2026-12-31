import { useEffect, useState } from 'react'
import { Select, useChoices } from './MediaChoices.tsx'
import type { HypitScope } from './HypitApproval.tsx'
import type { Checked } from './hypit-check.ts'
import { labels, reason, type Draft, type Run } from './hypit-run.ts'
import { canStart, useHypitRun, type Context } from './use-hypit-run.ts'
import styles from './Hypit.module.css'

type State = ReturnType<typeof useHypitRun>
function Confirm({ draft: d, state, version }: { draft: Draft; state: State; version: number }) {
  const [expired, expire] = useState(Date.parse(d.expiresAt) <= Date.now())
  useEffect(() => {
    const timer = window.setTimeout(() => expire(true), Math.max(0, Date.parse(d.expiresAt) - Date.now()))
    return () => clearTimeout(timer)
  }, [d.expiresAt])
  const blocked = expired
    ? '预检已过期，请重新预检。'
    : version !== d.canvasVersion
      ? '画布已更新，请重新校验。'
      : reason(d.blockedCode)
  const disabled = expired || !canStart(d, version)
  return (
    <>
      <p>
        有效至 {new Date(d.expiresAt).toLocaleString('zh-CN')}
        。确认后将在隔离环境构建并发布到当前项目，费用按项目核价结算。
      </p>
      {disabled && <p role="alert">{blocked}</p>}
      <button
        type="button"
        className={styles.primary}
        disabled={state.busy || disabled}
        onClick={() => state.submit(d)}
      >
        确认构建 MP4
      </button>
    </>
  )
}
function Progress({ run, state }: { run: Run; state: State }) {
  return (
    <>
      <p role="status">
        {labels[run.state]} · 执行 {run.attempt} 次 · 版本 {run.revision}
      </p>
      {run.state === 'failed' && <p role="alert">{reason(run.code)}</p>}
      {['queued', 'running', 'built'].includes(run.state) && (
        <button type="button" disabled={state.busy} onClick={() => state.cancel(run)}>
          取消构建
        </button>
      )}
      {state.downloading && (
        <button type="button" onClick={state.cancelDownload}>
          取消下载
        </button>
      )}
      {state.selection?.downloaded && <p role="status">文件校验通过，已请求下载 {run.output?.fileName}</p>}
      {run.output && !state.downloading && (
        <button
          type="button"
          className={styles.primary}
          disabled={state.busy}
          onClick={() => state.download(run)}
        >
          下载 MP4 · {run.output.bytes} 字节
        </button>
      )}
    </>
  )
}
function Detail({ state, version }: { state: State; version: number }) {
  if (!state.selection) return null
  const { draft: d, run } = state.selection
  return (
    <>
      <div className={styles.details}>
        <strong>
          {d.target} · 画布 v{d.canvasVersion}
        </strong>
        <span>
          {d.width} × {d.height} · {d.frameRate} 帧/秒 · {d.frameCount} 帧 · {d.durationSeconds} 秒
        </span>
        {run && <span>创建于 {new Date(run.createdAt).toLocaleString('zh-CN')}</span>}
      </div>
      {!run || run.state === 'prepared' ? (
        <Confirm key={d.draftId + d.expiresAt} draft={d} state={state} version={version} />
      ) : (
        <Progress run={run} state={state} />
      )}
      <button type="button" disabled={state.busy} onClick={() => state.refresh(d.draftId)}>
        刷新原单
      </button>
    </>
  )
}
function Runs(props: Context) {
  const state = useHypitRun(props)
  return (
    <>
      <div className={styles.actions}>
        {props.checked?.projectId === props.projectId && (
          <button type="button" className={styles.primary} disabled={state.busy} onClick={state.prepare}>
            预检构建
          </button>
        )}
        <button type="button" disabled={state.busy} onClick={state.recent}>
          最近构建
        </button>
      </div>
      {state.busy && <p role="status">{state.downloading ? '正在下载并校验成片…' : '正在核对…'}</p>}
      {state.error && <p role="alert">{state.error}</p>}
      {state.runs?.length === 0 && <p>暂无可访问的构建单。</p>}
      {state.runs?.map((run) => (
        <button
          type="button"
          key={run.draftId}
          disabled={state.busy}
          onClick={() => state.refresh(run.draftId)}
        >
          {run.target} · 画布 v{run.canvasVersion} · {labels[run.state]} ·{' '}
          {new Date(run.createdAt).toLocaleString('zh-CN')}
        </button>
      ))}
      <Detail state={state} version={props.version} />
    </>
  )
}
export function HypitBuild({ scope, checked }: { scope: HypitScope; checked: Checked | undefined }) {
  const { canvas, workspaceId, grant } = scope
  const { projects, error } = useChoices(workspaceId, undefined, {})
  const [projectId, select] = useState(checked?.projectId ?? '')
  const writable = projects.some((p) => p.id === projectId)
  const valid =
    checked?.expectedVersion === canvas.version &&
    Object.values(checked.images).every((id) => grant.allowedNodeIds.includes(id))
  return (
    <section data-testid="hypit-build" className={styles.card}>
      <h3>项目构建 · MP4</h3>
      <Select
        label="构建项目"
        testId="build-project"
        choices={projects}
        value={projectId}
        onChange={select}
      />
      {error && <p role="alert">{error}</p>}
      {checked && !valid && <p role="alert">画布或素材授权已变化，请重新校验。</p>}
      {writable && (
        <Runs
          key={projectId}
          projectId={projectId}
          workspaceId={workspaceId}
          canvasId={canvas.id}
          version={canvas.version}
          checked={valid ? checked : undefined}
        />
      )}
    </section>
  )
}
