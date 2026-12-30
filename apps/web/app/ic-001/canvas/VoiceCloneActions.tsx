import { useState, useEffect, useRef, useEffectEvent } from 'react'
import {
  AccessChanged,
  voiceRequest,
  type Voice,
  type Selection,
  type Choices,
} from '../../../lib/voice-clone-client.ts'
import { VoiceCloneSpeech } from './VoiceCloneSpeech.tsx'
import styles from './CanvasArchive.module.css'

const labels = {
  absent: '尚未创建',
  created: '已创建',
  deploying: '部署中',
  ready: '可用于合成',
  unavailable: '当前不可用',
  pending: '结果待核，请稍后回读原单',
  failed: '复刻失败',
}
type Props = { selection: Selection; profiles: Choices['synthesis']; denied: () => void }

function useVoice({ selection, denied }: Props) {
  const [voice, set] = useState<Voice>()
  const [busy, wait] = useState(true)
  const [error, fail] = useState(false)
  const active = useRef<AbortController | null>(null)
  async function run(command: Parameters<typeof voiceRequest>[1]) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    wait(true)
    fail(false)
    try {
      const next = await voiceRequest(selection, command, controller.signal)
      if (!controller.signal.aborted) set(next)
    } catch (e) {
      if (controller.signal.aborted) return
      if (e instanceof AccessChanged) denied()
      else {
        set(undefined)
        fail(true)
      }
    } finally {
      if (!controller.signal.aborted) {
        active.current = null
        wait(false)
      }
    }
  }
  const initialLookup = useEffectEvent(() => void run({ op: 'lookup' }))
  useEffect(() => {
    initialLookup()
    return () => {
      active.current?.abort()
      active.current = null
    }
  }, [])
  return { voice, busy, error, run }
}

export function VoiceCloneActions(props: Props) {
  const { voice, busy, error, run } = useVoice(props)
  if (error)
    return (
      <>
        <p role="alert">未收到有效回执，请回读原单核对。</p>
        <button type="button" className={styles.button} onClick={() => void run({ op: 'lookup' })}>
          回读原单
        </button>
      </>
    )
  if (!voice) return <p role="status">正在回读复刻记录…</p>
  const state = voice.state
  return (
    <>
      <div role="status">
        <span>{labels[state]}</span> · 已查询 {voice.revision} 次
      </div>
      {state === 'absent' && <Consent busy={busy} run={run} />}
      {(state === 'created' || state === 'deploying') && (
        <button
          type="button"
          className={styles.button}
          disabled={busy}
          onClick={(e) => {
            if (e.detail < 2) void run({ op: 'refresh', expectedRevision: voice.revision })
          }}
        >
          查询部署状态
        </button>
      )}
      {state === 'pending' && (
        <button
          type="button"
          className={styles.button}
          disabled={busy}
          onClick={() => void run({ op: 'lookup' })}
        >
          回读原单
        </button>
      )}
      {busy && <p role="status">正在等待回执…</p>}
      {state === 'ready' && <VoiceCloneSpeech {...props} />}
    </>
  )
}

function Consent({ busy, run }: Pick<ReturnType<typeof useVoice>, 'busy' | 'run'>) {
  const [consent, allow] = useState(false)
  return (
    <>
      <label>
        <input type="checkbox" checked={consent} disabled={busy} onChange={(e) => allow(e.target.checked)} />
        我已获得声音本人的明确许可，可将所选样本提交给百炼复刻并用于本项目合成。
      </label>
      <button
        type="button"
        className={styles.primaryButton}
        disabled={!consent || busy}
        onClick={() => {
          if (consent) {
            allow(false)
            void run({ op: 'create', consent: true })
          }
        }}
      >
        创建音色
      </button>
    </>
  )
}
