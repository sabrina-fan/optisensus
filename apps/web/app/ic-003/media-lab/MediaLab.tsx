'use client'

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { TrimRange } from './audio-trim-runtime.ts'
import { AudioTrimPanel } from './AudioTrimPanel.tsx'
import { GraphPanel } from './GraphPanel.tsx'
import type { LabConnectionInput } from './connection-rules.ts'
import { parseGraphSnapshot } from './graph-snapshot.ts'
import { initialLabDocument } from './document.ts'
import {
  connectLabNodes,
  disconnectLabEdge,
  deleteLabNodes,
  deriveLabMedia,
  type ConnectResult,
  type DeleteResult,
  type DeriveInput,
  type DeriveResult,
} from './document-ops.ts'
import type { LabDocument } from './model.ts'
import { MaskPanel } from './MaskPanel.tsx'
import { TimingPanel } from './TimingPanel.tsx'
import { VideoTrimPanel } from './VideoTrimPanel.tsx'
import { WaveformPanel } from './WaveformPanel.tsx'
import { normalizeTrimRange } from './timing.ts'
import { fullVideoRange } from './video-trim-runtime.ts'
import styles from './MediaLab.module.css'

const INITIAL_VIDEO_DURATION = 2.008
const GRAPH_KEY = 'ic-003:media-lab:graph:v1'
const MODE_KEY = 'ic-003:media-lab:mode:v1'

const MODES = [
  { key: 'graph', label: '节点连线' },
  { key: 'waveform', label: '音频波形' },
  { key: 'mask', label: '蒙版绘制' },
  { key: 'audio', label: '音频裁剪' },
  { key: 'video', label: '视频裁剪' },
  { key: 'timing', label: '时间轴偏移' },
] as const

type LabMode = (typeof MODES)[number]['key']

function isLabMode(value: string | null): value is LabMode {
  return MODES.some((mode) => mode.key === value)
}

function LabHeader() {
  return (
    <header className={styles.labHeader}>
      <div className={styles.headTop}>
        <h1 className={styles.title}>媒体节点实验室</h1>
        <span className={styles.sampleTag}>IC-003 · 本机合成样例</span>
      </div>
      <p className={styles.lede}>
        节点连线、波形试听、蒙版绘制、音视频裁剪与时间轴偏移，全部在本机完成，不上传也不联网。
      </p>
      <details className={styles.about} data-testid="media-lab-about">
        <summary>样例与验收说明</summary>
        <p>
          所有媒体均来自仓库内合成样例（FFmpeg 本机生成）；波形、蒙版、WAV
          裁剪、逐帧帧标记核对与偏移测量全部在本机浏览器完成。不调用真实模型、真实
          COS、付费任务或生产数据库，不发起外网请求。
        </p>
        <p data-testid="media-lab-footer">
          本页仅用于 IC-003 本地验收：视频裁剪为 CFR30 帧区间模拟元数据，不重新编码媒体；音频裁剪输出真实
          16-bit PCM WAV；删除节点时仍被引用的原片与素材引用保持保护。
        </p>
      </details>
    </header>
  )
}

function ModeTabs({ mode, onChange }: { mode: LabMode; onChange: (next: LabMode) => void }) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const handleKey = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    let next = index
    if (event.key === 'ArrowRight') next = (index + 1) % MODES.length
    else if (event.key === 'ArrowLeft') next = (index - 1 + MODES.length) % MODES.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = MODES.length - 1
    else return
    event.preventDefault()
    const target = MODES[next]
    if (!target) return
    onChange(target.key)
    tabRefs.current[next]?.focus()
  }
  return (
    <div className={styles.modeBar} role="tablist" aria-label="媒体实验室模式">
      {MODES.map((item, index) => {
        const selected = item.key === mode
        return (
          <button
            key={item.key}
            ref={(element) => {
              tabRefs.current[index] = element
            }}
            id={`media-tab-${item.key}`}
            type="button"
            role="tab"
            className={styles.modeTab}
            data-testid={`media-mode-${item.key}`}
            aria-selected={selected}
            aria-controls={`media-panel-${item.key}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.key)}
            onKeyDown={(event) => handleKey(event, index)}
          >
            {item.label}
          </button>
        )
      })}
    </div>
  )
}

function ModePanel(props: { id: LabMode; active: boolean; children: ReactNode }) {
  return (
    <div
      id={`media-panel-${props.id}`}
      role="tabpanel"
      aria-labelledby={`media-tab-${props.id}`}
      data-testid={`media-panel-${props.id}`}
      className={styles.modePanel}
      hidden={!props.active}
    >
      {props.children}
    </div>
  )
}

function useLabDocument() {
  const [document, setDocument] = useState<LabDocument>(() => initialLabDocument())
  const documentRef = useRef(document)
  documentRef.current = document
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(GRAPH_KEY)
      if (!saved) return
      const restored = parseGraphSnapshot(saved)
      if (!restored) {
        sessionStorage.removeItem(GRAPH_KEY)
        return
      }
      documentRef.current = restored
      setDocument(restored)
    } catch {
      // 无会话存储时继续使用内存中的样例。
    }
  }, [])
  const commitDocument = (next: LabDocument): void => {
    documentRef.current = next
    setDocument(next)
    try {
      sessionStorage.setItem(GRAPH_KEY, JSON.stringify(next))
    } catch {
      // 浏览器未开放存储或已超额时，本次编辑仍生效。
    }
  }
  const handleConnect = (input: LabConnectionInput): ConnectResult => {
    const result = connectLabNodes(documentRef.current, input)
    if (result.ok) commitDocument(result.document)
    return result
  }
  const handleDisconnect = (edgeId: string): ConnectResult => {
    const result = disconnectLabEdge(documentRef.current, edgeId)
    if (result.ok) commitDocument(result.document)
    return result
  }
  const handleDerive = (input: DeriveInput): DeriveResult => {
    const result = deriveLabMedia(documentRef.current, input)
    if (result.ok) commitDocument(result.document)
    return result
  }
  const handleDelete = (nodeIds: readonly string[]): DeleteResult => {
    const result = deleteLabNodes(documentRef.current, nodeIds)
    commitDocument(result.document)
    return result
  }
  return { document, handleConnect, handleDisconnect, handleDerive, handleDelete }
}

function useLabMode(): [LabMode, (next: LabMode) => void] {
  const [mode, setMode] = useState<LabMode>('graph')
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(MODE_KEY)
      if (isLabMode(saved)) setMode(saved)
    } catch {
      // 无会话存储时保持默认节点模式。
    }
  }, [])
  const select = (next: LabMode): void => {
    setMode(next)
    try {
      sessionStorage.setItem(MODE_KEY, next)
    } catch {
      // 浏览器未开放存储时仍切换本页模式。
    }
  }
  return [mode, select]
}

function useHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false)
  useEffect(() => {
    setHydrated(true)
  }, [])
  return hydrated
}

function useVideoRange() {
  const [duration, setDuration] = useState(INITIAL_VIDEO_DURATION)
  const [selection, setSelection] = useState<TrimRange>(() => fullVideoRange(INITIAL_VIDEO_DURATION))
  const handleDuration = (next: number): void => {
    if (!Number.isFinite(next) || next <= 0) return
    setDuration(next)
    setSelection((previous) => normalizeTrimRange(next, previous, 0.5))
  }
  return { duration, selection, setSelection, handleDuration }
}

export function MediaLab() {
  const { document, handleConnect, handleDisconnect, handleDerive, handleDelete } = useLabDocument()
  const [mode, setMode] = useLabMode()
  const hydrated = useHydrated()
  const video = useVideoRange()

  return (
    <main
      className={styles.lab}
      data-testid="media-lab"
      data-mode={mode}
      data-ready={hydrated ? 'true' : 'false'}
    >
      <LabHeader />
      <ModeTabs mode={mode} onChange={setMode} />
      <ModePanel id="graph" active={mode === 'graph'}>
        <GraphPanel
          document={document}
          onConnect={handleConnect}
          onDisconnect={handleDisconnect}
          onDerive={handleDerive}
          onDelete={handleDelete}
        />
      </ModePanel>
      <ModePanel id="waveform" active={mode === 'waveform'}>
        <WaveformPanel />
      </ModePanel>
      <ModePanel id="mask" active={mode === 'mask'}>
        <MaskPanel />
      </ModePanel>
      <ModePanel id="audio" active={mode === 'audio'}>
        <AudioTrimPanel
          node={document.nodes.find((node) => node.id === 'audio-trim-1')}
          digest={document.media.find((media) => media.storageKey === 'audio:trim-1')?.sha256}
          onDerive={handleDerive}
        />
      </ModePanel>
      <ModePanel id="video" active={mode === 'video'}>
        <VideoTrimPanel
          committed={document.nodes.some((node) => node.id === 'video-trim-1')}
          duration={video.duration}
          selection={video.selection}
          onDuration={video.handleDuration}
          onSelectionChange={video.setSelection}
          onDerive={handleDerive}
        />
      </ModePanel>
      <ModePanel id="timing" active={mode === 'timing'}>
        <TimingPanel duration={video.duration} selection={video.selection} />
      </ModePanel>
    </main>
  )
}
