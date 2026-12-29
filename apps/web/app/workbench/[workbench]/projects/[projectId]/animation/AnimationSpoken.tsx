import { useEffect, useRef, useState } from 'react'
import {
  confirmSpoken,
  prepareSpoken,
  spokenProject,
  type SpokenProject,
  type SpokenReview,
  type SpokenSource,
} from '../../../../../../lib/animation-spoken.ts'
import {
  pauseCutReasonLabel,
  pauseTrimSummaryLabel,
  secondsLabel,
} from '../../../../../../lib/editor-model.ts'
import type { EditorPauseTrimAnalysisView } from '../../../../../../lib/editor-types.ts'
import { cyProjectLink } from '../../../../cy-start/cy-links.ts'
import { SpokenPreview } from './SpokenPreview.tsx'
import styles from './animation.module.css'
import toolStyles from './animation-tools.module.css'

type Props = SpokenProject & { canWrite: boolean }

function useSources(project: Props) {
  const { workspaceId, projectId } = project
  const [sources, setSources] = useState<SpokenSource[]>([])
  const [index, setIndex] = useState(0)
  const [hint, setHint] = useState('')
  const [error, setError] = useState('')
  const [epoch, reload] = useState(0)
  const source = sources[index]
  useEffect(() => {
    let live = true
    spokenProject({ workspaceId, projectId })
      .then((result) => {
        if (!live) return
        setSources(result.sources ?? [])
        setHint(result.hint ?? '')
      })
      .catch(() => {
        if (live) setError('口播原片加载失败，请重新核对。')
      })
    return () => {
      live = false
    }
  }, [workspaceId, projectId, epoch])

  function reset() {
    setSources([])
    setIndex(0)
    setError('')
    setHint('')
    reload((n) => n + 1)
  }
  return { source, sources, hint, index, error, reset, setSources, setIndex, setError }
}

function useSpoken(project: Props) {
  const data = useSources(project)
  const { source, setError, setSources, setIndex } = data
  const [trim, setTrim] = useState(false)
  const [review, setReview] = useState<SpokenReview | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const run = async (ids?: string[]) => {
    if (!source || lock.current || !project.canWrite) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      if (ids?.length && review?.analysis) {
        const saved = await confirmSpoken(project, source, review.analysis, ids)
        setSources([saved])
        setIndex(0)
        setReview(null)
      } else {
        setReview(await prepareSpoken(project, source, trim))
      }
    } catch (cause) {
      setReview(null)
      setSources([])
      setError(cause instanceof Error ? cause.message : '核对失败，请刷新。')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  const refresh = () => {
    setReview(null)
    setTrim(false)
    data.reset()
  }
  return {
    ...data,
    trim,
    review,
    busy,
    run,
    refresh,
    toggle: (value: boolean) => {
      setReview(null)
      setTrim(value)
    },
    select: (value: number) => {
      setReview(null)
      setTrim(false)
      setIndex(value)
    },
  }
}

function Suggestions({
  analysis,
  disabled,
  onSave,
}: {
  analysis: EditorPauseTrimAnalysisView
  disabled: boolean
  onSave: (ids: string[]) => void
}) {
  const [ids, select] = useState<string[]>([])
  if (!analysis.cutPoints.length) return <p className={styles.note}>未发现可收紧的长气口，保留原片。</p>
  return (
    <>
      <div className={toolStyles.spokenCuts}>
        {analysis.cutPoints.map((c) => {
          const blocked = c.status !== 'pending' || c.reasons.length > 0
          return (
            <label key={c.id} className={toolStyles.spokenCheck}>
              <input
                type="checkbox"
                disabled={disabled || blocked}
                checked={ids.includes(c.id)}
                onChange={(event) =>
                  select(event.target.checked ? [...ids, c.id] : ids.filter((id) => id !== c.id))
                }
              />
              {secondsLabel(c.cutStartMs / 1000)} – {secondsLabel(c.cutEndMs / 1000)}
              <small>
                {blocked
                  ? c.reasons.map(pauseCutReasonLabel).join('、') || '需复核'
                  : '缩短 ' + secondsLabel((c.cutEndMs - c.cutStartMs) / 1000)}
              </small>
            </label>
          )
        })}
      </div>
      <div className={styles.actions}>
        <button
          className="os-button os-button--primary"
          type="button"
          disabled={disabled || !ids.length}
          onClick={() => onSave(ids)}
        >
          确认剪点并保存修订
        </button>
        <span className={styles.hint}>仅应用勾选的区间</span>
      </div>
    </>
  )
}

function Draft({ state }: { state: ReturnType<typeof useSpoken> }) {
  const { source, sources, index, review } = state
  if (!source) return null
  const { active, video } = source
  return (
    <>
      <div className={styles.summaryRow}>
        {sources.length > 1 ? (
          <select
            aria-label="口播底稿"
            disabled={state.busy}
            value={index}
            onChange={(event) => state.select(Number(event.target.value))}
          >
            {sources.map(({ video: v }, i) => (
              <option key={v.videoId} value={i}>
                {v.fileName}
              </option>
            ))}
          </select>
        ) : (
          <strong>{video.fileName}</strong>
        )}
        <span>
          修订 {active.revision} · {active.summary.frameCount} 帧 ·{' '}
          {secondsLabel(active.summary.durationSeconds)}
        </span>
      </div>
      {review ? (
        <div className={toolStyles.spokenText} tabIndex={0} aria-label="口播底稿">
          {review.sentences.join('\n')}
        </div>
      ) : null}
    </>
  )
}

type SpokenState = ReturnType<typeof useSpoken>

function Controls({
  state,
  props,
  applied,
  disabled,
}: {
  state: SpokenState
  props: Props
  applied: boolean
  disabled: boolean
}) {
  const { busy } = state
  return (
    <div className={styles.actions}>
      <label className={toolStyles.spokenCheck}>
        <input
          type="checkbox"
          checked={applied || state.trim}
          disabled={disabled}
          onChange={(event) => state.toggle(event.target.checked)}
        />
        标记长气口
      </label>
      {!applied ? (
        <button
          type="button"
          disabled={disabled || Boolean(state.review)}
          className="os-button os-button--primary"
          onClick={() => void state.run()}
        >
          {busy ? '正在处理…' : state.review ? '已准备' : '准备口播'}
        </button>
      ) : null}
      <a
        className="os-button os-button--ghost"
        href={cyProjectLink(props.workspaceId, props.projectId, 'editor')}
      >
        {applied ? '查看工程预览' : '工程剪辑'} ↗
      </a>
    </div>
  )
}

function Review({ state, disabled }: { state: SpokenState; disabled: boolean }) {
  const { review, source } = state
  if (!source) return null
  const saved = source.active.summary.pauseTrim
  if (saved?.appliedCutCount)
    return (
      <p className={styles.note} role="status">
        {pauseTrimSummaryLabel(saved)}
      </p>
    )
  return (
    <>
      <p className={styles.note} role="status">
        {review?.analysis
          ? '已完成分析。确认前保留原片全长。'
          : state.trim
            ? '提交后使用语音分析，可能产生费用。确认前保留原片全长。'
            : '使用已有转写底稿，保留原片全长。'}
      </p>
      {review?.analysis ? (
        <Suggestions
          key={review.analysis.analysisId}
          analysis={review.analysis}
          disabled={disabled}
          onSave={(ids) => void state.run(ids)}
        />
      ) : null}
    </>
  )
}

function SpokenStatus({ state, canWrite }: { state: SpokenState; canWrite: boolean }) {
  return (
    <>
      {state.hint ? (
        <p className={styles.note}>{!canWrite && !state.source ? '暂无口播底稿。' : state.hint}</p>
      ) : null}
      {state.error ? (
        <p className={styles.warning} role="alert">
          {state.error}
        </p>
      ) : null}
    </>
  )
}

export function AnimationSpoken(props: Props) {
  const state = useSpoken(props)
  const { source, busy } = state
  const applied = Boolean(source?.active.summary.pauseTrim?.appliedCutCount)
  const disabled = !props.canWrite || busy || !source || applied
  return (
    <section className={styles.panel} data-testid="spoken-panel" aria-label="口播原片" aria-busy={busy}>
      <div className={toolStyles.spokenHead}>
        <div>
          <h2>
            <a
              className={toolStyles.pairLink}
              href={cyProjectLink(props.workspaceId, props.projectId, 'script-pairing')}
            >
              口播原片与文案配对 ↗
            </a>
          </h2>
        </div>
        <nav className={styles.actions} aria-label="动画准备">
          <a
            className="os-button os-button--ghost"
            href={cyProjectLink(props.workspaceId, props.projectId, 'reference-proposals')}
          >
            参考片研究 ↗
          </a>
          <button
            type="button"
            className="os-button os-button--ghost"
            onClick={state.refresh}
            disabled={busy}
          >
            重新核对
          </button>
        </nav>
      </div>
      <Draft state={state} />
      <SpokenStatus state={state} canWrite={props.canWrite} />
      {(props.canWrite || source) && (
        <Controls state={state} props={props} applied={applied} disabled={disabled} />
      )}
      <Review state={state} disabled={disabled} />
      {source ? <SpokenPreview key={source.active.revision} active={source.active} project={props} /> : null}
    </section>
  )
}
