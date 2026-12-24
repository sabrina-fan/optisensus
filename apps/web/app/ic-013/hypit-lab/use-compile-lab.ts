'use client'

import { useState } from 'react'
import { buildExportPreview, exportPreviewJson, type ExportPreview } from './export-preview.ts'
import type { PreviewDiagnostic, PreviewProject } from './svml-types.ts'
import {
  checkBuildGate,
  compileRun,
  type BuildGate,
  type PreviewCheck,
  type PreviewPlan,
  type SvrunPreview,
} from './svrun-preview.ts'

export type ScenarioId = 'preview' | 'one-clip' | 'two-tracks'

export type ScenarioOption = { id: ScenarioId; label: string; note: string }

export const SCENARIOS: readonly ScenarioOption[] = [
  {
    id: 'preview',
    label: '随包原样例 preview.svml',
    note: '同一轨道同时间窗出现两个 Clip，预期编译门禁失败',
  },
  { id: 'one-clip', label: '对照 A one-clip.svml', note: '只保留第一张卡片，预期通过' },
  { id: 'two-tracks', label: '对照 B two-tracks.svml', note: '两张卡片分属两条视觉轨道，预期通过' },
]

const RUN_FILES: Record<ScenarioId, string> = {
  preview: 'build.svrun',
  'one-clip': 'one-clip.svrun',
  'two-tracks': 'two-tracks.svrun',
}

export type CompileOutcome = {
  scenario: ScenarioId
  run: SvrunPreview
  project: PreviewProject
  check: PreviewCheck
  plan: PreviewPlan
  gate: BuildGate
}

export type CompileState = {
  status: 'idle' | 'loading' | 'failed' | 'blocked' | 'ready'
  outcome?: CompileOutcome
  diagnostic?: PreviewDiagnostic
}

export type ExportState = {
  status: 'idle' | 'loading' | 'failed' | 'ready'
  manifest?: ExportPreview
  downloadName?: string
  diagnostic?: { code: string; message: string }
}

async function fetchProjectText(name: string): Promise<string> {
  const response = await fetch(`/ic-013/fixtures/project/${name}`)
  if (!response.ok) throw new Error(`读取合成项目文件失败：${name}`)
  return response.text()
}

function triggerJsonDownload(downloadName: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = downloadName
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function runCompileScenario(
  target: ScenarioId,
  setState: (next: CompileState) => void,
  setExportState: (next: ExportState) => void,
): Promise<void> {
  setState({ status: 'loading' })
  setExportState({ status: 'idle' })
  const runFile = RUN_FILES[target]
  try {
    const [recipes, svml, svrun] = await Promise.all([
      fetchProjectText('recipes.svs'),
      fetchProjectText(`${target}.svml`),
      fetchProjectText(runFile),
    ])
    const result = compileRun({ runFile, svrun, authorFile: `${target}.svml`, svml, recipes })
    if (!result.ok) {
      setState({ status: 'failed', diagnostic: result.diagnostic })
      return
    }
    const gate = checkBuildGate(result.project, result.run.targets)
    const outcome: CompileOutcome = {
      scenario: target,
      run: result.run,
      project: result.project,
      check: result.check,
      plan: result.plan,
      gate,
    }
    if (!gate.ok) {
      setState({ status: 'blocked', outcome, diagnostic: gate.diagnostic })
      return
    }
    setState({ status: 'ready', outcome })
  } catch (error) {
    const message = error instanceof Error ? error.message : '编译检查失败'
    setState({ status: 'failed', diagnostic: { code: 'SVML_INVALID', message } })
  }
}

async function runExportManifest(
  outcome: CompileOutcome | undefined,
  setExportState: (next: ExportState) => void,
): Promise<void> {
  if (outcome === undefined || !outcome.gate.ok) return
  setExportState({ status: 'loading' })
  const result = await buildExportPreview({
    scenario: outcome.scenario,
    project: outcome.project,
    targets: outcome.gate.targets,
  })
  if (!result.ok) {
    setExportState({ status: 'failed', diagnostic: result.diagnostic })
    return
  }
  setExportState({ status: 'ready', manifest: result.manifest, downloadName: result.downloadName })
  triggerJsonDownload(result.downloadName, exportPreviewJson(result.manifest))
}

export function useCompileLab() {
  const [scenario, setScenario] = useState<ScenarioId>('preview')
  const [state, setState] = useState<CompileState>({ status: 'idle' })
  const [frame, setFrameState] = useState(60)
  const [exportState, setExportState] = useState<ExportState>({ status: 'idle' })

  function chooseScenario(next: ScenarioId): void {
    setScenario(next)
    setState({ status: 'idle' })
    setExportState({ status: 'idle' })
    setFrameState(60)
  }

  return {
    scenario,
    chooseScenario,
    state,
    frame,
    setFrame: setFrameState,
    exportState,
    compile: () => runCompileScenario(scenario, setState, setExportState),
    exportPackage: () => runExportManifest(state.outcome, setExportState),
  }
}
