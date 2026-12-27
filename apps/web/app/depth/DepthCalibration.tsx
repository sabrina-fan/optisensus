'use client'
import { useLayoutEffect, useEffect, useState, useRef } from 'react'
import { defaultDraft, type DepthFormDraft } from './depth-job-model.ts'
import { calibrationOf, type Marks, type Point } from './depth-calibration.ts'
import { profiles, currentVersion, loadOriginal, type DepthSource, type Original } from './depth-source.ts'
import { DepthPicture } from './DepthPicture.tsx'
import styles from './DepthCalibration.module.css'

type Props = {
  source: DepthSource
  disabled: boolean
  trigger: 'canvas' | 'remake'
  onSubmit: (draft: DepthFormDraft) => void
}
type Profile = Awaited<ReturnType<typeof profiles>>[number]
function usePreparation(source: DepthSource) {
  const [choices, setChoices] = useState<Profile[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [original, setOriginal] = useState<Original>()
  const abort = useRef<AbortController | null>(null)
  useEffect(() => {
    let live = true
    profiles(source.workspaceId)
      .then(
        (rows) => {
          if (!live) return
          setChoices(rows)
          if (!rows.length) setError('暂无可用的 MediaKit 深度档案，请联系管理员')
        },
        () => {
          if (live) setError('档案读取失败，请重新打开校准')
        },
      )
      .finally(() => {
        if (live) setLoading(false)
      })
    return () => {
      live = false
      abort.current?.abort()
    }
  }, [source.workspaceId])
  async function load(file?: File) {
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    setLoading(true)
    setError('')
    setOriginal(undefined)
    try {
      setOriginal(await loadOriginal(source, controller.signal, file))
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : '原片加载失败')
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }
  return { choices, error, loading, original, load }
}

export function DepthCalibration(props: Props) {
  const { choices, error, loading, original, load } = usePreparation(props.source)
  const [key, select] = useState('')
  const profile = choices.find((c) => c.profileKey === key)
  return (
    <section className={styles.kit}>
      <p>选择档案后载入当前版本（最多 64 MiB）。也可核验本机原片，无需上传。两种方式都可能生成预览。</p>
      <fieldset disabled={props.disabled || loading}>
        <label>
          深度档案
          <select value={key} onChange={(e) => select(e.target.value)}>
            <option value="">请选择授权档案</option>
            {choices.map((c) => (
              <option key={c.profileKey} value={c.profileKey}>
                {c.displayName} · {c.modelId} v{c.configVersion}
              </option>
            ))}
          </select>
        </label>
        <button type="button" disabled={!profile} onClick={() => void load()}>
          载入原片
        </button>
        <label>
          核验本机原片
          <input
            className={styles.local}
            type="file"
            accept="video/*"
            disabled={!profile}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void load(file)
            }}
          />
        </label>
      </fieldset>
      {loading && <p role="status">读取中…</p>}
      {error && <p role="alert">{error}</p>}
      {original && profile && (
        <CalibrationEditor {...props} key={key} original={original} profile={profile} />
      )}
    </section>
  )
}

type EditorProps = Props & { original: Original; profile: Profile }
function useMarks() {
  const [marks, setMarks] = useState<Marks[]>([])
  const [cuts, setCuts] = useState<number[]>([])
  const [frame, setFrame] = useState(0)
  const [near, setNear] = useState(true)
  const current = marks.find((m) => m.frame === frame)
  function jump(next: number) {
    setFrame(next)
    setNear(!marks.find((m) => m.frame === next)?.near)
  }
  function remove() {
    setMarks(marks.filter((m) => m.frame !== frame))
    setNear(true)
  }
  function mark(point: Point) {
    const entry = { ...current, frame, [near ? 'near' : 'far']: point }
    setMarks([...marks.filter((m) => m.frame !== frame), entry].sort((a, b) => a.frame - b.frame))
    setNear(!near)
  }
  function cut() {
    setCuts(cuts.includes(frame) ? cuts.filter((c) => c !== frame) : [...cuts, frame].sort((a, b) => a - b))
  }
  return { frame, marks, cuts, current, near, setNear, mark, jump, remove, cut }
}

type Controls = ReturnType<typeof useMarks>
function Timeline({ state, last }: { state: Controls; last: number }) {
  const { frame, jump } = state
  return (
    <fieldset>
      <input
        className={styles.scrub}
        aria-label="拖动定位"
        type="range"
        min={0}
        max={last}
        value={frame}
        onChange={(e) => jump(Number(e.target.value))}
      />
      <button type="button" disabled={!frame} onClick={() => jump(frame - 1)}>
        上一帧
      </button>
      <label>
        工作帧号
        <input
          type="number"
          min={0}
          max={last}
          value={frame}
          onChange={(e) => {
            const value = Number(e.target.value)
            if (Number.isInteger(value) && value >= 0 && value <= last) jump(value)
          }}
        />
      </label>
      <button type="button" disabled={frame === last} onClick={() => jump(frame + 1)}>
        下一帧
      </button>
      <span>
        第 {frame} / {last} 帧 · {(frame / 30).toFixed(3)} 秒
      </span>
    </fieldset>
  )
}

function MarkerTools({ state, ready }: { state: Controls; ready: boolean }) {
  const { current, near, setNear, frame, cuts } = state
  return (
    <>
      <fieldset disabled={!ready}>
        <button type="button" aria-pressed={near} onClick={() => setNear(true)}>
          近景 {current?.near?.join(', ')}
        </button>
        <button type="button" aria-pressed={!near} onClick={() => setNear(false)}>
          远景 {current?.far?.join(', ')}
        </button>
        <button type="button" disabled={!current} onClick={state.remove}>
          清除此帧
        </button>
        <button type="button" disabled={!frame} onClick={state.cut}>
          {cuts.includes(frame) ? '移除切点' : '添加切点'}
        </button>
      </fieldset>
      <fieldset>
        <span>校准帧</span>
        {state.marks.map((m) => (
          <button key={m.frame} type="button" onClick={() => state.jump(m.frame)}>
            {m.frame} · {m.near && m.far && String(m.near) !== String(m.far) ? '已标记' : '待补全'}
          </button>
        ))}
      </fieldset>
      <fieldset>
        <span>分镜切点（可选）</span>
        {cuts.length
          ? cuts.map((n) => (
              <button key={n} type="button" onClick={() => state.jump(n)}>
                {n}
              </button>
            ))
          : '自动检测'}
      </fieldset>
    </>
  )
}

function CalibrationEditor(props: EditorProps) {
  const state = useMarks()
  const [ready, setReady] = useState<number | null>(null)
  const { original, disabled } = props
  const c = original.clock
  const active = ready === state.frame
  return (
    <>
      <p>
        {c.rotation ? '按原片编码方向选点，画面与播放器显示方向不同。' : ''}原片 {c.sourceWidth} ×{' '}
        {c.sourceHeight} → 工作片 {c.width} × {c.height}（长边最多 1440，向下取偶）。从 0 起每秒 30 帧。
        {original.timing.index
          ? '按原片呈现时间表定位工作帧。'
          : '按原片时基预览，最终帧由服务端按原片时间戳确定。'}
      </p>
      <p>
        {c.frames === 1
          ? '单帧工作片只需在 0 号帧选择一个近远点对。'
          : '至少选择两个不同帧；录入更多帧时会核对方向是否一致。'}
        依次点选近景主体、远景背景，两点不能重合。切点标记新镜头首帧。
      </p>
      <DepthPicture
        original={original}
        frame={state.frame}
        marks={state.current}
        disabled={disabled || !active}
        mark={state.mark}
        onReady={setReady}
      />
      <Timeline state={state} last={c.frames - 1} />
      <MarkerTools state={state} ready={active && !disabled} />
      <Submit {...props} state={state} disabled={!active || disabled} />
    </>
  )
}

async function stillAuthorized(source: DepthSource, original: Original, profile: Profile) {
  const asset = await currentVersion(source)
  if (asset.sha256 !== original.digest) return false
  const choices = await profiles(source.workspaceId)
  return choices.some(
    (c) =>
      c.profileKey === profile.profileKey &&
      c.modelId === profile.modelId &&
      c.configVersion === profile.configVersion,
  )
}

function Submit({
  source,
  original,
  profile,
  trigger,
  disabled,
  onSubmit,
  state,
}: EditorProps & { state: Controls }) {
  const value = calibrationOf(state.marks, state.cuts, original.clock.frames)
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const identity = JSON.stringify([value, profile.profileKey, profile.modelId, profile.configVersion])
  const retry = useRef({ identity: '', key: '' })
  const pending = useRef<AbortController | null>(null)
  useLayoutEffect(() => () => pending.current?.abort(), [identity, disabled])
  async function send() {
    if (!value || disabled || checking) return
    const attempt = new AbortController()
    pending.current = attempt
    setChecking(true)
    setError('')
    try {
      const valid = await stillAuthorized(source, original, profile)
      if (attempt.signal.aborted) return
      if (!valid) {
        setError('素材或档案已变化，请重新打开校准')
        return
      }
      if (retry.current.identity !== identity)
        retry.current = { identity, key: 'depth-' + crypto.randomUUID() }
      onSubmit({
        ...defaultDraft(trigger, original.clock.frames),
        profileKey: profile.profileKey,
        expectedModel: { modelId: profile.modelId, configVersion: profile.configVersion },
        frameCount: String(original.clock.frames),
        parameters: JSON.stringify({ videoDepth: value }),
        idempotencyKey: retry.current.key,
      })
    } catch {
      if (!attempt.signal.aborted) setError('无法核验授权和版本，请刷新后重试')
    } finally {
      setChecking(false)
    }
  }
  return (
    <>
      <p>将提交整片 {original.clock.frames} 帧，使用模型额度。服务端按 30 fps 计算实际帧数。</p>
      {error && <p role="alert">{error}</p>}
      <button
        className={styles.send}
        type="button"
        disabled={disabled || !value || checking}
        onClick={() => void send()}
      >
        提交逐帧深度任务
      </button>
    </>
  )
}
