'use client'

import { useRef, useState } from 'react'
import type { TrimRange } from './audio-trim-runtime.ts'
import { AudioTrimPanel } from './AudioTrimPanel.tsx'
import { GraphPanel } from './GraphPanel.tsx'
import type { LabConnectionInput } from './connection-rules.ts'
import { initialLabDocument } from './document.ts'
import {
  connectLabNodes,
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
import { fullVideoRange, normalizeTrimRange } from './video-trim-runtime.ts'
import styles from './MediaLab.module.css'

const INITIAL_VIDEO_DURATION = 2.008

function LabHeader() {
  return (
    <header className={styles.header}>
      <p className={styles.eyebrow}>IC-003 · 媒体节点实验室 · 本机合成样例</p>
      <h1 className={styles.title}>媒体节点、音频波形、蒙版与音视频裁剪</h1>
      <p className={styles.lede}>
        所有媒体均来自仓库内合成样例（FFmpeg 本机生成）；波形、蒙版、WAV
        裁剪、逐帧帧标记核对与偏移测量全部在本机浏览器完成。不调用真实模型、真实
        COS、付费任务或生产数据库，不发起外网请求。
      </p>
    </header>
  )
}

export function MediaLab() {
  const [document, setDocument] = useState<LabDocument>(() => initialLabDocument())
  const documentRef = useRef(document)
  documentRef.current = document
  const [videoDuration, setVideoDuration] = useState(INITIAL_VIDEO_DURATION)
  const [videoSelection, setVideoSelection] = useState<TrimRange>(() =>
    fullVideoRange(INITIAL_VIDEO_DURATION),
  )

  const commitDocument = (next: LabDocument): void => {
    documentRef.current = next
    setDocument(next)
  }
  const handleConnect = (input: LabConnectionInput): ConnectResult => {
    const result = connectLabNodes(documentRef.current, input)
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
  const handleVideoDuration = (duration: number): void => {
    if (!Number.isFinite(duration) || duration <= 0) return
    setVideoDuration(duration)
    setVideoSelection((previous) => normalizeTrimRange(duration, previous, 0.5))
  }

  return (
    <main className={styles.lab} data-testid="media-lab">
      <LabHeader />
      <GraphPanel
        document={document}
        onConnect={handleConnect}
        onDerive={handleDerive}
        onDelete={handleDelete}
      />
      <WaveformPanel />
      <MaskPanel />
      <AudioTrimPanel onDerive={handleDerive} />
      <VideoTrimPanel
        duration={videoDuration}
        selection={videoSelection}
        onDuration={handleVideoDuration}
        onSelectionChange={setVideoSelection}
        onDerive={handleDerive}
      />
      <TimingPanel duration={videoDuration} selection={videoSelection} />
      <p className={styles.footer} data-testid="media-lab-footer">
        本页仅用于 IC-003 本地验收：视频裁剪为 CFR30 帧区间模拟元数据，不重新编码媒体；音频裁剪输出真实 16-bit
        PCM WAV；删除节点时仍被引用的原片与素材引用保持保护。
      </p>
    </main>
  )
}
