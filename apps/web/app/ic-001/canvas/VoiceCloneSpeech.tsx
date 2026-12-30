import { useState, useEffect, useRef } from 'react'
import {
  AccessChanged,
  synthesisRequest,
  previewAudio,
  type Choices,
  type Selection,
  type Order,
} from '../../../lib/voice-clone-client.ts'
import { knownReceipt, lastOrder, orderOf, saveOrder } from '../../../lib/voice-clone-orders.ts'
import styles from './CanvasArchive.module.css'

type Props = { selection: Selection; profiles: Choices['synthesis']; denied: () => void }
type Result = Awaited<ReturnType<typeof synthesisRequest>>
function useSynthesis({ selection, denied }: Props) {
  const [saved, remember] = useState(() => lastOrder(selection))
  const [result, show] = useState<Result>()
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  async function send(order: Order, recover: boolean) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    wait(true)
    fail('')
    show(undefined)
    const id = recover ? knownReceipt(order) || undefined : undefined
    try {
      const receipt = await synthesisRequest(
        selection,
        recover ? 'recover' : 'synthesize',
        order,
        controller.signal,
        {
          previousId: id,
          beforeSend: () => {
            saveOrder(selection, order, id)
            remember(order)
          },
        },
      )
      if (controller.signal.aborted) return
      saveOrder(selection, order, receipt.id)
      show(receipt)
    } catch (e) {
      if (controller.signal.aborted) return
      if (e instanceof AccessChanged) denied()
      else fail('无法确认合成结果，请检查浏览器存储和网络，按原单找回。')
    } finally {
      active.current = null
      wait(false)
    }
  }
  return { saved, result, error, busy, send, selection, denied }
}

function Receipt({ result }: { result: Result }) {
  if (result.status === 'failed') return <p role="status">合成失败 · {result.id}</p>
  if (!result.audio) return <p role="status">合成中，请稍后找回原单。</p>
  return (
    <div role="status">
      <p>合成成功 · 费用待核</p>
      <p>合成单号 {result.id}</p>
      <p>音频版本 {result.audio.versionId}</p>
    </div>
  )
}

function useDraft(props: Props, original: Order | undefined) {
  const [text, edit] = useState(original?.text ?? '')
  const [rate, speed] = useState(String(original?.rate ?? 1))
  const [profile, select] = useState(original?.synthesisProfileKey ?? props.profiles[0]?.profileKey)
  return { text, edit, rate, speed, profile, select }
}

function Fields({
  draft,
  profiles,
  locked,
}: {
  draft: ReturnType<typeof useDraft>
  profiles: Choices['synthesis']
  locked: boolean
}) {
  const { text, edit, rate, speed, profile, select } = draft
  return (
    <>
      <label>
        合成档案
        <select
          className={styles.select}
          value={profile}
          disabled={locked}
          onChange={(e) => select(e.target.value)}
        >
          {profiles.map((p) => (
            <option key={p.profileKey} value={p.profileKey}>
              {p.displayName}
            </option>
          ))}
        </select>
      </label>
      <label>
        朗读文本
        <textarea
          rows={3}
          placeholder="输入要合成的文字，最多 2000 字"
          className={styles.input}
          value={text}
          disabled={locked}
          onChange={(e) => edit(e.target.value)}
        />
      </label>
      <label>
        语速（0.5–2 倍）
        <input
          type="number"
          min="0.5"
          max="2"
          step="0.1"
          className={styles.numberInput}
          disabled={locked}
          value={rate}
          onChange={(e) => speed(e.target.value)}
        />
      </label>
    </>
  )
}

function invalidOrder(order: Order) {
  return !order.text || Array.from(order.text).length > 2000 || !(order.rate >= 0.5 && order.rate <= 2)
}

export function VoiceCloneSpeech(props: Props) {
  const task = useSynthesis(props)
  const original = task.saved ?? undefined
  const draft = useDraft(props, original)
  const { profile, text, rate } = draft
  if (!profile || !props.profiles.some((p) => p.profileKey === profile))
    return <p>没有可用的百炼复刻合成档案，请检查授权。</p>
  const order = orderOf(props.selection, {
    synthesisProfileKey: profile,
    text: text.trim(),
    rate: Number(rate),
  })

  const pending = !!original && (!task.result || task.result.status === 'synthesizing')
  return (
    <>
      <Fields draft={draft} profiles={props.profiles} locked={task.busy || pending} />
      <Submit task={task} order={order} recovery={pending ? original : undefined} />
    </>
  )
}

function Feedback({
  task,
  same,
  text,
}: {
  task: ReturnType<typeof useSynthesis>
  same: boolean
  text: string
}) {
  const { busy, error, result } = task
  return (
    <>
      {busy && <p role="status">正在等待合成回执…</p>}
      {error && <p role="alert">{error}</p>}
      {same && result && <Receipt result={result} />}
      {same && result?.audio && task.saved && <Preview task={task} order={task.saved} result={result} />}
      {Array.from(text).length > 2000 && <p role="alert">朗读文本不能超过 2000 字。</p>}
    </>
  )
}
function Submit({
  task,
  order,
  recovery,
}: {
  task: ReturnType<typeof useSynthesis>
  order: Order
  recovery: Order | undefined
}) {
  const { busy, send } = task
  const same = order.idempotencyKey === task.saved?.idempotencyKey
  const prior = recovery ?? (!same && knownReceipt(order) !== null ? order : undefined)
  const blocked = prior ? false : same || invalidOrder(order)
  return (
    <>
      <Feedback task={task} same={same} text={order.text} />
      <button
        type="button"
        className={prior ? styles.button : styles.primaryButton}
        disabled={busy || blocked}
        onClick={(e) => {
          if (e.detail < 2) void send(prior ?? order, !!prior)
        }}
      >
        {prior ? '找回合成原单' : '合成语音'}
      </button>
    </>
  )
}

type PreviewProps = { task: ReturnType<typeof useSynthesis>; order: Order; result: Result }
function usePreview({ task, order, result }: PreviewProps) {
  const player = useRef<HTMLAudioElement>(null)
  const active = useRef<AbortController | null>(null)
  const [state, set] = useState<'idle' | 'loading' | 'playing' | 'error'>('idle')
  const [position, tick] = useState(0)
  useEffect(() => {
    const stop = () => active.current?.abort()
    window.addEventListener('pagehide', stop)
    document.addEventListener('visibilitychange', stop)
    return () => {
      window.removeEventListener('pagehide', stop)
      document.removeEventListener('visibilitychange', stop)
      stop()
    }
  }, [])
  async function play() {
    const audio = player.current
    if (!audio || active.current) return
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    set('loading')
    signal.addEventListener(
      'abort',
      () => {
        active.current = null
        audio.pause()
        audio.removeAttribute('src')
        audio.load()
        set('idle')
        tick(0)
      },
      { once: true },
    )
    try {
      const clip = await previewAudio(task.selection, order, result, signal)
      signal.throwIfAborted()
      attachClip(audio, clip, controller)
      await audio.play()
      if (!signal.aborted) set('playing')
    } catch (e) {
      if (signal.aborted) return
      controller.abort()
      if (e instanceof AccessChanged) task.denied()
      else set('error')
    }
  }
  return { player, active, play, tick, position, state }
}
function Preview(props: PreviewProps) {
  const { player, active, play, tick, position, state } = usePreview(props)
  if (!props.result.audio?.digest) return <p>成品缺少校验摘要，暂不能试听。</p>
  const playing = state === 'playing'
  return (
    <>
      <audio
        ref={player}
        preload="none"
        onEnded={() => active.current?.abort()}
        onTimeUpdate={(e) => tick(e.currentTarget.currentTime)}
      />
      <button
        type="button"
        className={styles.button}
        disabled={state === 'loading'}
        onClick={(e) => {
          if (e.detail > 1) return
          if (playing) active.current?.abort()
          else void play()
        }}
      >
        {playing ? '停止试听' : state === 'loading' ? '正在核验成品…' : '试听成品'}
      </button>
      {playing && <span>正在试听 · {position.toFixed(1)} 秒</span>}
      {state === 'error' && <p role="alert">无法试听，请核对原单与授权后重试。</p>}
    </>
  )
}

function attachClip(
  audio: HTMLAudioElement,
  clip: Awaited<ReturnType<typeof previewAudio>>,
  controller: AbortController,
) {
  const url = URL.createObjectURL(clip.blob)
  const expiry = window.setTimeout(() => controller.abort(), Math.min(2147483647, clip.expires - Date.now()))
  controller.signal.addEventListener(
    'abort',
    () => {
      window.clearTimeout(expiry)
      URL.revokeObjectURL(url)
    },
    { once: true },
  )
  audio.src = url
}
