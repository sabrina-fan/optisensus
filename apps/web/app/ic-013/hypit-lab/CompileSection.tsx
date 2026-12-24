'use client'

import { SCENARIOS, type CompileOutcome, type CompileState, type ScenarioId } from './use-compile-lab.ts'
import type { PreviewPlanNeed } from './svrun-preview.ts'
import styles from './HypitLab.module.css'

function statusCodeOf(state: CompileState): string {
  if (state.status === 'ready') return 'OK'
  if (state.status === 'idle' || state.status === 'loading') return ''
  return state.diagnostic?.code ?? ''
}

function readyText(outcome: CompileOutcome | undefined): string {
  if (outcome === undefined) return '编译检查完成。'
  return `编译与槽位校验通过：${outcome.run.runFile} → ${outcome.run.targets.join(', ')}`
}

function problemText(state: CompileState): string {
  const diagnostic = state.diagnostic
  if (state.status === 'failed') {
    return `编译失败：${diagnostic?.code ?? 'SVML_INVALID'} · ${diagnostic?.message ?? '未知错误'}；未发布任何产物。`
  }
  return `构建门禁未通过：${diagnostic?.code ?? 'SVML_BUILD_FAILED'} · ${diagnostic?.message ?? ''}；未发布预览或导出。`
}

function statusText(state: CompileState): string {
  switch (state.status) {
    case 'idle':
      return '选择样例并运行编译检查（浏览器端纯解析与校验，不调用真实服务）。'
    case 'loading':
      return '正在读取并校验合成项目文件…'
    case 'ready':
      return readyText(state.outcome)
    default:
      return problemText(state)
  }
}

function StatusBanner({ state }: { state: CompileState }) {
  const published = state.status === 'ready' ? 'true' : 'false'
  return (
    <div
      className={`${styles.statusBanner} ${styles[`status_${state.status}`] ?? ''}`}
      data-testid="hypit-compile-status"
      data-state={state.status}
      data-code={statusCodeOf(state)}
      data-published={published}
    >
      {statusText(state)}
    </div>
  )
}

function CountsCard({ outcome }: { outcome: CompileOutcome }) {
  const counts = outcome.project.counts
  return (
    <div
      className={styles.infoCard}
      data-testid="hypit-counts"
      data-units={counts.units}
      data-assets={counts.assets}
      data-modules={counts.modules}
      data-output-count={counts.outputCount}
    >
      <h3>SVML 编译计数</h3>
      <p className={styles.monoSmall}>
        units {counts.units} · assets {counts.assets} · modules {counts.modules} · outputCount{' '}
        {counts.outputCount}
      </p>
      <p className={styles.hint}>
        画布 {outcome.project.canvas.width}×{outcome.project.canvas.height} ·{' '}
        {outcome.project.clock.frameRate}fps · {outcome.project.timeline.frameCount} 帧 ·{' '}
        {outcome.project.timeline.durationSeconds}s
      </p>
      <p className={styles.hint}>
        洁净室按未加引号引用属性统计 outputCount，preview 为 28；原版观测为 18，计法差异记入证据。
      </p>
    </div>
  )
}

function CheckCard({ outcome }: { outcome: CompileOutcome }) {
  const check = outcome.check
  return (
    <div
      className={styles.infoCard}
      data-testid="hypit-check"
      data-source-kind={check.sourceKind}
      data-run={check.run}
      data-author={check.author}
      data-frontend={check.frontend}
      data-targets={check.targets.join(',')}
    >
      <h3>SVRun 检查</h3>
      <p className={styles.monoSmall}>
        {check.frontend} · run {check.run} · author {check.author}
      </p>
      <p className={styles.monoSmall}>
        targets {check.targets.join(', ')} · candidates {check.candidates} · satisfactions{' '}
        {check.satisfactions}
      </p>
    </div>
  )
}

function PlanNeedItem({ need }: { need: PreviewPlanNeed }) {
  return (
    <li className={styles.monoSmall}>
      <span>{need.component}</span>
      <span>{need.port}</span>
      <span>{need.capability}</span>
      <span className={styles.endpointTag}>{need.endpoint}</span>
    </li>
  )
}

function PlanCard({ outcome }: { outcome: CompileOutcome }) {
  const plan = outcome.plan
  return (
    <div
      className={styles.infoCard}
      data-testid="hypit-plan"
      data-request-count={plan.requestCount}
      data-local-count={plan.localRequestCount}
      data-provider-count={plan.providerRequestCount}
      data-endpoints={plan.endpoints.join(',')}
    >
      <h3>本机离线计划（Plan）</h3>
      <p className={styles.monoSmall}>
        requests {plan.requestCount} · local {plan.localRequestCount} · provider {plan.providerRequestCount} ·
        targets {plan.targets.join(', ')}
      </p>
      <ol className={styles.needList}>
        {plan.needs.map((need) => (
          <PlanNeedItem key={`${need.component}:${need.port}:${need.capability}`} need={need} />
        ))}
      </ol>
    </div>
  )
}

function GateCard({ outcome }: { outcome: CompileOutcome }) {
  const gate = outcome.gate
  if (gate.ok) {
    return (
      <div
        className={`${styles.infoCard} ${styles.resultOk}`}
        data-testid="hypit-build-gate"
        data-state="ok"
        data-targets={gate.targets.join(',')}
        data-published="true"
      >
        <h3>槽位构建门禁</h3>
        <p>轨道槽位校验通过：{gate.targets.join(', ')}</p>
        <p className={styles.hint}>
          浏览器仅展示合成预览与导出清单预览；MP4 与 ZIP 成片由 API/CLI 引擎在 Linux 渲染并原子发布。
        </p>
      </div>
    )
  }
  return (
    <div
      className={`${styles.infoCard} ${styles.resultFail}`}
      data-testid="hypit-build-gate"
      data-state="failed"
      data-code={gate.diagnostic.code}
      data-producer-failure={gate.producerFailure}
      data-output-count={gate.outputCount}
      data-published="false"
    >
      <h3>槽位构建门禁：失败</h3>
      <p>
        <strong>{gate.diagnostic.code}</strong> · {gate.diagnostic.message}
      </p>
      <p className={styles.monoSmall}>{gate.producerFailure}</p>
      <p>未发布残片：不创建输出文件、不渲染预览、不提供导出。</p>
    </div>
  )
}

function OutcomeView({ state }: { state: CompileState }) {
  const outcome = state.outcome
  if (outcome === undefined) {
    if (state.diagnostic === undefined) return null
    return (
      <div
        className={`${styles.infoCard} ${styles.resultFail}`}
        data-testid="hypit-compile-diagnostic"
        data-code={state.diagnostic.code}
        data-published="false"
      >
        <strong>{state.diagnostic.code}</strong> · {state.diagnostic.message}
        <p>编译失败，未发布任何产物。</p>
      </div>
    )
  }
  return (
    <div className={styles.compileGrid}>
      <CountsCard outcome={outcome} />
      <CheckCard outcome={outcome} />
      <PlanCard outcome={outcome} />
      <GateCard outcome={outcome} />
    </div>
  )
}

export function CompileSection({
  scenario,
  state,
  onScenario,
  onCompile,
}: {
  scenario: ScenarioId
  state: CompileState
  onScenario: (next: ScenarioId) => void
  onCompile: () => void
}) {
  const selected = SCENARIOS.find((option) => option.id === scenario)
  return (
    <section className={styles.panel} data-testid="hypit-compile-panel">
      <div className={styles.panelHeader}>
        <div>
          <h2>3 · SVML / SVS / SVRun 编译、计划与构建门禁</h2>
          <p className={styles.hint}>
            从同源合成项目加载 SVML、SVS 与 SVRun，复算检查计数、6
            个本机请求计划与重复轨道槽位门禁。随包原样例应失败且不发布残片。
          </p>
        </div>
      </div>
      <div className={styles.toolbar}>
        <label className={styles.inlineLabel}>
          合成项目
          <select
            className={styles.selectInput}
            data-testid="hypit-scenario"
            value={scenario}
            onChange={(event) => onScenario(event.target.value as ScenarioId)}
          >
            {SCENARIOS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <button
          className={styles.primaryButton}
          type="button"
          data-testid="hypit-compile-check"
          disabled={state.status === 'loading'}
          onClick={onCompile}
        >
          运行编译检查
        </button>
      </div>
      {selected !== undefined && <p className={styles.hint}>{selected.note}</p>}
      <StatusBanner state={state} />
      <OutcomeView state={state} />
    </section>
  )
}
