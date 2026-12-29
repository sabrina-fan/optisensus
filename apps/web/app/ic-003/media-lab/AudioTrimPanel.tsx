'use client'

import { WorkspaceLayout } from '../../workbench/layouts/WorkspaceLayout.tsx'

import { useRef } from 'react'
import { AudioTrimEditor, AudioTrimFeedback, AudioTrimMediaElement } from './AudioTrimParts.tsx'
import type { LabNode } from './model.ts'
import type { DeriveInput, DeriveResult } from './document-ops.ts'
import { FIXTURES } from './document.ts'
import { PanelHeader, PanelHint } from './PanelChrome.tsx'
import { useWaveform } from './use-waveform.ts'
import { useAudioTrimActions, useAudioTrimJob, useTrimPlayback, useTrimSelection } from './use-audio-trim.ts'
import styles from './AudioTrimPanel.module.css'

function AudioTrimHeader({ duration }: { duration: number }) {
  return (
    <>
      <PanelHeader
        title="音频裁剪"
        meta={`pace-sample.wav · ${duration > 0 ? `${duration.toFixed(2)} s` : '解码中…'}`}
      />
      <PanelHint>
        拖动选区把手或输入精确时间；播放从选区起点开始并在终点停止。确认裁剪会输出真实 16-bit PCM WAV
        并创建派生节点与连线，取消不产生派生节点且原片保留。
      </PanelHint>
    </>
  )
}

export function AudioTrimPanel(props: {
  node: LabNode | undefined
  digest: string | undefined
  onDerive: (input: DeriveInput) => DeriveResult
}) {
  const waveform = useWaveform(FIXTURES.audio, 'audio:pace', 102444)
  const duration = waveform.duration ?? 0
  const audioRef = useRef<HTMLAudioElement>(null)
  const selection = useTrimSelection(duration)
  const playback = useTrimPlayback(audioRef)
  const job = useAudioTrimJob(props.node, props.digest, props.onDerive)
  const actions = useAudioTrimActions(audioRef, selection, playback, job)
  const peaks = waveform.status === 'ready' ? waveform.peaks : null
  return (
    <section
      className={styles.panel}
      data-testid="audio-trim-panel"
      data-state={waveform.status}
      data-duration={duration}
    >
      <WorkspaceLayout
        variant="editor"
        label="音频选区裁剪"
        toolbar={<AudioTrimHeader duration={duration} />}
      >
        {duration > 0 ? (
          <AudioTrimEditor
            duration={duration}
            range={selection.selection}
            current={selection.current}
            peaks={peaks}
            playing={playback.playing}
            busy={job.busy}
            committed={job.committed}
            onRangeChange={actions.handleRangeChange}
            onSeek={actions.handleSeek}
            onTimeInput={actions.handleTimeInput}
            onPlay={actions.handlePlay}
            onConfirm={actions.handleConfirm}
            onCancel={actions.handleCancel}
          />
        ) : (
          <p className={styles.muted}>正在本机解码合成音频波形…</p>
        )}
        <AudioTrimFeedback output={job.output} status={job.status} />
        <AudioTrimMediaElement
          audioRef={audioRef}
          onTimeUpdate={selection.setCurrent}
          onEnded={() => playback.setPlaying(false)}
        />
      </WorkspaceLayout>
    </section>
  )
}
