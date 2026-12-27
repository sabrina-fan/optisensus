'use client'

import { useState } from 'react'
import { exportPlan } from '../../../../../../lib/hypit.ts'
import styles from './studio.module.css'
import type { StudioController } from './use-studio.ts'

function PlanDetails({ state }: { state: StudioController }) {
  const plan = state.draft.plan
  if (!plan) return null
  return (
    <details open>
      <summary>画面拆解与切点</summary>
      <p>{plan.timeline}</p>
      <p>切点（秒） {plan.cuts.join(' · ') || '无'}</p>
      <p>{plan.transcript}</p>
    </details>
  )
}

function PlanPrompt({ state }: { state: StudioController }) {
  const plan = state.draft.plan
  if (!plan) return null
  return (
    <label>
      复刻提示词
      <textarea rows={8} value={plan.prompt} onChange={(event) => state.patchPrompt(event.target.value)} />
    </label>
  )
}

function PlanTools({ state }: { state: StudioController }) {
  const plan = state.draft.plan
  if (!plan) return null
  return (
    <div className={styles.actions}>
      <button
        type="button"
        onClick={() =>
          void state.action('复制中', async () => {
            await navigator.clipboard.writeText(plan.prompt)
            state.show('已复制')
          })
        }
      >
        复制提示词
      </button>
      <button type="button" onClick={() => exportPlan(plan)}>
        导出方案
      </button>
    </div>
  )
}

function CanvasAction({ state }: { state: StudioController }) {
  const [canvas, setCanvas] = useState('')
  return (
    <>
      <label>
        目标画布
        <select value={canvas} onChange={(event) => setCanvas(event.target.value)}>
          <option value="">新建画布</option>
          {state.items.canvases.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <button type="button" onClick={() => void state.save(canvas)}>
        写入画布
      </button>
    </>
  )
}

export function PlanPanel({ state }: { state: StudioController }) {
  if (!state.draft.plan) return null
  return (
    <section className={styles.panel} aria-labelledby="hypit-plan-title">
      <h2 id="hypit-plan-title">复刻方案</h2>
      <PlanDetails state={state} />
      <PlanPrompt state={state} />
      <PlanTools state={state} />
      <CanvasAction state={state} />
    </section>
  )
}
