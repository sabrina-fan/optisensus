'use client'

import { useMemo, useState } from 'react'
import { WorkspaceLayout } from '../../workbench/layouts/WorkspaceLayout.tsx'
import { RECIPE_SCENARIOS } from './recipe-scenarios.ts'
import {
  evaluateRecipeScenario,
  type LabApprovals,
  type LabOutputSpec,
  type LabRecipeResult,
} from './render-lab-model.ts'
import styles from './RecipePreflightSection.module.css'
import sharedStyles from './RenderLab.module.css'

type Scene = { scenarioId: string; description: string; result: LabRecipeResult }

function describeScene(scenarioId: string, approvals: LabApprovals): Scene {
  return {
    scenarioId,
    description: RECIPE_SCENARIOS.find((item) => item.id === scenarioId)?.description ?? '',
    result: evaluateRecipeScenario(scenarioId, approvals),
  }
}

function Output({ output }: { output: LabOutputSpec | undefined }) {
  if (!output) return <p>未生成输出（门禁拒绝）</p>
  return (
    <dl className={styles.output}>
      <div>
        <dt>画面</dt>
        <dd>
          {output.width}×{output.height}
        </dd>
      </div>
      <div>
        <dt>时长</dt>
        <dd>
          {output.frames} 帧 · {output.durationSeconds}s
        </dd>
      </div>
      <div>
        <dt>帧率</dt>
        <dd>{output.fps}fps</dd>
      </div>
      <div>
        <dt>视频</dt>
        <dd>
          {output.video.codec}/{output.video.pixelFormat}
        </dd>
      </div>
      <div>
        <dt>音频</dt>
        <dd>
          {output.audio.codec} {output.audio.sampleRate}Hz {output.audio.channels}ch（{output.audio.mode}）
        </dd>
      </div>
    </dl>
  )
}

function Checks({ checks }: { checks: LabRecipeResult['checks'] }) {
  if (!checks) return <p>未通过预检，不进入沙箱</p>
  const entries = Object.entries(checks)
  return (
    <details>
      <summary>
        {entries.filter(([, ok]) => ok).length}/{entries.length} 项通过
      </summary>
      <ul className={styles.checks}>
        {entries.map(([key, ok]) => (
          <li key={key}>
            {key}={String(ok)}
          </li>
        ))}
      </ul>
    </details>
  )
}

function ResultPanel({ scene }: { scene: Scene }) {
  const { result } = scene
  const blocked = result.state === 'blocked'
  return (
    <div
      className={`${sharedStyles.result} ${blocked ? sharedStyles.resultFail : sharedStyles.resultOk}`}
      aria-live="polite"
      data-testid="render-recipe-result"
      data-state={result.state}
      data-code={result.code ?? 'OK'}
      data-engine={result.engine}
      data-template={result.templateLabel}
      data-executed="false"
      data-detail={result.detail ?? 'ALLOWED'}
    >
      <h2>{result.label}</h2>
      <p>
        <strong>{blocked ? '预检拒绝' : '预检通过'}</strong> · {result.code ?? 'OK'} · 已执行 false
      </p>
      <p className={sharedStyles.hint}>{scene.description}</p>
      <p data-testid="render-recipe-message">{result.message}</p>
      {result.detail !== undefined ? <p className={sharedStyles.monoSmall}>诊断：{result.detail}</p> : null}
      {result.license !== undefined ? (
        <p className={sharedStyles.monoSmall}>
          许可：{result.license.license.state} · 运行时可执行 {String(result.license.runtime.executable)} ·
          阻断码 {result.license.blockedCode ?? 'none'} · 证据 {result.license.license.evidenceRef}
        </p>
      ) : null}
      <Output output={result.output} />
      <Checks checks={result.checks} />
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
    <section className={sharedStyles.workbench} aria-label="固定配方预检" data-testid="render-recipe-section">
      <WorkspaceLayout
        variant="editor"
        label="配方预检结果"
        tools={{
          label: '配方选择',
          children: <ScenarioButtons selected={selected} onSelect={setSelected} />,
        }}
      >
        <ResultPanel scene={scene} />
      </WorkspaceLayout>
    </section>
  )
}
