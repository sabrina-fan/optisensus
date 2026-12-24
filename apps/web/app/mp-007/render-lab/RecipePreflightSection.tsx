'use client'

import { useMemo, useState } from 'react'
import { RECIPE_SCENARIOS } from './recipe-scenarios.ts'
import {
  evaluateRecipeScenario,
  type LabApprovals,
  type LabOutputSpec,
  type LabRecipeResult,
} from './render-lab-model.ts'
import styles from './RenderLab.module.css'

type Scene = { scenarioId: string; description: string; result: LabRecipeResult }

function describeScene(scenarioId: string, approvals: LabApprovals): Scene {
  return {
    scenarioId,
    description: RECIPE_SCENARIOS.find((item) => item.id === scenarioId)?.description ?? '',
    result: evaluateRecipeScenario(scenarioId, approvals),
  }
}

function outputSummary(output: LabOutputSpec | undefined): string {
  if (output === undefined) return '未生成输出（门禁拒绝）'
  return `${output.width}×${output.height} · ${output.fps}fps · ${output.frames} 帧 · ${output.durationSeconds}s · ${output.video.codec}/${output.video.pixelFormat} · ${output.audio.codec} ${output.audio.sampleRate}Hz ${output.audio.channels}ch（${output.audio.mode}）`
}

function checksSummary(checks: Record<string, boolean> | undefined): string {
  if (checks === undefined) return '未通过预检，不进入沙箱'
  const passed = Object.values(checks).filter(Boolean).length
  return `${passed}/${Object.keys(checks).length} 项通过：${Object.entries(checks)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(' ')}`
}

function ResultPanel({ scene }: { scene: Scene }) {
  const { result } = scene
  const blocked = result.state === 'blocked'
  return (
    <div
      className={`${styles.result} ${blocked ? styles.resultFail : styles.resultOk}`}
      data-testid="render-recipe-result"
      data-state={result.state}
      data-code={result.code ?? 'OK'}
      data-engine={result.engine}
      data-template={result.templateLabel}
      data-executed="false"
      data-detail={result.detail ?? 'ALLOWED'}
    >
      <p>
        <strong>{result.label}</strong> · 状态 {result.state} · 代码 {result.code ?? 'OK'} · 已执行 false
      </p>
      <p className={styles.hint}>{scene.description}</p>
      <p data-testid="render-recipe-message">{result.message}</p>
      {result.detail !== undefined ? <p className={styles.monoSmall}>诊断：{result.detail}</p> : null}
      {result.license !== undefined ? (
        <p className={styles.monoSmall}>
          许可：{result.license.license.state} · 运行时可执行 {String(result.license.runtime.executable)} ·
          阻断码 {result.license.blockedCode ?? 'none'} · 证据 {result.license.license.evidenceRef}
        </p>
      ) : null}
      <p className={styles.monoSmall}>输出：{outputSummary(result.output)}</p>
      <p className={styles.monoSmall}>检查：{checksSummary(result.checks)}</p>
    </div>
  )
}

function ScenarioButtons({ selected, onSelect }: { selected: string; onSelect: (id: string) => void }) {
  return (
    <div className={styles.scenarioGrid} role="group" aria-label="固定配方预检场景">
      {RECIPE_SCENARIOS.map((scenario) => (
        <button
          key={scenario.id}
          type="button"
          className={scenario.id === selected ? styles.scenarioActive : styles.scenarioButton}
          data-testid={`render-recipe-scenario-${scenario.id}`}
          aria-pressed={scenario.id === selected}
          onClick={() => onSelect(scenario.id)}
        >
          {scenario.label}
        </button>
      ))}
    </div>
  )
}

export function RecipePreflightSection({ approvals }: { approvals: LabApprovals }) {
  const [selected, setSelected] = useState('card-allowed')
  const scene = useMemo(() => describeScene(selected, approvals), [selected, approvals])
  return (
    <section className={styles.panel} data-testid="render-recipe-section">
      <div className={styles.panelHeader}>
        <div>
          <h2>2 · 固定配方预检与拒绝场景</h2>
          <p className={styles.hint}>
            浏览器按与 API 相同的固定配方约束示意预检；实际渲染由 API 预检与 CLI 在无网沙箱执行。所有场景
            executed 恒为 false。
          </p>
        </div>
      </div>
      <ScenarioButtons selected={selected} onSelect={setSelected} />
      <ResultPanel scene={scene} />
    </section>
  )
}
