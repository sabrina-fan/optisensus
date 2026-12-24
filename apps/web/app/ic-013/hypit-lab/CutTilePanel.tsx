'use client'

import { useState } from 'react'
import {
  validateCutRange,
  validateTileRequest,
  type CutRangeResult,
  type TileResult,
} from './frame-selection.ts'
import { loadFixtureProbe } from './fixture-probe.ts'
import styles from './HypitLab.module.css'

function CutResultView({ result }: { result: CutRangeResult }) {
  if (!result.ok) {
    return (
      <div
        className={`${styles.result} ${styles.resultFail}`}
        data-testid="hypit-cut-result"
        data-state="failed"
        data-code={result.diagnostic.code}
        data-artifact="rejected"
      >
        <strong>切段已拒绝：{result.diagnostic.code}</strong>
        <p>{result.diagnostic.message}</p>
        <p>未生成输出文件、未发布残片。</p>
      </div>
    )
  }
  return (
    <div
      className={`${styles.result} ${styles.resultOk}`}
      data-testid="hypit-cut-result"
      data-state="ok"
      data-seconds={result.seconds}
      data-artifact="validated"
    >
      <strong>
        切段范围合法：{result.start}s – {result.end}s（{result.seconds}s）
      </strong>
      <p>实际剪段由 API/CLI 引擎在临时目录编码并探测后原子发布。</p>
    </div>
  )
}

type TextSetter = (next: string) => void

function CutInputRow({
  startInput,
  endInput,
  onStart,
  onEnd,
  busy,
  onCheck,
}: {
  startInput: string
  endInput: string
  onStart: TextSetter
  onEnd: TextSetter
  busy: boolean
  onCheck: () => void
}) {
  return (
    <div className={styles.row}>
      <label className={styles.inlineLabel}>
        起点
        <input
          className={styles.numberInput}
          data-testid="hypit-cut-start"
          value={startInput}
          onChange={(event) => onStart(event.target.value)}
        />
      </label>
      <label className={styles.inlineLabel}>
        终点
        <input
          className={styles.numberInput}
          data-testid="hypit-cut-end"
          value={endInput}
          onChange={(event) => onEnd(event.target.value)}
        />
      </label>
      <button
        className={styles.secondaryButton}
        type="button"
        data-testid="hypit-check-cut"
        disabled={busy}
        onClick={onCheck}
      >
        校验切段
      </button>
    </div>
  )
}

function CutCheckPanel() {
  const [startInput, setStartInput] = useState('1')
  const [endInput, setEndInput] = useState('2')
  const [cut, setCut] = useState<CutRangeResult | null>(null)
  const [busy, setBusy] = useState(false)
  async function checkCut(): Promise<void> {
    setBusy(true)
    try {
      const probe = await loadFixtureProbe('cuts')
      if (!probe.ok) {
        setCut({ ok: false, diagnostic: { code: 'MEDIA_INVALID', message: probe.diagnostic.message } })
        return
      }
      setCut(
        validateCutRange(
          probe.info.durationSeconds,
          Number.parseFloat(startInput),
          Number.parseFloat(endInput),
        ),
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={styles.subPanel}>
      <h3>切段边界检查（cuts.mp4 时长 3s）</h3>
      <CutInputRow
        startInput={startInput}
        endInput={endInput}
        onStart={setStartInput}
        onEnd={setEndInput}
        busy={busy}
        onCheck={() => void checkCut()}
      />
      {cut !== null && <CutResultView result={cut} />}
    </div>
  )
}

function TileResultView({ tile }: { tile: TileResult }) {
  if (!tile.ok) {
    return (
      <div
        className={`${styles.result} ${styles.resultFail}`}
        data-testid="hypit-tile-result"
        data-state="failed"
        data-code={tile.diagnostic.code}
      >
        <strong>拼图拒绝：{tile.diagnostic.message}</strong>
      </div>
    )
  }
  const frames = tile.frames.map((frame) => frame.frameIndex).join(',')
  return (
    <div
      className={`${styles.result} ${styles.resultOk}`}
      data-testid="hypit-tile-result"
      data-state="ok"
      data-columns={tile.columns}
      data-rows={tile.rows}
      data-frames={frames}
    >
      <strong>
        拼图合法：{tile.columns} 列 × {tile.rows} 行，命中帧 {frames}
      </strong>
    </div>
  )
}

function TileCheckPanel() {
  const [tile, setTile] = useState<TileResult | null>(null)
  const [busy, setBusy] = useState(false)
  async function checkTile(): Promise<void> {
    setBusy(true)
    try {
      const probe = await loadFixtureProbe('cuts')
      if (probe.ok) setTile(validateTileRequest(probe.info, [0.4, 1.4, 2.4], 3, 300))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={styles.subPanel}>
      <h3>拼图采样检查（0.4 / 1.4 / 2.4s，3×1，单元格 300）</h3>
      <button
        className={styles.secondaryButton}
        type="button"
        data-testid="hypit-check-tile"
        disabled={busy}
        onClick={() => void checkTile()}
      >
        校验拼图
      </button>
      {tile !== null && <TileResultView tile={tile} />}
    </div>
  )
}

export function CutTilePanel() {
  return (
    <div className={styles.twoColumns}>
      <CutCheckPanel />
      <TileCheckPanel />
    </div>
  )
}
