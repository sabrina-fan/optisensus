'use client'

import { useState } from 'react'
import { CutTilePanel } from './CutTilePanel.tsx'
import { selectFrameAt, type FrameSelectionResult } from './frame-selection.ts'
import { loadFixtureProbe, type ProbeView } from './fixture-probe.ts'
import styles from './HypitLab.module.css'

function ProbeCard({ name, label, state }: { name: string; label: string; state: ProbeView | null }) {
  if (state === null) {
    return (
      <div className={styles.probeCard} data-testid={`hypit-probe-${name}`} data-state="idle">
        <strong>{label}</strong>
        <p className={styles.muted}>等待浏览器解析 MP4 盒子</p>
      </div>
    )
  }
  if (!state.ok) {
    return (
      <div
        className={styles.probeCard}
        data-testid={`hypit-probe-${name}`}
        data-state="failed"
        data-code={state.diagnostic.code}
      >
        <strong>{label} · 失败</strong>
        <p>{state.diagnostic.message}</p>
      </div>
    )
  }
  const info = state.info
  return (
    <div
      className={styles.probeCard}
      data-testid={`hypit-probe-${name}`}
      data-state="ok"
      data-duration={info.durationSeconds}
      data-width={info.width}
      data-height={info.height}
      data-frame-rate={info.frameRate}
      data-audio={info.hasAudio ? 'true' : 'false'}
      data-codecs={info.codecs.join(',')}
      data-bytes={state.bytes}
      data-sha256={state.sha256}
    >
      <strong>
        {label} · {info.durationSeconds}s · {info.width}×{info.height} · {info.frameRate}fps
      </strong>
      <p className={styles.monoSmall}>
        编码 {info.codecs.join(' / ')} · 音频 {info.hasAudio ? '有' : '无'} · {state.bytes} 字节
      </p>
      <p className={styles.monoSmall}>sha256 {state.sha256.slice(0, 24)}…</p>
    </div>
  )
}

function FixtureProbes() {
  const [cuts, setCuts] = useState<ProbeView | null>(null)
  const [cfr, setCfr] = useState<ProbeView | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  async function probe(name: 'cuts' | 'cfr25'): Promise<void> {
    setBusy(name)
    try {
      const view = await loadFixtureProbe(name)
      if (name === 'cuts') setCuts(view)
      else setCfr(view)
    } finally {
      setBusy(null)
    }
  }
  return (
    <div className={styles.twoColumns}>
      <div className={styles.subPanel}>
        <div className={styles.rowBetween}>
          <h3>cuts.mp4 · 3 秒切段样例</h3>
          <button
            className={styles.secondaryButton}
            type="button"
            data-testid="hypit-probe-cuts-button"
            disabled={busy !== null}
            onClick={() => void probe('cuts')}
          >
            探测 cuts.mp4
          </button>
        </div>
        <ProbeCard name="cuts" label="cuts.mp4" state={cuts} />
      </div>
      <div className={styles.subPanel}>
        <div className={styles.rowBetween}>
          <h3>cfr25.mp4 · 25fps 选帧对照</h3>
          <button
            className={styles.secondaryButton}
            type="button"
            data-testid="hypit-probe-cfr25-button"
            disabled={busy !== null}
            onClick={() => void probe('cfr25')}
          >
            探测 cfr25.mp4
          </button>
        </div>
        <ProbeCard name="cfr25" label="cfr25.mp4" state={cfr} />
      </div>
    </div>
  )
}

function ComparisonCard({ result }: { result: FrameSelectionResult }) {
  if (!result.ok) {
    return (
      <div
        className={`${styles.result} ${styles.resultFail}`}
        data-testid="hypit-frame-comparison"
        data-state="failed"
        data-code={result.diagnostic.code}
        data-published="false"
      >
        <strong>已拒绝：{result.diagnostic.code}</strong>
        <p>{result.diagnostic.message}</p>
        <p>未取帧、未生成文件、未发布残片。</p>
      </div>
    )
  }
  const match = result.hypit.frameIndex === result.canvas.frameIndex
  return (
    <div
      className={`${styles.result} ${styles.resultOk}`}
      data-testid="hypit-frame-comparison"
      data-state="ok"
      data-requested={result.requestedAt}
      data-frame-rate={result.frameRate}
      data-hypit-index={result.hypit.frameIndex}
      data-hypit-at={result.hypit.at}
      data-canvas-index={result.canvas.frameIndex}
      data-canvas-at={result.canvas.at}
      data-published="false"
    >
      <strong>
        原命令命中帧 {result.hypit.frameIndex}（{result.hypit.at}s） · 画布取帧 {result.canvas.frameIndex}（
        {result.canvas.at}s）
      </strong>
      <p>
        请求 {result.requestedAt}s：{match ? '两种算法命中同一帧' : '保留原命令与画布的选帧差异'}
        ；仅合成样例画面预览，不发布媒体文件。
      </p>
      <div className={styles.framePair} data-testid="hypit-selected-frames">
        <figure>
          <img src="/ic-013/fixtures/cfr25-frame-18.png" alt="合成 cfr25 帧 18" />
          <figcaption>帧 18 · 0.720s · 画布 floor</figcaption>
        </figure>
        <figure>
          <img src="/ic-013/fixtures/cfr25-frame-19.png" alt="合成 cfr25 帧 19" />
          <figcaption>帧 19 · 0.760s · Hypit 原命令 0.750s 命中</figcaption>
        </figure>
      </div>
    </div>
  )
}

function FrameDiffPanel() {
  const [timeInput, setTimeInput] = useState('0.750')
  const [result, setResult] = useState<FrameSelectionResult | null>(null)
  const [busy, setBusy] = useState(false)
  async function compare(): Promise<void> {
    setBusy(true)
    try {
      const probe = await loadFixtureProbe('cfr25')
      if (!probe.ok) {
        setResult({ ok: false, diagnostic: { code: 'MEDIA_INVALID', message: probe.diagnostic.message } })
        return
      }
      setResult(selectFrameAt(probe.info, Number.parseFloat(timeInput)))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={styles.subPanel}>
      <h3>选帧差异：原命令 0.750 秒命中帧 19</h3>
      <p className={styles.hint}>
        对 25fps 合成片解析帧时间戳：原命令选择首个不早于请求时刻的帧（0.750s → 0.760s 帧 19），画布 floor
        取帧为帧 18（0.720s）。
      </p>
      <div className={styles.row}>
        <label className={styles.inlineLabel}>
          请求时刻（秒）
          <input
            className={styles.numberInput}
            data-testid="hypit-frame-time"
            value={timeInput}
            onChange={(event) => setTimeInput(event.target.value)}
          />
        </label>
        <button
          className={styles.primaryButton}
          type="button"
          data-testid="hypit-select-frame"
          disabled={busy}
          onClick={() => void compare()}
        >
          比较选帧
        </button>
      </div>
      {result !== null && <ComparisonCard result={result} />}
    </div>
  )
}

export function MediaSection() {
  return (
    <section id="media" className={styles.panel} data-testid="hypit-media-panel">
      <div className={styles.panelHeader}>
        <div>
          <h2>媒体探测、选帧差异与边界检查</h2>
          <p className={styles.hint}>
            浏览器直接解析合成 MP4 盒子（时长、尺寸、帧率、音轨与编码）并复算选帧/切段/拼图边界；实际
            ffprobe/ffmpeg 命令由 API 与 Linux 验证覆盖。
          </p>
        </div>
      </div>
      <FixtureProbes />
      <FrameDiffPanel />
      <CutTilePanel />
    </section>
  )
}
