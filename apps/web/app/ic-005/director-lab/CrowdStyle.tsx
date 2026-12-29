'use client'
import { useState } from 'react'
import { bodies, poses, type Pose, type Body } from './ue-controls.ts'
import { selectedActors, type Appearance } from './crowd-style.ts'
import type { DirectorLabController } from './use-director-lab.ts'
import inspector from './StageInspector.module.css'
import styles from './DirectorLab.module.css'
import css from './Crowd.module.css'

function choices(options: Record<string, string>) {
  return Object.entries(options).map(([key, label]) => (
    <option key={key} value={key}>
      {label}
    </option>
  ))
}
export function StyleFields({ look, set }: { look: Appearance; set: (look: Appearance) => void }) {
  return (
    <>
      <div className={css.fields}>
        <label className={inspector.numberField}>
          群众体型
          <select
            aria-label="群众体型"
            disabled={look.randomBody}
            value={look.body}
            onChange={(e) => set({ ...look, body: e.target.value as Body })}
          >
            {choices(bodies)}
          </select>
        </label>
        <label className={inspector.numberField}>
          群众姿势
          <select
            aria-label="群众姿势"
            disabled={look.randomPose}
            value={look.pose}
            onChange={(e) => set({ ...look, pose: e.target.value as Pose })}
          >
            {choices(poses)}
          </select>
        </label>
        <label className={inspector.numberField}>
          身高倍率
          <input
            type="number"
            min={0.5}
            max={2}
            step={0.05}
            value={look.height || ''}
            onChange={(e) => set({ ...look, height: e.target.valueAsNumber })}
          />
        </label>
      </div>
      <div className={css.choices}>
        {(
          [
            ['randomBody', '体型'],
            ['randomHeight', '身高'],
            ['randomPose', '姿势'],
          ] as const
        ).map(([key, label]) => (
          <label key={key}>
            <input
              type="checkbox"
              checked={look[key]}
              onChange={(e) => set({ ...look, [key]: e.target.checked })}
            />
            随机{label}
          </label>
        ))}
      </div>
      {look.randomHeight && <small>身高按设定倍率上下浮动 10%</small>}
    </>
  )
}
export function BatchControls({ controller }: { controller: DirectorLabController }) {
  const { actions, project } = controller
  const [yaw, setYaw] = useState('0')
  const [pose, setPose] = useState<Pose>('stand')
  if (actions.selection.length < 2) return null
  const count = selectedActors(project, actions.selection).length
  if (!count) return null
  return (
    <section className={css.panel} aria-label="批量调整人物">
      <strong>调整所选未锁定人偶 · {count} 人</strong>
      <div className={css.choices}>
        <label className={inspector.numberField}>
          批量朝向 °
          <input
            aria-label="批量朝向"
            type="number"
            step={5}
            value={yaw}
            onChange={(e) => setYaw(e.target.value)}
          />
        </label>
        <button
          className={styles.secondaryButton}
          type="button"
          disabled={!yaw || !Number.isFinite(Number(yaw))}
          onClick={() => actions.editCrowd({ yaw: Number(yaw) })}
        >
          应用朝向
        </button>
        <label className={inspector.numberField}>
          批量姿势
          <select aria-label="批量姿势" value={pose} onChange={(e) => setPose(e.target.value as Pose)}>
            {choices(poses)}
          </select>
        </label>
        <button className={styles.secondaryButton} type="button" onClick={() => actions.editCrowd({ pose })}>
          应用姿势
        </button>
      </div>
    </section>
  )
}
