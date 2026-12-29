'use client'

import { useCallback, useMemo, useState } from 'react'
import type { AttachEvidence } from './positioning.ts'
import { selectPlayerVersion } from './selection.ts'
import type { FramePlayerConfig } from './samples.ts'
import { EvidenceLog } from './EvidenceLog.tsx'
import { PlayerSessionView } from './PlayerSessionView.tsx'
import { VersionMarkers, VersionSelector } from './VersionSelector.tsx'
import styles from './FramePlayer.module.css'

function PlayerHeader() {
  return (
    <header className={styles.header}>
      <p className={styles.eyebrow}>OPTISENSUS / CY-007 / FRAME-02</p>
      <h1 className={styles.title}>取帧播放器定位预览</h1>
      <p className={styles.lede}>
        合成样片与独立帧表。真实预览从实际画面像素解码版本码与帧号；固定注入仅作明确标记的测试替身。不提交取帧任务、不调用模型、不计量。
      </p>
    </header>
  )
}

function UnavailablePlayerPanel({
  message,
  versions,
}: {
  message: string
  versions: FramePlayerConfig['versions']
}) {
  return (
    <section className={styles.section} aria-label="播放器不可用">
      <div className={styles.statusBox} data-testid="frame-status" data-state="blocked">
        <p role="alert" data-testid="selection-prompt">
          <span data-testid="not-executed-reason">
            未执行依据：<span data-testid="attach-status">{message}</span>
          </span>
        </p>
      </div>
      <p className={styles.hint} data-testid="observation-source" data-mode="none">
        未绑定可播放版本，不读取画面像素。
      </p>
      <button type="button" className={styles.primaryButton} data-testid="attach-button" disabled>
        附上当前帧
      </button>
      <VersionMarkers versions={versions} />
    </section>
  )
}

export function FramePlayer({ config }: { config: FramePlayerConfig }) {
  const [entry, setEntry] = useState<'main' | 'output'>(config.initialEntry)
  const [outputId, setOutputId] = useState<string | null>(config.initialOutputId)
  const [records, setRecords] = useState<AttachEvidence[]>([])
  const selection = useMemo(
    () =>
      selectPlayerVersion({
        entry,
        currentStage: config.currentStage,
        projectRevision: config.projectRevision,
        candidates: config.candidates,
        clickedOutputId: entry === 'output' ? outputId : null,
      }),
    [entry, outputId, config.currentStage, config.projectRevision, config.candidates],
  )
  const selectMain = useCallback(() => {
    setEntry('main')
    setOutputId(null)
  }, [])
  const selectOutput = useCallback((id: string) => {
    setEntry('output')
    setOutputId(id)
  }, [])
  const recordEvidence = useCallback((evidence: AttachEvidence) => {
    setRecords((current) => [...current, evidence])
  }, [])
  return (
    <main
      className={styles.player}
      data-testid="frame-player"
      data-version-id={selection.ok ? selection.version.id : ''}
      data-entry={entry}
      data-observation-mode={config.observationMode}
      data-scenario={config.scenario}
      data-selection-reason={selection.ok ? selection.reason : 'error'}
      data-selection-code={selection.ok ? '' : selection.code}
    >
      <PlayerHeader />
      <VersionSelector
        config={config}
        entry={entry}
        selection={selection}
        onSelectMain={selectMain}
        onSelectOutput={selectOutput}
      />
      {selection.ok ? (
        <PlayerSessionView
          key={`${selection.version.id}@${selection.version.revision}`}
          version={selection.version}
          selection={selection}
          config={config}
          onAttach={recordEvidence}
        />
      ) : (
        <UnavailablePlayerPanel message={selection.userPrompt} versions={config.versions} />
      )}
      <EvidenceLog records={records} />
    </main>
  )
}
